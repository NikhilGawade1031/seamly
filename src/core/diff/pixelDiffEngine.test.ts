import { describe, expect, it } from 'vitest';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  computeRegionDiffPercent,
  extractDiffSampleRegions,
  rgbaToHex,
  samplePixelPair,
  sizePresetToRadiusPx,
  type PixelBuffer,
} from './pixelDiffEngine';

function makeSolidBuffer(width: number, height: number, rgba: [number, number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data };
}

describe('pixelDiffEngine', () => {
  it('returns zero changed pixels for identical buffers', () => {
    const a = makeSolidBuffer(4, 4, [100, 120, 140, 255]);
    const b = makeSolidBuffer(4, 4, [100, 120, 140, 255]);

    const diff = computePixelDiff(a, b, {
      thresholdPercent: 2,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'heatmap',
      sampleRadiusPx: 1,
    });

    expect(diff.stats.totalPixels).toBe(16);
    expect(diff.stats.changedPixels).toBe(0);
    expect(diff.stats.changedPercent).toBe(0);
    expect(diff.stats.maxDeltaPercent).toBe(0);
  });

  it('detects single changed pixel and respects threshold', () => {
    const a = makeSolidBuffer(2, 2, [0, 0, 0, 255]);
    const b = makeSolidBuffer(2, 2, [0, 0, 0, 255]);
    // Change pixel (1, 1) to pure white
    const idx = (1 * 2 + 1) * 4;
    b.data[idx] = 255;
    b.data[idx + 1] = 255;
    b.data[idx + 2] = 255;

    const diff = computePixelDiff(a, b, {
      thresholdPercent: 5,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });

    expect(diff.stats.changedPixels).toBe(1);
    expect(diff.stats.changedPercent).toBeCloseTo(25, 5);
    expect(diff.data[idx + 3]).toBe(255);
    expect(diff.data[0 + 3]).toBe(0);
  });

  it('computes RGB channel deltas in rgb mode', () => {
    const a = makeSolidBuffer(1, 1, [10, 20, 30, 255]);
    const b = makeSolidBuffer(1, 1, [30, 50, 70, 255]);

    const diff = computePixelDiff(a, b, {
      thresholdPercent: 0,
      amplificationPercent: 200,
      opacityPercent: 100,
      mode: 'rgb',
      sampleRadiusPx: 1,
    });

    expect(diff.data[0]).toBe(40);
    expect(diff.data[1]).toBe(60);
    expect(diff.data[2]).toBe(80);
  });

  it('samples individual pixel pairs accurately', () => {
    const a = makeSolidBuffer(3, 3, [10, 20, 30, 255]);
    const b = makeSolidBuffer(3, 3, [20, 30, 50, 255]);

    const sample = samplePixelPair(a, b, 1, 1, 1);
    expect(sample).not.toBeNull();
    expect(sample?.deltaR).toBe(10);
    expect(sample?.deltaG).toBe(10);
    expect(sample?.deltaB).toBe(20);
    expect(sample?.deltaPercent).toBeGreaterThan(0);
    expect(samplePixelPair(a, b, 99, 99, 1)).toBeNull();
  });

  it('computes localized region diff percentage', () => {
    const a = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const b = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    // Change top-left quadrant (2x2)
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        const idx = (y * 4 + x) * 4;
        b.data[idx] = 255;
      }
    }

    const topLeftPct = computeRegionDiffPercent(
      a,
      b,
      { minX: 0, minY: 0, maxX: 0.4, maxY: 0.4, width: 0.4, height: 0.4, centerX: 0.2, centerY: 0.2 },
      5,
    );
    const bottomRightPct = computeRegionDiffPercent(
      a,
      b,
      { minX: 0.6, minY: 0.6, maxX: 1, maxY: 1, width: 0.4, height: 0.4, centerX: 0.8, centerY: 0.8 },
      5,
    );

    expect(topLeftPct).toBeCloseTo(100, 5);
    expect(bottomRightPct).toBe(0);
    expect(sizePresetToRadiusPx('L')).toBe(16);
  });

  it('extracts clustered diff sample regions for localized changes', () => {
    const a = makeSolidBuffer(120, 120, [0, 0, 0, 255]);
    const b = makeSolidBuffer(120, 120, [0, 0, 0, 255]);
    // Paint a localized 16x16 white patch at top-left
    for (let y = 8; y < 24; y += 1) {
      for (let x = 8; x < 24; x += 1) {
        const idx = (y * 120 + x) * 4;
        b.data[idx] = 255;
        b.data[idx + 1] = 255;
        b.data[idx + 2] = 255;
      }
    }

    const regions = extractDiffSampleRegions(a, b, 5, 10);
    expect(regions.length).toBeGreaterThanOrEqual(1);
    expect(regions[0].boundingBox.centerX).toBeLessThan(0.35);
    expect(regions[0].boundingBox.centerY).toBeLessThan(0.35);
    expect(regions[0].widthPx).toBeGreaterThan(0);
    expect(regions[0].heightPx).toBeGreaterThan(0);
  });

  it('formats RGBA values as uppercase hex strings', () => {
    expect(rgbaToHex({ r: 0, g: 15, b: 255, a: 255 })).toBe('#000FFF');
    expect(rgbaToHex({ r: 56, g: 189, b: 248, a: 128 })).toBe('#38BDF8');
    expect(rgbaToHex(null)).toBe('—');
  });

  it('supports channel-isolated diff and neutral-gray directional invert diff', () => {
    const a = makeSolidBuffer(2, 1, [100, 100, 100, 255]);
    const b = makeSolidBuffer(2, 1, [100, 100, 100, 255]);
    // Pixel 1: Red increases by 40, Green unchanged
    b.data[4] = 140;

    const greenOnly = computePixelDiff(a, b, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      channel: 'g',
      sampleRadiusPx: 1,
    });
    expect(greenOnly.stats.changedPixels).toBe(0);

    const redOnly = computePixelDiff(a, b, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      channel: 'r',
      sampleRadiusPx: 1,
    });
    expect(redOnly.stats.changedPixels).toBe(1);

    const invert = computeDirectionalInvertDiff(a, b, 1, 200, 'all');
    // Unchanged pixel (index 0) is flat 128 gray
    expect(invert.data[0]).toBe(128);
    expect(invert.data[1]).toBe(128);
    // Changed pixel (index 1): 128 + (140 - 100) * (200/100 * 0.5) = 168 on R
    expect(invert.data[4]).toBe(168);
    expect(invert.data[5]).toBe(128);
  });
});
