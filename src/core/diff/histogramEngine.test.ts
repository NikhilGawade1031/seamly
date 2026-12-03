import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from './pixelDiffEngine';
import type { SubjectMaskBuffer } from '../types';
import { computeChannelHistogram, computeWaveformScope } from './histogramEngine';

function makeSolidBuffer(
  width: number,
  height: number,
  rgba: [number, number, number, number],
): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    data[idx] = rgba[0];
    data[idx + 1] = rgba[1];
    data[idx + 2] = rgba[2];
    data[idx + 3] = rgba[3];
  }
  return { width, height, data };
}

describe('histogramEngine', () => {
  it('computes exact RGB and Rec.709 Luma bin counts for solid and split-tone buffers', () => {
    const buf = makeSolidBuffer(4, 4, [20, 100, 200, 255]);
    const hist = computeChannelHistogram(buf);
    expect(hist).not.toBeNull();
    if (!hist) return;

    expect(hist.pixelCount).toBe(16);
    expect(hist.r[20]).toBe(16);
    expect(hist.g[100]).toBe(16);
    expect(hist.b[200]).toBe(16);
    const expectedLuma = Math.round(0.2126 * 20 + 0.7152 * 100 + 0.0722 * 200);
    expect(hist.luma[expectedLuma]).toBe(16);
    expect(hist.maxCount).toBe(16);
  });

  it('restricts histogram counts to active subjectMask pixels when provided', () => {
    const buf = makeSolidBuffer(4, 4, [10, 10, 10, 255]);
    // Set top-left 2x2 to bright red
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        const idx = (y * 4 + x) * 4;
        buf.data[idx] = 240;
        buf.data[idx + 1] = 20;
        buf.data[idx + 2] = 20;
      }
    }

    const maskData = new Uint8Array(16);
    maskData[0] = 1;
    maskData[1] = 1;
    maskData[4] = 1;
    maskData[5] = 1;
    const mask: SubjectMaskBuffer = { width: 4, height: 4, data: maskData };

    const maskedHist = computeChannelHistogram(buf, mask);
    expect(maskedHist).not.toBeNull();
    expect(maskedHist?.pixelCount).toBe(4);
    expect(maskedHist?.r[240]).toBe(4);
    expect(maskedHist?.r[10]).toBe(0);
  });

  it('returns null for null or zero-dimension buffers', () => {
    expect(computeChannelHistogram(null)).toBeNull();
    expect(
      computeChannelHistogram({ width: 0, height: 0, data: new Uint8ClampedArray(0) }),
    ).toBeNull();
  });

  it('computes spatial waveform scope columns accurately from left to right', () => {
    const left = makeSolidBuffer(16, 4, [0, 0, 0, 255]);
    const right = makeSolidBuffer(16, 4, [0, 0, 0, 255]);
    // Left half of `left` is bright white; right half of `right` is bright white
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const li = (y * 16 + x) * 4;
        left.data[li] = 255;
        left.data[li + 1] = 255;
        left.data[li + 2] = 255;
      }
      for (let x = 8; x < 16; x += 1) {
        const ri = (y * 16 + x) * 4;
        right.data[ri] = 255;
        right.data[ri + 1] = 255;
        right.data[ri + 2] = 255;
      }
    }

    const scope = computeWaveformScope(left, right, 8, 16);
    expect(scope).not.toBeNull();
    if (!scope) return;

    expect(scope.columns).toBe(8);
    expect(scope.rows).toBe(16);
    // Column 0 (left side): left image is top row (15), right image is bottom row (0)
    expect(scope.leftLuma[15 * 8 + 0]).toBeGreaterThan(0);
    expect(scope.rightLuma[0 * 8 + 0]).toBeGreaterThan(0);
    // Column 7 (right side): left image is bottom row (0), right image is top row (15)
    expect(scope.leftLuma[0 * 8 + 7]).toBeGreaterThan(0);
    expect(scope.rightLuma[15 * 8 + 7]).toBeGreaterThan(0);
  });

  it('handles empty/partial/mismatched masks, all-zeros/all-255 values, and non-finite waveform dims', () => {
    const black = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const white = makeSolidBuffer(4, 4, [255, 255, 255, 255]);

    const blackHist = computeChannelHistogram(black);
    expect(blackHist?.r[0]).toBe(16);
    expect(blackHist?.luma[0]).toBe(16);

    const whiteHist = computeChannelHistogram(white);
    expect(whiteHist?.r[255]).toBe(16);
    expect(whiteHist?.luma[255]).toBe(16);

    // All-zero empty mask -> pixelCount 0, maxCount 0
    const emptyMask: SubjectMaskBuffer = { width: 4, height: 4, data: new Uint8Array(16) };
    const maskedEmpty = computeChannelHistogram(white, emptyMask);
    expect(maskedEmpty?.pixelCount).toBe(0);
    expect(maskedEmpty?.maxCount).toBe(0);

    // Dimension-mismatched mask (smaller 2x2 mask on 4x4 image, with fractional/NaN-safe handling)
    const smallMask: SubjectMaskBuffer = { width: 2, height: 2, data: new Uint8Array([1, 0, 1, 1]) };
    const partialHist = computeChannelHistogram(white, smallMask);
    expect(partialHist?.pixelCount).toBe(3);

    // Non-finite columns/rows in computeWaveformScope should fall back safely instead of producing NaN
    const safeScope = computeWaveformScope(black, white, Number.NaN, Number.POSITIVE_INFINITY);
    expect(safeScope).not.toBeNull();
    expect(safeScope?.columns).toBe(64);
    expect(safeScope?.rows).toBe(128);
    expect(safeScope?.leftLuma.length).toBe(64 * 128);

    // Mutually zero-area buffers (0x8 and 8x0) return null
    expect(
      computeWaveformScope(
        { width: 0, height: 8, data: new Uint8ClampedArray(0) },
        { width: 8, height: 0, data: new Uint8ClampedArray(0) },
      ),
    ).toBeNull();
  });
});
