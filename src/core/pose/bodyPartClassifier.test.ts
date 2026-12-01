import { describe, expect, it } from 'vitest';
import type { PoseLandmarkPoint } from '../types';
import {
  classifyPoseLandmarks,
  compareBodyParts,
  computeJointAngleDeg,
} from './bodyPartClassifier';

function makeLandmarks(): PoseLandmarkPoint[] {
  const pts: PoseLandmarkPoint[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.9,
  }));

  // Head
  pts[0] = { x: 0.5, y: 0.15, z: 0, visibility: 0.95 };
  pts[7] = { x: 0.45, y: 0.15, z: 0, visibility: 0.95 };
  pts[8] = { x: 0.55, y: 0.15, z: 0, visibility: 0.95 };

  // Shoulders & hips
  pts[11] = { x: 0.4, y: 0.3, z: 0, visibility: 0.95 };
  pts[12] = { x: 0.6, y: 0.3, z: 0, visibility: 0.95 };
  pts[23] = { x: 0.42, y: 0.55, z: 0, visibility: 0.95 };
  pts[24] = { x: 0.58, y: 0.55, z: 0, visibility: 0.95 };

  // Left arm forming 90 degree elbow bend
  pts[13] = { x: 0.4, y: 0.45, z: 0, visibility: 0.95 };
  pts[15] = { x: 0.55, y: 0.45, z: 0, visibility: 0.95 };

  // Right arm straight (180 degrees)
  pts[14] = { x: 0.6, y: 0.45, z: 0, visibility: 0.95 };
  pts[16] = { x: 0.6, y: 0.6, z: 0, visibility: 0.95 };

  return pts;
}

describe('bodyPartClassifier', () => {
  it('computes 90 and 180 degree joint angles accurately', () => {
    const angle90 = computeJointAngleDeg(
      { x: 0, y: 0, z: 0, visibility: 1 },
      { x: 0, y: 1, z: 0, visibility: 1 },
      { x: 1, y: 1, z: 0, visibility: 1 },
    );
    const angle180 = computeJointAngleDeg(
      { x: 0, y: 0, z: 0, visibility: 1 },
      { x: 0, y: 1, z: 0, visibility: 1 },
      { x: 0, y: 2, z: 0, visibility: 1 },
    );

    expect(angle90).toBeCloseTo(90, 3);
    expect(angle180).toBeCloseTo(180, 3);
  });

  it('classifies landmarks into body-part regions with bounding boxes and angles', () => {
    const landmarks = makeLandmarks();
    const result = classifyPoseLandmarks('left', landmarks, 12);

    expect(result.regions.left_arm).not.toBeNull();
    expect(result.regions.left_arm?.primaryAngleDeg).toBeCloseTo(90, 2);
    expect(result.regions.right_arm?.primaryAngleDeg).toBeCloseTo(180, 2);
    expect(result.regions.torso?.confidence).toBeGreaterThan(0.9);
  });

  it('compares body parts across left and right poses for angle and centroid deltas', () => {
    const leftPts = makeLandmarks();
    const rightPts = makeLandmarks();
    // Bend right_arm on image B to 90 degrees instead of 180
    rightPts[16] = { x: 0.75, y: 0.45, z: 0, visibility: 0.95 };

    const poseLeft = classifyPoseLandmarks('left', leftPts, 10);
    const poseRight = classifyPoseLandmarks('right', rightPts, 10);

    const buf = {
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(100 * 100 * 4),
    };

    const comparisons = compareBodyParts(poseLeft, poseRight, buf, buf, 5);
    const rightArm = comparisons.find((c) => c.id === 'right_arm');

    expect(rightArm?.angleDeltaDeg).toBeCloseTo(90, 2);
    expect(rightArm?.centroidShiftPx).toBeGreaterThan(0);
    expect(rightArm?.regionDiffPercent).toBe(0);
  });
});
