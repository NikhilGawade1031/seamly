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
  { id: 'head_face', label: 'Head & Face' },
  { id: 'torso_hips', label: 'Torso & Hips' },
  { id: 'arms_hands', label: 'Arms & Hands' },
  { id: 'legs_feet', label: 'Legs & Feet' },
];

export const BODY_PART_DEFINITIONS: readonly BodyPartDefinition[] = [
  {
    id: 'full_body',
    category: 'torso_hips',
    label: 'Full Body',
    landmarks: Array.from({ length: 33 }, (_, i) => i),
  },
  {
    id: 'head',
    category: 'head_face',
    label: 'Head & Face',
    landmarks: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    minSpanNormalized: 0.14,
  },
  {
    id: 'eyes',
    category: 'head_face',
    label: 'Eyes',
    landmarks: [1, 2, 3, 4, 5, 6],
    minSpanNormalized: 0.08,
  },
  {
    id: 'nose',
    category: 'head_face',
    label: 'Nose',
    landmarks: [0],
    minSpanNormalized: 0.06,
  },
  {
    id: 'mouth',
    category: 'head_face',
    label: 'Mouth',
    landmarks: [9, 10],
    minSpanNormalized: 0.07,
  },
  {
    id: 'left_ear',
    category: 'head_face',
    label: 'Left Ear',
    landmarks: [7],
    minSpanNormalized: 0.07,
  },
  {
    id: 'right_ear',
    category: 'head_face',
    label: 'Right Ear',
    landmarks: [8],
    minSpanNormalized: 0.07,
  },
  {
    id: 'neck',
    category: 'torso_hips',
    label: 'Neck',
    landmarks: [9, 10, 11, 12],
    minSpanNormalized: 0.1,
  },
  {
    id: 'shoulders',
    category: 'torso_hips',
    label: 'Shoulders',
    landmarks: [11, 12],
    minSpanNormalized: 0.16,
  },
  {
    id: 'torso',
    category: 'torso_hips',
    label: 'Torso',
    landmarks: [11, 12, 23, 24],
  },
  {
    id: 'hips',
    category: 'torso_hips',
    label: 'Hips & Waist',
    landmarks: [23, 24],
    minSpanNormalized: 0.18,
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
    id: 'left_elbow',
    category: 'arms_hands',
    label: 'Left Elbow',
    landmarks: [13],
    minSpanNormalized: 0.09,
    angleTriplet: [11, 13, 15],
  },
  {
    id: 'right_elbow',
    category: 'arms_hands',
    label: 'Right Elbow',
    landmarks: [14],
    minSpanNormalized: 0.09,
    angleTriplet: [12, 14, 16],
  },
  {
    id: 'left_wrist',
    category: 'arms_hands',
    label: 'Left Wrist',
    landmarks: [15],
    minSpanNormalized: 0.08,
  },
  {
    id: 'right_wrist',
    category: 'arms_hands',
    label: 'Right Wrist',
    landmarks: [16],
    minSpanNormalized: 0.08,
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
    id: 'left_knee',
    category: 'legs_feet',
    label: 'Left Knee',
    landmarks: [25],
    minSpanNormalized: 0.1,
    angleTriplet: [23, 25, 27],
  },
  {
    id: 'right_knee',
    category: 'legs_feet',
    label: 'Right Knee',
    landmarks: [26],
    minSpanNormalized: 0.1,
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

const MIN_LANDMARK_VISIBILITY = 0.25;

function isValidLandmark(
  lm: PoseLandmarkPoint | undefined,
  minVisibility = MIN_LANDMARK_VISIBILITY,
): lm is PoseLandmarkPoint {
  return (
    Boolean(lm) &&
    Number.isFinite(lm!.x) &&
    Number.isFinite(lm!.y) &&
    Number.isFinite(lm!.visibility) &&
    lm!.visibility >= minVisibility
  );
}

function expandAxisToMinSpan(minVal: number, maxVal: number, minSpan: number): [number, number] {
  const clampedSpan = clamp(Number.isFinite(minSpan) ? minSpan : 0.01, 0.01, 1);
  let lo = clamp(minVal, 0, 1);
  let hi = clamp(maxVal, 0, 1);
  if (hi < lo) {
    const t = lo;
    lo = hi;
    hi = t;
  }

  if (hi - lo < clampedSpan) {
    const center = (lo + hi) / 2;
    lo = center - clampedSpan / 2;
    hi = center + clampedSpan / 2;
    if (lo < 0) {
      hi = Math.min(1, hi - lo);
      lo = 0;
    }
    if (hi > 1) {
      lo = Math.max(0, lo - (hi - 1));
      hi = 1;
    }
  }

  return [lo, hi];
}

function finalizeBoundingBox(
  rawMinX: number,
  rawMinY: number,
  rawMaxX: number,
  rawMaxY: number,
  minSpanNormalized = 0.01,
): BoundingBoxNormalized {
  const [minX, maxX] = expandAxisToMinSpan(rawMinX, rawMaxX, minSpanNormalized);
  const [minY, maxY] = expandAxisToMinSpan(rawMinY, rawMaxY, minSpanNormalized);
  const width = maxX - minX;
  const height = maxY - minY;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Computes the interior angle (in degrees, 0..180) at vertex B formed by segments BA and BC.
 */
export function computeJointAngleDeg(
  a: PoseLandmarkPoint,
  b: PoseLandmarkPoint,
  c: PoseLandmarkPoint,
): number | null {
  if (
    !a ||
    !b ||
    !c ||
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(c.x) ||
    !Number.isFinite(c.y)
  ) {
    return null;
  }

  const abX = a.x - b.x;
  const abY = a.y - b.y;
  const cbX = c.x - b.x;
  const cbY = c.y - b.y;

  const magAB = Math.hypot(abX, abY);
  const magCB = Math.hypot(cbX, cbY);
  if (!Number.isFinite(magAB) || !Number.isFinite(magCB) || magAB < 1e-5 || magCB < 1e-5) {
    return null;
  }

  const denom = magAB * magCB;
  if (!Number.isFinite(denom) || denom <= 0) return null;

  const dot = abX * cbX + abY * cbY;
  const cosTheta = clamp(dot / denom, -1, 1);
  const angle = (Math.acos(cosTheta) * 180) / Math.PI;
  return Number.isFinite(angle) ? angle : null;
}

function computeTorsoTiltDeg(landmarks: PoseLandmarkPoint[]): number | null {
  const ls = landmarks[11];
  const rs = landmarks[12];
  const lh = landmarks[23];
  const rh = landmarks[24];
  if (
    !isValidLandmark(ls) ||
    !isValidLandmark(rs) ||
    !isValidLandmark(lh) ||
    !isValidLandmark(rh)
  ) {
    return null;
  }

  const midShoulderX = (ls.x + rs.x) / 2;
  const midShoulderY = (ls.y + rs.y) / 2;
  const midHipX = (lh.x + rh.x) / 2;
  const midHipY = (lh.y + rh.y) / 2;

  const dx = midShoulderX - midHipX;
  const dy = midHipY - midShoulderY;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1e-5) return null;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

function computeHorizontalTiltDeg(
  leftPt: PoseLandmarkPoint | undefined,
  rightPt: PoseLandmarkPoint | undefined,
): number | null {
  if (!isValidLandmark(leftPt) || !isValidLandmark(rightPt)) return null;
  const dx = rightPt.x - leftPt.x;
  const dy = rightPt.y - leftPt.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1e-5) return null;

  // Normalize undirected line angle to (-90, 90] so facing camera (dx < 0) or away (dx > 0)
  // both report 0 deg when level instead of jumping by 180 deg.
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg <= -90) deg += 180;
  return deg;
}

function computeNeckBoundingBox(
  landmarks: PoseLandmarkPoint[],
): { box: BoundingBoxNormalized; confidence: number } | null {
  const ml = landmarks[9];
  const mr = landmarks[10];
  const ls = landmarks[11];
  const rs = landmarks[12];
  if (!isValidLandmark(ls) || !isValidLandmark(rs)) return null;

  const mlValid = isValidLandmark(ml);
  const mrValid = isValidLandmark(mr);
  const mouthY =
    mlValid && mrValid
      ? (ml.y + mr.y) / 2
      : mlValid
        ? ml.y
        : mrValid
          ? mr.y
          : Math.min(ls.y, rs.y) - 0.08;

  const shoulderY = (ls.y + rs.y) / 2;
  const centerX = (ls.x + rs.x) / 2;
  const shoulderSpan = Math.abs(rs.x - ls.x);
  const halfW = clamp(Math.max(0.06, shoulderSpan * 0.35), 0.05, 0.2);

  return {
    box: finalizeBoundingBox(
      centerX - halfW,
      Math.min(mouthY, shoulderY),
      centerX + halfW,
      Math.max(mouthY, shoulderY) + 0.02,
      0.02,
    ),
    confidence: (ls.visibility + rs.visibility) / 2,
  };
}

function computeRegionBoundingBox(
  landmarks: PoseLandmarkPoint[],
  indices: number[],
  paddingNormalized = 0.04,
  minSpanNormalized = 0.04,
): { box: BoundingBoxNormalized; confidence: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumVis = 0;
  let count = 0;

  for (const idx of indices) {
    const pt = landmarks[idx];
    if (!isValidLandmark(pt)) continue;
    minX = Math.min(minX, pt.x);
    minY = Math.min(minY, pt.y);
    maxX = Math.max(maxX, pt.x);
    maxY = Math.max(maxY, pt.y);
    sumVis += pt.visibility;
    count += 1;
  }

  if (count === 0) return null;

  const safePadding = Number.isFinite(paddingNormalized) ? Math.max(0, paddingNormalized) : 0.04;
  const effectivePad = indices.length === 1 ? Math.min(safePadding, 0.02) : safePadding;
  const safeMinSpan = Number.isFinite(minSpanNormalized) ? minSpanNormalized : 0.04;

  return {
    box: finalizeBoundingBox(
      minX - effectivePad,
      minY - effectivePad,
      maxX + effectivePad,
      maxY + effectivePad,
      safeMinSpan,
    ),
    confidence: sumVis / count,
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
  const safeLandmarks = Array.isArray(landmarks) ? landmarks : [];
  const safeInferenceMs = Number.isFinite(inferenceMs) ? Math.max(0, inferenceMs) : 0;

  const regions: Record<BodyPartId, BodyPartRegion | null> = {
    full_body: null,
    head: null,
    eyes: null,
    nose: null,
    mouth: null,
    left_ear: null,
    right_ear: null,
    neck: null,
    shoulders: null,
    torso: null,
    hips: null,
    left_arm: null,
    right_arm: null,
    left_elbow: null,
    right_elbow: null,
    left_wrist: null,
    right_wrist: null,
    left_hand: null,
    right_hand: null,
    left_leg: null,
    right_leg: null,
    left_knee: null,
    right_knee: null,
    left_foot: null,
    right_foot: null,
  };

  for (const def of BODY_PART_DEFINITIONS) {
    const computed =
      def.id === 'neck'
        ? computeNeckBoundingBox(safeLandmarks)
        : computeRegionBoundingBox(
            safeLandmarks,
            def.landmarks,
            paddingNormalized,
            def.minSpanNormalized ?? 0.04,
          );
    if (!computed) continue;

    let primaryAngleDeg: number | null = null;
    if (def.angleTriplet) {
      const [iA, iB, iC] = def.angleTriplet;
      const a = safeLandmarks[iA];
      const b = safeLandmarks[iB];
      const c = safeLandmarks[iC];
      if (isValidLandmark(a) && isValidLandmark(b) && isValidLandmark(c)) {
        primaryAngleDeg = computeJointAngleDeg(a, b, c);
      }
    } else if (def.id === 'torso') {
      primaryAngleDeg = computeTorsoTiltDeg(safeLandmarks);
    } else if (def.id === 'head') {
      primaryAngleDeg = computeHorizontalTiltDeg(safeLandmarks[7], safeLandmarks[8]);
    } else if (def.id === 'shoulders') {
      primaryAngleDeg = computeHorizontalTiltDeg(safeLandmarks[11], safeLandmarks[12]);
    } else if (def.id === 'hips') {
      primaryAngleDeg = computeHorizontalTiltDeg(safeLandmarks[23], safeLandmarks[24]);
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
    landmarks: safeLandmarks,
    regions,
    detectedAt: Date.now(),
    inferenceMs: safeInferenceMs,
  };
}

function computeWrappedAngleDelta(
  partId: BodyPartId,
  leftAngle: number,
  rightAngle: number,
  isJointInteriorAngle: boolean,
): number {
  if (isJointInteriorAngle) {
    return Math.abs(leftAngle - rightAngle);
  }
  if (partId === 'torso') {
    const raw = Math.abs(leftAngle - rightAngle) % 360;
    return raw > 180 ? 360 - raw : raw;
  }
  // Undirected line tilt (head, shoulders, hips) is periodic mod 180 deg.
  const raw = Math.abs(leftAngle - rightAngle) % 180;
  return raw > 90 ? 180 - raw : raw;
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
  const safeThreshold = Number.isFinite(thresholdPercent) ? thresholdPercent : 0;

  return BODY_PART_DEFINITIONS.map((def) => {
    const leftRegion = poseLeft?.regions[def.id] ?? null;
    const rightRegion = poseRight?.regions[def.id] ?? null;

    let angleDeltaDeg: number | null = null;
    const leftAngle = leftRegion?.primaryAngleDeg;
    const rightAngle = rightRegion?.primaryAngleDeg;
    if (
      typeof leftAngle === 'number' &&
      Number.isFinite(leftAngle) &&
      typeof rightAngle === 'number' &&
      Number.isFinite(rightAngle)
    ) {
      angleDeltaDeg = computeWrappedAngleDelta(
        def.id,
        leftAngle,
        rightAngle,
        Boolean(def.angleTriplet),
      );
    }

    let centroidShiftPx: number | null = null;
    if (leftRegion && rightRegion && refWidth > 0 && refHeight > 0) {
      const dx = (leftRegion.boundingBox.centerX - rightRegion.boundingBox.centerX) * refWidth;
      const dy = (leftRegion.boundingBox.centerY - rightRegion.boundingBox.centerY) * refHeight;
      if (Number.isFinite(dx) && Number.isFinite(dy)) {
        centroidShiftPx = Math.hypot(dx, dy);
      }
    }

    let regionDiffPercent: number | null = null;
    const activeBounds = rightRegion?.boundingBox ?? leftRegion?.boundingBox ?? null;
    if (leftBuffer && rightBuffer && activeBounds) {
      regionDiffPercent = computeRegionDiffPercent(
        leftBuffer,
        rightBuffer,
        activeBounds,
        safeThreshold,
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
