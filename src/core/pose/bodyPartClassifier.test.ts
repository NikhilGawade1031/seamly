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

  it('returns null for degenerate, NaN, or non-finite joint angle inputs', () => {
    expect(
      computeJointAngleDeg(
        { x: 0.5, y: 0.5, z: 0, visibility: 1 },
        { x: 0.5, y: 0.5, z: 0, visibility: 1 },
        { x: 0.8, y: 0.5, z: 0, visibility: 1 },
      ),
    ).toBeNull();
    expect(
      computeJointAngleDeg(
        { x: Number.NaN, y: 0, z: 0, visibility: 1 },
        { x: 0, y: 1, z: 0, visibility: 1 },
        { x: 1, y: 1, z: 0, visibility: 1 },
      ),
    ).toBeNull();
    expect(
      computeJointAngleDeg(
        { x: Number.POSITIVE_INFINITY, y: 0, z: 0, visibility: 1 },
        { x: 0, y: 1, z: 0, visibility: 1 },
        { x: 1, y: 1, z: 0, visibility: 1 },
      ),
    ).toBeNull();
  });

  it('filters low-visibility or NaN landmarks and clamps out-of-frame boxes cleanly', () => {
    const pts = makeLandmarks();
    // Hide hips and nose, corrupt left ear with NaN, push right hand outside [0, 1]
    pts[0] = { x: 0.5, y: 0.15, z: 0, visibility: 0.1 };
    pts[7] = { x: Number.NaN, y: 0.15, z: 0, visibility: 0.95 };
    pts[23] = { x: 0.4, y: 0.55, z: 0, visibility: 0.1 };
    pts[24] = { x: 0.6, y: 0.55, z: 0, visibility: 0.95 };
    pts[16] = { x: 1.2, y: 0.99, z: 0, visibility: 0.95 };
    pts[18] = { x: 1.25, y: 1.1, z: 0, visibility: 0.95 };
    pts[20] = { x: 1.3, y: 1.05, z: 0, visibility: 0.95 };
    pts[22] = { x: 1.2, y: 1.02, z: 0, visibility: 0.95 };

    const result = classifyPoseLandmarks('left', pts, Number.NaN);
    expect(result.inferenceMs).toBe(0);
    expect(result.regions.nose).toBeNull();
    expect(result.regions.left_ear).toBeNull();
    // Torso & hips tilt require all defining landmarks to be visible
    expect(result.regions.torso?.primaryAngleDeg).toBeNull();
    expect(result.regions.hips?.primaryAngleDeg).toBeNull();

    const handBox = result.regions.right_hand?.boundingBox;
    expect(handBox).toBeDefined();
    expect(handBox!.minX).toBeGreaterThanOrEqual(0);
    expect(handBox!.maxX).toBeLessThanOrEqual(1);
    expect(handBox!.width).toBeCloseTo(handBox!.maxX - handBox!.minX, 6);
    expect(handBox!.height).toBeCloseTo(handBox!.maxY - handBox!.minY, 6);

    const emptyResult = classifyPoseLandmarks('right', [], -5);
    expect(emptyResult.inferenceMs).toBe(0);
    expect(emptyResult.regions.full_body).toBeNull();
  });

  it('handles facing-camera orientation and angle wrapping in shoulder/torso deltas', () => {
    const leftPts = makeLandmarks();
    const rightPts = makeLandmarks();

    // Person facing camera (anatomical left on viewer right: x=0.6, right on x=0.4)
    // Left pose shoulders level; right pose shoulders tilted ~11.3 deg
    leftPts[11] = { x: 0.6, y: 0.3, z: 0, visibility: 0.95 };
    leftPts[12] = { x: 0.4, y: 0.3, z: 0, visibility: 0.95 };
    rightPts[11] = { x: 0.6, y: 0.28, z: 0, visibility: 0.95 };
    rightPts[12] = { x: 0.4, y: 0.32, z: 0, visibility: 0.95 };

    // Torso leaning -10 deg vs +10 deg should yield ~20 deg delta
    leftPts[23] = { x: 0.55, y: 0.55, z: 0, visibility: 0.95 };
    leftPts[24] = { x: 0.45, y: 0.55, z: 0, visibility: 0.95 };
    leftPts[11] = { x: 0.58, y: 0.3, z: 0, visibility: 0.95 };
    leftPts[12] = { x: 0.42, y: 0.3, z: 0, visibility: 0.95 };

    rightPts[23] = { x: 0.55, y: 0.55, z: 0, visibility: 0.95 };
    rightPts[24] = { x: 0.45, y: 0.55, z: 0, visibility: 0.95 };
    rightPts[11] = { x: 0.52, y: 0.28, z: 0, visibility: 0.95 };
    rightPts[12] = { x: 0.36, y: 0.32, z: 0, visibility: 0.95 };

    const poseL = classifyPoseLandmarks('left', leftPts, 10);
    const poseR = classifyPoseLandmarks('right', rightPts, 10);
    expect(poseL.regions.shoulders?.primaryAngleDeg).toBeCloseTo(0, 3);

    const comparisons = compareBodyParts(poseL, poseR, null, null, 5);
    const shoulders = comparisons.find((c) => c.id === 'shoulders');
    const torso = comparisons.find((c) => c.id === 'torso');

    expect(shoulders?.angleDeltaDeg).toBeCloseTo(Math.atan2(0.04, 0.16) * (180 / Math.PI), 2);
    expect(torso?.angleDeltaDeg).toBeGreaterThan(10);
  });
});
