import type { SubjectMaskBuffer } from '../types';
import type { PixelBuffer } from './pixelDiffEngine';

export interface ChannelHistogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  maxCount: number;
  pixelCount: number;
}

export interface WaveformScopeData {
  columns: number;
  rows: number;
  leftLuma: Uint16Array;
  rightLuma: Uint16Array;
  maxBin: number;
}

export interface HistogramComparison {
  left: ChannelHistogram | null;
  right: ChannelHistogram | null;
  waveform: WaveformScopeData | null;
}

function sanitizeDim(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function isPixelInMask(mask: SubjectMaskBuffer | null | undefined, x: number, y: number): boolean {
  if (!mask) return true;
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return false;
  const idx = y * mask.width + x;
  return idx < mask.data.length && mask.data[idx] > 0;
}

/**
 * Computes 256-bin R, G, B, and Rec.709 Luma histograms for an RGBA PixelBuffer,
 * optionally restricted to active pixels in a SubjectMaskBuffer.
 */
export function computeChannelHistogram(
  buffer: PixelBuffer | null,
  subjectMask?: SubjectMaskBuffer | null,
): ChannelHistogram | null {
  if (!buffer) return null;
  const width = sanitizeDim(buffer.width);
  const height = sanitizeDim(buffer.height);
  if (width === 0 || height === 0) return null;

  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);

  const data = buffer.data;
  const len = data.length;
  const total = width * height;
  // Adaptive stride on ultra-large images (>2MP) to keep scope computation sub-5ms
  const stride = total > 2_000_000 ? Math.ceil(total / 1_000_000) : 1;

  let pixelCount = 0;
  let maxCount = 0;

  for (let p = 0; p < total; p += stride) {
    const idx = p * 4;
    if (idx + 3 >= len) break;

    if (subjectMask) {
      const x = p % width;
      const y = (p / width) | 0;
      if (!isPixelInMask(subjectMask, x, y)) continue;
    }

    const rv = data[idx];
    const gv = data[idx + 1];
    const bv = data[idx + 2];
    const lv = Math.min(255, Math.max(0, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv)));

    const rc = (r[rv] += 1);
    const gc = (g[gv] += 1);
    const bc = (b[bv] += 1);
    const lc = (luma[lv] += 1);
    if (rc > maxCount) maxCount = rc;
    if (gc > maxCount) maxCount = gc;
    if (bc > maxCount) maxCount = bc;
    if (lc > maxCount) maxCount = lc;
    pixelCount += 1;
  }

  return { r, g, b, luma, maxCount, pixelCount };
}

/**
 * Computes a spatial left-to-right luminance waveform scope comparing Before and After buffers.
 * Row 0 corresponds to black (luma 0) and row (rows - 1) corresponds to peak white (luma 255).
 */
export function computeWaveformScope(
  left: PixelBuffer | null,
  right: PixelBuffer | null,
  columns = 64,
  rows = 32,
  subjectMask?: SubjectMaskBuffer | null,
): WaveformScopeData | null {
  const ref = left ?? right;
  if (!ref) return null;

  const cols = Math.max(4, Math.min(256, Math.floor(columns)));
  const rowCount = Math.max(4, Math.min(128, Math.floor(rows)));
  const leftW = left ? sanitizeDim(left.width) : 0;
  const leftH = left ? sanitizeDim(left.height) : 0;
  const rightW = right ? sanitizeDim(right.width) : 0;
  const rightH = right ? sanitizeDim(right.height) : 0;
  const width = Math.max(leftW, rightW);
  const height = Math.max(leftH, rightH);
  if (width === 0 || height === 0) return null;

  const leftLuma = new Uint16Array(cols * rowCount);
  const rightLuma = new Uint16Array(cols * rowCount);
  let maxBin = 0;

  const stepX = Math.max(1, Math.floor(width / (cols * 4)));
  const stepY = Math.max(1, Math.floor(height / (rowCount * 4)));

  const accumulateBuffer = (
    buf: PixelBuffer | null,
    bw: number,
    bh: number,
    out: Uint16Array,
  ) => {
    if (!buf || bw === 0 || bh === 0) return;
    const data = buf.data;
    const len = data.length;
    for (let y = 0; y < bh; y += stepY) {
      const rowBase = y * bw * 4;
      for (let x = 0; x < bw; x += stepX) {
        if (subjectMask && !isPixelInMask(subjectMask, x, y)) continue;
        const idx = rowBase + x * 4;
        if (idx + 3 >= len) continue;
        const l = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
        const col = Math.min(cols - 1, Math.floor((x / width) * cols));
        const row = Math.min(rowCount - 1, Math.max(0, Math.round((l / 255) * (rowCount - 1))));
        const binIdx = row * cols + col;
        const nextVal = out[binIdx] < 65535 ? (out[binIdx] += 1) : 65535;
        if (nextVal > maxBin) maxBin = nextVal;
      }
    }
  };

  accumulateBuffer(left, leftW, leftH, leftLuma);
  accumulateBuffer(right, rightW, rightH, rightLuma);

  return {
    columns: cols,
    rows: rowCount,
    leftLuma,
    rightLuma,
    maxBin,
  };
}
