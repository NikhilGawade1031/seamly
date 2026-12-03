import type {
  BoundingBoxNormalized,
  PoseDetectionResult,
  PoseLandmarkPoint,
  SubjectMaskBuffer,
} from '../types';
import { clamp } from '../viewport/viewportMath';
import type { PixelBuffer } from './pixelDiffEngine';

const POSE_CAPSULE_SEGMENTS: ReadonlyArray<readonly [number, number, number]> = [
  // [startLandmark, endLandmark, radiusFractionOfMinDim]
  [11, 12, 0.055], // shoulders
  [23, 24, 0.055], // hips
  [11, 23, 0.065], // left torso
  [12, 24, 0.065], // right torso
  [11, 13, 0.045], // left upper arm
  [13, 15, 0.04],  // left forearm
  [12, 14, 0.045], // right upper arm
  [14, 16, 0.04],  // right forearm
  [23, 25, 0.052], // left thigh
  [25, 27, 0.042], // left shin
  [24, 26, 0.052], // right thigh
  [26, 28, 0.042], // right shin
];

function sanitizeDim(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function paintCapsule(
  data: Uint8Array,
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): void {
  const r = Math.max(1, radius);
  const rSq = r * r;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - r));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + r));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - r));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(ay, by) + r));

  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;

  for (let y = minY; y <= maxY; y += 1) {
    const rowBase = y * width;
    for (let x = minX; x <= maxX; x += 1) {
      let t = 0;
      if (abLenSq > 1e-6) {
        t = ((x - ax) * abx + (y - ay) * aby) / abLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const px = ax + abx * t;
      const py = ay + aby * t;
      const dx = x - px;
      const dy = y - py;
      if (dx * dx + dy * dy <= rSq) {
        data[rowBase + x] = 1;
      }
    }
  }
}

function paintPoseToMask(
  data: Uint8Array,
  width: number,
  height: number,
  landmarks: PoseLandmarkPoint[],
  paddingNormalized: number,
): boolean {
  if (landmarks.length === 0) return false;
  const minDim = Math.min(width, height);
  const padPx = clamp(paddingNormalized, 0, 0.25) * minDim;
  let painted = false;

  for (const [aIdx, bIdx, radiusFrac] of POSE_CAPSULE_SEGMENTS) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!a || !b || a.visibility < 0.25 || b.visibility < 0.25) continue;
    paintCapsule(
      data,
      width,
      height,
      a.x * width,
      a.y * height,
      b.x * width,
      b.y * height,
      radiusFrac * minDim + padPx,
    );
    painted = true;
  }

  // Head / nose landmark
  const nose = landmarks[0];
  if (nose && nose.visibility >= 0.25) {
    const headRadius = 0.065 * minDim + padPx;
    paintCapsule(
      data,
      width,
      height,
      nose.x * width,
      nose.y * height,
      nose.x * width,
      nose.y * height,
      headRadius,
    );
    painted = true;
  }

  // Fill torso quad centroid connectivity if shoulders & hips are visible
  const ls = landmarks[11];
  const rs = landmarks[12];
  const lh = landmarks[23];
  const rh = landmarks[24];
  if (
    ls &&
    rs &&
    lh &&
    rh &&
    ls.visibility >= 0.25 &&
    rs.visibility >= 0.25 &&
    lh.visibility >= 0.25 &&
    rh.visibility >= 0.25
  ) {
    const midTopX = ((ls.x + rs.x) * 0.5) * width;
    const midTopY = ((ls.y + rs.y) * 0.5) * height;
    const midBotX = ((lh.x + rh.x) * 0.5) * width;
    const midBotY = ((lh.y + rh.y) * 0.5) * height;
    const torsoRadius = Math.max(
      0.06 * minDim,
      Math.hypot((rs.x - ls.x) * width, (rs.y - ls.y) * height) * 0.45,
    ) + padPx;
    paintCapsule(data, width, height, midTopX, midTopY, midBotX, midBotY, torsoRadius);
    painted = true;
  }

  return painted;
}

/**
 * Builds a binary subject mask from normalized bounding boxes.
 */
export function createSubjectMaskFromBoxes(
  width: number,
  height: number,
  boxes: BoundingBoxNormalized[],
  paddingNormalized = 0.02,
): SubjectMaskBuffer {
  const w = sanitizeDim(width);
  const h = sanitizeDim(height);
  const data = new Uint8Array(w * h);
  if (w === 0 || h === 0 || boxes.length === 0) {
    return { width: w, height: h, data };
  }

  const pad = clamp(paddingNormalized, 0, 0.25);
  for (const box of boxes) {
    const x0 = Math.max(0, Math.floor(clamp(box.minX - pad, 0, 1) * w));
    const x1 = Math.min(w, Math.ceil(clamp(box.maxX + pad, 0, 1) * w));
    const y0 = Math.max(0, Math.floor(clamp(box.minY - pad, 0, 1) * h));
    const y1 = Math.min(h, Math.ceil(clamp(box.maxY + pad, 0, 1) * h));
    for (let y = y0; y < y1; y += 1) {
      data.fill(1, y * w + x0, y * w + x1);
    }
  }

  return { width: w, height: h, data };
}

/**
 * Builds a union silhouette capsule mask from detected Before and After MediaPipe poses.
 * Returns null if neither pose has visible landmarks.
 */
export function createSubjectMaskFromPoses(
  width: number,
  height: number,
  poseLeft: PoseDetectionResult | null,
  poseRight: PoseDetectionResult | null,
  paddingNormalized = 0.03,
): SubjectMaskBuffer | null {
  const w = sanitizeDim(width);
  const h = sanitizeDim(height);
  if (w === 0 || h === 0) return null;

  const data = new Uint8Array(w * h);
  const paintedLeft = poseLeft
    ? paintPoseToMask(data, w, h, poseLeft.landmarks, paddingNormalized)
    : false;
  const paintedRight = poseRight
    ? paintPoseToMask(data, w, h, poseRight.landmarks, paddingNormalized)
    : false;

  if (!paintedLeft && !paintedRight) {
    return null;
  }

  return { width: w, height: h, data };
}

/**
 * Builds a subject mask from opaque/non-transparent foreground pixels in an RGBA buffer.
 */
export function createSubjectMaskFromAlpha(
  buffer: PixelBuffer,
  minAlpha = 16,
): SubjectMaskBuffer {
  const w = sanitizeDim(buffer.width);
  const h = sanitizeDim(buffer.height);
  const total = w * h;
  const data = new Uint8Array(total);
  const threshold = Number.isFinite(minAlpha) ? Math.max(0, Math.min(255, minAlpha)) : 16;

  const src = buffer.data;
  const len = src.length;
  for (let p = 0; p < total; p += 1) {
    const aIdx = p * 4 + 3;
    if (aIdx >= len) break;
    if (src[aIdx] >= threshold) {
      data[p] = 1;
    }
  }

  return { width: w, height: h, data };
}
