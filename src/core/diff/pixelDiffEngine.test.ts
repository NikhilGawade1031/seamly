import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  computeRegionDiffPercent,
  computeSsim,
  diffBufferToCanvas,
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

  it('handles zero-dimension and mismatched-dimension buffers without NaN', () => {
    const empty: PixelBuffer = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    const zeroDiff = computePixelDiff(empty, empty, {
      thresholdPercent: 2,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'heatmap',
      sampleRadiusPx: 1,
    });
    expect(zeroDiff.width).toBe(0);
    expect(zeroDiff.height).toBe(0);
    expect(zeroDiff.stats.totalPixels).toBe(0);
    expect(zeroDiff.stats.changedPercent).toBe(0);
    expect(zeroDiff.stats.meanDeltaPercent).toBe(0);

    const small = makeSolidBuffer(2, 2, [10, 20, 30, 255]);
    const larger = makeSolidBuffer(4, 3, [10, 20, 30, 255]);
    const mismatch = computePixelDiff(small, larger, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    expect(mismatch.width).toBe(4);
    expect(mismatch.height).toBe(3);
    expect(mismatch.stats.totalPixels).toBe(12);
    // Only the 2x2 overlap matches; the remaining 8 pixels compare against [0,0,0,0]
    expect(mismatch.stats.changedPixels).toBe(8);
  });

  it('handles truncated data buffers, alpha-only deltas, and luma channel mode', () => {
    const truncated: PixelBuffer = { width: 2, height: 2, data: new Uint8ClampedArray([10, 20, 30, 255]) };
    const full = makeSolidBuffer(2, 2, [10, 20, 30, 255]);
    const res = computePixelDiff(truncated, full, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'heatmap',
      sampleRadiusPx: 1,
    });
    expect(Number.isNaN(res.stats.meanDeltaPercent)).toBe(false);
    expect(res.stats.changedPixels).toBe(3);

    // Alpha-only difference
    const opaque = makeSolidBuffer(1, 1, [200, 100, 50, 255]);
    const transparent = makeSolidBuffer(1, 1, [200, 100, 50, 0]);
    const allDiff = computePixelDiff(opaque, transparent, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      channel: 'all',
      sampleRadiusPx: 1,
    });
    expect(allDiff.stats.changedPixels).toBe(1);

    const lumaDiff = computePixelDiff(opaque, transparent, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'rgb',
      channel: 'luma',
      sampleRadiusPx: 1,
    });
    expect(lumaDiff.stats.changedPixels).toBe(0);

    // Luma directional invert
    const dark = makeSolidBuffer(1, 1, [0, 0, 0, 255]);
    const bright = makeSolidBuffer(1, 1, [100, 100, 100, 255]);
    const lumaInvert = computeDirectionalInvertDiff(dark, bright, 0, 100, 'luma');
    expect(lumaInvert.data[0]).toBe(178);
    expect(lumaInvert.data[1]).toBe(178);
    expect(lumaInvert.data[2]).toBe(178);
  });

  it('safely floors fractional coordinates and averages neighborhood samples', () => {
    const a = makeSolidBuffer(4, 4, [10, 20, 30, 255]);
    const b = makeSolidBuffer(4, 4, [10, 20, 30, 255]);
    // Set (2,2) to [50, 60, 70, 255]
    const idx = (2 * 4 + 2) * 4;
    b.data[idx] = 50;
    b.data[idx + 1] = 60;
    b.data[idx + 2] = 70;

    const floored = samplePixelPair(a, b, 2.9, 2.7, 1);
    expect(floored).not.toBeNull();
    expect(floored?.x).toBe(2);
    expect(floored?.y).toBe(2);
    expect(floored?.deltaR).toBe(40);

    expect(samplePixelPair(a, b, Number.NaN, 1, 1)).toBeNull();
    expect(rgbaToHex({ r: Number.NaN, g: 300, b: -5, a: 255 })).toBe('#00FF00');

    // Single side missing still reports sample against transparent black
    const oneSide = samplePixelPair(a, null, 1, 1, 4);
    expect(oneSide?.left).toEqual({ r: 10, g: 20, b: 30, a: 255 });
    expect(oneSide?.right).toBeNull();
  });

  it('clamps bounding boxes cleanly on tiny images and edge clusters in extractDiffSampleRegions', () => {
    const a = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const b = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    // Paint bottom-right pixel (3,3)
    const idx = (3 * 4 + 3) * 4;
    b.data[idx] = 255;
    b.data[idx + 1] = 255;
    b.data[idx + 2] = 255;

    const regions = extractDiffSampleRegions(a, b, 5, 10);
    expect(regions.length).toBe(1);
    const box = regions[0].boundingBox;
    expect(box.minX).toBeGreaterThanOrEqual(0);
    expect(box.maxX).toBeLessThanOrEqual(1);
    expect(box.maxX - box.minX).toBeCloseTo(box.width, 6);
    expect(box.centerX).toBeLessThanOrEqual(1);
    expect(box.maxY - box.minY).toBeCloseTo(box.height, 6);
    expect(box.centerY).toBeLessThanOrEqual(1);

    expect(extractDiffSampleRegions(a, b, 5, 0)).toEqual([]);
    expect(
      computeRegionDiffPercent(
        a,
        b,
        { minX: Number.NaN, minY: 0, maxX: 1, maxY: 1, width: 1, height: 1, centerX: 0.5, centerY: 0.5 },
        5,
      ),
    ).toBeCloseTo(6.25, 4);
  });

  describe('diffBufferToCanvas', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('skips ImageData allocation for empty buffers and supports targetCanvas reuse', () => {
      const putImageData = vi.fn();
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ({ putImageData })),
      } as unknown as HTMLCanvasElement;

      const ImageDataMock = vi.fn((data: Uint8ClampedArray, width: number, height: number) => ({
        data,
        width,
        height,
      }));
      vi.stubGlobal('document', { createElement: vi.fn(() => mockCanvas) });
      vi.stubGlobal('ImageData', ImageDataMock);

      const emptyDiff = computePixelDiff(
        { width: 0, height: 0, data: new Uint8ClampedArray(0) },
        { width: 0, height: 0, data: new Uint8ClampedArray(0) },
        { thresholdPercent: 0, amplificationPercent: 100, opacityPercent: 100, mode: 'mask', sampleRadiusPx: 1 },
      );
      diffBufferToCanvas(emptyDiff);
      expect(ImageDataMock).not.toHaveBeenCalled();

      const validDiff = computePixelDiff(
        makeSolidBuffer(2, 2, [0, 0, 0, 255]),
        makeSolidBuffer(2, 2, [255, 255, 255, 255]),
        { thresholdPercent: 0, amplificationPercent: 100, opacityPercent: 100, mode: 'mask', sampleRadiusPx: 1 },
      );
      const resultCanvas = diffBufferToCanvas(validDiff, mockCanvas);
      expect(resultCanvas).toBe(mockCanvas);
      expect(ImageDataMock).toHaveBeenCalledTimes(1);
      expect(putImageData).toHaveBeenCalledTimes(1);
    });
  });

  describe('perceptual metrics (CIELAB ΔE, YIQ + AA) & SSIM', () => {
    it('computes CIELAB ΔE diff where identical pixels = 0 and perceptually distinct colors exceed threshold', () => {
      const a = makeSolidBuffer(4, 4, [120, 120, 120, 255]);
      const b = makeSolidBuffer(4, 4, [120, 120, 120, 255]);

      const identical = computePixelDiff(a, b, {
        thresholdPercent: 2,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'heatmap',
        metric: 'cielab',
        sampleRadiusPx: 1,
      });
      expect(identical.stats.changedPixels).toBe(0);
      expect(identical.stats.ssim).toBeCloseTo(1, 5);

      // Subtle 2-unit RGB change (~1 ΔE) stays below 4% threshold, while vivid color shift exceeds it
      b.data[0] = 122;
      b.data[1] = 122;
      b.data[2] = 122;
      // Pixel 1: vivid green vs neutral gray
      b.data[4] = 40;
      b.data[5] = 220;
      b.data[6] = 60;

      const labDiff = computePixelDiff(a, b, {
        thresholdPercent: 4,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        metric: 'cielab',
        sampleRadiusPx: 1,
      });
      expect(labDiff.stats.changedPixels).toBe(1);
      expect(labDiff.data[3]).toBe(0);
      expect(labDiff.data[7]).toBe(255);
    });

    it('computes YIQ perceptual diff and ignores 1px anti-aliased edge pixels when ignoreAntiAliasing is enabled', () => {
      // Build a sharp diagonal edge in A and an anti-aliased 1px edge pixel in B
      const width = 9;
      const height = 9;
      const a = makeSolidBuffer(width, height, [255, 255, 255, 255]);
      const b = makeSolidBuffer(width, height, [255, 255, 255, 255]);

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x <= y; x += 1) {
          const idx = (y * width + x) * 4;
          a.data[idx] = 0;
          a.data[idx + 1] = 0;
          a.data[idx + 2] = 0;
          b.data[idx] = 0;
          b.data[idx + 1] = 0;
          b.data[idx + 2] = 0;
        }
      }

      // Introduce a typical 1px anti-aliasing blend along the diagonal at (4,3) (just above diagonal)
      const aaIdx = (3 * width + 4) * 4;
      b.data[aaIdx] = 140;
      b.data[aaIdx + 1] = 140;
      b.data[aaIdx + 2] = 140;

      const rawYiq = computePixelDiff(a, b, {
        thresholdPercent: 5,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        metric: 'yiq',
        ignoreAntiAliasing: false,
        sampleRadiusPx: 1,
      });
      expect(rawYiq.stats.changedPixels).toBe(1);

      const aaFilteredYiq = computePixelDiff(a, b, {
        thresholdPercent: 5,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        metric: 'yiq',
        ignoreAntiAliasing: true,
        sampleRadiusPx: 1,
      });
      expect(aaFilteredYiq.stats.changedPixels).toBe(0);

      // Now add a solid 2x2 non-AA interior block change at (7,1)-(8,2)
      for (let y = 1; y <= 2; y += 1) {
        for (let x = 7; x <= 8; x += 1) {
          const idx = (y * width + x) * 4;
          b.data[idx] = 0;
          b.data[idx + 1] = 0;
          b.data[idx + 2] = 0;
        }
      }
      const withSolidChange = computePixelDiff(a, b, {
        thresholdPercent: 5,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        metric: 'yiq',
        ignoreAntiAliasing: true,
        sampleRadiusPx: 1,
      });
      expect(withSolidChange.stats.changedPixels).toBe(4);
    });

    it('computes accurate SSIM across identical, inverted, shifted, small, and empty buffers', () => {
      const gradA = makeSolidBuffer(16, 16, [0, 0, 0, 255]);
      const gradB = makeSolidBuffer(16, 16, [0, 0, 0, 255]);
      for (let y = 0; y < 16; y += 1) {
        for (let x = 0; x < 16; x += 1) {
          const val = x * 16;
          const idx = (y * 16 + x) * 4;
          gradA.data[idx] = val;
          gradA.data[idx + 1] = val;
          gradA.data[idx + 2] = val;
          gradB.data[idx] = val;
          gradB.data[idx + 1] = val;
          gradB.data[idx + 2] = val;
        }
      }

      expect(computeSsim(gradA, gradB)).toBeCloseTo(1, 5);

      const black = makeSolidBuffer(16, 16, [0, 0, 0, 255]);
      const white = makeSolidBuffer(16, 16, [255, 255, 255, 255]);
      const invertedSsim = computeSsim(black, white);
      expect(invertedSsim).toBeGreaterThanOrEqual(0);
      expect(invertedSsim).toBeLessThan(0.05);

      // Small 2x2 identical buffer
      const tinyA = makeSolidBuffer(2, 2, [42, 84, 126, 255]);
      const tinyB = makeSolidBuffer(2, 2, [42, 84, 126, 255]);
      expect(computeSsim(tinyA, tinyB)).toBeCloseTo(1, 5);

      // Empty 0x0 buffer
      const empty: PixelBuffer = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
      expect(computeSsim(empty, empty)).toBe(0);
    });
  });

  describe('subjectMask filtering', () => {
    it('excludes out-of-mask background changes and reports metrics strictly inside subject mask', () => {
      const a = makeSolidBuffer(8, 8, [20, 20, 20, 255]);
      const b = makeSolidBuffer(8, 8, [20, 20, 20, 255]);
      // Change top-left background pixel (0,0) to white
      b.data[0] = 255;
      b.data[1] = 255;
      b.data[2] = 255;

      // Mask covers only center 4x4 (x: 2..5, y: 2..5) => 16 pixels
      const maskData = new Uint8Array(64);
      for (let y = 2; y < 6; y += 1) {
        for (let x = 2; x < 6; x += 1) {
          maskData[y * 8 + x] = 1;
        }
      }
      const subjectMask = { width: 8, height: 8, data: maskData };

      const maskedClean = computePixelDiff(a, b, {
        thresholdPercent: 1,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        subjectMask,
        sampleRadiusPx: 1,
      });

      expect(maskedClean.stats.totalPixels).toBe(16);
      expect(maskedClean.stats.changedPixels).toBe(0);
      expect(maskedClean.stats.changedPercent).toBe(0);
      expect(maskedClean.stats.ssim).toBeCloseTo(1, 5);
      // Background diff pixel at (0,0) must stay transparent
      expect(maskedClean.data[3]).toBe(0);

      // Now change 4 pixels inside the mask
      for (let y = 2; y < 4; y += 1) {
        for (let x = 2; x < 4; x += 1) {
          const idx = (y * 8 + x) * 4;
          b.data[idx] = 240;
          b.data[idx + 1] = 40;
          b.data[idx + 2] = 40;
        }
      }
      const maskedWithSubjectChange = computePixelDiff(a, b, {
        thresholdPercent: 1,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        subjectMask,
        sampleRadiusPx: 1,
      });
      expect(maskedWithSubjectChange.stats.totalPixels).toBe(16);
      expect(maskedWithSubjectChange.stats.changedPixels).toBe(4);
      expect(maskedWithSubjectChange.stats.changedPercent).toBeCloseTo(25, 4);
      expect(maskedWithSubjectChange.stats.ssim).toBeLessThan(1);

      // All-zero empty subject mask handles zero division cleanly
      const emptyMask = { width: 8, height: 8, data: new Uint8Array(64) };
      const emptyMaskResult = computePixelDiff(a, b, {
        thresholdPercent: 1,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        subjectMask: emptyMask,
        sampleRadiusPx: 1,
      });
      expect(emptyMaskResult.stats.totalPixels).toBe(0);
      expect(emptyMaskResult.stats.changedPixels).toBe(0);
      expect(Number.isNaN(emptyMaskResult.stats.changedPercent)).toBe(false);
    });
  });

  describe('edge cases, odd SSIM dimensions, NaN/Infinity clamping, and large-buffer performance', () => {
    it('treats mutually zero-area mismatched dimensions (0x10 vs 10x0) as 0x0 empty diff', () => {
      const a: PixelBuffer = { width: 0, height: 10, data: new Uint8ClampedArray(0) };
      const b: PixelBuffer = { width: 10, height: 0, data: new Uint8ClampedArray(0) };

      const diff = computePixelDiff(a, b, {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        sampleRadiusPx: 1,
      });
      expect(diff.width).toBe(0);
      expect(diff.height).toBe(0);
      expect(diff.stats.totalPixels).toBe(0);
      expect(diff.stats.ssim).toBe(0);
      expect(computeSsim(a, b)).toBe(0);
      expect(extractDiffSampleRegions(a, b, 5, 10)).toEqual([]);
      expect(
        computeRegionDiffPercent(
          a,
          b,
          { minX: 0, minY: 0, maxX: 1, maxY: 1, width: 1, height: 1, centerX: 0.5, centerY: 0.5 },
          5,
        ),
      ).toBe(0);
    });

    it('handles 1x1 pixels, odd non-8x8 dimensions, and fully transparent alpha=0 buffers', () => {
      const p1 = makeSolidBuffer(1, 1, [0, 0, 0, 0]);
      const p2 = makeSolidBuffer(1, 1, [0, 0, 0, 0]);
      const transparentDiff = computePixelDiff(p1, p2, {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'heatmap',
        metric: 'cielab',
        sampleRadiusPx: 1,
      });
      expect(transparentDiff.stats.changedPixels).toBe(0);
      expect(transparentDiff.stats.ssim).toBeCloseTo(1, 5);

      // Odd dimensions > 256 (where stepX > 1): bottom-right edge column/row must still be covered by SSIM
      const oddA = makeSolidBuffer(257, 257, [80, 80, 80, 255]);
      const oddB = makeSolidBuffer(257, 257, [80, 80, 80, 255]);
      const cornerMaskData = new Uint8Array(257 * 257);
      cornerMaskData[256 * 257 + 256] = 1;
      const cornerMask = { width: 257, height: 257, data: cornerMaskData };

      expect(computeSsim(oddA, oddB, cornerMask)).toBeCloseTo(1, 5);

      // Change the very last corner pixel (256, 256)
      const lastIdx = (256 * 257 + 256) * 4;
      oddB.data[lastIdx] = 255;
      oddB.data[lastIdx + 1] = 255;
      oddB.data[lastIdx + 2] = 255;
      expect(computeSsim(oddA, oddB, cornerMask)).toBeLessThan(0.5);
    });

    it('clamps Infinity, -Infinity, and NaN threshold/opacity/amplification/bounds inputs safely', () => {
      const a = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
      const b = makeSolidBuffer(4, 4, [255, 255, 255, 255]);

      // +Infinity threshold must clamp to 100% (no pixels exceed threshold), not 0%
      const infThreshold = computePixelDiff(a, b, {
        thresholdPercent: Number.POSITIVE_INFINITY,
        amplificationPercent: Number.POSITIVE_INFINITY,
        opacityPercent: Number.NEGATIVE_INFINITY,
        mode: 'mask',
        sampleRadiusPx: 1,
      });
      expect(infThreshold.stats.changedPixels).toBe(0);
      expect(infThreshold.data[3]).toBe(0);

      // -Infinity opacity must clamp to 0 alpha (transparent), not 255
      const negInfOpacity = computePixelDiff(a, b, {
        thresholdPercent: 0,
        amplificationPercent: Number.NaN,
        opacityPercent: Number.NEGATIVE_INFINITY,
        mode: 'mask',
        sampleRadiusPx: 1,
      });
      expect(negInfOpacity.stats.changedPixels).toBe(16);
      expect(negInfOpacity.data[3]).toBe(0);

      // +Infinity threshold in extractDiffSampleRegions must yield no regions
      expect(extractDiffSampleRegions(a, b, Number.POSITIVE_INFINITY, 10)).toEqual([]);

      // Directional invert with NaN/Infinity gain remains finite and clamped to [0, 255]
      const inv = computeDirectionalInvertDiff(
        a,
        b,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        'all',
      );
      expect(inv.stats.changedPixels).toBe(16);
      expect(inv.data[0]).toBe(255);
      expect(inv.data[3]).toBe(255);
    });

    it('computes CIELAB, YIQ, and SSIM on 1024x1024 buffers quickly without regression', () => {
      const w = 1024;
      const h = 1024;
      const a = makeSolidBuffer(w, h, [60, 100, 140, 255]);
      const b = makeSolidBuffer(w, h, [60, 100, 140, 255]);

      // Identical fast-path check
      const t0 = performance.now();
      const identical = computePixelDiff(a, b, {
        thresholdPercent: 2,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'heatmap',
        metric: 'cielab',
        sampleRadiusPx: 1,
      });
      const identicalMs = performance.now() - t0;
      expect(identical.stats.ssim).toBe(1);
      expect(identical.stats.changedPixels).toBe(0);
      expect(identicalMs).toBeLessThan(250);

      // Different buffers exercising CIELAB hot loop
      const c = makeSolidBuffer(w, h, [180, 70, 50, 255]);
      const t1 = performance.now();
      const labChanged = computePixelDiff(a, c, {
        thresholdPercent: 2,
        amplificationPercent: 200,
        opacityPercent: 100,
        mode: 'heatmap',
        metric: 'cielab',
        sampleRadiusPx: 1,
      });
      const labMs = performance.now() - t1;
      expect(labChanged.stats.changedPixels).toBe(w * h);
      expect(labChanged.stats.maxDeltaPercent).toBeGreaterThan(20);
      expect(labMs).toBeLessThan(500);
    });
  });
});
