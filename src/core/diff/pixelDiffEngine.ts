import type {
  BoundingBoxNormalized,
  DiffComputationOptions,
  DiffSummaryStats,
  PixelRGBA,
  PixelSample,
  SampleSizePreset,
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
 * Maps a normalized intensity [0..1] into a thermal heatmap RGBA color.
 */
function intensityToHeatmap(intensity: number, alphaByte: number): [number, number, number, number] {
  const t = Math.min(1, Math.max(0, intensity));
  if (t < 0.33) {
    const k = t / 0.33;
    return [Math.round(56 * k), Math.round(189 * k), 248, alphaByte];
  }
  if (t < 0.66) {
    const k = (t - 0.33) / 0.33;
    return [Math.round(56 + 195 * k), Math.round(189 + 2 * k), Math.round(248 - 212 * k), alphaByte];
  }
  const k = (t - 0.66) / 0.34;
  return [248, Math.round(191 - 120 * k), Math.round(36 + 77 * k), alphaByte];
}

function readPixelAt(buffer: PixelBuffer, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) {
    return [0, 0, 0, 0];
  }
  const idx = (y * buffer.width + x) * 4;
  return [
    buffer.data[idx],
    buffer.data[idx + 1],
    buffer.data[idx + 2],
    buffer.data[idx + 3],
  ];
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
  const width = Math.max(left.width, right.width);
  const height = Math.max(left.height, right.height);
  const totalPixels = width * height;
  const out = new Uint8ClampedArray(totalPixels * 4);

  const thresholdNorm = Math.min(1, Math.max(0, options.thresholdPercent / 100));
  const amp = Math.max(1, options.amplificationPercent / 100);
  const alphaByte = Math.round(Math.min(1, Math.max(0, options.opacityPercent / 100)) * 255);

  let changedPixels = 0;
  let sumDeltaPercent = 0;
  let maxDeltaPercent = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [lr, lg, lb, la] = readPixelAt(left, x, y);
      const [rr, rg, rb, ra] = readPixelAt(right, x, y);

      const dr = Math.abs(lr - rr);
      const dg = Math.abs(lg - rg);
      const db = Math.abs(lb - rb);
      const da = Math.abs(la - ra);

      const dist = Math.sqrt(dr * dr + dg * dg + db * db + da * da);
      const norm = dist / MAX_RGBA_DISTANCE;
      const pct = norm * 100;

      sumDeltaPercent += pct;
      if (pct > maxDeltaPercent) {
        maxDeltaPercent = pct;
      }

      const outIdx = (y * width + x) * 4;
      if (norm > thresholdNorm) {
        changedPixels += 1;
        const boosted = Math.min(1, norm * amp);

        if (options.mode === 'mask') {
          out[outIdx] = 248;
          out[outIdx + 1] = 113;
          out[outIdx + 2] = 113;
          out[outIdx + 3] = alphaByte;
        } else if (options.mode === 'rgb') {
          out[outIdx] = Math.min(255, Math.round(dr * amp));
          out[outIdx + 1] = Math.min(255, Math.round(dg * amp));
          out[outIdx + 2] = Math.min(255, Math.round(db * amp));
          out[outIdx + 3] = alphaByte;
        } else {
          const [hr, hg, hb, ha] = intensityToHeatmap(boosted, alphaByte);
          out[outIdx] = hr;
          out[outIdx + 1] = hg;
          out[outIdx + 2] = hb;
          out[outIdx + 3] = ha;
        }
      } else {
        out[outIdx] = 0;
        out[outIdx + 1] = 0;
        out[outIdx + 2] = 0;
        out[outIdx + 3] = 0;
      }
    }
  }

  return {
    width,
    height,
    data: out,
    stats: {
      totalPixels,
      changedPixels,
      changedPercent: totalPixels > 0 ? (changedPixels / totalPixels) * 100 : 0,
      meanDeltaPercent: totalPixels > 0 ? sumDeltaPercent / totalPixels : 0,
      maxDeltaPercent,
    },
  };
}

function sampleBufferAverage(
  buffer: PixelBuffer | null,
  centerX: number,
  centerY: number,
  radiusPx: number,
): PixelRGBA | null {
  if (!buffer) return null;
  if (centerX < 0 || centerY < 0 || centerX >= buffer.width || centerY >= buffer.height) {
    return null;
  }

  const r = Math.max(0, Math.floor(radiusPx));
  if (r <= 1) {
    const [pr, pg, pb, pa] = readPixelAt(buffer, centerX, centerY);
    return { r: pr, g: pg, b: pb, a: pa };
  }

  const half = Math.floor(r / 2);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumA = 0;
  let count = 0;

  for (let dy = -half; dy <= half; dy += 1) {
    const py = centerY + dy;
    if (py < 0 || py >= buffer.height) continue;
    for (let dx = -half; dx <= half; dx += 1) {
      const px = centerX + dx;
      if (px < 0 || px >= buffer.width) continue;
      const [pr, pg, pb, pa] = readPixelAt(buffer, px, py);
      sumR += pr;
      sumG += pg;
      sumB += pb;
      sumA += pa;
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
  const leftRgba = sampleBufferAverage(left, x, y, radiusPx);
  const rightRgba = sampleBufferAverage(right, x, y, radiusPx);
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
    x,
    y,
    left: leftRgba,
    right: rightRgba,
    deltaR,
    deltaG,
    deltaB,
    deltaPercent: (euclideanDistance / MAX_RGBA_DISTANCE) * 100,
    euclideanDistance,
  };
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
  const width = Math.max(left.width, right.width);
  const height = Math.max(left.height, right.height);
  if (width === 0 || height === 0) return 0;

  const startX = Math.max(0, Math.floor(bounds.minX * width));
  const endX = Math.min(width, Math.max(startX + 1, Math.ceil(bounds.maxX * width)));
  const startY = Math.max(0, Math.floor(bounds.minY * height));
  const endY = Math.min(height, Math.max(startY + 1, Math.ceil(bounds.maxY * height)));

  const thresholdNorm = Math.min(1, Math.max(0, thresholdPercent / 100));
  let total = 0;
  let changed = 0;

  for (let y = startY; y < endY; y += 1) {
    for (let x = startX; x < endX; x += 1) {
      total += 1;
      const [lr, lg, lb, la] = readPixelAt(left, x, y);
      const [rr, rg, rb, ra] = readPixelAt(right, x, y);
      const dist = Math.sqrt(
        (lr - rr) ** 2 + (lg - rg) ** 2 + (lb - rb) ** 2 + (la - ra) ** 2,
      );
      if (dist / MAX_RGBA_DISTANCE > thresholdNorm) {
        changed += 1;
      }
    }
  }

  return total > 0 ? (changed / total) * 100 : 0;
}

/**
 * Materializes a ComputedDiffBuffer onto an offscreen HTMLCanvasElement for fast GPU compositing.
 */
export function diffBufferToCanvas(diff: ComputedDiffBuffer): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = diff.width;
  canvas.height = diff.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const imgData = new ImageData(new Uint8ClampedArray(diff.data), diff.width, diff.height);
    ctx.putImageData(imgData, 0, 0);
  }
  return canvas;
}
