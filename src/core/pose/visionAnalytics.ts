import type {
  FaceSymmetryMetrics,
  PoseDetectionResult,
  PoseLandmarkPoint,
  SilhouetteComparisonStats,
  SilhouetteMask,
} from '../types';
import { clamp } from '../viewport/viewportMath';
import { classifyPoseLandmarks } from './bodyPartClassifier';

function sanitizeDim(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function sampleMaskBit(mask: SilhouetteMask, x: number, y: number, refW: number, refH: number): number {
  if (mask.width <= 0 || mask.height <= 0) return 0;
  const mx = mask.width === refW ? x : Math.min(mask.width - 1, Math.floor((x / refW) * mask.width));
  const my = mask.height === refH ? y : Math.min(mask.height - 1, Math.floor((y / refH) * mask.height));
  const idx = my * mask.width + mx;
  return idx < mask.data.length && mask.data[idx] > 0 ? 1 : 0;
}

/**
 * Converts a MediaPipe Float32 confidence mask into a binary foreground SilhouetteMask.
 */
export function thresholdConfidenceMask(
  floatMask: Float32Array,
  width: number,
  height: number,
  threshold = 0.5,
): SilhouetteMask {
  const w = sanitizeDim(width);
  const h = sanitizeDim(height);
  const total = w * h;
  const data = new Uint8Array(total);
  const safeThreshold = Number.isFinite(threshold) ? clamp(threshold, 0, 1) : 0.5;
  const limit = Math.min(total, floatMask.length);

  for (let i = 0; i < limit; i += 1) {
    const val = floatMask[i];
    if (Number.isFinite(val) && val >= safeThreshold) {
      data[i] = 1;
    }
  }

  return { width: w, height: h, data };
}

/**
 * Computes Intersection over Union (IoU %), growth (B \ A), and shrinkage (A \ B)
 * between two foreground silhouette masks.
 */
export function computeSilhouetteIoU(
  leftMask: SilhouetteMask | null | undefined,
  rightMask: SilhouetteMask | null | undefined,
): SilhouetteComparisonStats | null {
  if (!leftMask || !rightMask) return null;
  const lw = sanitizeDim(leftMask.width);
  const lh = sanitizeDim(leftMask.height);
  const rw = sanitizeDim(rightMask.width);
  const rh = sanitizeDim(rightMask.height);
  const refW = Math.max(lw, rw);
  const refH = Math.max(lh, rh);
  if (lw === 0 || lh === 0 || rw === 0 || rh === 0 || refW === 0 || refH === 0) {
    return null;
  }

  let intersectionPixels = 0;
  let unionPixels = 0;
  let growthPixels = 0;
  let shrinkagePixels = 0;

  const sameSize = lw === rw && lh === rh;
  if (sameSize) {
    const total = refW * refH;
    const lData = leftMask.data;
    const rData = rightMask.data;
    const limit = Math.min(total, lData.length, rData.length);
    for (let i = 0; i < limit; i += 1) {
      const a = lData[i] > 0 ? 1 : 0;
      const b = rData[i] > 0 ? 1 : 0;
      if (a && b) {
        intersectionPixels += 1;
        unionPixels += 1;
      } else if (b && !a) {
        growthPixels += 1;
        unionPixels += 1;
      } else if (a && !b) {
        shrinkagePixels += 1;
        unionPixels += 1;
      }
    }
  } else {
    for (let y = 0; y < refH; y += 1) {
      for (let x = 0; x < refW; x += 1) {
        const a = sampleMaskBit(leftMask, x, y, refW, refH);
        const b = sampleMaskBit(rightMask, x, y, refW, refH);
        if (a && b) {
          intersectionPixels += 1;
          unionPixels += 1;
        } else if (b && !a) {
          growthPixels += 1;
          unionPixels += 1;
        } else if (a && !b) {
          shrinkagePixels += 1;
          unionPixels += 1;
        }
      }
    }
  }

  const iouPercent = unionPixels > 0 ? (intersectionPixels / unionPixels) * 100 : 0;
  const growthPercent = unionPixels > 0 ? (growthPixels / unionPixels) * 100 : 0;
  const shrinkagePercent = unionPixels > 0 ? (shrinkagePixels / unionPixels) * 100 : 0;

  return {
    iouPercent,
    intersectionPixels,
    unionPixels,
    growthPixels,
    shrinkagePixels,
    growthPercent,
    shrinkagePercent,
  };
}

/**
 * Generates an RGBA contour overlay highlighting silhouette growth (After > Before)
 * and shrinkage (Before > After) while keeping matched regions transparent.
 */
export function buildSilhouetteContourOverlay(
  leftMask: SilhouetteMask | null | undefined,
  rightMask: SilhouetteMask | null | undefined,
  colors: {
    growthRgba: [number, number, number, number];
    shrinkageRgba: [number, number, number, number];
    overlapRgba?: [number, number, number, number];
  },
): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (!leftMask || !rightMask) return null;
  const lw = sanitizeDim(leftMask.width);
  const lh = sanitizeDim(leftMask.height);
  const rw = sanitizeDim(rightMask.width);
  const rh = sanitizeDim(rightMask.height);
  const width = Math.max(lw, rw);
  const height = Math.max(lh, rh);
  if (lw === 0 || lh === 0 || rw === 0 || rh === 0 || width === 0 || height === 0) {
    return null;
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const [gr, gg, gb, ga] = colors.growthRgba;
  const [sr, sg, sb, sa] = colors.shrinkageRgba;
  const overlap = colors.overlapRgba;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = sampleMaskBit(leftMask, x, y, width, height);
      const b = sampleMaskBit(rightMask, x, y, width, height);
      const outIdx = (y * width + x) * 4;
      if (b && !a) {
        data[outIdx] = gr;
        data[outIdx + 1] = gg;
        data[outIdx + 2] = gb;
        data[outIdx + 3] = ga;
      } else if (a && !b) {
        data[outIdx] = sr;
        data[outIdx + 1] = sg;
        data[outIdx + 2] = sb;
        data[outIdx + 3] = sa;
      } else if (a && b && overlap) {
        data[outIdx] = overlap[0];
        data[outIdx + 1] = overlap[1];
        data[outIdx + 2] = overlap[2];
        data[outIdx + 3] = overlap[3];
      }
    }
  }

  return { width, height, data };
}

function dist2D(a: PoseLandmarkPoint, b: PoseLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes facial symmetry and alignment metrics from 468-point MediaPipe FaceLandmarker landmarks.
 */
export function computeFaceSymmetryMetrics(
  landmarks: PoseLandmarkPoint[],
): FaceSymmetryMetrics | null {
  if (!landmarks || landmarks.length < 387) {
    return null;
  }

  // Eye aspect ratios (vertical / horizontal span)
  const leftEyeH = dist2D(landmarks[159], landmarks[145]);
  const leftEyeW = Math.max(1e-5, dist2D(landmarks[33], landmarks[133]));
  const eyeOpennessLeft = leftEyeH / leftEyeW;

  const rightEyeH = dist2D(landmarks[386], landmarks[374]);
  const rightEyeW = Math.max(1e-5, dist2D(landmarks[362], landmarks[263]));
  const eyeOpennessRight = rightEyeH / rightEyeW;

  const maxEye = Math.max(eyeOpennessLeft, eyeOpennessRight, 1e-4);
  const eyeSymmetryPercent = clamp(
    (1 - Math.abs(eyeOpennessLeft - eyeOpennessRight) / maxEye) * 100,
    0,
    100,
  );

  // Brow vertical offset relative to corresponding upper eyelid
  const leftBrowLift = Math.abs(landmarks[159].y - landmarks[105].y);
  const rightBrowLift = Math.abs(landmarks[386].y - landmarks[334].y);
  const browHeightDeltaNorm = Math.abs(leftBrowLift - rightBrowLift);

  // Mouth width and horizontal tilt
  const mouthL = landmarks[61];
  const mouthR = landmarks[291];
  const mouthWidthNorm = dist2D(mouthL, mouthR);
  const mouthTiltDeg = Math.abs(
    (Math.atan2(mouthR.y - mouthL.y, Math.max(1e-5, mouthR.x - mouthL.x)) * 180) / Math.PI,
  );

  const tiltScore = clamp(100 - mouthTiltDeg * 2, 0, 100);
  const browScore = clamp(100 - browHeightDeltaNorm * 1000, 0, 100);
  const overallSymmetryPercent = clamp(
    eyeSymmetryPercent * 0.45 + tiltScore * 0.35 + browScore * 0.2,
    0,
    100,
  );

  return {
    eyeOpennessLeft,
    eyeOpennessRight,
    eyeSymmetryPercent,
    browHeightDeltaNorm,
    mouthWidthNorm,
    mouthTiltDeg,
    overallSymmetryPercent,
  };
}

/**
 * Computes thumb-to-pinky angular spread in degrees around the wrist landmark (index 0).
 */
export function computeHandSpreadDeg(landmarks: PoseLandmarkPoint[]): number {
  if (!landmarks || landmarks.length < 21) return 0;
  const wrist = landmarks[0];
  const thumb = landmarks[4];
  const pinky = landmarks[20];
  const vx = thumb.x - wrist.x;
  const vy = thumb.y - wrist.y;
  const wx = pinky.x - wrist.x;
  const wy = pinky.y - wrist.y;
  const mag = Math.hypot(vx, vy) * Math.hypot(wx, wy);
  if (mag < 1e-6) return 0;
  const cos = clamp((vx * wx + vy * wy) / mag, -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Switches the active subject inside a multi-person PoseDetectionResult and re-classifies its regions.
 */
export function selectPoseSubject(
  result: PoseDetectionResult,
  subjectIndex: number,
  paddingNormalized = 0.04,
): PoseDetectionResult {
  const poses = result.allPoses && result.allPoses.length > 0 ? result.allPoses : [result.landmarks];
  const safeIdx = Math.max(0, Math.min(poses.length - 1, Math.floor(subjectIndex)));
  const selectedLandmarks = poses[safeIdx];
  const reclassified = classifyPoseLandmarks(
    result.slot,
    selectedLandmarks,
    result.inferenceMs,
    paddingNormalized,
  );
  return {
    ...reclassified,
    allPoses: poses,
    selectedPoseIndex: safeIdx,
    segmentationMask: result.segmentationMask ?? null,
  };
}

function poseCentroid(landmarks: PoseLandmarkPoint[]): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const lm of landmarks) {
    if (!lm || lm.visibility < 0.25) continue;
    sx += lm.x;
    sy += lm.y;
    count += 1;
  }
  if (count === 0) return { x: 0.5, y: 0.5 };
  return { x: sx / count, y: sy / count };
}

/**
 * Pairs multi-person detections across Before and After images by nearest pose centroid.
 */
export function matchPoseSubjects(
  leftPoses: PoseLandmarkPoint[][],
  rightPoses: PoseLandmarkPoint[][],
): Array<{ leftIndex: number; rightIndex: number }> {
  if (leftPoses.length === 0 || rightPoses.length === 0) return [];
  const leftCentroids = leftPoses.map(poseCentroid);
  const rightCentroids = rightPoses.map(poseCentroid);
  const usedRight = new Set<number>();
  const pairs: Array<{ leftIndex: number; rightIndex: number }> = [];

  for (let li = 0; li < leftCentroids.length; li += 1) {
    let bestRi = -1;
    let bestDist = Infinity;
    for (let ri = 0; ri < rightCentroids.length; ri += 1) {
      if (usedRight.has(ri)) continue;
      const d = Math.hypot(
        leftCentroids[li].x - rightCentroids[ri].x,
        leftCentroids[li].y - rightCentroids[ri].y,
      );
      if (d < bestDist) {
        bestDist = d;
        bestRi = ri;
      }
    }
    if (bestRi >= 0) {
      usedRight.add(bestRi);
      pairs.push({ leftIndex: li, rightIndex: bestRi });
    }
  }

  return pairs;
}
