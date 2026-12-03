import type {
  BoundingBoxNormalized,
  DiffChannelFilter,
  DiffComputationOptions,
  DiffMetric,
  DiffSampleRegion,
  DiffSummaryStats,
  PixelRGBA,
  PixelSample,
  SampleSizePreset,
  SubjectMaskBuffer,
} from '../types';

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface ComputedDiffBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  stats: DiffSummaryStats;
}

const MAX_RGBA_DISTANCE = Math.sqrt(255 * 255 * 4);
const MAX_CIELAB_DELTA_E = 100;
const MAX_YIQ_ENERGY_SQRT = Math.sqrt(35215);
const SSIM_C1 = 6.5025;  // (0.01 * 255)^2
const SSIM_C2 = 58.5225; // (0.03 * 255)^2
const NEUTRAL_GRAY_U32 = new Uint32Array(new Uint8ClampedArray([128, 128, 128, 255]).buffer)[0];

// Precomputed sRGB [0..255] -> linear RGB [0..1] lookup table for zero-pow hot-path CIELAB.
const SRGB_TO_LINEAR_LUT = (() => {
  const lut = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) {
    const c = i / 255;
    lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return lut;
})();

function sanitizeDim(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function clamp01(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function isFullBuffer(buffer: PixelBuffer, width: number, height: number): boolean {
  return buffer.data.length >= width * height * 4;
}

/**
 * Maps a Size preset (XS..XL) to a pixel sampling/padding radius.
 */
export function sizePresetToRadiusPx(size: SampleSizePreset): number {
  switch (size) {
    case 'XS':
      return 1;
    case 'S':
      return 4;
    case 'M':
      return 8;
    case 'L':
      return 16;
    case 'XL':
      return 28;
  }
}

/**
 * Formats an RGBA pixel as an uppercase #RRGGBB hex string.
 */
export function rgbaToHex(rgba: PixelRGBA | null): string {
  if (!rgba) return '—';
  const toHex = (n: number) =>
    (Number.isFinite(n) ? Math.min(255, Math.max(0, Math.round(n))) : 0)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgba.r)}${toHex(rgba.g)}${toHex(rgba.b)}`.toUpperCase();
}

/**
 * Writes a thermal heatmap RGBA color directly into the output buffer without allocating.
 */
function writeHeatmapPixel(
  out: Uint8ClampedArray,
  outIdx: number,
  intensity: number,
  alphaByte: number,
): void {
  const t = clamp01(intensity);
  if (t < 0.33) {
    const k = t / 0.33;
    out[outIdx] = Math.round(56 * k);
    out[outIdx + 1] = Math.round(189 * k);
    out[outIdx + 2] = 248;
  } else if (t < 0.66) {
    const k = (t - 0.33) / 0.33;
    out[outIdx] = Math.round(56 + 195 * k);
    out[outIdx + 1] = Math.round(189 + 2 * k);
    out[outIdx + 2] = Math.round(248 - 212 * k);
  } else {
    const k = (t - 0.66) / 0.34;
    out[outIdx] = 248;
    out[outIdx + 1] = Math.round(191 - 120 * k);
    out[outIdx + 2] = Math.round(36 + 77 * k);
  }
  out[outIdx + 3] = alphaByte;
}

function labPivot(t: number): number {
  return t > 0.008856451679035631 ? Math.cbrt(t) : 7.787037037037037 * t + 16 / 116;
}

function rgbToLab(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const lr = SRGB_TO_LINEAR_LUT[r & 255];
  const lg = SRGB_TO_LINEAR_LUT[g & 255];
  const lb = SRGB_TO_LINEAR_LUT[b & 255];

  // sRGB -> CIE XYZ (D65 reference white: Xn=0.95047, Yn=1.0, Zn=1.08883)
  const fx = labPivot((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047);
  const fy = labPivot(0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb);
  const fz = labPivot((0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb) / 1.08883);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function computeCielabNormDelta(
  lr: number,
  lg: number,
  lb: number,
  la: number,
  rr: number,
  rg: number,
  rb: number,
  ra: number,
): number {
  const [l1, a1, b1] = rgbToLab(lr, lg, lb);
  const [l2, a2, b2] = rgbToLab(rr, rg, rb);
  const dL = l1 - l2;
  const da = a1 - a2;
  const db = b1 - b2;
  const deltaE = Math.sqrt(dL * dL + da * da + db * db);
  const alphaTerm = Math.abs(la - ra) / 255;
  return clamp01(Math.max(deltaE / MAX_CIELAB_DELTA_E, alphaTerm));
}

function computeYiqNormDelta(
  lr: number,
  lg: number,
  lb: number,
  la: number,
  rr: number,
  rg: number,
  rb: number,
  ra: number,
): number {
  const dr = lr - rr;
  const dg = lg - rg;
  const db = lb - rb;
  const da = la - ra;
  const y = dr * 0.29889531 + dg * 0.58662247 + db * 0.11448223;
  const i = dr * 0.59597799 - dg * 0.27417610 - db * 0.32180189;
  const q = dr * 0.21147017 - dg * 0.52261711 + db * 0.31114694;
  const energy = Math.sqrt(0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q);
  const alphaTerm = Math.abs(da) / 255;
  return clamp01(Math.max(energy / MAX_YIQ_ENERGY_SQRT, alphaTerm));
}

function computeNormDelta(
  lr: number,
  lg: number,
  lb: number,
  la: number,
  rr: number,
  rg: number,
  rb: number,
  ra: number,
  channel: DiffChannelFilter,
  metric: DiffMetric = 'rgba',
): number {
  switch (channel) {
    case 'r':
      return Math.abs(lr - rr) / 255;
    case 'g':
      return Math.abs(lg - rg) / 255;
    case 'b':
      return Math.abs(lb - rb) / 255;
    case 'luma': {
      const lumaA = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      const lumaB = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
      return Math.abs(lumaA - lumaB) / 255;
    }
    case 'all':
    default: {
      if (metric === 'cielab') {
        return computeCielabNormDelta(lr, lg, lb, la, rr, rg, rb, ra);
      }
      if (metric === 'yiq') {
        return computeYiqNormDelta(lr, lg, lb, la, rr, rg, rb, ra);
      }
      const dr = lr - rr;
      const dg = lg - rg;
      const db = lb - rb;
      const da = la - ra;
      return Math.sqrt(dr * dr + dg * dg + db * db + da * da) / MAX_RGBA_DISTANCE;
    }
  }
}

function sampleLumaAt(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  const idx = (y * width + x) * 4;
  if (idx + 3 >= data.length) return 0;
  return 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
}

function neighborhoodStats(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): {
  zeroes: number;
  minDelta: number;
  maxDelta: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const center = sampleLumaAt(data, width, height, x, y);
  let zeroes = 0;
  let minDelta = 0;
  let maxDelta = 0;
  let minX = x;
  let minY = y;
  let maxX = x;
  let maxY = y;

  const x0 = Math.max(0, x - 1);
  const x1 = Math.min(width - 1, x + 1);
  const y0 = Math.max(0, y - 1);
  const y1 = Math.min(height - 1, y + 1);

  for (let ny = y0; ny <= y1; ny += 1) {
    for (let nx = x0; nx <= x1; nx += 1) {
      if (nx === x && ny === y) continue;
      const delta = sampleLumaAt(data, width, height, nx, ny) - center;
      if (Math.abs(delta) < 1e-3) {
        zeroes += 1;
      } else if (delta < minDelta) {
        minDelta = delta;
        minX = nx;
        minY = ny;
      } else if (delta > maxDelta) {
        maxDelta = delta;
        maxX = nx;
        maxY = ny;
      }
    }
  }

  return { zeroes, minDelta, maxDelta, minX, minY, maxX, maxY };
}

function hasManySiblings(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  const center = sampleLumaAt(data, width, height, x, y);
  let zeroes = 0;
  const x0 = Math.max(0, x - 1);
  const x1 = Math.min(width - 1, x + 1);
  const y0 = Math.max(0, y - 1);
  const y1 = Math.min(height - 1, y + 1);

  for (let ny = y0; ny <= y1; ny += 1) {
    for (let nx = x0; nx <= x1; nx += 1) {
      if (nx === x && ny === y) continue;
      if (Math.abs(sampleLumaAt(data, width, height, nx, ny) - center) < 1e-3) {
        zeroes += 1;
        if (zeroes > 2) return true;
      }
    }
  }
  return false;
}

function isAntiAliasedPixel(
  lData: Uint8ClampedArray,
  lW: number,
  lH: number,
  rData: Uint8ClampedArray,
  rW: number,
  rH: number,
  x: number,
  y: number,
): boolean {
  const aStats = neighborhoodStats(lData, lW, lH, x, y);
  const bStats = neighborhoodStats(rData, rW, rH, x, y);

  const aIntermediate = aStats.minDelta < 0 && aStats.maxDelta > 0;
  const bIntermediate = bStats.minDelta < 0 && bStats.maxDelta > 0;
  if (!aIntermediate && !bIntermediate) {
    return false;
  }

  // Verify the edge anchor has sibling continuity in both images (suppresses single-edge AA, keeps solid blocks).
  const checkEdge = (stats: typeof aStats): boolean => {
    const darkSibling =
      stats.minDelta < 0 &&
      hasManySiblings(lData, lW, lH, stats.minX, stats.minY) &&
      hasManySiblings(rData, rW, rH, stats.minX, stats.minY);
    const brightSibling =
      stats.maxDelta > 0 &&
      hasManySiblings(lData, lW, lH, stats.maxX, stats.maxY) &&
      hasManySiblings(rData, rW, rH, stats.maxX, stats.maxY);
    return darkSibling || brightSibling;
  };

  if (bIntermediate && aStats.zeroes > 2 && checkEdge(bStats)) return true;
  if (aIntermediate && bStats.zeroes > 2 && checkEdge(aStats)) return true;
  if (aIntermediate && bIntermediate && (checkEdge(aStats) || checkEdge(bStats))) return true;
  return false;
}

function isPixelMaskedIn(
  mask: SubjectMaskBuffer | null | undefined,
  x: number,
  y: number,
): boolean {
  if (!mask) return true;
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return false;
  const idx = y * mask.width + x;
  return idx < mask.data.length && mask.data[idx] > 0;
}

/**
 * Computes Structural Similarity Index (SSIM, 0..1) on Rec.709 luminance between two PixelBuffers.
 * Supports arbitrary small dimensions (< 8px), adaptive striding for 4K/8K responsiveness,
 * and optional SubjectMaskBuffer restriction.
 */
export function computeSsim(
  left: PixelBuffer,
  right: PixelBuffer,
  subjectMask?: SubjectMaskBuffer | null,
): number {
  const leftW = sanitizeDim(left.width);
  const leftH = sanitizeDim(left.height);
  const rightW = sanitizeDim(right.width);
  const rightH = sanitizeDim(right.height);
  const width = Math.max(leftW, rightW);
  const height = Math.max(leftH, rightH);
  if (width === 0 || height === 0) return 0;

  const winW = Math.min(8, width);
  const winH = Math.min(8, height);
  const stepX = width > 256 ? Math.max(2, Math.floor(width / 128)) : 1;
  const stepY = height > 256 ? Math.max(2, Math.floor(height / 128)) : 1;

  const lData = left.data;
  const rData = right.data;

  let ssimSum = 0;
  let windowCount = 0;

  for (let wy = 0; wy <= height - winH; wy += stepY) {
    for (let wx = 0; wx <= width - winW; wx += stepX) {
      let sumX = 0;
      let sumY = 0;
      let sumX2 = 0;
      let sumY2 = 0;
      let sumXY = 0;
      let n = 0;

      for (let dy = 0; dy < winH; dy += 1) {
        const y = wy + dy;
        for (let dx = 0; dx < winW; dx += 1) {
          const x = wx + dx;
          if (subjectMask && !isPixelMaskedIn(subjectMask, x, y)) {
            continue;
          }
          const lx = sampleLumaAt(lData, leftW, leftH, x, y);
          const rx = sampleLumaAt(rData, rightW, rightH, x, y);
          sumX += lx;
          sumY += rx;
          sumX2 += lx * lx;
          sumY2 += rx * rx;
          sumXY += lx * rx;
          n += 1;
        }
      }

      if (n === 0) continue;

      const invN = 1 / n;
      const muX = sumX * invN;
      const muY = sumY * invN;
      const varX = Math.max(0, sumX2 * invN - muX * muX);
      const varY = Math.max(0, sumY2 * invN - muY * muY);
      const covXY = sumXY * invN - muX * muY;

      const num = (2 * muX * muY + SSIM_C1) * (2 * covXY + SSIM_C2);
      const den = (muX * muX + muY * muY + SSIM_C1) * (varX + varY + SSIM_C2);
      const localSsim = den > 0 ? clamp01(num / den) : 1;
      ssimSum += localSsim;
      windowCount += 1;
    }
  }

  return windowCount > 0 ? clamp01(ssimSum / windowCount) : 0;
}

function writeDiffPixel(
  out: Uint8ClampedArray,
  outIdx: number,
  mode: DiffComputationOptions['mode'],
  channel: DiffChannelFilter,
  lr: number,
  lg: number,
  lb: number,
  rr: number,
  rg: number,
  rb: number,
  norm: number,
  amp: number,
  alphaByte: number,
): void {
  if (mode === 'mask') {
    out[outIdx] = 248;
    out[outIdx + 1] = 113;
    out[outIdx + 2] = 113;
    out[outIdx + 3] = alphaByte;
    return;
  }

  if (mode === 'rgb') {
    if (channel === 'r') {
      out[outIdx] = Math.min(255, Math.round(Math.abs(lr - rr) * amp));
      out[outIdx + 1] = 0;
      out[outIdx + 2] = 0;
    } else if (channel === 'g') {
      out[outIdx] = 0;
      out[outIdx + 1] = Math.min(255, Math.round(Math.abs(lg - rg) * amp));
      out[outIdx + 2] = 0;
    } else if (channel === 'b') {
      out[outIdx] = 0;
      out[outIdx + 1] = 0;
      out[outIdx + 2] = Math.min(255, Math.round(Math.abs(lb - rb) * amp));
    } else if (channel === 'luma') {
      const lumaA = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      const lumaB = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
      const val = Math.min(255, Math.round(Math.abs(lumaA - lumaB) * amp));
      out[outIdx] = val;
      out[outIdx + 1] = val;
      out[outIdx + 2] = val;
    } else {
      out[outIdx] = Math.min(255, Math.round(Math.abs(lr - rr) * amp));
      out[outIdx + 1] = Math.min(255, Math.round(Math.abs(lg - rg) * amp));
      out[outIdx + 2] = Math.min(255, Math.round(Math.abs(lb - rb) * amp));
    }
    out[outIdx + 3] = alphaByte;
    return;
  }

  const boosted = Math.min(1, norm * amp);
  writeHeatmapPixel(out, outIdx, boosted, alphaByte);
}

function writeInvertPixel(
  out: Uint8ClampedArray,
  outIdx: number,
  channel: DiffChannelFilter,
  lr: number,
  lg: number,
  lb: number,
  rr: number,
  rg: number,
  rb: number,
  amp: number,
): void {
  if (channel === 'luma') {
    const lumaA = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    const lumaB = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
    const val = Math.min(255, Math.max(0, Math.round(128 + (lumaB - lumaA) * amp)));
    out[outIdx] = val;
    out[outIdx + 1] = val;
    out[outIdx + 2] = val;
  } else {
    out[outIdx] =
      channel === 'all' || channel === 'r'
        ? Math.min(255, Math.max(0, Math.round(128 + (rr - lr) * amp)))
        : 128;
    out[outIdx + 1] =
      channel === 'all' || channel === 'g'
        ? Math.min(255, Math.max(0, Math.round(128 + (rg - lg) * amp)))
        : 128;
    out[outIdx + 2] =
      channel === 'all' || channel === 'b'
        ? Math.min(255, Math.max(0, Math.round(128 + (rb - lb) * amp)))
        : 128;
  }
  out[outIdx + 3] = 255;
}

function runDiffPass(
  left: PixelBuffer,
  right: PixelBuffer,
  thresholdPercent: number,
  amplificationPercent: number,
  channel: DiffChannelFilter,
  diffMode: DiffComputationOptions['mode'] | 'invert',
  alphaByte: number,
  metric: DiffMetric = 'rgba',
  ignoreAntiAliasing = false,
  subjectMask: SubjectMaskBuffer | null = null,
): ComputedDiffBuffer {
  const leftW = sanitizeDim(left.width);
  const leftH = sanitizeDim(left.height);
  const rightW = sanitizeDim(right.width);
  const rightH = sanitizeDim(right.height);
  const width = Math.max(leftW, rightW);
  const height = Math.max(leftH, rightH);
  const bufferPixels = width * height;
  const out = new Uint8ClampedArray(bufferPixels * 4);

  if (bufferPixels === 0) {
    return {
      width,
      height,
      data: out,
      stats: {
        totalPixels: 0,
        changedPixels: 0,
        changedPercent: 0,
        meanDeltaPercent: 0,
        maxDeltaPercent: 0,
        ssim: 0,
      },
    };
  }

  const isInvert = diffMode === 'invert';
  if (isInvert) {
    // Pre-fill flat #808080 opaque gray so unchanged pixels require zero writes
    new Uint32Array(out.buffer, out.byteOffset, bufferPixels).fill(NEUTRAL_GRAY_U32);
  }

  const thresholdNorm = clamp01(thresholdPercent / 100);
  const baseAmp = Number.isFinite(amplificationPercent)
    ? Math.max(1, amplificationPercent / 100)
    : 1;
  const amp = isInvert ? baseAmp * 0.5 : baseAmp;

  const lData = left.data;
  const rData = right.data;
  const lLen = lData.length;
  const rLen = rData.length;

  let activePixels = subjectMask ? 0 : bufferPixels;
  let changedPixels = 0;
  let sumDeltaPercent = 0;
  let maxDeltaPercent = 0;

  const recordAndPaint = (
    x: number,
    y: number,
    outIdx: number,
    lr: number,
    lg: number,
    lb: number,
    la: number,
    rr: number,
    rg: number,
    rb: number,
    ra: number,
  ) => {
    const norm = computeNormDelta(lr, lg, lb, la, rr, rg, rb, ra, channel, metric);
    const pct = norm * 100;
    sumDeltaPercent += pct;
    if (pct > maxDeltaPercent) {
      maxDeltaPercent = pct;
    }

    if (norm > thresholdNorm) {
      if (
        ignoreAntiAliasing &&
        isAntiAliasedPixel(lData, leftW, leftH, rData, rightW, rightH, x, y)
      ) {
        return;
      }
      changedPixels += 1;
      if (isInvert) {
        writeInvertPixel(out, outIdx, channel, lr, lg, lb, rr, rg, rb, amp);
      } else {
        writeDiffPixel(out, outIdx, diffMode, channel, lr, lg, lb, rr, rg, rb, norm, amp, alphaByte);
      }
    }
  };

  if (
    !subjectMask &&
    leftW === rightW &&
    leftH === rightH &&
    isFullBuffer(left, width, height) &&
    isFullBuffer(right, width, height)
  ) {
    const canUseU32 = lData.byteOffset % 4 === 0 && rData.byteOffset % 4 === 0;
    const l32 = canUseU32 ? new Uint32Array(lData.buffer, lData.byteOffset, bufferPixels) : null;
    const r32 = canUseU32 ? new Uint32Array(rData.buffer, rData.byteOffset, bufferPixels) : null;

    for (let p = 0; p < bufferPixels; p += 1) {
      if (l32 && r32 && l32[p] === r32[p]) {
        continue;
      }
      const idx = p * 4;
      const lr = lData[idx];
      const lg = lData[idx + 1];
      const lb = lData[idx + 2];
      const la = lData[idx + 3];
      const rr = rData[idx];
      const rg = rData[idx + 1];
      const rb = rData[idx + 2];
      const ra = rData[idx + 3];

      if (!l32 && lr === rr && lg === rg && lb === rb && la === ra) {
        continue;
      }

      const x = p % width;
      const y = (p / width) | 0;
      recordAndPaint(x, y, idx, lr, lg, lb, la, rr, rg, rb, ra);
    }
  } else {
    for (let y = 0; y < height; y += 1) {
      const hasLeftRow = y < leftH;
      const hasRightRow = y < rightH;
      const leftRowBase = y * leftW * 4;
      const rightRowBase = y * rightW * 4;
      const outRowBase = y * width * 4;

      for (let x = 0; x < width; x += 1) {
        if (subjectMask) {
          if (!isPixelMaskedIn(subjectMask, x, y)) {
            continue;
          }
          activePixels += 1;
        }

        let lr = 0;
        let lg = 0;
        let lb = 0;
        let la = 0;
        if (hasLeftRow && x < leftW) {
          const li = leftRowBase + x * 4;
          if (li + 3 < lLen) {
            lr = lData[li];
            lg = lData[li + 1];
            lb = lData[li + 2];
            la = lData[li + 3];
          }
        }

        let rr = 0;
        let rg = 0;
        let rb = 0;
        let ra = 0;
        if (hasRightRow && x < rightW) {
          const ri = rightRowBase + x * 4;
          if (ri + 3 < rLen) {
            rr = rData[ri];
            rg = rData[ri + 1];
            rb = rData[ri + 2];
            ra = rData[ri + 3];
          }
        }

        if (lr === rr && lg === rg && lb === rb && la === ra) {
          continue;
        }

        recordAndPaint(x, y, outRowBase + x * 4, lr, lg, lb, la, rr, rg, rb, ra);
      }
    }
  }

  if (activePixels === 0) {
    return {
      width,
      height,
      data: out,
      stats: {
        totalPixels: 0,
        changedPixels: 0,
        changedPercent: 0,
        meanDeltaPercent: 0,
        maxDeltaPercent: 0,
        ssim: 0,
      },
    };
  }

  const ssim = computeSsim(left, right, subjectMask);

  return {
    width,
    height,
    data: out,
    stats: {
      totalPixels: activePixels,
      changedPixels,
      changedPercent: (changedPixels / activePixels) * 100,
      meanDeltaPercent: sumDeltaPercent / activePixels,
      maxDeltaPercent,
      ssim,
    },
  };
}

/**
 * Computes a pixel-by-pixel diff buffer and summary statistics between two RGBA pixel buffers.
 * Runs purely on typed arrays so it is decoupled from DOM/Canvas and testable in Node.
 */
export function computePixelDiff(
  left: PixelBuffer,
  right: PixelBuffer,
  options: DiffComputationOptions,
): ComputedDiffBuffer {
  const alphaByte = Math.round(clamp01(options.opacityPercent / 100, 1) * 255);
  return runDiffPass(
    left,
    right,
    options.thresholdPercent,
    options.amplificationPercent,
    options.channel ?? 'all',
    options.mode,
    alphaByte,
    options.metric ?? 'rgba',
    options.ignoreAntiAliasing ?? false,
    options.subjectMask ?? null,
  );
}

/**
 * Computes a neutral-gray directional difference buffer (128 + (B - A) * gain * 0.5)
 * so identical pixels cancel to flat #808080 gray while brighter/darker shifts and
 * 1px edge misalignments appear as crisp directional relief.
 */
export function computeDirectionalInvertDiff(
  left: PixelBuffer,
  right: PixelBuffer,
  thresholdPercent: number,
  amplificationPercent: number,
  channel: DiffChannelFilter = 'all',
  subjectMask: SubjectMaskBuffer | null = null,
): ComputedDiffBuffer {
  return runDiffPass(
    left,
    right,
    thresholdPercent,
    amplificationPercent,
    channel,
    'invert',
    255,
    'rgba',
    false,
    subjectMask,
  );
}

function sampleBufferAverage(
  buffer: PixelBuffer | null,
  centerX: number,
  centerY: number,
  radiusPx: number,
): PixelRGBA | null {
  if (!buffer || !Number.isFinite(centerX) || !Number.isFinite(centerY)) return null;
  const w = sanitizeDim(buffer.width);
  const h = sanitizeDim(buffer.height);
  const cx = Math.floor(centerX);
  const cy = Math.floor(centerY);
  if (cx < 0 || cy < 0 || cx >= w || cy >= h) {
    return null;
  }

  const data = buffer.data;
  const len = data.length;
  const r = Number.isFinite(radiusPx) ? Math.max(0, Math.floor(radiusPx)) : 1;
  if (r <= 1) {
    const idx = (cy * w + cx) * 4;
    if (idx + 3 >= len) return null;
    return {
      r: data[idx],
      g: data[idx + 1],
      b: data[idx + 2],
      a: data[idx + 3],
    };
  }

  const half = Math.floor(r / 2);
  const startY = Math.max(0, cy - half);
  const endY = Math.min(h - 1, cy + half);
  const startX = Math.max(0, cx - half);
  const endX = Math.min(w - 1, cx + half);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumA = 0;
  let count = 0;

  for (let py = startY; py <= endY; py += 1) {
    const rowBase = py * w * 4;
    for (let px = startX; px <= endX; px += 1) {
      const idx = rowBase + px * 4;
      if (idx + 3 >= len) continue;
      sumR += data[idx];
      sumG += data[idx + 1];
      sumB += data[idx + 2];
      sumA += data[idx + 3];
      count += 1;
    }
  }

  if (count === 0) return null;
  return {
    r: Math.round(sumR / count),
    g: Math.round(sumG / count),
    b: Math.round(sumB / count),
    a: Math.round(sumA / count),
  };
}

/**
 * Inspects a single pixel (or neighborhood average) across both Left and Right buffers.
 */
export function samplePixelPair(
  left: PixelBuffer | null,
  right: PixelBuffer | null,
  x: number,
  y: number,
  radiusPx = 1,
): PixelSample | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const leftRgba = sampleBufferAverage(left, ix, iy, radiusPx);
  const rightRgba = sampleBufferAverage(right, ix, iy, radiusPx);
  if (!leftRgba && !rightRgba) return null;

  const l = leftRgba ?? { r: 0, g: 0, b: 0, a: 0 };
  const r = rightRgba ?? { r: 0, g: 0, b: 0, a: 0 };

  const deltaR = Math.abs(l.r - r.r);
  const deltaG = Math.abs(l.g - r.g);
  const deltaB = Math.abs(l.b - r.b);
  const deltaA = Math.abs(l.a - r.a);
  const euclideanDistance = Math.sqrt(
    deltaR * deltaR + deltaG * deltaG + deltaB * deltaB + deltaA * deltaA,
  );

  return {
    x: ix,
    y: iy,
    left: leftRgba,
    right: rightRgba,
    deltaR,
    deltaG,
    deltaB,
    deltaPercent: (euclideanDistance / MAX_RGBA_DISTANCE) * 100,
    euclideanDistance,
  };
}

function isPixelPairChanged(
  lData: Uint8ClampedArray,
  lLen: number,
  leftW: number,
  hasLeftRow: boolean,
  leftRowBase: number,
  rData: Uint8ClampedArray,
  rLen: number,
  rightW: number,
  hasRightRow: boolean,
  rightRowBase: number,
  x: number,
  thresholdSq: number,
): boolean {
  let lr = 0;
  let lg = 0;
  let lb = 0;
  let la = 0;
  if (hasLeftRow && x < leftW) {
    const li = leftRowBase + x * 4;
    if (li + 3 < lLen) {
      lr = lData[li];
      lg = lData[li + 1];
      lb = lData[li + 2];
      la = lData[li + 3];
    }
  }

  let rr = 0;
  let rg = 0;
  let rb = 0;
  let ra = 0;
  if (hasRightRow && x < rightW) {
    const ri = rightRowBase + x * 4;
    if (ri + 3 < rLen) {
      rr = rData[ri];
      rg = rData[ri + 1];
      rb = rData[ri + 2];
      ra = rData[ri + 3];
    }
  }

  const dr = lr - rr;
  const dg = lg - rg;
  const db = lb - rb;
  const da = la - ra;
  if (dr === 0 && dg === 0 && db === 0 && da === 0) {
    return false;
  }
  return dr * dr + dg * dg + db * db + da * da > thresholdSq;
}

/**
 * Computes the percentage of changed pixels inside a normalized bounding box [0..1].
 */
export function computeRegionDiffPercent(
  left: PixelBuffer,
  right: PixelBuffer,
  bounds: BoundingBoxNormalized,
  thresholdPercent: number,
): number {
  const leftW = sanitizeDim(left.width);
  const leftH = sanitizeDim(left.height);
  const rightW = sanitizeDim(right.width);
  const rightH = sanitizeDim(right.height);
  const width = Math.max(leftW, rightW);
  const height = Math.max(leftH, rightH);
  if (width === 0 || height === 0) return 0;

  const minX = clamp01(bounds.minX, 0);
  const maxX = Math.max(minX, clamp01(bounds.maxX, 1));
  const minY = clamp01(bounds.minY, 0);
  const maxY = Math.max(minY, clamp01(bounds.maxY, 1));

  const startX = Math.max(0, Math.floor(minX * width));
  const endX = Math.min(width, Math.max(startX + 1, Math.ceil(maxX * width)));
  const startY = Math.max(0, Math.floor(minY * height));
  const endY = Math.min(height, Math.max(startY + 1, Math.ceil(maxY * height)));

  const thresholdDist = clamp01(thresholdPercent / 100) * MAX_RGBA_DISTANCE;
  const thresholdSq = thresholdDist * thresholdDist;
  const lData = left.data;
  const rData = right.data;
  const lLen = lData.length;
  const rLen = rData.length;

  let total = 0;
  let changed = 0;

  for (let y = startY; y < endY; y += 1) {
    const hasLeftRow = y < leftH;
    const hasRightRow = y < rightH;
    const leftRowBase = y * leftW * 4;
    const rightRowBase = y * rightW * 4;

    for (let x = startX; x < endX; x += 1) {
      total += 1;
      if (
        isPixelPairChanged(
          lData,
          lLen,
          leftW,
          hasLeftRow,
          leftRowBase,
          rData,
          rLen,
          rightW,
          hasRightRow,
          rightRowBase,
          x,
          thresholdSq,
        )
      ) {
        changed += 1;
      }
    }
  }

  return total > 0 ? (changed / total) * 100 : 0;
}

/**
 * Detects clustered pixel-difference regions between two RGBA buffers so users can
 * click any changed patch in Sample range to zoom directly to that region.
 */
export function extractDiffSampleRegions(
  left: PixelBuffer,
  right: PixelBuffer,
  thresholdPercent = 6,
  maxRegions = 12,
): DiffSampleRegion[] {
  const leftW = sanitizeDim(left.width);
  const leftH = sanitizeDim(left.height);
  const rightW = sanitizeDim(right.width);
  const rightH = sanitizeDim(right.height);
  const width = Math.max(leftW, rightW);
  const height = Math.max(leftH, rightH);
  const limit = Number.isFinite(maxRegions) ? Math.max(0, Math.floor(maxRegions)) : 12;
  if (width === 0 || height === 0 || limit === 0) return [];

  const gridCols = Math.min(width, Math.min(48, Math.max(12, Math.round(width / 24))));
  const gridRows = Math.min(height, Math.min(48, Math.max(12, Math.round(height / 24))));
  const cellW = width / gridCols;
  const cellH = height / gridRows;
  const thresholdDist = clamp01(thresholdPercent / 100) * MAX_RGBA_DISTANCE;
  const thresholdSq = thresholdDist * thresholdDist;

  const lData = left.data;
  const rData = right.data;
  const lLen = lData.length;
  const rLen = rData.length;

  const activeCells = new Uint8Array(gridCols * gridRows);
  const cellChangeRatio = new Float32Array(gridCols * gridRows);

  for (let gy = 0; gy < gridRows; gy += 1) {
    const startY = Math.floor(gy * cellH);
    const endY = Math.min(height, Math.ceil((gy + 1) * cellH));
    for (let gx = 0; gx < gridCols; gx += 1) {
      const startX = Math.floor(gx * cellW);
      const endX = Math.min(width, Math.ceil((gx + 1) * cellW));

      // Stride sample inside each grid cell for fast O(1)-ish clustering on 4K images
      const stepX = Math.max(1, Math.floor((endX - startX) / 8));
      const stepY = Math.max(1, Math.floor((endY - startY) / 8));
      let samples = 0;
      let changed = 0;

      for (let y = startY; y < endY; y += stepY) {
        const hasLeftRow = y < leftH;
        const hasRightRow = y < rightH;
        const leftRowBase = y * leftW * 4;
        const rightRowBase = y * rightW * 4;

        for (let x = startX; x < endX; x += stepX) {
          samples += 1;
          if (
            isPixelPairChanged(
              lData,
              lLen,
              leftW,
              hasLeftRow,
              leftRowBase,
              rData,
              rLen,
              rightW,
              hasRightRow,
              rightRowBase,
              x,
              thresholdSq,
            )
          ) {
            changed += 1;
          }
        }
      }

      const ratio = samples > 0 ? changed / samples : 0;
      const cellIdx = gy * gridCols + gx;
      cellChangeRatio[cellIdx] = ratio;
      if (ratio >= 0.04) {
        activeCells[cellIdx] = 1;
      }
    }
  }

  // BFS 8-connected clustering of active cells
  const visited = new Uint8Array(gridCols * gridRows);
  const rawClusters: Array<{
    minGx: number;
    minGy: number;
    maxGx: number;
    maxGy: number;
    score: number;
    cellCount: number;
  }> = [];

  for (let gy = 0; gy < gridRows; gy += 1) {
    for (let gx = 0; gx < gridCols; gx += 1) {
      const idx = gy * gridCols + gx;
      if (!activeCells[idx] || visited[idx]) continue;

      const queue: number[] = [gx, gy];
      visited[idx] = 1;
      let minGx = gx;
      let minGy = gy;
      let maxGx = gx;
      let maxGy = gy;
      let score = 0;
      let cellCount = 0;

      while (queue.length > 0) {
        const cy = queue.pop()!;
        const cx = queue.pop()!;
        const cIdx = cy * gridCols + cx;
        score += cellChangeRatio[cIdx];
        cellCount += 1;

        minGx = Math.min(minGx, cx);
        minGy = Math.min(minGy, cy);
        maxGx = Math.max(maxGx, cx);
        maxGy = Math.max(maxGy, cy);

        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= gridCols || ny >= gridRows) continue;
            const nIdx = ny * gridCols + nx;
            if (activeCells[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              queue.push(nx, ny);
            }
          }
        }
      }

      rawClusters.push({ minGx, minGy, maxGx, maxGy, score, cellCount });
    }
  }

  // Sort by significance and ignore full-frame blanket cluster if smaller ones exist
  rawClusters.sort((a, b) => b.score - a.score);

  const paddingNorm = 0.015;
  const regions: DiffSampleRegion[] = [];

  for (const cluster of rawClusters) {
    if (regions.length >= limit) break;
    const rawMinX = Math.max(0, (cluster.minGx * cellW) / width - paddingNorm);
    const rawMinY = Math.max(0, (cluster.minGy * cellH) / height - paddingNorm);
    const rawMaxX = Math.min(1, ((cluster.maxGx + 1) * cellW) / width + paddingNorm);
    const rawMaxY = Math.min(1, ((cluster.maxGy + 1) * cellH) / height + paddingNorm);

    const boxW = Math.min(1, Math.max(0.02, rawMaxX - rawMinX));
    const boxH = Math.min(1, Math.max(0.02, rawMaxY - rawMinY));
    const minX = Math.min(rawMinX, 1 - boxW);
    const minY = Math.min(rawMinY, 1 - boxH);
    const maxX = minX + boxW;
    const maxY = minY + boxH;

    regions.push({
      id: `diff-region-${regions.length + 1}`,
      index: regions.length + 1,
      boundingBox: {
        minX,
        minY,
        maxX,
        maxY,
        width: boxW,
        height: boxH,
        centerX: minX + boxW / 2,
        centerY: minY + boxH / 2,
      },
      widthPx: Math.max(1, Math.round(boxW * width)),
      heightPx: Math.max(1, Math.round(boxH * height)),
      diffPercent: Math.min(100, (cluster.score / cluster.cellCount) * 100),
    });
  }

  return regions;
}

/**
 * Materializes a ComputedDiffBuffer onto an offscreen HTMLCanvasElement for fast GPU compositing.
 */
export function diffBufferToCanvas(
  diff: ComputedDiffBuffer,
  targetCanvas?: HTMLCanvasElement,
): HTMLCanvasElement {
  const canvas = targetCanvas ?? document.createElement('canvas');
  const w = sanitizeDim(diff.width);
  const h = sanitizeDim(diff.height);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  if (w <= 0 || h <= 0) {
    return canvas;
  }

  const ctx = canvas.getContext('2d');
  if (ctx) {
    const expectedLen = w * h * 4;
    let imgDataBytes: Uint8ClampedArray<ArrayBuffer>;
    if (diff.data.length === expectedLen && diff.data.buffer instanceof ArrayBuffer) {
      imgDataBytes = diff.data as Uint8ClampedArray<ArrayBuffer>;
    } else {
      imgDataBytes = new Uint8ClampedArray(expectedLen);
      imgDataBytes.set(diff.data.subarray(0, expectedLen));
    }
    const imgData = new ImageData(imgDataBytes, w, h);
    ctx.putImageData(imgData, 0, 0);
  }
  return canvas;
}
