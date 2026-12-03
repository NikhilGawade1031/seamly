import type {
  BodyPartId,
  ComparisonMode,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  SplitOrientation,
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
  splitOrientation?: SplitOrientation;
  rightOffset?: ImageCoordinate;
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
  offset?: ImageCoordinate,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = !(crispPixelGrid && transform.zoom >= 8);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(transform.panX, transform.panY);
  ctx.scale(transform.zoom, transform.zoom);
  const ox = offset?.x ?? 0;
  const oy = offset?.y ?? 0;
  if (drawRect) {
    ctx.drawImage(bitmap, drawRect.x + ox, drawRect.y + oy, drawRect.width, drawRect.height);
  } else {
    ctx.drawImage(bitmap, ox, oy);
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
  if (imageWidth <= 0 || imageHeight <= 0) return;

  if (crispPixelGrid && transform.zoom >= 10) {
    const minImgX = Math.max(0, Math.floor(-transform.panX / transform.zoom));
    const maxImgX = Math.min(imageWidth, Math.ceil((viewportWidth - transform.panX) / transform.zoom));
    const minImgY = Math.max(0, Math.floor(-transform.panY / transform.zoom));
    const maxImgY = Math.min(imageHeight, Math.ceil((viewportHeight - transform.panY) / transform.zoom));

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minImgX; x <= maxImgX; x += 1) {
      const sx = Math.round(x * transform.zoom + transform.panX) + 0.5;
      ctx.moveTo(sx, Math.max(0, minImgY * transform.zoom + transform.panY));
      ctx.lineTo(sx, Math.min(viewportHeight, maxImgY * transform.zoom + transform.panY));
    }
    for (let y = minImgY; y <= maxImgY; y += 1) {
      const sy = Math.round(y * transform.zoom + transform.panY) + 0.5;
      ctx.moveTo(Math.max(0, minImgX * transform.zoom + transform.panX), sy);
      ctx.lineTo(Math.min(viewportWidth, maxImgX * transform.zoom + transform.panX), sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (
    lockedPixelCoord &&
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
  offset?: ImageCoordinate,
): void {
  const activeRegion = activeBodyPart ? pose.regions[activeBodyPart] : null;
  const activeSet = new Set(activeRegion?.landmarkIndices ?? []);

  const ox = (drawRect?.x ?? 0) + (offset?.x ?? 0);
  const oy = (drawRect?.y ?? 0) + (offset?.y ?? 0);
  const dw = drawRect?.width ?? image.width;
  const dh = drawRect?.height ?? image.height;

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
    ctx.moveTo(ox + a.x * dw, oy + a.y * dh);
    ctx.lineTo(ox + b.x * dw, oy + b.y * dh);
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
    const isHorizontal = splitOrientation === 'horizontal';
    const splitX = Math.round(viewportWidth * splitRatio);
    const splitY = Math.round(viewportHeight * splitRatio);

    // First half (Before)
    ctx.save();
    ctx.beginPath();
    if (isHorizontal) {
      ctx.rect(0, 0, viewportWidth, splitY);
    } else {
      ctx.rect(0, 0, splitX, viewportHeight);
    }
    ctx.clip();
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      if (showPoseOverlay && poseLeft) {
        drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
      }
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    ctx.restore();

    // Second half (After)
    ctx.save();
    ctx.beginPath();
    if (isHorizontal) {
      ctx.rect(0, splitY, viewportWidth, Math.max(0, viewportHeight - splitY));
    } else {
      ctx.rect(splitX, 0, Math.max(0, viewportWidth - splitX), viewportHeight);
    }
    ctx.clip();
    if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
      if (showPoseOverlay && poseRight) {
        drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
      }
    }
    drawPixelGridAndLock(ctx, activeRightTransform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    ctx.restore();
  } else if (mode === 'diff') {
    if (!soloDiff || !diffCanvas) {
      if (leftImage) {
        drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      } else if (rightImage) {
        drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
      }
    }

    if (diffCanvas) {
      drawBitmapWithTransform(ctx, diffCanvas, transform, soloDiff ? 1 : diffOpacity, undefined, crispPixelGrid);
    }

    if (showPoseOverlay && leftImage && poseLeft) {
      drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
    }
    if (showPoseOverlay && rightImage && poseRight) {
      drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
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

    if (showPoseOverlay && leftImage && poseLeft) {
      drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
    }
    if (showPoseOverlay && rightImage && poseRight) {
      drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
  } else if (mode === 'fade') {
    if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
    }
    if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, fadeAlpha, rightRect, crispPixelGrid, rightOffset);
    }
    if (showPoseOverlay && leftImage && poseLeft) {
      drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
    }
    if (showPoseOverlay && rightImage && poseRight) {
      drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
    }
    drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
  } else if (mode === 'flicker') {
    if (flickerShowRight && rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
      if (showPoseOverlay && poseRight) {
        drawPoseOverlay(ctx, poseRight, rightImage, activeRightTransform, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
      }
      drawPixelGridAndLock(ctx, activeRightTransform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    } else if (leftImage) {
      drawBitmapWithTransform(ctx, leftImage.bitmap, transform, 1, leftRect, crispPixelGrid);
      if (showPoseOverlay && poseLeft) {
        drawPoseOverlay(ctx, poseLeft, leftImage, transform, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
      }
      drawPixelGridAndLock(ctx, transform, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
    } else if (rightImage) {
      drawBitmapWithTransform(ctx, rightImage.bitmap, activeRightTransform, 1, rightRect, crispPixelGrid, rightOffset);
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
        if (showPoseOverlay && poseLeft) {
          drawPoseOverlay(ctx, poseLeft, leftImage, halfTransformTop, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
        }
      }
      drawPixelGridAndLock(ctx, halfTransformTop, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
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
          rightOffset,
        );
        if (showPoseOverlay && poseRight) {
          drawPoseOverlay(ctx, poseRight, rightImage, halfTransformBottom, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
        }
      }
      drawPixelGridAndLock(ctx, halfTransformBottom, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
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
          drawPoseOverlay(ctx, poseLeft, leftImage, halfTransformLeft, palette.poseA, palette.poseActive, activeBodyPart, 'left', leftRect);
        }
      }
      drawPixelGridAndLock(ctx, halfTransformLeft, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
      ctx.restore();

      // Right pane
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, Math.max(0, viewportWidth - splitX), viewportHeight);
      ctx.clip();
      if (rightImage) {
        drawBitmapWithTransform(ctx, rightImage.bitmap, halfTransformRight, 1, rightRect, crispPixelGrid, rightOffset);
        if (showPoseOverlay && poseRight) {
          drawPoseOverlay(ctx, poseRight, rightImage, halfTransformRight, palette.poseB, palette.poseActive, activeBodyPart, 'right', rightRect, rightOffset);
        }
      }
      drawPixelGridAndLock(ctx, halfTransformRight, viewportWidth, viewportHeight, refWidth, refHeight, crispPixelGrid, lockedPixelCoord, palette.poseActive);
      ctx.restore();
    }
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
  const w = Math.max(1, Math.round(params.viewportWidth));
  const h = Math.max(1, Math.round(params.viewportHeight));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  renderComparisonScene({
    ...params,
    ctx,
    dpr: 1,
    lockedPixelCoord: null,
  });

  if (params.mode === 'split') {
    ctx.save();
    ctx.fillStyle = params.dividerColor;
    if (params.splitOrientation === 'horizontal') {
      ctx.fillRect(0, Math.round(h * params.splitRatio), w, 1);
    } else {
      ctx.fillRect(Math.round(w * params.splitRatio), 0, 1, h);
    }
    ctx.restore();
  } else if (params.mode === 'side-by-side') {
    ctx.save();
    ctx.fillStyle = params.dividerColor;
    if (params.isStackedSide) {
      ctx.fillRect(0, Math.round(h * 0.5), w, 1);
    } else {
      ctx.fillRect(Math.round(w * 0.5), 0, 1, h);
    }
    ctx.restore();
  }

  return canvas;
}
