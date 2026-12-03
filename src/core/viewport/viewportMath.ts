import type {
  BoundingBoxNormalized,
  ComparisonMode,
  ImageCoordinate,
  ViewportDimensions,
  ViewportTransform,
} from '../types';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;
export const DEFAULT_SPLIT_RATIO = 0.5;

/**
 * Clamps a numeric value between inclusive min and max bounds.
 */
export function clamp(value: number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (Number.isNaN(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/**
 * Clamps the split divider position ratio into a usable [0.02, 0.98] range
 * or exact [0, 1] when snapped.
 */
export function clampSplitRatio(ratio: number): number {
  return clamp(ratio, 0, 1);
}

/**
 * Converts a pointer X coordinate inside the viewport into a normalized [0, 1] split ratio.
 */
export function pointerXToSplitRatio(pointerX: number, viewportWidth: number): number {
  if (!Number.isFinite(pointerX) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return DEFAULT_SPLIT_RATIO;
  }
  return clampSplitRatio(pointerX / viewportWidth);
}

/**
 * Computes a centered fit-to-viewport transform with optional padding.
 */
export function computeFitTransform(
  imageWidth: number,
  imageHeight: number,
  viewport: ViewportDimensions,
  paddingPx = 48,
): ViewportTransform {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return { zoom: 1, panX: 0, panY: 0 };
  }

  const safePad = Number.isFinite(paddingPx) ? Math.max(0, paddingPx) : 48;
  const availW = Math.max(1, viewport.width - safePad * 2);
  const availH = Math.max(1, viewport.height - safePad * 2);
  const zoom = clamp(Math.min(availW / imageWidth, availH / imageHeight), MIN_ZOOM, MAX_ZOOM);

  const panX = (viewport.width - imageWidth * zoom) / 2;
  const panY = (viewport.height - imageHeight * zoom) / 2;

  return { zoom, panX, panY };
}

/**
 * Computes a 100% (1:1 pixel) centered transform for the given image and viewport.
 */
export function computeActualSizeTransform(
  imageWidth: number,
  imageHeight: number,
  viewport: ViewportDimensions,
): ViewportTransform {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height)
  ) {
    return { zoom: 1, panX: 0, panY: 0 };
  }
  return {
    zoom: 1,
    panX: (viewport.width - imageWidth) / 2,
    panY: (viewport.height - imageHeight) / 2,
  };
}

/**
 * Zooms the viewport around a specific screen-space anchor point (such as the cursor)
 * so the image pixel under that anchor remains stationary, clamped to [minZoom, MAX_ZOOM].
 */
export function zoomAtPoint(
  current: ViewportTransform,
  nextZoomRaw: number,
  anchorScreenX: number,
  anchorScreenY: number,
  minZoom = MIN_ZOOM,
): ViewportTransform {
  const safeMinZoom = Number.isFinite(minZoom) ? minZoom : MIN_ZOOM;
  const effectiveMin = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, safeMinZoom));

  if (
    !Number.isFinite(current.zoom) ||
    current.zoom <= 0 ||
    !Number.isFinite(current.panX) ||
    !Number.isFinite(current.panY)
  ) {
    return { zoom: effectiveMin, panX: 0, panY: 0 };
  }

  if (
    Number.isNaN(nextZoomRaw) ||
    !Number.isFinite(anchorScreenX) ||
    !Number.isFinite(anchorScreenY)
  ) {
    return current;
  }

  const nextZoom = clamp(nextZoomRaw, effectiveMin, MAX_ZOOM);
  if (nextZoom === current.zoom) return current;

  const imageX = (anchorScreenX - current.panX) / current.zoom;
  const imageY = (anchorScreenY - current.panY) / current.zoom;

  return {
    zoom: nextZoom,
    panX: anchorScreenX - imageX * nextZoom,
    panY: anchorScreenY - imageY * nextZoom,
  };
}

/**
 * Translates the viewport by a screen-space pixel delta.
 */
export function panByDelta(
  current: ViewportTransform,
  deltaX: number,
  deltaY: number,
): ViewportTransform {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (deltaX === 0 && deltaY === 0)) {
    return current;
  }
  return {
    zoom: current.zoom,
    panX: current.panX + deltaX,
    panY: current.panY + deltaY,
  };
}

/**
 * Maps screen-space coordinates relative to the viewport container into image pixel coordinates.
 */
export function screenToImage(
  screenX: number,
  screenY: number,
  transform: ViewportTransform,
): ImageCoordinate {
  const safeZoom = Number.isFinite(transform.zoom) && transform.zoom > 0 ? transform.zoom : 1;
  const safePanX = Number.isFinite(transform.panX) ? transform.panX : 0;
  const safePanY = Number.isFinite(transform.panY) ? transform.panY : 0;
  return {
    x: (screenX - safePanX) / safeZoom,
    y: (screenY - safePanY) / safeZoom,
  };
}

/**
 * Maps image pixel coordinates into screen-space coordinates relative to the viewport container.
 */
export function imageToScreen(
  imageX: number,
  imageY: number,
  transform: ViewportTransform,
): ImageCoordinate {
  const safeZoom = Number.isFinite(transform.zoom) && transform.zoom > 0 ? transform.zoom : 1;
  const safePanX = Number.isFinite(transform.panX) ? transform.panX : 0;
  const safePanY = Number.isFinite(transform.panY) ? transform.panY : 0;
  return {
    x: imageX * safeZoom + safePanX,
    y: imageY * safeZoom + safePanY,
  };
}

/**
 * Computes a ViewportTransform that smoothly frames a normalized bounding box (0..1)
 * within the viewport for targeted body-part inspection.
 */
export function frameNormalizedBounds(
  bounds: BoundingBoxNormalized,
  imageWidth: number,
  imageHeight: number,
  viewport: ViewportDimensions,
  marginRatio = 0.22,
): ViewportTransform {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    !Number.isFinite(bounds.centerX) ||
    !Number.isFinite(bounds.centerY)
  ) {
    return { zoom: 1, panX: 0, panY: 0 };
  }

  const safeMargin = Number.isFinite(marginRatio) ? Math.max(0, marginRatio) : 0.22;
  const boxW = Math.max(16, bounds.width * imageWidth);
  const boxH = Math.max(16, bounds.height * imageHeight);
  const paddedW = boxW * (1 + safeMargin * 2);
  const paddedH = boxH * (1 + safeMargin * 2);

  const zoom = clamp(
    Math.min(viewport.width / paddedW, viewport.height / paddedH),
    MIN_ZOOM,
    MAX_ZOOM,
  );

  const centerImgX = bounds.centerX * imageWidth;
  const centerImgY = bounds.centerY * imageHeight;

  return {
    zoom,
    panX: viewport.width / 2 - centerImgX * zoom,
    panY: viewport.height / 2 - centerImgY * zoom,
  };
}

/**
 * Clamps zoom and pan coordinates so the image always stays properly contained
 * inside the active pane(s) across every comparison mode without drifting off-screen.
 */
export function clampTransformToModeBounds(
  transform: ViewportTransform,
  imageWidth: number,
  imageHeight: number,
  viewport: ViewportDimensions,
  mode: ComparisonMode,
  isStackedSide = false,
  minZoom = MIN_ZOOM,
): ViewportTransform {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return transform;
  }

  const safeMinZoom = Number.isFinite(minZoom) ? minZoom : MIN_ZOOM;
  const effectiveMin = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, safeMinZoom));
  const rawZoom = Number.isFinite(transform.zoom) ? transform.zoom : effectiveMin;
  const zoom = clamp(rawZoom, effectiveMin, MAX_ZOOM);
  const scaledW = imageWidth * zoom;
  const scaledH = imageHeight * zoom;

  const rawPanX = Number.isFinite(transform.panX)
    ? transform.panX
    : (viewport.width - scaledW) / 2;
  const rawPanY = Number.isFinite(transform.panY)
    ? transform.panY
    : (viewport.height - scaledH) / 2;

  if (mode === 'side-by-side') {
    if (isStackedSide) {
      const paneH = viewport.height * 0.5;
      const panX =
        scaledW <= viewport.width
          ? (viewport.width - scaledW) / 2
          : clamp(rawPanX, viewport.width - scaledW, 0);
      const panY =
        scaledH <= paneH
          ? (viewport.height - scaledH) / 2
          : clamp(rawPanY, viewport.height * 0.75 - scaledH, viewport.height * 0.25);
      return { zoom, panX, panY };
    }

    const paneW = viewport.width * 0.5;
    const panX =
      scaledW <= paneW
        ? (viewport.width - scaledW) / 2
        : clamp(rawPanX, viewport.width * 0.75 - scaledW, viewport.width * 0.25);
    const panY =
      scaledH <= viewport.height
        ? (viewport.height - scaledH) / 2
        : clamp(rawPanY, viewport.height - scaledH, 0);
    return { zoom, panX, panY };
  }

  const panX =
    scaledW <= viewport.width
      ? (viewport.width - scaledW) / 2
      : clamp(rawPanX, viewport.width - scaledW, 0);
  const panY =
    scaledH <= viewport.height
      ? (viewport.height - scaledH) / 2
      : clamp(rawPanY, viewport.height - scaledH, 0);

  return { zoom, panX, panY };
}

/**
 * Maps a clamped source transform onto target image bounds so synced pan/zoom
 * keeps both frames centered on the same normalized region and strictly contained
 * even when Before and After have different native resolutions.
 */
export function syncTransformAcrossBounds(
  sourceTransform: ViewportTransform,
  sourceBounds: ViewportDimensions,
  targetBounds: ViewportDimensions,
  viewport: ViewportDimensions,
  mode: ComparisonMode,
  isStackedSide = false,
  targetMinZoom = MIN_ZOOM,
): ViewportTransform {
  if (
    sourceBounds.width === targetBounds.width &&
    sourceBounds.height === targetBounds.height
  ) {
    return clampTransformToModeBounds(
      sourceTransform,
      targetBounds.width,
      targetBounds.height,
      viewport,
      mode,
      isStackedSide,
      targetMinZoom,
    );
  }

  if (
    sourceBounds.width <= 0 ||
    sourceBounds.height <= 0 ||
    targetBounds.width <= 0 ||
    targetBounds.height <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return sourceTransform;
  }

  const safeSourceZoom =
    Number.isFinite(sourceTransform.zoom) && sourceTransform.zoom > 0 ? sourceTransform.zoom : 1;
  const viewCenterX = viewport.width * 0.5;
  const viewCenterY = viewport.height * 0.5;

  const normX = (viewCenterX - sourceTransform.panX) / (sourceBounds.width * safeSourceZoom);
  const normY = (viewCenterY - sourceTransform.panY) / (sourceBounds.height * safeSourceZoom);

  const effectiveTargetMin = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetMinZoom));
  const targetZoom = clamp(safeSourceZoom, effectiveTargetMin, MAX_ZOOM);

  const rawTarget: ViewportTransform = {
    zoom: targetZoom,
    panX: viewCenterX - normX * targetBounds.width * targetZoom,
    panY: viewCenterY - normY * targetBounds.height * targetZoom,
  };

  return clampTransformToModeBounds(
    rawTarget,
    targetBounds.width,
    targetBounds.height,
    viewport,
    mode,
    isStackedSide,
    targetMinZoom,
  );
}
