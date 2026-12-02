import type {
  BodyPartId,
  ComparisonMode,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  ViewportTransform,
} from '../types';

export interface CanvasPaletteTokens {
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
  transform: ViewportTransform;
  rightTransform?: ViewportTransform;
  mode: ComparisonMode;
  splitRatio: number;
  fadeAlpha: number;
  flickerShowRight: boolean;
  diffCanvas: HTMLCanvasElement | null;
  diffOpacity: number;
  showPoseOverlay: boolean;
  poseLeft: PoseDetectionResult | null;
  poseRight: PoseDetectionResult | null;
  activeBodyPart: BodyPartId | null;
  palette: CanvasPaletteTokens;
}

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
    poseA: styles.getPropertyValue('--color-pose-a').trim() || '#38bdf8',
    poseB: styles.getPropertyValue('--color-pose-b').trim() || '#fb923c',
    poseActive: styles.getPropertyValue('--color-pose-active').trim() || '#f4f4f6',
    dividerWhite: styles.getPropertyValue('--color-divider-white').trim() || '#ffffff',
    dividerBlack: styles.getPropertyValue('--color-divider-black').trim() || '#000000',
  };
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
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = !(crispPixelGrid && transform.zoom >= 8);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  if (drawRect) {
    ctx.drawImage(bitmap, drawRect.x, drawRect.y, drawRect.width, drawRect.height);
  } else {
    ctx.drawImage(bitmap, 0, 0);
  }
  ctx.restore();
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
): void {
  const activeRegion = activeBodyPart ? pose.regions[activeBodyPart] : null;
  const activeSet = new Set(activeRegion?.landmarkIndices ?? []);

  ctx.save();
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);

  const lineWidth = Math.max(1 / transform.zoom, 1.75 / transform.zoom);
  const pointRadius = Math.max(2 / transform.zoom, 3.5 / transform.zoom);

  // Draw bone connections
  ctx.lineCap = 'round';
  for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
    const a = pose.landmarks[startIdx];
    const b = pose.landmarks[endIdx];
    if (!a || !b || a.visibility < 0.25 || b.visibility < 0.25) continue;

    const isHighlighted = activeSet.has(startIdx) && activeSet.has(endIdx);
    ctx.strokeStyle = isHighlighted ? activeColor : color;
    ctx.globalAlpha = activeBodyPart && !isHighlighted ? 0.35 : 0.88;
    ctx.lineWidth = isHighlighted ? lineWidth * 1.45 : lineWidth;

    ctx.beginPath();
    ctx.moveTo(a.x * image.width, a.y * image.height);
    ctx.lineTo(b.x * image.width, b.y * image.height);
    ctx.stroke();
  }

  // Draw landmark joints
  for (let i = 0; i < pose.landmarks.length; i += 1) {
    const lm = pose.landmarks[i];
    if (lm.visibility < 0.25) continue;

    const isHighlighted = activeSet.has(i);
    ctx.globalAlpha = activeBodyPart && !isHighlighted ? 0.4 : 0.95;
    ctx.fillStyle = isHighlighted ? activeColor : color;

    ctx.beginPath();
    ctx.arc(
      lm.x * image.width,
      lm.y * image.height,
      isHighlighted ? pointRadius * 1.3 : pointRadius,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Draw active body-part bounding box
  if (activeRegion) {
    const { minX, minY, width, height } = activeRegion.boundingBox;
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 / transform.zoom;
    ctx.setLineDash([6 / transform.zoom, 4 / transform.zoom]);
    ctx.strokeRect(
      minX * image.width,
      minY * image.height,
      width * image.width,
      height * image.height,
    );
    ctx.setLineDash([]);

    // Small tag above bounding box
    const tagFontSize = Math.max(10, 12 / transform.zoom);
    ctx.font = `500 ${tagFontSize}px Inter, system-ui, sans-serif`;
    const tagText = `${slot === 'left' ? 'A' : 'B'}: ${activeRegion.label}`;
    ctx.fillStyle = color;
    ctx.fillText(tagText, minX * image.width, Math.max(tagFontSize, minY * image.height - 6 / transform.zoom));
  }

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
    transform,
    rightTransform,
    mode,
    splitRatio,
    fadeAlpha,
    flickerShowRight,
    diffCanvas,
    diffOpacity,
    showPoseOverlay,
    poseLeft,
    poseRight,
    activeBodyPart,
    palette,
  } = params;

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
    const splitX = Math.round(viewportWidth * splitRatio);

    // Left half
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, viewportHeight);
    ctx.clip();
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      if (showPoseOverlay && poseLeft) {
        drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left');
      }
    }
    ctx.restore();

    // Right half
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, Math.max(0, viewportWidth - splitX), viewportHeight);
    ctx.clip();
    if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid);
      if (showPoseOverlay && poseRight) {
        drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right');
      }
    }
    ctx.restore();
  } else if (mode === 'diff') {
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
    } else if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid);
    }

    if (diffCanvas) {
      drawBitmapWithTransform(ctx, diffCanvas, transform, diffOpacity, undefined, crispPixelGrid);
    }

    if (showPoseOverlay && leftImage && poseLeft) {
      drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left');
    }
    if (showPoseOverlay && rightImage && poseRight) {
      drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right');
    }
  } else if (mode === 'fade') {
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
    }
    if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, fadeAlpha, rightRect, crispPixelGrid);
    }
    if (showPoseOverlay && leftImage && poseLeft) {
      drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left');
    }
    if (showPoseOverlay && rightImage && poseRight) {
      drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right');
    }
  } else if (mode === 'flicker') {
    if (flickerShowRight && rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid);
      if (showPoseOverlay && poseRight) {
        drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right');
      }
    } else if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      if (showPoseOverlay && poseLeft) {
        drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left');
      }
    } else if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid);
    }
  } else if (mode === 'side-by-side') {
    if (isStackedSide) {
      const splitY = Math.round(viewportHeight * 0.5);
      const topOffsetY = -viewportHeight * 0.25;
      const bottomOffsetY = viewportHeight * 0.25;
      const halfTransformTop: ViewportTransform = {
        zoom: transform.zoom,
        panX: transform.panX,
        panY: transform.panY + topOffsetY,
      };
      const halfTransformBottom: ViewportTransform = {
        zoom: activeRightTransform.zoom,
        panX: activeRightTransform.panX,
        panY: activeRightTransform.panY + bottomOffsetY,
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, viewportWidth, splitY);
      ctx.clip();
      if (leftImage) {
        drawBitmapWithTransform(ctx, leftImage.bitmap, halfTransformTop, 1, leftRect, crispPixelGrid);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, splitY, viewportWidth, Math.max(0, viewportHeight - splitY));
      ctx.clip();
      if (rightImage) {
        drawBitmapWithTransform(
          ctx,
          rightImage.bitmap,
          halfTransformBottom,
          1,
          rightRect,
          crispPixelGrid,
        );
      }
      ctx.restore();
    } else {
      const splitX = Math.round(viewportWidth * 0.5);
      const leftOffsetX = -viewportWidth * 0.25;
      const rightOffsetX = viewportWidth * 0.25;
      const halfTransformLeft: ViewportTransform = {
        zoom: transform.zoom,
        panX: transform.panX + leftOffsetX,
        panY: transform.panY,
      };
      const halfTransformRight: ViewportTransform = {
        zoom: activeRightTransform.zoom,
        panX: activeRightTransform.panX + rightOffsetX,
        panY: activeRightTransform.panY,
      };

      // Left pane
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, viewportHeight);
      ctx.clip();
      if (leftImage) {
        drawBitmapWithTransform(ctx, leftImage.bitmap, halfTransformLeft, 1, leftRect, crispPixelGrid);
        if (showPoseOverlay && poseLeft) {
          drawPoseOverlay(ctx, poseLeft, leftImage, halfTransformLeft, palette.poseA, palette.poseActive, activeBodyPart, 'left');
        }
      }
      ctx.restore();

      // Right pane
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, Math.max(0, viewportWidth - splitX), viewportHeight);
      ctx.clip();
      if (rightImage) {
        drawBitmapWithTransform(ctx, rightImage.bitmap, halfTransformRight, 1, rightRect, crispPixelGrid);
        if (showPoseOverlay && poseRight) {
          drawPoseOverlay(ctx, poseRight, rightImage, halfTransformRight, palette.poseB, palette.poseActive, activeBodyPart, 'right');
        }
      }
      ctx.restore();
    }
  }

  ctx.restore();
}
