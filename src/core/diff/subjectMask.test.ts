import { describe, expect, it } from 'vitest';
import type { PoseDetectionResult, PoseLandmarkPoint } from '../types';
import {
  createSubjectMaskFromAlpha,
  createSubjectMaskFromBoxes,
  createSubjectMaskFromPoses,
} from './subjectMask';

function makeLandmarks(offsetX = 0): PoseLandmarkPoint[] {
  const pts: PoseLandmarkPoint[] = Array.from({ length: 33 }, () => ({
    x: 0.5 + offsetX,
    y: 0.5,
    z: 0,
    visibility: 0.9,
  }));
  // Set recognizable torso + limbs
  pts[0] = { x: 0.5 + offsetX, y: 0.15, z: 0, visibility: 0.95 }; // nose
  pts[11] = { x: 0.4 + offsetX, y: 0.3, z: 0, visibility: 0.95 }; // left shoulder
  pts[12] = { x: 0.6 + offsetX, y: 0.3, z: 0, visibility: 0.95 }; // right shoulder
  pts[23] = { x: 0.43 + offsetX, y: 0.6, z: 0, visibility: 0.95 }; // left hip
  pts[24] = { x: 0.57 + offsetX, y: 0.6, z: 0, visibility: 0.95 }; // right hip
  pts[27] = { x: 0.43 + offsetX, y: 0.9, z: 0, visibility: 0.95 }; // left ankle
  pts[28] = { x: 0.57 + offsetX, y: 0.9, z: 0, visibility: 0.95 }; // right ankle
  return pts;
}

describe('subjectMask', () => {
  it('builds a binary mask from normalized bounding boxes with padding', () => {
    const mask = createSubjectMaskFromBoxes(
      20,
      20,
      [
        {
          minX: 0.25,
          minY: 0.25,
          maxX: 0.75,
          maxY: 0.75,
          width: 0.5,
          height: 0.5,
          centerX: 0.5,
          centerY: 0.5,
        },
      ],
      0,
    );

    expect(mask.width).toBe(20);
    expect(mask.height).toBe(20);
    // Center (10,10) is inside; corner (0,0) is outside
    expect(mask.data[10 * 20 + 10]).toBe(1);
    expect(mask.data[0]).toBe(0);
  });

  it('returns null from createSubjectMaskFromPoses when neither pose has landmarks', () => {
    expect(createSubjectMaskFromPoses(64, 64, null, null)).toBeNull();
    const emptyPose: PoseDetectionResult = {
      slot: 'left',
      landmarks: [],
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 0,
    };
    expect(createSubjectMaskFromPoses(64, 64, emptyPose, null)).toBeNull();
  });

  it('builds a union silhouette mask across Before and After pose detections', () => {
    const poseLeft: PoseDetectionResult = {
      slot: 'left',
      landmarks: makeLandmarks(-0.1),
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 10,
    };
    const poseRight: PoseDetectionResult = {
      slot: 'right',
      landmarks: makeLandmarks(0.1),
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 10,
    };

    const mask = createSubjectMaskFromPoses(100, 100, poseLeft, poseRight, 0.04);
    expect(mask).not.toBeNull();
    if (!mask) return;

    // Far top-left background corner (2, 2) should be masked out
    expect(mask.data[2 * 100 + 2]).toBe(0);
    // Torso/center around (50, 45) should be active
    expect(mask.data[45 * 100 + 50]).toBe(1);
  });

  it('builds a subject mask from alpha channel transparency', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    // Only center 2x2 has alpha > 128
    for (let y = 1; y <= 2; y += 1) {
      for (let x = 1; x <= 2; x += 1) {
        const idx = (y * 4 + x) * 4;
        data[idx] = 200;
        data[idx + 3] = 255;
      }
    }
    const mask = createSubjectMaskFromAlpha({ width: 4, height: 4, data }, 16);
    expect(mask.data[0]).toBe(0);
    expect(mask.data[1 * 4 + 1]).toBe(1);
    expect(mask.data[2 * 4 + 2]).toBe(1);
  });

  it('returns null for NaN/off-canvas pose landmarks and sanitizes NaN boxes/alpha thresholds', () => {
    const nanLandmarks: PoseLandmarkPoint[] = Array.from({ length: 33 }, () => ({
      x: Number.NaN,
      y: Number.NaN,
      z: 0,
      visibility: 0.99,
    }));
    const nanPose: PoseDetectionResult = {
      slot: 'left',
      landmarks: nanLandmarks,
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 0,
    };
    expect(createSubjectMaskFromPoses(64, 64, nanPose, null)).toBeNull();

    const offCanvasLandmarks: PoseLandmarkPoint[] = Array.from({ length: 33 }, () => ({
      x: 5,
      y: 5,
      z: 0,
      visibility: 0.99,
    }));
    const offCanvasPose: PoseDetectionResult = {
      slot: 'right',
      landmarks: offCanvasLandmarks,
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 0,
    };
    expect(createSubjectMaskFromPoses(64, 64, null, offCanvasPose)).toBeNull();

    // NaN bounding box coordinates should not create a bogus filled box
    const boxMask = createSubjectMaskFromBoxes(16, 16, [
      {
        minX: Number.NaN,
        minY: Number.NaN,
        maxX: 0.5,
        maxY: 0.5,
        width: 0.5,
        height: 0.5,
        centerX: 0.25,
        centerY: 0.25,
      },
    ]);
    expect(boxMask.data.some((v) => v > 0)).toBe(false);

    // -Infinity minAlpha clamps to 0 (includes alpha=0 pixels), 0x8 normalizes to 0x0
    const alphaZero = createSubjectMaskFromAlpha(
      { width: 2, height: 2, data: new Uint8ClampedArray(16) },
      Number.NEGATIVE_INFINITY,
    );
    expect(Array.from(alphaZero.data)).toEqual([1, 1, 1, 1]);

    const zeroArea = createSubjectMaskFromAlpha({ width: 0, height: 8, data: new Uint8ClampedArray(0) });
    expect(zeroArea.width).toBe(0);
    expect(zeroArea.height).toBe(0);
  });
});
