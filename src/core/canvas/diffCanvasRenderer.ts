import { applyAlignmentToCanvasContext } from '../alignment/imageAlignment';
import type {
  BodyPartId,
  ComparisonMode,
  FaceDetectionResult,
  HandDetectionResult,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  ProtractorMeasurement,
  ReviewPin,
  RightAlignmentTransform,
  RulerMeasurement,
  SplitOrientation,
  ViewportTransform,
  VisionMode,
} from '../types';

export interface CanvasPaletteTokens {
  canvas?: string;
  poseA: string;
  poseB: string;
  poseActive: string;
  dividerWhite: string;
  dividerBlack: string;
}

export interface AlignedDrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderSceneParams {
  ctx: CanvasRenderingContext2D;
  viewportWidth: number;
  viewportHeight: number;
  dpr: number;
  leftImage: LoadedImageAsset | null;
  rightImage: LoadedImageAsset | null;
  isAutoAligned?: boolean;
  crispPixelGrid?: boolean;
  isStackedSide?: boolean;
  splitOrientation?: SplitOrientation;
  rightOffset?: ImageCoordinate | Partial<RightAlignmentTransform>;
  anchorSnapLeft?: ImageCoordinate | null;
  lockedPixelCoord?: ImageCoordinate | null;
  transform: ViewportTransform;
  rightTransform?: ViewportTransform;
  mode: ComparisonMode;
  splitRatio: number;
  fadeAlpha: number;
  flickerShowRight: boolean;
  diffCanvas: HTMLCanvasElement | null;
  invertCanvas?: HTMLCanvasElement | null;
  soloDiff?: boolean;
  diffOpacity: number;
  showPoseOverlay: boolean;
  visionMode?: VisionMode;
  poseLeft: PoseDetectionResult | null;
  poseRight: PoseDetectionResult | null;
  faceLeft?: FaceDetectionResult | null;
  faceRight?: FaceDetectionResult | null;
  handLeft?: HandDetectionResult | null;
  handRight?: HandDetectionResult | null;
  silhouetteCanvas?: HTMLCanvasElement | null;
  showSilhouetteOverlay?: boolean;
  rulers?: RulerMeasurement[];
  protractors?: ProtractorMeasurement[];
  activeMeasurePoints?: ImageCoordinate[];
  cursorMeasurePoint?: ImageCoordinate | null;
  reviewPins?: ReviewPin[];
  activePinId?: string | null;
  activeBodyPart: BodyPartId | null;
  palette: CanvasPaletteTokens;
}

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const FACE_KEY_CHAINS: ReadonlyArray<readonly number[]> = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 33], // Left eye
  [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398, 362], // Right eye
  [70, 63, 105, 66, 107], // Left brow
  [336, 296, 334, 293, 300], // Right brow
  [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61], // Outer lips
];

/**
 * Standard MediaPipe Pose 33-landmark bone connections for skeleton rendering.
 */
export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 7],
  [0, 4], [4, 5], [5, 6], [6, 8],
  [9, 10],
  [11, 12],
  [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
];

/**
 * Reads CSS theme tokens once from the host element so the Canvas renderer stays decoupled from hardcoded colors.
 */
export function resolveCanvasPalette(element: HTMLElement): CanvasPaletteTokens {
  const styles = getComputedStyle(element);
  return {
    canvas: styles.getPropertyValue('--color-canvas').trim() || 'Canvas',
    poseA: styles.getPropertyValue('--color-pose-a').trim() || '#38bdf8',
    poseB: styles.getPropertyValue('--color-pose-b').trim() || '#fb923c',
    poseActive: styles.getPropertyValue('--color-pose-active').trim() || '#f4f4f6',
    dividerWhite: styles.getPropertyValue('--color-divider-white').trim() || '#ffffff',
    dividerBlack: styles.getPropertyValue('--color-divider-black').trim() || '#000000',
  };
}

function clamp01(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function isValidTransform(transform: ViewportTransform): boolean {
  return (
    Number.isFinite(transform.zoom) &&
    transform.zoom > 0 &&
    Number.isFinite(transform.panX) &&
    Number.isFinite(transform.panY)
  );
}

/**
 * Computes a centered proportional rectangle inside (refW x refH) so mismatched image resolutions
 * align visually without ever downsampling or mutating the native ImageBitmap.
 */
export function computeAlignedDrawRect(
  imageWidth: number,
  imageHeight: number,
  refWidth: number,
  refHeight: number,
): AlignedDrawRect {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    !Number.isFinite(refWidth) ||
    !Number.isFinite(refHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    refWidth <= 0 ||
    refHeight <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  if (imageWidth === refWidth && imageHeight === refHeight) {
    return { x: 0, y: 0, width: imageWidth, height: imageHeight };
  }
  const scale = Math.min(refWidth / imageWidth, refHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    x: (refWidth - width) / 2,
    y: (refHeight - height) / 2,
    width,
    height,
  };
}

function drawBitmapWithTransform(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap | HTMLCanvasElement,
  transform: ViewportTransform,
  alpha = 1,
  drawRect?: AlignedDrawRect,
  crispPixelGrid = false,
  offset?: ImageCoordinate | Partial<RightAlignmentTransform>,
): void {
  const safeAlpha = clamp01(alpha, 1);
  if (safeAlpha <= 0 || !isValidTransform(transform)) return;
  if (bitmap.width <= 0 || bitmap.height <= 0) return;
  if (drawRect && (drawRect.width <= 0 || drawRect.height <= 0)) return;

  const cx = drawRect ? drawRect.x + drawRect.width * 0.5 : bitmap.width * 0.5;
  const cy = drawRect ? drawRect.y + drawRect.height * 0.5 : bitmap.height * 0.5;

  ctx.save();
  ctx.globalAlpha = safeAlpha;
  ctx.imageSmoothingEnabled = !(crispPixelGrid && transform.zoom >= 8);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  applyAlignmentToCanvasContext(ctx, cx, cy, offset);
  if (drawRect) {
    ctx.drawImage(bitmap, drawRect.x, drawRect.y, drawRect.width, drawRect.height);
  } else {
    ctx.drawImage(bitmap, 0, 0);
  }
  ctx.restore();
}

function drawPixelGridAndLock(
  ctx: CanvasRenderingContext2D,
  transform: ViewportTransform,
  viewportWidth: number,
  viewportHeight: number,
  imageWidth: number,
  imageHeight: number,
  crispPixelGrid: boolean,
  lockedPixelCoord: ImageCoordinate | null | undefined,
  accentColor: string,
): void {
  if (imageWidth <= 0 || imageHeight <= 0 || !isValidTransform(transform)) return;

  if (crispPixelGrid && transform.zoom >= 8) {
    const minImgX = Math.max(0, Math.floor(-transform.panX / transform.zoom));
    const maxImgX = Math.min(imageWidth, Math.ceil((viewportWidth - transform.panX) / transform.zoom));
    const minImgY = Math.max(0, Math.floor(-transform.panY / transform.zoom));
    const maxImgY = Math.min(imageHeight, Math.ceil((viewportHeight - transform.panY) / transform.zoom));

    if (maxImgX >= minImgX && maxImgY >= minImgY) {
      const startLineY = Math.max(0, minImgY * transform.zoom + transform.panY);
      const endLineY = Math.min(viewportHeight, maxImgY * transform.zoom + transform.panY);
      const startLineX = Math.max(0, minImgX * transform.zoom + transform.panX);
      const endLineX = Math.min(viewportWidth, maxImgX * transform.zoom + transform.panX);

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = minImgX; x <= maxImgX; x += 1) {
        const sx = Math.round(x * transform.zoom + transform.panX) + 0.5;
        ctx.moveTo(sx, startLineY);
        ctx.lineTo(sx, endLineY);
      }
      for (let y = minImgY; y <= maxImgY; y += 1) {
        const sy = Math.round(y * transform.zoom + transform.panY) + 0.5;
        ctx.moveTo(startLineX, sy);
        ctx.lineTo(endLineX, sy);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  if (
    lockedPixelCoord &&
    Number.isFinite(lockedPixelCoord.x) &&
    Number.isFinite(lockedPixelCoord.y) &&
    lockedPixelCoord.x >= 0 &&
    lockedPixelCoord.y >= 0 &&
    lockedPixelCoord.x < imageWidth &&
    lockedPixelCoord.y < imageHeight
  ) {
    const sx = lockedPixelCoord.x * transform.zoom + transform.panX;
    const sy = lockedPixelCoord.y * transform.zoom + transform.panY;
    const size = Math.max(6, transform.zoom);
    const boxX = transform.zoom >= 6 ? sx : sx + transform.zoom / 2 - size / 2;
    const boxY = transform.zoom >= 6 ? sy : sy + transform.zoom / 2 - size / 2;

    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxX, boxY, size, size);
    ctx.restore();
  }
}

function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  pose: PoseDetectionResult,
  image: LoadedImageAsset,
  transform: ViewportTransform,
  color: string,
  activeColor: string,
  activeBodyPart: BodyPartId | null,
  slot: ImageSlotId,
  drawRect?: AlignedDrawRect,
  offset?: ImageCoordinate | Partial<RightAlignmentTransform>,
): void {
  if (!isValidTransform(transform)) return;

  const dw = drawRect?.width ?? image.width;
  const dh = drawRect?.height ?? image.height;
  if (dw <= 0 || dh <= 0) return;

  const activeRegion = activeBodyPart ? pose.regions[activeBodyPart] : null;
  const activeSet = new Set(activeRegion?.landmarkIndices ?? []);

  const ox = drawRect?.x ?? 0;
  const oy = drawRect?.y ?? 0;
  const cx = ox + dw * 0.5;
  const cy = oy + dh * 0.5;

  ctx.save();
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  applyAlignmentToCanvasContext(ctx, cx, cy, offset);

  const lineWidth = 1.75 / transform.zoom;
  const pointRadius = 3.5 / transform.zoom;

  // Draw bone connections for unselected subjects softly if multiple people detected
  const allPoses = pose.allPoses;
  const selectedIdx = pose.selectedPoseIndex ?? 0;
  if (allPoses && allPoses.length > 1) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth * 0.85;
    ctx.globalAlpha = 0.25;
    for (let pi = 0; pi < allPoses.length; pi += 1) {
      if (pi === selectedIdx) continue;
      const other = allPoses[pi];
      for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
        const a = other[startIdx];
        const b = other[endIdx];
        if (!a || !b || a.visibility < 0.25 || b.visibility < 0.25) continue;
        ctx.beginPath();
        ctx.moveTo(ox + a.x * dw, oy + a.y * dh);
        ctx.lineTo(ox + b.x * dw, oy + b.y * dh);
        ctx.stroke();
      }
    }
  }

  // Draw bone connections
  ctx.lineCap = 'round';
  for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
    const a = pose.landmarks[startIdx];
    const b = pose.landmarks[endIdx];
    if (
      !a ||
      !b ||
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      a.visibility < 0.25 ||
      b.visibility < 0.25
    ) {
      continue;
    }

    const isHighlighted = activeSet.has(startIdx) && activeSet.has(endIdx);
    ctx.strokeStyle = isHighlighted ? activeColor : color;
    ctx.globalAlpha = activeBodyPart && !isHighlighted ? 0.35 : 0.88;
    ctx.lineWidth = isHighlighted ? lineWidth * 1.45 : lineWidth;

    ctx.beginPath();
    ctx.moveTo(ox + a.x * dw, oy + a.y * dh);
    ctx.lineTo(ox + b.x * dw, oy + b.y * dh);
    ctx.stroke();
  }

  // Draw landmark joints
  for (let i = 0; i < pose.landmarks.length; i += 1) {
    const lm = pose.landmarks[i];
    if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y) || lm.visibility < 0.25) continue;

    const isHighlighted = activeSet.has(i);
    ctx.globalAlpha = activeBodyPart && !isHighlighted ? 0.4 : 0.95;
    ctx.fillStyle = isHighlighted ? activeColor : color;

    ctx.beginPath();
    ctx.arc(
      ox + lm.x * dw,
      oy + lm.y * dh,
      isHighlighted ? pointRadius * 1.3 : pointRadius,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Draw active body-part bounding box
  if (activeRegion) {
    const { minX, minY, width, height } = activeRegion.boundingBox;
    if (
      Number.isFinite(minX) &&
      Number.isFinite(minY) &&
      Number.isFinite(width) &&
      Number.isFinite(height)
    ) {
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 / transform.zoom;
      ctx.setLineDash([6 / transform.zoom, 4 / transform.zoom]);
      ctx.strokeRect(ox + minX * dw, oy + minY * dh, width * dw, height * dh);
      ctx.setLineDash([]);

      // Small tag above bounding box
      const tagFontSize = Math.max(10, 12 / transform.zoom);
      ctx.font = `500 ${tagFontSize}px Inter, system-ui, sans-serif`;
      const tagText = `${slot === 'left' ? 'A' : 'B'}: ${activeRegion.label}`;
      ctx.fillStyle = color;
      ctx.fillText(tagText, ox + minX * dw, Math.max(tagFontSize, oy + minY * dh - 6 / transform.zoom));
    }
  }

  ctx.restore();
}

function drawFaceOverlay(
  ctx: CanvasRenderingContext2D,
  face: FaceDetectionResult,
  image: LoadedImageAsset,
  transform: ViewportTransform,
  color: string,
  drawRect?: AlignedDrawRect,
  offset?: ImageCoordinate | Partial<RightAlignmentTransform>,
): void {
  if (!isValidTransform(transform) || face.faces.length === 0) return;
  const dw = drawRect?.width ?? image.width;
  const dh = drawRect?.height ?? image.height;
  if (dw <= 0 || dh <= 0) return;

  const ox = drawRect?.x ?? 0;
  const oy = drawRect?.y ?? 0;
  const cx = ox + dw * 0.5;
  const cy = oy + dh * 0.5;

  ctx.save();
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  applyAlignmentToCanvasContext(ctx, cx, cy, offset);

  const lineWidth = 1.25 / transform.zoom;
  const pointRadius = 1.4 / transform.zoom;

  for (const landmarks of face.faces) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.globalAlpha = 0.85;
    for (const chain of FACE_KEY_CHAINS) {
      ctx.beginPath();
      let started = false;
      for (const idx of chain) {
        const lm = landmarks[idx];
        if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
        const px = ox + lm.x * dw;
        const py = oy + lm.y * dh;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if (started) ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < landmarks.length; i += 3) {
      const lm = landmarks[i];
      if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
      ctx.beginPath();
      ctx.arc(ox + lm.x * dw, oy + lm.y * dh, pointRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawHandOverlay(
  ctx: CanvasRenderingContext2D,
  hand: HandDetectionResult,
  image: LoadedImageAsset,
  transform: ViewportTransform,
  color: string,
  drawRect?: AlignedDrawRect,
  offset?: ImageCoordinate | Partial<RightAlignmentTransform>,
): void {
  if (!isValidTransform(transform) || hand.hands.length === 0) return;
  const dw = drawRect?.width ?? image.width;
  const dh = drawRect?.height ?? image.height;
  if (dw <= 0 || dh <= 0) return;

  const ox = drawRect?.x ?? 0;
  const oy = drawRect?.y ?? 0;
  const cx = ox + dw * 0.5;
  const cy = oy + dh * 0.5;

  ctx.save();
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  applyAlignmentToCanvasContext(ctx, cx, cy, offset);

  const lineWidth = 1.6 / transform.zoom;
  const pointRadius = 3 / transform.zoom;

  for (const item of hand.hands) {
    const lms = item.landmarks;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.globalAlpha = 0.88;
    for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
      const a = lms[aIdx];
      const b = lms[bIdx];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(ox + a.x * dw, oy + a.y * dh);
      ctx.lineTo(ox + b.x * dw, oy + b.y * dh);
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.globalAlpha = 0.95;
    for (const lm of lms) {
      ctx.beginPath();
      ctx.arc(ox + lm.x * dw, oy + lm.y * dh, pointRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawActiveVisionOverlay(
  ctx: CanvasRenderingContext2D,
  visionMode: VisionMode,
  image: LoadedImageAsset,
  transform: ViewportTransform,
  poseColor: string,
  activeColor: string,
  activeBodyPart: BodyPartId | null,
  slot: ImageSlotId,
  pose: PoseDetectionResult | null,
  face: FaceDetectionResult | null | undefined,
  hand: HandDetectionResult | null | undefined,
  drawRect?: AlignedDrawRect,
  offset?: ImageCoordinate | Partial<RightAlignmentTransform>,
): void {
  if (visionMode === 'face') {
    if (face) drawFaceOverlay(ctx, face, image, transform, poseColor, drawRect, offset);
    return;
  }
  if (visionMode === 'hand') {
    if (hand) drawHandOverlay(ctx, hand, image, transform, poseColor, drawRect, offset);
    return;
  }
  if (pose) {
    drawPoseOverlay(ctx, pose, image, transform, poseColor, activeColor, activeBodyPart, slot, drawRect, offset);
  }
}

function renderClippedSlotPane(
  ctx: CanvasRenderingContext2D,
  clipX: number,
  clipY: number,
  clipW: number,
  clipH: number,
  viewportWidth: number,
  viewportHeight: number,
  refWidth: number,
  refHeight: number,
  image: LoadedImageAsset | null,
  transform: ViewportTransform,
  drawRect: AlignedDrawRect | undefined,
  crispPixelGrid: boolean,
  offset: ImageCoordinate | Partial<RightAlignmentTransform> | undefined,
  showPoseOverlay: boolean,
  visionMode: VisionMode,
  pose: PoseDetectionResult | null,
  face: FaceDetectionResult | null | undefined,
  hand: HandDetectionResult | null | undefined,
  poseColor: string,
  activeColor: string,
  activeBodyPart: BodyPartId | null,
  slot: ImageSlotId,
  lockedPixelCoord: ImageCoordinate | null | undefined,
  silhouetteCanvas?: HTMLCanvasElement | null,
  showSilhouetteOverlay?: boolean,
): void {
  if (clipW <= 0 || clipH <= 0) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(clipX, clipY, clipW, clipH);
  ctx.clip();
  if (image) {
    drawBitmapWithTransform(ctx, image.bitmap, transform, 1, drawRect, crispPixelGrid, offset);
    if (showSilhouetteOverlay && silhouetteCanvas) {
      drawBitmapWithTransform(ctx, silhouetteCanvas, transform, 0.72, undefined, crispPixelGrid);
    }
    if (showPoseOverlay) {
      drawActiveVisionOverlay(
        ctx,
        visionMode,
        image,
        transform,
        poseColor,
        activeColor,
        activeBodyPart,
        slot,
        pose,
        face,
        hand,
        drawRect,
        offset,
      );
    }
    drawPixelGridAndLock(
      ctx,
      transform,
      viewportWidth,
      viewportHeight,
      refWidth,
      refHeight,
      crispPixelGrid,
      lockedPixelCoord,
      activeColor,
    );
  }
  ctx.restore();
}

function drawScreenBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bgColor: string,
  fgColor: string,
): void {
  ctx.font = '600 11px Inter, system-ui, sans-serif';
  const textWidth = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * 6;
  const padX = 6;
  const boxW = textWidth + padX * 2;
  const boxH = 18;
  const rx = cx - boxW / 2;
  const ry = cy - boxH / 2;

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, boxW, boxH, 5);
  } else {
    ctx.rect(rx, ry, boxW, boxH);
  }
  ctx.fill();

  ctx.fillStyle = fgColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy);
}

function drawMeasurementsAndPins(
  ctx: CanvasRenderingContext2D,
  transform: ViewportTransform,
  palette: CanvasPaletteTokens,
  rulers: RulerMeasurement[],
  protractors: ProtractorMeasurement[],
  activeMeasurePoints: ImageCoordinate[],
  cursorMeasurePoint: ImageCoordinate | null,
  reviewPins: ReviewPin[],
  activePinId: string | null,
): void {
  if (!isValidTransform(transform)) return;
  const hasContent =
    rulers.length > 0 ||
    protractors.length > 0 ||
    activeMeasurePoints.length > 0 ||
    reviewPins.length > 0;
  if (!hasContent) return;

  const toScreen = (pt: ImageCoordinate) => ({
    x: pt.x * transform.zoom + transform.panX,
    y: pt.y * transform.zoom + transform.panY,
  });
  const badgeBg = palette.canvas || 'Canvas';

  ctx.save();
  // Rulers
  for (const r of rulers) {
    const sa = toScreen(r.a);
    const sb = toScreen(r.b);
    ctx.strokeStyle = palette.poseA;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sb.x, sb.y);
    ctx.stroke();

    ctx.fillStyle = palette.poseA;
    for (const pt of [sa, sb]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawScreenBadge(
      ctx,
      `${r.distancePx.toFixed(1)} px`,
      (sa.x + sb.x) / 2,
      (sa.y + sb.y) / 2 - 14,
      badgeBg,
      palette.poseActive,
    );
  }

  // Protractors
  for (const p of protractors) {
    const sa = toScreen(p.a);
    const sv = toScreen(p.vertex);
    const sb = toScreen(p.b);
    ctx.strokeStyle = palette.poseB;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sv.x, sv.y);
    ctx.lineTo(sb.x, sb.y);
    ctx.stroke();

    ctx.fillStyle = palette.poseB;
    for (const pt of [sa, sv, sb]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawScreenBadge(
      ctx,
      `${p.angleDeg.toFixed(1)}°`,
      sv.x,
      sv.y - 16,
      badgeBg,
      palette.poseActive,
    );
  }

  // In-progress measurement points & rubber-band line
  if (activeMeasurePoints.length > 0) {
    const screenPts = activeMeasurePoints.map(toScreen);
    if (cursorMeasurePoint && Number.isFinite(cursorMeasurePoint.x) && Number.isFinite(cursorMeasurePoint.y)) {
      screenPts.push(toScreen(cursorMeasurePoint));
    }
    ctx.strokeStyle = palette.poseActive;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(screenPts[0].x, screenPts[0].y);
    for (let i = 1; i < screenPts.length; i += 1) {
      ctx.lineTo(screenPts[i].x, screenPts[i].y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = palette.poseActive;
    for (let i = 0; i < activeMeasurePoints.length; i += 1) {
      const pt = screenPts[i];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Review Pins
  for (const pin of reviewPins) {
    if (!Number.isFinite(pin.x) || !Number.isFinite(pin.y)) continue;
    const sp = toScreen(pin);
    const isSelected = activePinId === pin.id;

    ctx.beginPath();
    ctx.arc(sp.x, sp.y, isSelected ? 12 : 10, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? palette.poseB : palette.poseA;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = badgeBg;
    ctx.stroke();

    ctx.fillStyle = badgeBg;
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(pin.index), sp.x, sp.y);
  }

  ctx.restore();
}

function drawAnchorPin(
  ctx: CanvasRenderingContext2D,
  coord: ImageCoordinate | null | undefined,
  transform: ViewportTransform,
  color: string,
): void {
  if (
    !coord ||
    !Number.isFinite(coord.x) ||
    !Number.isFinite(coord.y) ||
    !isValidTransform(transform)
  ) {
    return;
  }
  const sx = coord.x * transform.zoom + transform.panX;
  const sy = coord.y * transform.zoom + transform.panY;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.arc(sx, sy, 6, 0, Math.PI * 2);
  ctx.moveTo(sx - 10, sy);
  ctx.lineTo(sx + 10, sy);
  ctx.moveTo(sx, sy - 10);
  ctx.lineTo(sx, sy + 10);
  ctx.stroke();
  ctx.restore();
}
/**
 * Pure imperative Canvas2D rendering routine decoupled from React state.
 */
export function renderComparisonScene(params: RenderSceneParams): void {
  const {
    ctx,
    viewportWidth,
    viewportHeight,
    dpr,
    leftImage,
    rightImage,
    isAutoAligned = false,
    crispPixelGrid = false,
    isStackedSide = false,
    splitOrientation = 'vertical',
    rightOffset,
    anchorSnapLeft = null,
    lockedPixelCoord = null,
    transform,
    rightTransform,
    mode,
    splitRatio,
    fadeAlpha,
    flickerShowRight,
    diffCanvas,
    invertCanvas = null,
    soloDiff = false,
    diffOpacity,
    showPoseOverlay,
    visionMode = 'pose',
    poseLeft,
    poseRight,
    faceLeft = null,
    faceRight = null,
    handLeft = null,
    handRight = null,
    silhouetteCanvas = null,
    showSilhouetteOverlay = false,
    rulers = [],
    protractors = [],
    activeMeasurePoints = [],
    cursorMeasurePoint = null,
    reviewPins = [],
    activePinId = null,
    activeBodyPart,
    palette,
  } = params;

  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    !Number.isFinite(dpr) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    dpr <= 0
  ) {
    return;
  }

  const safeSplitRatio = clamp01(splitRatio, 0.5);
  const safeFadeAlpha = clamp01(fadeAlpha, 0.5);
  const safeDiffOpacity = clamp01(diffOpacity, 0.85);
  const activeRightTransform = rightTransform ?? transform;
  const refWidth =
    isAutoAligned && leftImage && rightImage
      ? Math.max(leftImage.width, rightImage.width)
      : leftImage?.width ?? rightImage?.width ?? 0;
  const refHeight =
    isAutoAligned && leftImage && rightImage
      ? Math.max(leftImage.height, rightImage.height)
      : leftImage?.height ?? rightImage?.height ?? 0;

  const leftRect =
    isAutoAligned && leftImage && rightImage
      ? computeAlignedDrawRect(leftImage.width, leftImage.height, refWidth, refHeight)
      : undefined;
  const rightRect =
    isAutoAligned && leftImage && rightImage
      ? computeAlignedDrawRect(rightImage.width, rightImage.height, refWidth, refHeight)
      : undefined;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);

  if (mode === 'split') {
    const isHorizontal = splitOrientation === 'horizontal';
    const splitX = Math.round(viewportWidth * safeSplitRatio);
    const splitY = Math.round(viewportHeight * safeSplitRatio);

    renderClippedSlotPane(
      ctx,
      0,
      0,
      isHorizontal ? viewportWidth : splitX,
      isHorizontal ? splitY : viewportHeight,
      viewportWidth,
      viewportHeight,
      refWidth,
      refHeight,
      leftImage,
      transform,
      leftRect,
      crispPixelGrid,
      undefined,
      showPoseOverlay,
      visionMode,
      poseLeft,
      faceLeft,
      handLeft,
      palette.poseA,
      palette.poseActive,
      activeBodyPart,
      'left',
      lockedPixelCoord,
      silhouetteCanvas,
      showSilhouetteOverlay,
    );

    renderClippedSlotPane(
      ctx,
      isHorizontal ? 0 : splitX,
      isHorizontal ? splitY : 0,
      isHorizontal ? viewportWidth : Math.max(0, viewportWidth - splitX),
      isHorizontal ? Math.max(0, viewportHeight - splitY) : viewportHeight,
      viewportWidth,
      viewportHeight,
      refWidth,
      refHeight,
      rightImage,
      activeRightTransform,
      rightRect,
      crispPixelGrid,
      rightOffset,
      showPoseOverlay,
      visionMode,
      poseRight,
      faceRight,
      handRight,
      palette.poseB,
      palette.poseActive,
      activeBodyPart,
      'right',
      lockedPixelCoord,
      silhouetteCanvas,
      showSilhouetteOverlay,
    );
  } else if (mode === 'diff') {
    if (!soloDiff || !diffCanvas) {
      if (leftImage) {
        drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      } else if (rightImage) {
        drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
      }
    }

    if (diffCanvas) {
      drawBitmapWithTransform(ctx, diffCanvas, transform, soloDiff ? 1 : safeDiffOpacity, undefined, crispPixelGrid);
    }
    if (showSilhouetteOverlay && silhouetteCanvas) {
      drawBitmapWithTransform(ctx, silhouetteCanvas, transform, 0.72, undefined, crispPixelGrid);
    }

    if (showPoseOverlay && leftImage) {
      drawActiveVisionOverlay(ctx, visionMode, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', poseLeft, faceLeft, handLeft, leftRect);
    }
    if (showPoseOverlay && rightImage) {
      drawActiveVisionOverlay(ctx, visionMode, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', poseRight, faceRight, handRight, rightRect, rightOffset);
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
  } else if (mode === 'invert') {
    if (invertCanvas) {
      drawBitmapWithTransform(ctx, invertCanvas, transform, 1, undefined, crispPixelGrid);
    } else if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
    } else if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
    }
    if (showSilhouetteOverlay && silhouetteCanvas) {
      drawBitmapWithTransform(ctx, silhouetteCanvas, transform, 0.72, undefined, crispPixelGrid);
    }

    if (showPoseOverlay && leftImage) {
      drawActiveVisionOverlay(ctx, visionMode, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', poseLeft, faceLeft, handLeft, leftRect);
    }
    if (showPoseOverlay && rightImage) {
      drawActiveVisionOverlay(ctx, visionMode, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', poseRight, faceRight, handRight, rightRect, rightOffset);
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
  } else if (mode === 'fade') {
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
    }
    if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, safeFadeAlpha, rightRect, crispPixelGrid, rightOffset);
    }
    if (showSilhouetteOverlay && silhouetteCanvas) {
      drawBitmapWithTransform(ctx, silhouetteCanvas, transform, 0.72, undefined, crispPixelGrid);
    }
    if (showPoseOverlay && leftImage) {
      drawActiveVisionOverlay(ctx, visionMode, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', poseLeft, faceLeft, handLeft, leftRect);
    }
    if (showPoseOverlay && rightImage) {
      drawActiveVisionOverlay(ctx, visionMode, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', poseRight, faceRight, handRight, rightRect, rightOffset);
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
  } else if (mode === 'flicker') {
    const showRightFrame = Boolean(rightImage) && (flickerShowRight || !leftImage);
    if (showRightFrame && rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
      if (showSilhouetteOverlay && silhouetteCanvas) {
        drawBitmapWithTransform(ctx, silhouetteCanvas, activeRightTransform, 0.72, undefined, crispPixelGrid);
      }
      if (showPoseOverlay) {
        drawActiveVisionOverlay(ctx, visionMode, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', poseRight, faceRight, handRight, rightRect, rightOffset);
      }
      drawPixelGridAndLock(ctx, activeRightTransform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    } else if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      if (showSilhouetteOverlay && silhouetteCanvas) {
        drawBitmapWithTransform(ctx, silhouetteCanvas, transform, 0.72, undefined, crispPixelGrid);
      }
      if (showPoseOverlay) {
        drawActiveVisionOverlay(ctx, visionMode, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', poseLeft, faceLeft, handLeft, leftRect);
      }
      drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    }
  } else if (mode === 'side-by-side') {
    if (isStackedSide) {
      const splitY = Math.round(viewportHeight * 0.5);
      const halfTransformTop: ViewportTransform = {
        zoom: transform.zoom,
        panX: transform.panX,
        panY: transform.panY - viewportHeight * 0.25,
      };
      const halfTransformBottom: ViewportTransform = {
        zoom: activeRightTransform.zoom,
        panX: activeRightTransform.panX,
        panY: activeRightTransform.panY + viewportHeight * 0.25,
      };

      renderClippedSlotPane(
        ctx,
        0,
        0,
        viewportWidth,
        splitY,
        viewportWidth,
        viewportHeight,
        refWidth,
        refHeight,
        leftImage,
        halfTransformTop,
        leftRect,
        crispPixelGrid,
        undefined,
        showPoseOverlay,
        visionMode,
        poseLeft,
        faceLeft,
        handLeft,
        palette.poseA,
        palette.poseActive,
        activeBodyPart,
        'left',
        lockedPixelCoord,
        silhouetteCanvas,
        showSilhouetteOverlay,
      );

      renderClippedSlotPane(
        ctx,
        0,
        splitY,
        viewportWidth,
        Math.max(0, viewportHeight - splitY),
        viewportWidth,
        viewportHeight,
        refWidth,
        refHeight,
        rightImage,
        halfTransformBottom,
        rightRect,
        crispPixelGrid,
        rightOffset,
        showPoseOverlay,
        visionMode,
        poseRight,
        faceRight,
        handRight,
        palette.poseB,
        palette.poseActive,
        activeBodyPart,
        'right',
        lockedPixelCoord,
        silhouetteCanvas,
        showSilhouetteOverlay,
      );
    } else {
      const splitX = Math.round(viewportWidth * 0.5);
      const halfTransformLeft: ViewportTransform = {
        zoom: transform.zoom,
        panX: transform.panX - viewportWidth * 0.25,
        panY: transform.panY,
      };
      const halfTransformRight: ViewportTransform = {
        zoom: activeRightTransform.zoom,
        panX: activeRightTransform.panX + viewportWidth * 0.25,
        panY: activeRightTransform.panY,
      };

      renderClippedSlotPane(
        ctx,
        0,
        0,
        splitX,
        viewportHeight,
        viewportWidth,
        viewportHeight,
        refWidth,
        refHeight,
        leftImage,
        halfTransformLeft,
        leftRect,
        crispPixelGrid,
        undefined,
        showPoseOverlay,
        visionMode,
        poseLeft,
        faceLeft,
        handLeft,
        palette.poseA,
        palette.poseActive,
        activeBodyPart,
        'left',
        lockedPixelCoord,
        silhouetteCanvas,
        showSilhouetteOverlay,
      );

      renderClippedSlotPane(
        ctx,
        splitX,
        0,
        Math.max(0, viewportWidth - splitX),
        viewportHeight,
        viewportWidth,
        viewportHeight,
        refWidth,
        refHeight,
        rightImage,
        halfTransformRight,
        rightRect,
        crispPixelGrid,
        rightOffset,
        showPoseOverlay,
        visionMode,
        poseRight,
        faceRight,
        handRight,
        palette.poseB,
        palette.poseActive,
        activeBodyPart,
        'right',
        lockedPixelCoord,
        silhouetteCanvas,
        showSilhouetteOverlay,
      );
    }
  }

  if (anchorSnapLeft) {
    const anchorTransform =
      mode === 'side-by-side'
        ? isStackedSide
          ? {
              zoom: transform.zoom,
              panX: transform.panX,
              panY: transform.panY - viewportHeight * 0.25,
            }
          : {
              zoom: transform.zoom,
              panX: transform.panX - viewportWidth * 0.25,
              panY: transform.panY,
            }
        : transform;
    drawAnchorPin(ctx, anchorSnapLeft, anchorTransform, palette.poseA);
  }

  if (mode === 'side-by-side') {
    if (isStackedSide) {
      const splitY = Math.round(viewportHeight * 0.5);
      const topT = { zoom: transform.zoom, panX: transform.panX, panY: transform.panY - viewportHeight * 0.25 };
      const botT = { zoom: activeRightTransform.zoom, panX: activeRightTransform.panX, panY: activeRightTransform.panY + viewportHeight * 0.25 };
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, viewportWidth, splitY);
      ctx.clip();
      drawMeasurementsAndPins(ctx, topT, palette, rulers, protractors, activeMeasurePoints, cursorMeasurePoint, reviewPins, activePinId);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, splitY, viewportWidth, Math.max(0, viewportHeight - splitY));
      ctx.clip();
      drawMeasurementsAndPins(ctx, botT, palette, rulers, protractors, activeMeasurePoints, cursorMeasurePoint, reviewPins, activePinId);
      ctx.restore();
    } else {
      const splitX = Math.round(viewportWidth * 0.5);
      const leftT = { zoom: transform.zoom, panX: transform.panX - viewportWidth * 0.25, panY: transform.panY };
      const rightT = { zoom: activeRightTransform.zoom, panX: activeRightTransform.panX + viewportWidth * 0.25, panY: activeRightTransform.panY };
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, viewportHeight);
      ctx.clip();
      drawMeasurementsAndPins(ctx, leftT, palette, rulers, protractors, activeMeasurePoints, cursorMeasurePoint, reviewPins, activePinId);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, Math.max(0, viewportWidth - splitX), viewportHeight);
      ctx.clip();
      drawMeasurementsAndPins(ctx, rightT, palette, rulers, protractors, activeMeasurePoints, cursorMeasurePoint, reviewPins, activePinId);
      ctx.restore();
    }
  } else {
    drawMeasurementsAndPins(
      ctx,
      transform,
      palette,
      rulers,
      protractors,
      activeMeasurePoints,
      cursorMeasurePoint,
      reviewPins,
      activePinId,
    );
  }

  ctx.restore();
}

/**
 * Renders the current comparison scene onto a standalone offscreen canvas for PNG export.
 */
export function renderCompositeExportCanvas(
  params: Omit<RenderSceneParams, 'ctx' | 'dpr' | 'lockedPixelCoord'> & {
    dividerColor: string;
  },
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const w = Number.isFinite(params.viewportWidth) ? Math.max(1, Math.round(params.viewportWidth)) : 1;
  const h = Number.isFinite(params.viewportHeight) ? Math.max(1, Math.round(params.viewportHeight)) : 1;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  renderComparisonScene({
    ...params,
    viewportWidth: w,
    viewportHeight: h,
    ctx,
    dpr: 1,
    lockedPixelCoord: null,
  });

  // Paint solid canvas backdrop behind transparent canvas regions after renderComparisonScene's clearRect
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = params.palette.canvas || 'Canvas';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const safeSplitRatio = clamp01(params.splitRatio, 0.5);
  if (params.mode === 'split') {
    ctx.save();
    ctx.fillStyle = params.dividerColor;
    if (params.splitOrientation === 'horizontal') {
      const y = Math.min(h - 1, Math.max(0, Math.round(h * safeSplitRatio)));
      ctx.fillRect(0, y, w, 1);
    } else {
      const x = Math.min(w - 1, Math.max(0, Math.round(w * safeSplitRatio)));
      ctx.fillRect(x, 0, 1, h);
    }
    ctx.restore();
  } else if (params.mode === 'side-by-side') {
    ctx.save();
    ctx.fillStyle = params.dividerColor;
    if (params.isStackedSide) {
      const y = Math.min(h - 1, Math.max(0, Math.round(h * 0.5)));
      ctx.fillRect(0, y, w, 1);
    } else {
      const x = Math.min(w - 1, Math.max(0, Math.round(w * 0.5)));
      ctx.fillRect(x, 0, 1, h);
    }
    ctx.restore();
  }

  return canvas;
}
