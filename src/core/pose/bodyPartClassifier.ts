import { computeRegionDiffPercent, type PixelBuffer } from '../diff/pixelDiffEngine';
import type {
  BodyPartCategoryId,
  BodyPartComparison,
  BodyPartId,
  BodyPartRegion,
  BoundingBoxNormalized,
  ImageSlotId,
  PoseDetectionResult,
  PoseLandmarkPoint,
} from '../types';
import { clamp } from '../viewport/viewportMath';

export interface BodyPartDefinition {
  id: BodyPartId;
  category: BodyPartCategoryId;
  label: string;
  landmarks: number[];
  minSpanNormalized?: number;
  angleTriplet?: readonly [number, number, number];
}

export const BODY_PART_CATEGORIES: ReadonlyArray<{
  id: BodyPartCategoryId;
  label: string;
}> = [
  { id: 'head_upper', label: 'Head & Upper Body' },
  { id: 'arms_hands', label: 'Arms & Hands' },
  { id: 'legs_feet', label: 'Legs & Feet' },
];

export const BODY_PART_DEFINITIONS: readonly BodyPartDefinition[] = [
  {
    id: 'full_body',
    category: 'head_upper',
    label: 'Full Body',
    landmarks: Array.from({ length: 33 }, (_, i) => i),
  },
  {
    id: 'head',
    category: 'head_upper',
    label: 'Head & Face',
    landmarks: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    minSpanNormalized: 0.14,
  },
  {
    id: 'eyes',
    category: 'head_upper',
    label: 'Eyes',
    landmarks: [1, 2, 3, 4, 5, 6],
    minSpanNormalized: 0.08,
  },
  {
    id: 'mouth',
    category: 'head_upper',
    label: 'Mouth',
    landmarks: [9, 10],
    minSpanNormalized: 0.07,
  },
  {
    id: 'torso',
    category: 'head_upper',
    label: 'Torso',
    landmarks: [11, 12, 23, 24],
  },
  {
    id: 'left_arm',
    category: 'arms_hands',
    label: 'Left Arm',
    landmarks: [11, 13, 15],
    angleTriplet: [11, 13, 15],
  },
  {
    id: 'right_arm',
    category: 'arms_hands',
    label: 'Right Arm',
    landmarks: [12, 14, 16],
    angleTriplet: [12, 14, 16],
  },
  {
    id: 'left_hand',
    category: 'arms_hands',
    label: 'Left Hand',
    landmarks: [15, 17, 19, 21],
    minSpanNormalized: 0.1,
  },
  {
    id: 'right_hand',
    category: 'arms_hands',
    label: 'Right Hand',
    landmarks: [16, 18, 20, 22],
    minSpanNormalized: 0.1,
  },
  {
    id: 'left_leg',
    category: 'legs_feet',
    label: 'Left Leg',
    landmarks: [23, 25, 27],
    angleTriplet: [23, 25, 27],
  },
  {
    id: 'right_leg',
    category: 'legs_feet',
    label: 'Right Leg',
    landmarks: [24, 26, 28],
    angleTriplet: [24, 26, 28],
  },
  {
    id: 'left_foot',
    category: 'legs_feet',
    label: 'Left Foot',
    landmarks: [27, 29, 31],
    minSpanNormalized: 0.1,
  },
  {
    id: 'right_foot',
    category: 'legs_feet',
    label: 'Right Foot',
    landmarks: [28, 30, 32],
    minSpanNormalized: 0.1,
  },
];

/**
 * Computes the interior angle (in degrees, 0..180) at vertex B formed by segments BA and BC.
 */
export function computeJointAngleDeg(
  a: PoseLandmarkPoint,
  b: PoseLandmarkPoint,
  c: PoseLandmarkPoint,
): number | null {
  const abX = a.x - b.x;
  const abY = a.y - b.y;
  const cbX = c.x - b.x;
  const cbY = c.y - b.y;

  const magAB = Math.hypot(abX, abY);
  const magCB = Math.hypot(cbX, cbY);
  if (magAB < 1e-5 || magCB < 1e-5) return null;

  const dot = abX * cbX + abY * cbY;
  const cosTheta = clamp(dot / (magAB * magCB), -1, 1);
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

function computeTorsoTiltDeg(landmarks: PoseLandmarkPoint[]): number | null {
  const ls = landmarks[11];
  const rs = landmarks[12];
  const lh = landmarks[23];
  const rh = landmarks[24];
  if (!ls || !rs || !lh || !rh) return null;

  const midShoulderX = (ls.x + rs.x) / 2;
  const midShoulderY = (ls.y + rs.y) / 2;
  const midHipX = (lh.x + rh.x) / 2;
  const midHipY = (lh.y + rh.y) / 2;

  const dx = midShoulderX - midHipX;
  const dy = midHipY - midShoulderY;
  if (Math.hypot(dx, dy) < 1e-5) return null;
  return Math.abs((Math.atan2(dx, dy) * 180) / Math.PI);
}

function computeHeadTiltDeg(landmarks: PoseLandmarkPoint[]): number | null {
  const leftEar = landmarks[7];
  const rightEar = landmarks[8];
  if (!leftEar || !rightEar) return null;
  const dx = rightEar.x - leftEar.x;
  const dy = rightEar.y - leftEar.y;
  if (Math.hypot(dx, dy) < 1e-5) return null;
  return Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
}

function computeRegionBoundingBox(
  landmarks: PoseLandmarkPoint[],
  indices: number[],
  paddingNormalized = 0.04,
  minSpanNormalized = 0.04,
): { box: BoundingBoxNormalized; confidence: number } | null {
  const visiblePoints = indices
    .map((idx) => landmarks[idx])
    .filter((lm): lm is PoseLandmarkPoint => Boolean(lm) && lm.visibility >= 0.25);

  if (visiblePoints.length === 0) return null;

  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let sumVis = 0;

  for (const pt of visiblePoints) {
    minX = Math.min(minX, pt.x);
    minY = Math.min(minY, pt.y);
    maxX = Math.max(maxX, pt.x);
    maxY = Math.max(maxY, pt.y);
    sumVis += pt.visibility;
  }

  let paddedMinX = clamp(minX - paddingNormalized, 0, 1);
  let paddedMinY = clamp(minY - paddingNormalized, 0, 1);
  let paddedMaxX = clamp(maxX + paddingNormalized, 0, 1);
  let paddedMaxY = clamp(maxY + paddingNormalized, 0, 1);

  const curW = paddedMaxX - paddedMinX;
  const curH = paddedMaxY - paddedMinY;
  if (curW < minSpanNormalized) {
    const cx = (paddedMinX + paddedMaxX) / 2;
    paddedMinX = clamp(cx - minSpanNormalized / 2, 0, 1);
    paddedMaxX = clamp(cx + minSpanNormalized / 2, 0, 1);
  }
  if (curH < minSpanNormalized) {
    const cy = (paddedMinY + paddedMaxY) / 2;
    paddedMinY = clamp(cy - minSpanNormalized / 2, 0, 1);
    paddedMaxY = clamp(cy + minSpanNormalized / 2, 0, 1);
  }

  return {
    box: {
      minX: paddedMinX,
      minY: paddedMinY,
      maxX: paddedMaxX,
      maxY: paddedMaxY,
      width: Math.max(0.01, paddedMaxX - paddedMinX),
      height: Math.max(0.01, paddedMaxY - paddedMinY),
      centerX: (paddedMinX + paddedMaxX) / 2,
      centerY: (paddedMinY + paddedMaxY) / 2,
    },
    confidence: sumVis / visiblePoints.length,
  };
}

/**
 * Classifies 33 MediaPipe Pose landmarks into categorized anatomical body-part regions
 * with bounding boxes, confidence scores, and joint angles.
 */
export function classifyPoseLandmarks(
  slot: ImageSlotId,
  landmarks: PoseLandmarkPoint[],
  inferenceMs: number,
  paddingNormalized = 0.04,
): PoseDetectionResult {
  const regions: Record<BodyPartId, BodyPartRegion | null> = {
    full_body: null,
    head: null,
    eyes: null,
    mouth: null,
    torso: null,
    left_arm: null,
    right_arm: null,
    left_hand: null,
    right_hand: null,
    left_leg: null,
    right_leg: null,
    left_foot: null,
    right_foot: null,
  };

  for (const def of BODY_PART_DEFINITIONS) {
    const computed = computeRegionBoundingBox(
      landmarks,
      def.landmarks,
      paddingNormalized,
      def.minSpanNormalized ?? 0.04,
    );
    if (!computed) continue;

    let primaryAngleDeg: number | null = null;
    if (def.angleTriplet) {
      const [iA, iB, iC] = def.angleTriplet;
      const a = landmarks[iA];
      const b = landmarks[iB];
      const c = landmarks[iC];
      if (a && b && c && a.visibility >= 0.25 && b.visibility >= 0.25 && c.visibility >= 0.25) {
        primaryAngleDeg = computeJointAngleDeg(a, b, c);
      }
    } else if (def.id === 'torso') {
      primaryAngleDeg = computeTorsoTiltDeg(landmarks);
    } else if (def.id === 'head') {
      primaryAngleDeg = computeHeadTiltDeg(landmarks);
    }

    regions[def.id] = {
      id: def.id,
      category: def.category,
      label: def.label,
      landmarkIndices: def.landmarks,
      boundingBox: computed.box,
      confidence: computed.confidence,
      primaryAngleDeg,
    };
  }

  return {
    slot,
    landmarks,
    regions,
    detectedAt: Date.now(),
    inferenceMs,
  };
}

/**
 * Compares classified body-part regions across Image A (left) and Image B (right),
 * computing joint angle deltas, centroid pixel shifts, and regional pixel diff percentages.
 */
export function compareBodyParts(
  poseLeft: PoseDetectionResult | null,
  poseRight: PoseDetectionResult | null,
  leftBuffer: PixelBuffer | null,
  rightBuffer: PixelBuffer | null,
  thresholdPercent: number,
): BodyPartComparison[] {
  const refWidth = Math.max(leftBuffer?.width ?? 0, rightBuffer?.width ?? 0);
  const refHeight = Math.max(leftBuffer?.height ?? 0, rightBuffer?.height ?? 0);

  return BODY_PART_DEFINITIONS.map((def) => {
    const leftRegion = poseLeft?.regions[def.id] ?? null;
    const rightRegion = poseRight?.regions[def.id] ?? null;

    let angleDeltaDeg: number | null = null;
    if (
      leftRegion?.primaryAngleDeg !== null &&
      leftRegion?.primaryAngleDeg !== undefined &&
      rightRegion?.primaryAngleDeg !== null &&
      rightRegion?.primaryAngleDeg !== undefined
    ) {
      angleDeltaDeg = Math.abs(leftRegion.primaryAngleDeg - rightRegion.primaryAngleDeg);
    }

    let centroidShiftPx: number | null = null;
    if (leftRegion && rightRegion && refWidth > 0 && refHeight > 0) {
      const dx = (leftRegion.boundingBox.centerX - rightRegion.boundingBox.centerX) * refWidth;
      const dy = (leftRegion.boundingBox.centerY - rightRegion.boundingBox.centerY) * refHeight;
      centroidShiftPx = Math.hypot(dx, dy);
    }

    let regionDiffPercent: number | null = null;
    const activeBounds = rightRegion?.boundingBox ?? leftRegion?.boundingBox ?? null;
    if (leftBuffer && rightBuffer && activeBounds) {
      regionDiffPercent = computeRegionDiffPercent(
        leftBuffer,
        rightBuffer,
        activeBounds,
        thresholdPercent,
      );
    }

    return {
      id: def.id,
      category: def.category,
      label: def.label,
      leftRegion,
      rightRegion,
      angleDeltaDeg,
      centroidShiftPx,
      regionDiffPercent,
    };
  });
}
