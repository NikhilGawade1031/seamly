import { describe, expect, it } from 'vitest';
import type { PoseDetectionResult, PoseLandmarkPoint, SilhouetteMask } from '../types';
import {
  buildSilhouetteContourOverlay,
  computeFaceSymmetryMetrics,
  computeHandSpreadDeg,
  computeSilhouetteIoU,
  matchPoseSubjects,
  selectPoseSubject,
  thresholdConfidenceMask,
} from './visionAnalytics';

function makeRectMask(
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): SilhouetteMask {
  const data = new Uint8Array(width * height);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (x >= 0 && x < width && y >= 0 && y < height) {
        data[y * width + x] = 1;
      }
    }
  }
  return { width, height, data };
}

function makeSymmetricFaceLandmarks(tiltY = 0, leftEyeSquint = 0): PoseLandmarkPoint[] {
  const pts: PoseLandmarkPoint[] = Array.from({ length: 468 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 1,
  }));
  // Left eye: outer 33, inner 133, upper 159, lower 145
  pts[33] = { x: 0.35, y: 0.4, z: 0, visibility: 1 };
  pts[133] = { x: 0.43, y: 0.4, z: 0, visibility: 1 };
  pts[159] = { x: 0.39, y: 0.38 + leftEyeSquint, z: 0, visibility: 1 };
  pts[145] = { x: 0.39, y: 0.42 - leftEyeSquint, z: 0, visibility: 1 };

  // Right eye: inner 362, outer 263, upper 386, lower 374
  pts[362] = { x: 0.57, y: 0.4, z: 0, visibility: 1 };
  pts[263] = { x: 0.65, y: 0.4, z: 0, visibility: 1 };
  pts[386] = { x: 0.61, y: 0.38, z: 0, visibility: 1 };
  pts[374] = { x: 0.61, y: 0.42, z: 0, visibility: 1 };

  // Eyebrows: left 105, right 334
  pts[105] = { x: 0.39, y: 0.33, z: 0, visibility: 1 };
  pts[334] = { x: 0.61, y: 0.33, z: 0, visibility: 1 };

  // Mouth corners: left 61, right 291
  pts[61] = { x: 0.42, y: 0.65, z: 0, visibility: 1 };
  pts[291] = { x: 0.58, y: 0.65 + tiltY, z: 0, visibility: 1 };
  return pts;
}

function makePoseLandmarks(centerX: number): PoseLandmarkPoint[] {
  return Array.from({ length: 33 }, (_, i) => ({
    x: centerX + (i % 3) * 0.02,
    y: 0.2 + (i / 33) * 0.6,
    z: 0,
    visibility: 0.95,
  }));
}

describe('visionAnalytics', () => {
  it('thresholds confidence float masks safely against NaN and computes exact silhouette IoU', () => {
    const floats = new Float32Array([0.1, 0.8, Number.NaN, 0.55]);
    const thresh = thresholdConfidenceMask(floats, 2, 2, 0.5);
    expect(Array.from(thresh.data)).toEqual([0, 1, 0, 1]);

    const a = makeRectMask(10, 10, 0, 0, 4, 4); // 16 px
    const b = makeRectMask(10, 10, 2, 0, 6, 4); // 16 px; overlap = 2x4 = 8 px, union = 24 px

    const identical = computeSilhouetteIoU(a, a);
    expect(identical?.iouPercent).toBeCloseTo(100, 5);
    expect(identical?.growthPixels).toBe(0);
    expect(identical?.shrinkagePixels).toBe(0);

    const partial = computeSilhouetteIoU(a, b);
    expect(partial).not.toBeNull();
    expect(partial?.intersectionPixels).toBe(8);
    expect(partial?.unionPixels).toBe(24);
    expect(partial?.iouPercent).toBeCloseTo((8 / 24) * 100, 3);
    expect(partial?.growthPixels).toBe(8);
    expect(partial?.shrinkagePixels).toBe(8);

    const disjoint = makeRectMask(10, 10, 6, 6, 9, 9);
    expect(computeSilhouetteIoU(a, disjoint)?.iouPercent).toBe(0);

    expect(computeSilhouetteIoU(null, a)).toBeNull();
    const empty = makeRectMask(0, 0, 0, 0, 0, 0);
    expect(computeSilhouetteIoU(empty, empty)).toBeNull();
  });

  it('builds silhouette contour overlay highlighting growth and shrinkage pixels', () => {
    const a = makeRectMask(6, 6, 1, 1, 4, 4);
    const b = makeRectMask(6, 6, 2, 1, 5, 4);

    const overlay = buildSilhouetteContourOverlay(a, b, {
      growthRgba: [52, 211, 153, 200],
      shrinkageRgba: [248, 113, 113, 200],
    });
    expect(overlay).not.toBeNull();
    if (!overlay) return;

    // Pixel (1,2) is only in A -> shrinkage color
    const shrinkIdx = (2 * 6 + 1) * 4;
    expect(overlay.data[shrinkIdx]).toBe(248);
    expect(overlay.data[shrinkIdx + 3]).toBe(200);

    // Pixel (4,2) is only in B -> growth color
    const growthIdx = (2 * 6 + 4) * 4;
    expect(overlay.data[growthIdx]).toBe(52);
    expect(overlay.data[growthIdx + 1]).toBe(211);
    expect(overlay.data[growthIdx + 3]).toBe(200);

    // Pixel (2,2) is in both A and B -> transparent
    const overlapIdx = (2 * 6 + 2) * 4;
    expect(overlay.data[overlapIdx + 3]).toBe(0);
  });

  it('computes face symmetry metrics for symmetric vs tilted/squinted faces', () => {
    expect(computeFaceSymmetryMetrics([])).toBeNull();

    const sym = computeFaceSymmetryMetrics(makeSymmetricFaceLandmarks(0, 0));
    expect(sym).not.toBeNull();
    expect(sym?.eyeSymmetryPercent).toBeCloseTo(100, 1);
    expect(sym?.mouthTiltDeg).toBeCloseTo(0, 2);
    expect(sym?.overallSymmetryPercent).toBeGreaterThan(95);

    const asym = computeFaceSymmetryMetrics(makeSymmetricFaceLandmarks(0.16, 0.015));
    expect(asym).not.toBeNull();
    expect(asym!.eyeSymmetryPercent).toBeLessThan(60);
    expect(asym!.mouthTiltDeg).toBeGreaterThan(30);
    expect(asym!.overallSymmetryPercent).toBeLessThan(85);
  });

  it('computes hand finger spread angle in degrees between thumb and pinky', () => {
    const hand: PoseLandmarkPoint[] = Array.from({ length: 21 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 1,
    }));
    hand[0] = { x: 0.5, y: 0.8, z: 0, visibility: 1 }; // wrist
    hand[4] = { x: 0.3, y: 0.8, z: 0, visibility: 1 }; // thumb tip left (-0.2, 0)
    hand[20] = { x: 0.5, y: 0.6, z: 0, visibility: 1 }; // pinky tip up (0, -0.2) -> 90 deg

    expect(computeHandSpreadDeg(hand)).toBeCloseTo(90, 2);
    expect(computeHandSpreadDeg([])).toBe(0);
  });

  it('switches multi-person pose subjects and auto-pairs closest subjects across Before and After', () => {
    const pLeft0 = makePoseLandmarks(0.25);
    const pLeft1 = makePoseLandmarks(0.75);
    const pRight0 = makePoseLandmarks(0.74); // Subject 0 in After is actually near Subject 1 in Before!
    const pRight1 = makePoseLandmarks(0.26);

    const baseResult: PoseDetectionResult = {
      slot: 'left',
      landmarks: pLeft0,
      regions: {} as PoseDetectionResult['regions'],
      allPoses: [pLeft0, pLeft1],
      selectedPoseIndex: 0,
      detectedAt: 0,
      inferenceMs: 12,
    };

    const switched = selectPoseSubject(baseResult, 1);
    expect(switched.selectedPoseIndex).toBe(1);
    expect(switched.landmarks[0].x).toBeCloseTo(0.75, 4);

    const pairs = matchPoseSubjects([pLeft0, pLeft1], [pRight0, pRight1]);
    expect(pairs).toEqual([
      { leftIndex: 0, rightIndex: 1 },
      { leftIndex: 1, rightIndex: 0 },
    ]);
  });
});
