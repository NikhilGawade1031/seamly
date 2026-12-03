import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '../diff/pixelDiffEngine';
import type { PoseDetectionResult, PoseLandmarkPoint } from '../types';
import {
  computeAnchorSnapOffset,
  computeCrossCorrelationAlignment,
  computePoseGuidedAlignment,
  IDENTITY_ALIGNMENT,
  normalizeAlignment,
} from './imageAlignment';

function makePatternBuffer(
  width: number,
  height: number,
  offsetX = 0,
  offsetY = 0,
  brightnessGain = 1,
  brightnessBias = 0,
): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const sx = x - offsetX;
      const sy = y - offsetY;
      let val = 24;
      // Rich asymmetric L-shape + high-contrast block + gradient ring for unambiguous correlation
      if (sx >= 24 && sx < 44 && sy >= 20 && sy < 60) val = 210;
      if (sx >= 24 && sx < 58 && sy >= 50 && sy < 64) val = 210;
      if (sx >= 68 && sx < 84 && sy >= 26 && sy < 42) val = 155;
      const out = Math.min(255, Math.max(0, Math.round(val * brightnessGain + brightnessBias)));
      data[idx] = out;
      data[idx + 1] = out;
      data[idx + 2] = out;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

function makePose(
  slot: 'left' | 'right',
  points: Partial<Record<number, { x: number; y: number; visibility?: number }>>,
): PoseDetectionResult {
  const landmarks: PoseLandmarkPoint[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
  }));
  for (const [idxStr, pt] of Object.entries(points)) {
    const idx = Number(idxStr);
    if (!pt) continue;
    landmarks[idx] = {
      x: pt.x,
      y: pt.y,
      z: 0,
      visibility: pt.visibility ?? 0.95,
    };
  }
  return {
    slot,
    landmarks,
    regions: {} as PoseDetectionResult['regions'],
    detectedAt: 0,
    inferenceMs: 10,
  };
}

describe('imageAlignment', () => {
  it('normalizes and clamps alignment transforms safely against NaN and out-of-range values', () => {
    expect(normalizeAlignment(null)).toEqual(IDENTITY_ALIGNMENT);
    const clamped = normalizeAlignment({
      x: Number.NaN,
      y: 99999,
      rotationDeg: -90,
      scale: 0.1,
    });
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBe(4096);
    expect(clamped.rotationDeg).toBe(-45);
    expect(clamped.scale).toBe(0.5);
  });

  it('computes zero offset for identical buffers via cross-correlation', () => {
    const a = makePatternBuffer(128, 128, 0, 0);
    const b = makePatternBuffer(128, 128, 0, 0);
    const result = computeCrossCorrelationAlignment(a, b);
    expect(result.alignment.x).toBe(0);
    expect(result.alignment.y).toBe(0);
    expect(result.confidence).toBeGreaterThan(0.95);
  });

  it('recovers small and large pixel translations despite global brightness shifts', () => {
    const base = makePatternBuffer(128, 128, 0, 0);
    // Right image shifted by (+14, -9) and brightened
    const shiftedSmall = makePatternBuffer(128, 128, 14, -9, 1.15, 20);
    const resSmall = computeCrossCorrelationAlignment(base, shiftedSmall);
    expect(Math.abs(resSmall.alignment.x - -14)).toBeLessThanOrEqual(1);
    expect(Math.abs(resSmall.alignment.y - 9)).toBeLessThanOrEqual(1);
    expect(resSmall.confidence).toBeGreaterThan(0.7);

    // Larger shift (+32, +24)
    const shiftedLarge = makePatternBuffer(128, 128, 32, 24);
    const resLarge = computeCrossCorrelationAlignment(base, shiftedLarge);
    expect(Math.abs(resLarge.alignment.x - -32)).toBeLessThanOrEqual(1);
    expect(Math.abs(resLarge.alignment.y - -24)).toBeLessThanOrEqual(1);
  });

  it('handles empty and flat-color buffers cleanly in cross-correlation', () => {
    const empty: PixelBuffer = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    expect(computeCrossCorrelationAlignment(empty, empty).alignment).toEqual(IDENTITY_ALIGNMENT);

    const flat = makePatternBuffer(32, 32, 999, 999);
    const flatRes = computeCrossCorrelationAlignment(flat, flat);
    expect(Number.isNaN(flatRes.alignment.x)).toBe(false);
    expect(Number.isNaN(flatRes.confidence)).toBe(false);
  });

  it('computes pose-guided translation, rotation, and scale from shoulder/hip landmarks', () => {
    expect(computePoseGuidedAlignment(200, 200, null, null)).toBeNull();

    // Target pose in Before (Left) centered at (0.5, 0.5)
    const poseLeft = makePose('left', {
      11: { x: 0.4, y: 0.35 },
      12: { x: 0.6, y: 0.35 },
      23: { x: 0.42, y: 0.65 },
      24: { x: 0.58, y: 0.65 },
    });

    // Right pose translated by (+0.1, -0.05) => (+20px, -10px) in 200x200
    const poseRightTranslated = makePose('right', {
      11: { x: 0.5, y: 0.3 },
      12: { x: 0.7, y: 0.3 },
      23: { x: 0.52, y: 0.6 },
      24: { x: 0.68, y: 0.6 },
    });

    const translatedRes = computePoseGuidedAlignment(200, 200, poseLeft, poseRightTranslated);
    expect(translatedRes).not.toBeNull();
    expect(translatedRes?.alignment.x).toBeCloseTo(-20, 1);
    expect(translatedRes?.alignment.y).toBeCloseTo(10, 1);
    expect(translatedRes?.alignment.rotationDeg).toBeCloseTo(0, 1);
    expect(translatedRes?.alignment.scale).toBeCloseTo(1, 2);

    // Right pose scaled by 0.8x and rotated +15 deg around image center (0.5, 0.5)
    const rad = (15 * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const transformPt = (x: number, y: number) => {
      const dx = (x - 0.5) * 0.8;
      const dy = (y - 0.5) * 0.8;
      return {
        x: 0.5 + dx * cos - dy * sin,
        y: 0.5 + dx * sin + dy * cos,
      };
    };

    const poseRightTransformed = makePose('right', {
      11: transformPt(0.4, 0.35),
      12: transformPt(0.6, 0.35),
      23: transformPt(0.42, 0.65),
      24: transformPt(0.58, 0.65),
    });

    const simRes = computePoseGuidedAlignment(200, 200, poseLeft, poseRightTransformed);
    expect(simRes).not.toBeNull();
    expect(simRes?.alignment.rotationDeg).toBeCloseTo(-15, 1);
    expect(simRes?.alignment.scale).toBeCloseTo(1.25, 2);
    expect(simRes?.alignment.x).toBeCloseTo(0, 1);
    expect(simRes?.alignment.y).toBeCloseTo(0, 1);
  });

  it('computes 2-point anchor snap offset cumulatively while preserving rotation and scale', () => {
    const snapped1 = computeAnchorSnapOffset(
      { x: 100, y: 100 },
      { x: 128, y: 84 },
      IDENTITY_ALIGNMENT,
    );
    expect(snapped1).toEqual({ x: -28, y: 16, rotationDeg: 0, scale: 1 });

    const snapped2 = computeAnchorSnapOffset(
      { x: 100, y: 100 },
      { x: 106, y: 97 },
      { x: -20, y: 10, rotationDeg: 4.5, scale: 1.12 },
    );
    expect(snapped2).toEqual({ x: -26, y: 13, rotationDeg: 4.5, scale: 1.12 });

    // NaN safety
    expect(
      computeAnchorSnapOffset({ x: Number.NaN, y: 10 }, { x: 10, y: 10 }, IDENTITY_ALIGNMENT),
    ).toEqual(IDENTITY_ALIGNMENT);
  });
});
