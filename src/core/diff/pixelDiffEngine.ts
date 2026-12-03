import type {
  BoundingBoxNormalized,
  DiffChannelFilter,
  DiffComputationOptions,
  DiffSampleRegion,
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
 * Formats an RGBA pixel as an uppercase #RRGGBB hex string.
 */
export function rgbaToHex(rgba: PixelRGBA | null): string {
  if (!rgba) return '—';
  const toHex = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(rgba.r)}${toHex(rgba.g)}${toHex(rgba.b)}`.toUpperCase();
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

function computeChannelNormalizedDelta(
  lr: number,
  lg: number,
  lb: number,
  la: number,
  rr: number,
  rg: number,
  rb: number,
  ra: number,
  channel: DiffChannelFilter,
): { dr: number; dg: number; db: number; norm: number } {
  const dr = Math.abs(lr - rr);
  const dg = Math.abs(lg - rg);
  const db = Math.abs(lb - rb);
  const da = Math.abs(la - ra);

  switch (channel) {
    case 'r':
      return { dr, dg: 0, db: 0, norm: dr / 255 };
    case 'g':
      return { dr: 0, dg, db: 0, norm: dg / 255 };
    case 'b':
      return { dr: 0, dg: 0, db, norm: db / 255 };
    case 'luma': {
      const lumaA = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      const lumaB = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
      const dLuma = Math.abs(lumaA - lumaB);
      return { dr: dLuma, dg: dLuma, db: dLuma, norm: dLuma / 255 };
    }
    case 'all':
    default: {
      const dist = Math.sqrt(dr * dr + dg * dg + db * db + da * da);
      return { dr, dg, db, norm: dist / MAX_RGBA_DISTANCE };
    }
  }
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
  const channel: DiffChannelFilter = options.channel ?? 'all';

  let changedPixels = 0;
  let sumDeltaPercent = 0;
  let maxDeltaPercent = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [lr, lg, lb, la] = readPixelAt(left, x, y);
      const [rr, rg, rb, ra] = readPixelAt(right, x, y);

      const { dr, dg, db, norm } = computeChannelNormalizedDelta(
        lr,
        lg,
        lb,
        la,
        rr,
        rg,
        rb,
        ra,
        channel,
      );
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
): ComputedDiffBuffer {
  const width = Math.max(left.width, right.width);
  const height = Math.max(left.height, right.height);
  const totalPixels = width * height;
  const out = new Uint8ClampedArray(totalPixels * 4);

  const thresholdNorm = Math.min(1, Math.max(0, thresholdPercent / 100));
  const amp = Math.max(1, amplificationPercent / 100) * 0.5;

  let changedPixels = 0;
  let sumDeltaPercent = 0;
  let maxDeltaPercent = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [lr, lg, lb, la] = readPixelAt(left, x, y);
      const [rr, rg, rb, ra] = readPixelAt(right, x, y);

      const { norm } = computeChannelNormalizedDelta(lr, lg, lb, la, rr, rg, rb, ra, channel);
      const pct = norm * 100;
      sumDeltaPercent += pct;
      if (pct > maxDeltaPercent) {
        maxDeltaPercent = pct;
      }

      const outIdx = (y * width + x) * 4;
      if (norm > thresholdNorm) {
        changedPixels += 1;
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
      } else {
        out[outIdx] = 128;
        out[outIdx + 1] = 128;
        out[outIdx + 2] = 128;
        out[outIdx + 3] = 255;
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
 * Detects clustered pixel-difference regions between two RGBA buffers so users can
 * click any changed patch in Sample range to zoom directly to that region.
 */
export function extractDiffSampleRegions(
  left: PixelBuffer,
  right: PixelBuffer,
  thresholdPercent = 6,
  maxRegions = 12,
): DiffSampleRegion[] {
  const width = Math.max(left.width, right.width);
  const height = Math.max(left.height, right.height);
  if (width === 0 || height === 0) return [];

  const gridCols = Math.min(48, Math.max(12, Math.round(width / 24)));
  const gridRows = Math.min(48, Math.max(12, Math.round(height / 24)));
  const cellW = width / gridCols;
  const cellH = height / gridRows;
  const thresholdNorm = Math.min(1, Math.max(0, thresholdPercent / 100));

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
        for (let x = startX; x < endX; x += stepX) {
          samples += 1;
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
    if (regions.length >= maxRegions) break;
    const minX = Math.max(0, (cluster.minGx * cellW) / width - paddingNorm);
    const minY = Math.max(0, (cluster.minGy * cellH) / height - paddingNorm);
    const maxX = Math.min(1, ((cluster.maxGx + 1) * cellW) / width + paddingNorm);
    const maxY = Math.min(1, ((cluster.maxGy + 1) * cellH) / height + paddingNorm);

    const boxW = Math.max(0.02, maxX - minX);
    const boxH = Math.max(0.02, maxY - minY);

    regions.push({
      id: `diff-region-${regions.length + 1}`,
      index: regions.length + 1,
      boundingBox: {
        minX,
        minY,
        maxX: Math.min(1, minX + boxW),
        maxY: Math.min(1, minY + boxH),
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
