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

  // Head, eyes, mouth
  pts[0] = { x: 0.5, y: 0.15, z: 0, visibility: 0.95 };
  pts[2] = { x: 0.48, y: 0.14, z: 0, visibility: 0.95 };
  pts[5] = { x: 0.52, y: 0.14, z: 0, visibility: 0.95 };
  pts[7] = { x: 0.45, y: 0.15, z: 0, visibility: 0.95 };
  pts[8] = { x: 0.55, y: 0.15, z: 0, visibility: 0.95 };
  pts[9] = { x: 0.48, y: 0.18, z: 0, visibility: 0.95 };
  pts[10] = { x: 0.52, y: 0.18, z: 0, visibility: 0.95 };

  // Shoulders & hips
  pts[11] = { x: 0.4, y: 0.3, z: 0, visibility: 0.95 };
  pts[12] = { x: 0.6, y: 0.3, z: 0, visibility: 0.95 };
  pts[23] = { x: 0.42, y: 0.55, z: 0, visibility: 0.95 };
  pts[24] = { x: 0.58, y: 0.55, z: 0, visibility: 0.95 };

  // Left arm forming 90 degree elbow bend + left hand
  pts[13] = { x: 0.4, y: 0.45, z: 0, visibility: 0.95 };
  pts[15] = { x: 0.55, y: 0.45, z: 0, visibility: 0.95 };
  pts[17] = { x: 0.57, y: 0.46, z: 0, visibility: 0.95 };
  pts[19] = { x: 0.58, y: 0.45, z: 0, visibility: 0.95 };

  // Right arm straight (180 degrees) + right hand
  pts[14] = { x: 0.6, y: 0.45, z: 0, visibility: 0.95 };
  pts[16] = { x: 0.6, y: 0.6, z: 0, visibility: 0.95 };
  pts[18] = { x: 0.61, y: 0.62, z: 0, visibility: 0.95 };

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

  it('classifies landmarks into categorized regions including hips, neck, ears, hands, and joints', () => {
    const landmarks = makeLandmarks();
    const result = classifyPoseLandmarks('left', landmarks, 12);

    expect(result.regions.left_arm?.primaryAngleDeg).toBeCloseTo(90, 2);
    expect(result.regions.right_arm?.primaryAngleDeg).toBeCloseTo(180, 2);
    expect(result.regions.left_hand?.category).toBe('arms_hands');
    expect(result.regions.right_hand?.category).toBe('arms_hands');
    expect(result.regions.left_elbow?.category).toBe('arms_hands');
    expect(result.regions.left_wrist?.category).toBe('arms_hands');
    expect(result.regions.eyes?.category).toBe('head_face');
    expect(result.regions.nose?.category).toBe('head_face');
    expect(result.regions.mouth?.category).toBe('head_face');
    expect(result.regions.left_ear?.category).toBe('head_face');
    expect(result.regions.hips?.category).toBe('torso_hips');
    expect(result.regions.neck?.category).toBe('torso_hips');
    expect(result.regions.shoulders?.category).toBe('torso_hips');
    expect(result.regions.left_knee?.category).toBe('legs_feet');
    expect(result.regions.left_foot?.category).toBe('legs_feet');
    expect(result.regions.torso?.confidence).toBeGreaterThan(0.9);
  });

  it('compares body parts across left and right poses for angle and centroid deltas', () => {
    const leftPts = makeLandmarks();
    const rightPts = makeLandmarks();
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
