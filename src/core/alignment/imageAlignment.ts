import type { PixelBuffer } from '../diff/pixelDiffEngine';
import type {
  ImageCoordinate,
  PoseDetectionResult,
  RightAlignmentTransform,
} from '../types';
import { clamp } from '../viewport/viewportMath';

export const IDENTITY_ALIGNMENT: RightAlignmentTransform = {
  x: 0,
  y: 0,
  rotationDeg: 0,
  scale: 1,
};

export interface AlignmentEstimationResult {
  alignment: RightAlignmentTransform;
  confidence: number;
}

const MAX_OFFSET_PX = 4096;
const MIN_ROTATION_DEG = -45;
const MAX_ROTATION_DEG = 45;
const MIN_SCALE = 0.5;
const MAX_SCALE = 2.0;

function sanitizeDim(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Sanitizes and clamps a partial RightAlignmentTransform into safe finite bounds.
 */
export function normalizeAlignment(
  alignment?: Partial<RightAlignmentTransform> | null,
): RightAlignmentTransform {
  if (!alignment) return { ...IDENTITY_ALIGNMENT };
  return {
    x: Number.isFinite(alignment.x) ? clamp(alignment.x!, -MAX_OFFSET_PX, MAX_OFFSET_PX) : 0,
    y: Number.isFinite(alignment.y) ? clamp(alignment.y!, -MAX_OFFSET_PX, MAX_OFFSET_PX) : 0,
    rotationDeg: Number.isFinite(alignment.rotationDeg)
      ? clamp(alignment.rotationDeg!, MIN_ROTATION_DEG, MAX_ROTATION_DEG)
      : 0,
    scale: Number.isFinite(alignment.scale)
      ? clamp(alignment.scale!, MIN_SCALE, MAX_SCALE)
      : 1,
  };
}

export function isIdentityAlignment(alignment?: Partial<RightAlignmentTransform> | null): boolean {
  if (!alignment) return true;
  const norm = normalizeAlignment(alignment);
  return (
    Math.abs(norm.x) < 1e-4 &&
    Math.abs(norm.y) < 1e-4 &&
    Math.abs(norm.rotationDeg) < 1e-4 &&
    Math.abs(norm.scale - 1) < 1e-4
  );
}

/**
 * Applies RightAlignmentTransform (translation, rotation around center, uniform scale around center)
 * onto a Canvas2D context before drawing the After bitmap or pose overlay.
 */
export function applyAlignmentToCanvasContext(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  alignment?: Partial<RightAlignmentTransform> | null,
): void {
  const norm = normalizeAlignment(alignment);
  if (isIdentityAlignment(norm)) return;

  ctx.translate(centerX + norm.x, centerY + norm.y);
  if (Math.abs(norm.rotationDeg) > 1e-4) {
    ctx.rotate((norm.rotationDeg * Math.PI) / 180);
  }
  if (Math.abs(norm.scale - 1) > 1e-4) {
    ctx.scale(norm.scale, norm.scale);
  }
  ctx.translate(-centerX, -centerY);
}

/**
 * In-place Radix-2 Cooley-Tukey 1D FFT (`inverse = false` forward, `true` inverse).
 */
function fft1d(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j += 1) {
        const uIdx = i + j;
        const vIdx = uIdx + half;
        const vRe = re[vIdx] * wRe - im[vIdx] * wIm;
        const vIm = re[vIdx] * wIm + im[vIdx] * wRe;
        re[vIdx] = re[uIdx] - vRe;
        im[vIdx] = im[uIdx] - vIm;
        re[uIdx] += vRe;
        im[uIdx] += vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i += 1) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function fft2d(re: Float64Array, im: Float64Array, size: number, inverse: boolean): void {
  const rowRe = new Float64Array(size);
  const rowIm = new Float64Array(size);
  for (let y = 0; y < size; y += 1) {
    const base = y * size;
    rowRe.set(re.subarray(base, base + size));
    rowIm.set(im.subarray(base, base + size));
    fft1d(rowRe, rowIm, inverse);
    re.set(rowRe, base);
    im.set(rowIm, base);
  }

  const colRe = new Float64Array(size);
  const colIm = new Float64Array(size);
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) {
      const idx = y * size + x;
      colRe[y] = re[idx];
      colIm[y] = im[idx];
    }
    fft1d(colRe, colIm, inverse);
    for (let y = 0; y < size; y += 1) {
      const idx = y * size + x;
      re[idx] = colRe[y];
      im[idx] = colIm[y];
    }
  }
}

function sampleLuminanceGrid(
  buf: PixelBuffer,
  gridW: number,
  gridH: number,
  refW: number,
  refH: number,
): Float64Array {
  const bw = sanitizeDim(buf.width);
  const bh = sanitizeDim(buf.height);
  const out = new Float64Array(gridW * gridH);
  if (bw === 0 || bh === 0) return out;

  const data = buf.data;
  const len = data.length;
  for (let gy = 0; gy < gridH; gy += 1) {
    const sy = Math.min(bh - 1, Math.floor(((gy + 0.5) / gridH) * refH));
    if (sy < 0 || sy >= bh) continue;
    const rowBase = sy * bw * 4;
    for (let gx = 0; gx < gridW; gx += 1) {
      const sx = Math.min(bw - 1, Math.floor(((gx + 0.5) / gridW) * refW));
      if (sx < 0 || sx >= bw) continue;
      const idx = rowBase + sx * 4;
      if (idx + 3 >= len) continue;
      out[gy * gridW + gx] =
        0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
    }
  }
  return out;
}

function computeZnccScore(
  leftLuma: Float64Array,
  rightLuma: Float64Array,
  w: number,
  h: number,
  shiftRightX: number,
  shiftRightY: number,
): number {
  const x0 = Math.max(0, shiftRightX);
  const x1 = Math.min(w, w + shiftRightX);
  const y0 = Math.max(0, shiftRightY);
  const y1 = Math.min(h, h + shiftRightY);
  if (x1 <= x0 || y1 <= y0) return -1;

  let sumA = 0;
  let sumB = 0;
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    const ry = y - shiftRightY;
    for (let x = x0; x < x1; x += 1) {
      const rx = x - shiftRightX;
      sumA += leftLuma[y * w + x];
      sumB += rightLuma[ry * w + rx];
      count += 1;
    }
  }
  if (count < 4) return -1;

  const meanA = sumA / count;
  const meanB = sumB / count;
  let num = 0;
  let varA = 0;
  let varB = 0;
  for (let y = y0; y < y1; y += 1) {
    const ry = y - shiftRightY;
    for (let x = x0; x < x1; x += 1) {
      const rx = x - shiftRightX;
      const da = leftLuma[y * w + x] - meanA;
      const db = rightLuma[ry * w + rx] - meanB;
      num += da * db;
      varA += da * da;
      varB += db * db;
    }
  }
  const den = Math.sqrt(varA * varB);
  return den > 1e-6 ? num / den : 1;
}

/**
 * Estimates optimal (x, y) translation aligning `right` onto `left` using
 * 2D FFT Phase Correlation (for arbitrary large shifts and illumination invariance)
 * followed by local Zero-Mean Normalized Cross-Correlation (ZNCC) refinement.
 */
export function computeCrossCorrelationAlignment(
  left: PixelBuffer,
  right: PixelBuffer,
): AlignmentEstimationResult {
  const lw = sanitizeDim(left.width);
  const lh = sanitizeDim(left.height);
  const rw = sanitizeDim(right.width);
  const rh = sanitizeDim(right.height);
  const refW = Math.max(lw, rw);
  const refH = Math.max(lh, rh);
  if (refW === 0 || refH === 0) {
    return { alignment: { ...IDENTITY_ALIGNMENT }, confidence: 0 };
  }

  // Stage 1: 128x128 2D FFT phase correlation
  const fftSize = 128;
  const gridA = sampleLuminanceGrid(left, fftSize, fftSize, refW, refH);
  const gridB = sampleLuminanceGrid(right, fftSize, fftSize, refW, refH);

  let meanA = 0;
  let meanB = 0;
  const total = fftSize * fftSize;
  for (let i = 0; i < total; i += 1) {
    meanA += gridA[i];
    meanB += gridB[i];
  }
  meanA /= total;
  meanB /= total;

  let energyA = 0;
  let energyB = 0;
  const aRe = new Float64Array(total);
  const aIm = new Float64Array(total);
  const bRe = new Float64Array(total);
  const bIm = new Float64Array(total);

  for (let y = 0; y < fftSize; y += 1) {
    const wy = 0.5 * (1 - Math.cos((2 * Math.PI * y) / (fftSize - 1)));
    for (let x = 0; x < fftSize; x += 1) {
      const wx = 0.5 * (1 - Math.cos((2 * Math.PI * x) / (fftSize - 1)));
      const w = wx * wy;
      const idx = y * fftSize + x;
      const da = gridA[idx] - meanA;
      const db = gridB[idx] - meanB;
      energyA += da * da;
      energyB += db * db;
      aRe[idx] = da * w;
      bRe[idx] = db * w;
    }
  }

  // Flat/uniform images have no edges to register
  if (energyA < 1e-3 || energyB < 1e-3) {
    return { alignment: { ...IDENTITY_ALIGNMENT }, confidence: 1 };
  }

  fft2d(aRe, aIm, fftSize, false);
  fft2d(bRe, bIm, fftSize, false);

  // Cross-power spectrum: F(A) * conj(F(B)) -> peak at shift bringing B onto A
  const crossRe = new Float64Array(total);
  const crossIm = new Float64Array(total);
  for (let i = 0; i < total; i += 1) {
    const re = aRe[i] * bRe[i] + aIm[i] * bIm[i];
    const im = aIm[i] * bRe[i] - aRe[i] * bIm[i];
    const mag = Math.hypot(re, im);
    if (mag > 1e-9) {
      crossRe[i] = re / mag;
      crossIm[i] = im / mag;
    }
  }

  fft2d(crossRe, crossIm, fftSize, true);

  let peakVal = -Infinity;
  let peakX = 0;
  let peakY = 0;
  for (let y = 0; y < fftSize; y += 1) {
    for (let x = 0; x < fftSize; x += 1) {
      const val = crossRe[y * fftSize + x];
      if (val > peakVal) {
        peakVal = val;
        peakX = x;
        peakY = y;
      }
    }
  }

  const rawShiftX = peakX > fftSize / 2 ? peakX - fftSize : peakX;
  const rawShiftY = peakY > fftSize / 2 ? peakY - fftSize : peakY;
  const coarseX = Math.round((rawShiftX / fftSize) * refW);
  const coarseY = Math.round((rawShiftY / fftSize) * refH);

  // Stage 2: Local ZNCC refinement on up to 512px working resolution
  const maxWorkDim = 512;
  const workScale = Math.min(1, maxWorkDim / Math.max(refW, refH));
  const workW = Math.max(8, Math.round(refW * workScale));
  const workH = Math.max(8, Math.round(refH * workScale));
  const workA = sampleLuminanceGrid(left, workW, workH, refW, refH);
  const workB = sampleLuminanceGrid(right, workW, workH, refW, refH);

  const workCoarseX = Math.round(coarseX * workScale);
  const workCoarseY = Math.round(coarseY * workScale);
  const searchRadius = 4;

  // Always compare against identity (0, 0) as well so zero-shift images aren't nudged by noise
  let bestWorkX = 0;
  let bestWorkY = 0;
  let bestScore = computeZnccScore(workA, workB, workW, workH, 0, 0);

  for (let dy = -searchRadius; dy <= searchRadius; dy += 1) {
    for (let dx = -searchRadius; dx <= searchRadius; dx += 1) {
      const cx = workCoarseX + dx;
      const cy = workCoarseY + dy;
      const score = computeZnccScore(workA, workB, workW, workH, cx, cy);
      if (score > bestScore + 1e-4) {
        bestScore = score;
        bestWorkX = cx;
        bestWorkY = cy;
      }
    }
  }

  const finalX = Math.round(bestWorkX / workScale);
  const finalY = Math.round(bestWorkY / workScale);

  return {
    alignment: normalizeAlignment({
      x: finalX,
      y: finalY,
      rotationDeg: 0,
      scale: 1,
    }),
    confidence: clamp(bestScore, 0, 1),
  };
}

const POSE_ALIGNMENT_PRIMARY_INDICES = [11, 12, 23, 24] as const;
const POSE_ALIGNMENT_FALLBACK_INDICES = [0, 11, 12, 13, 14, 23, 24, 25, 26] as const;

/**
 * Estimates a 2D similarity transform (x, y, rotationDeg, scale) aligning `poseRight`
 * onto `poseLeft` around the image center (refWidth / 2, refHeight / 2).
 */
export function computePoseGuidedAlignment(
  refWidth: number,
  refHeight: number,
  poseLeft: PoseDetectionResult | null,
  poseRight: PoseDetectionResult | null,
): AlignmentEstimationResult | null {
  const rw = sanitizeDim(refWidth);
  const rh = sanitizeDim(refHeight);
  if (rw === 0 || rh === 0 || !poseLeft || !poseRight) {
    return null;
  }

  const collectPairs = (indices: readonly number[]) => {
    const pairs: Array<{ px: number; py: number; qx: number; qy: number; conf: number }> = [];
    for (const idx of indices) {
      const lmA = poseLeft.landmarks[idx];
      const lmB = poseRight.landmarks[idx];
      if (
        !lmA ||
        !lmB ||
        !Number.isFinite(lmA.x) ||
        !Number.isFinite(lmA.y) ||
        !Number.isFinite(lmB.x) ||
        !Number.isFinite(lmB.y) ||
        lmA.visibility < 0.35 ||
        lmB.visibility < 0.35
      ) {
        continue;
      }
      pairs.push({
        px: lmA.x * rw,
        py: lmA.y * rh,
        qx: lmB.x * rw,
        qy: lmB.y * rh,
        conf: Math.min(lmA.visibility, lmB.visibility),
      });
    }
    return pairs;
  };

  let pairs = collectPairs(POSE_ALIGNMENT_PRIMARY_INDICES);
  if (pairs.length < 2) {
    pairs = collectPairs(POSE_ALIGNMENT_FALLBACK_INDICES);
  }
  if (pairs.length === 0) {
    return null;
  }

  const cx = rw * 0.5;
  const cy = rh * 0.5;
  let meanPx = 0;
  let meanPy = 0;
  let meanQx = 0;
  let meanQy = 0;
  let confSum = 0;

  for (const pt of pairs) {
    meanPx += pt.px - cx;
    meanPy += pt.py - cy;
    meanQx += pt.qx - cx;
    meanQy += pt.qy - cy;
    confSum += pt.conf;
  }
  const n = pairs.length;
  meanPx /= n;
  meanPy /= n;
  meanQx /= n;
  meanQy /= n;

  let scale = 1;
  let rad = 0;

  if (n >= 2) {
    let a = 0;
    let b = 0;
    let d = 0;
    for (const pt of pairs) {
      const hpx = pt.px - cx - meanPx;
      const hpy = pt.py - cy - meanPy;
      const hqx = pt.qx - cx - meanQx;
      const hqy = pt.qy - cy - meanQy;
      a += hqx * hpx + hqy * hpy;
      b += hqx * hpy - hqy * hpx;
      d += hqx * hqx + hqy * hqy;
    }

    if (d > 1e-3) {
      rad = Math.atan2(b, a);
      scale = clamp(Math.hypot(a, b) / d, MIN_SCALE, MAX_SCALE);
    }
  }

  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tx = meanPx - scale * (meanQx * cos - meanQy * sin);
  const ty = meanPy - scale * (meanQx * sin + meanQy * cos);

  return {
    alignment: normalizeAlignment({
      x: Math.round(tx * 10) / 10,
      y: Math.round(ty * 10) / 10,
      rotationDeg: Math.round(((rad * 180) / Math.PI) * 10) / 10,
      scale: Math.round(scale * 1000) / 1000,
    }),
    confidence: clamp(confSum / n, 0, 1),
  };
}

/**
 * Snaps the After alignment cumulatively so `rightAnchor` lands directly on `leftAnchor`
 * while preserving existing rotation and scale.
 */
export function computeAnchorSnapOffset(
  leftAnchor: ImageCoordinate,
  rightAnchor: ImageCoordinate,
  currentAlignment: RightAlignmentTransform,
): RightAlignmentTransform {
  const safeCurrent = normalizeAlignment(currentAlignment);
  if (
    !Number.isFinite(leftAnchor.x) ||
    !Number.isFinite(leftAnchor.y) ||
    !Number.isFinite(rightAnchor.x) ||
    !Number.isFinite(rightAnchor.y)
  ) {
    return safeCurrent;
  }

  return normalizeAlignment({
    ...safeCurrent,
    x: Math.round((safeCurrent.x + (leftAnchor.x - rightAnchor.x)) * 10) / 10,
    y: Math.round((safeCurrent.y + (leftAnchor.y - rightAnchor.y)) * 10) / 10,
  });
}
