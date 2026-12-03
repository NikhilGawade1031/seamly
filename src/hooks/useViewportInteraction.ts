import { useCallback, useRef, useState } from 'react';
import type {
  ComparisonMode,
  ImageCoordinate,
  ImageSlotId,
  SplitOrientation,
  ViewportTransform,
} from '@/core/types';
import {
  computeActualSizeTransform,
  computeFitTransform,
  panByDelta,
  screenToImage,
  zoomAtPoint,
} from '@/core/viewport/viewportMath';

export interface UseViewportInteractionOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  leftTransform: ViewportTransform;
  rightTransform: ViewportTransform;
  syncZoom: boolean;
  mode: ComparisonMode;
  isStackedSide: boolean;
  splitRatio: number;
  splitOrientation?: SplitOrientation;
  minZoom: number;
  fitTransform: ViewportTransform | null;
  isPixelLocked: boolean;
  rightInsetPx: number;
  onLeftTransformChange: (next: ViewportTransform) => void;
  onRightTransformChange: (next: ViewportTransform) => void;
  onCursorImageCoordChange: (coord: ImageCoordinate | null) => void;
  onTogglePixelLock?: (coord: ImageCoordinate | null) => void;
}

interface PointerPos {
  x: number;
  y: number;
}

/**
 * Coordinates mouse + multi-touch pointer interactions:
 * - Single-pointer pan (disabled in Slide mode)
 * - Two-finger pinch-to-zoom & pan on touchscreens
 * - Cursor-anchored wheel zoom clamped to [minZoom, MAX_ZOOM]
 * - Coordinate mapping for both Side (left/right or stacked top/bottom) and Slide modes
 */
export function useViewportInteraction({
  containerRef,
  leftTransform,
  rightTransform,
  syncZoom,
  mode,
  isStackedSide,
  splitRatio,
  splitOrientation = 'vertical',
  minZoom,
  fitTransform,
  isPixelLocked,
  rightInsetPx,
  onLeftTransformChange,
  onRightTransformChange,
  onCursorImageCoordChange,
  onTogglePixelLock,
}: UseViewportInteractionOptions) {
  const [isPanning, setIsPanning] = useState(false);
  const activePointersRef = useRef<Map<number, PointerPos>>(new Map());
  const pinchStateRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    slot: ImageSlotId;
  } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    slot: ImageSlotId;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, slot: 'left', lastX: 0, lastY: 0 });

  const resolveActiveSlot = useCallback(
    (clientX: number, clientY?: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      if (
        ((mode === 'side-by-side' && isStackedSide) ||
          (mode === 'split' && splitOrientation === 'horizontal')) &&
        clientY !== undefined
      ) {
        const localY = clientY - rect.top;
        const boundaryY = mode === 'side-by-side' ? rect.height * 0.5 : rect.height * splitRatio;
        return localY < boundaryY ? 'left' : 'right';
      }
      const localX = clientX - rect.left;
      const boundary = mode === 'side-by-side' ? rect.width * 0.5 : rect.width * splitRatio;
      return localX < boundary ? 'left' : 'right';
    },
    [containerRef, isStackedSide, mode, splitOrientation, splitRatio],
  );

  const toAnchorInActivePane = useCallback(
    (localX: number, localY: number, rect: DOMRect): { anchorX: number; anchorY: number } => {
      if (mode !== 'side-by-side') {
        return { anchorX: localX, anchorY: localY };
      }
      if (isStackedSide) {
        const isBottomPane = localY >= rect.height * 0.5;
        return {
          anchorX: localX,
          anchorY: localY - (isBottomPane ? rect.height * 0.25 : -rect.height * 0.25),
        };
      }
      const isRightPane = localX >= rect.width * 0.5;
      return {
        anchorX: localX - (isRightPane ? rect.width * 0.25 : -rect.width * 0.25),
        anchorY: localY,
      };
    },
    [isStackedSide, mode],
  );

  const resolveImageCoord = useCallback(
    (clientX: number, clientY: number): ImageCoordinate | null => {
      const container = containerRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;

      let effectiveTransform = leftTransform;
      if (mode === 'side-by-side') {
        if (isStackedSide) {
          const isBottomPane = localY >= rect.height * 0.5;
          const base = isBottomPane ? rightTransform : leftTransform;
          effectiveTransform = {
            zoom: base.zoom,
            panX: base.panX,
            panY: base.panY + (isBottomPane ? rect.height * 0.25 : -rect.height * 0.25),
          };
        } else {
          const isRightPane = localX >= rect.width * 0.5;
          const base = isRightPane ? rightTransform : leftTransform;
          effectiveTransform = {
            zoom: base.zoom,
            panX: base.panX + (isRightPane ? rect.width * 0.25 : -rect.width * 0.25),
            panY: base.panY,
          };
        }
      } else if (!syncZoom && resolveActiveSlot(clientX, clientY) === 'right') {
        effectiveTransform = rightTransform;
      }

      const raw = screenToImage(localX, localY, effectiveTransform);
      return {
        x: Math.floor(raw.x),
        y: Math.floor(raw.y),
      };
    },
    [containerRef, isStackedSide, leftTransform, mode, resolveActiveSlot, rightTransform, syncZoom],
  );

  const applyClampedZoom = useCallback(
    (current: ViewportTransform, nextZoomRaw: number, anchorX: number, anchorY: number) => {
      const next = zoomAtPoint(current, nextZoomRaw, anchorX, anchorY, minZoom);
      if (fitTransform && next.zoom <= minZoom + 1e-4 && nextZoomRaw < current.zoom) {
        return fitTransform;
      }
      return next;
    },
    [fitTransform, minZoom],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;

      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unsupported
      }

      // Two-finger pinch initialization
      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        pinchStateRef.current = {
          distance: Math.max(1, dist),
          midX,
          midY,
          slot: resolveActiveSlot(midX, midY),
        };
        dragStateRef.current.active = false;
        setIsPanning(false);
        return;
      }

      dragStateRef.current = {
        active: true,
        moved: false,
        slot: resolveActiveSlot(e.clientX, e.clientY),
        lastX: e.clientX,
        lastY: e.clientY,
      };
      setIsPanning(true);
    },
    [resolveActiveSlot],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Handle two-finger pinch-to-zoom & pan
      if (activePointersRef.current.size === 2 && pinchStateRef.current) {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const pts = Array.from(activePointersRef.current.values());
        const nextDist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const nextMidX = (pts[0].x + pts[1].x) / 2;
        const nextMidY = (pts[0].y + pts[1].y) / 2;

        const scaleFactor = nextDist / pinchStateRef.current.distance;
        const dx = nextMidX - pinchStateRef.current.midX;
        const dy = nextMidY - pinchStateRef.current.midY;

        const { anchorX, anchorY } = toAnchorInActivePane(
          nextMidX - rect.left,
          nextMidY - rect.top,
          rect,
        );

        const updatePinchTransform = (base: ViewportTransform) => {
          const panned = panByDelta(base, dx, dy);
          return applyClampedZoom(panned, panned.zoom * scaleFactor, anchorX, anchorY);
        };

        if (syncZoom) {
          const next = updatePinchTransform(leftTransform);
          onLeftTransformChange(next);
          onRightTransformChange(next);
        } else if (pinchStateRef.current.slot === 'left') {
          onLeftTransformChange(updatePinchTransform(leftTransform));
        } else {
          onRightTransformChange(updatePinchTransform(rightTransform));
        }

        pinchStateRef.current = {
          ...pinchStateRef.current,
          distance: nextDist,
          midX: nextMidX,
          midY: nextMidY,
        };
        return;
      }

      if (dragStateRef.current.active) {
        const dx = e.clientX - dragStateRef.current.lastX;
        const dy = e.clientY - dragStateRef.current.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          dragStateRef.current.moved = true;
        }
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;

        if (syncZoom) {
          const next = panByDelta(leftTransform, dx, dy);
          onLeftTransformChange(next);
          onRightTransformChange(next);
        } else if (dragStateRef.current.slot === 'left') {
          onLeftTransformChange(panByDelta(leftTransform, dx, dy));
        } else {
          onRightTransformChange(panByDelta(rightTransform, dx, dy));
        }
        return;
      }

      if (!isPixelLocked && e.pointerType === 'mouse') {
        onCursorImageCoordChange(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [
      applyClampedZoom,
      containerRef,
      isPixelLocked,
      leftTransform,
      mode,
      onCursorImageCoordChange,
      onLeftTransformChange,
      onRightTransformChange,
      resolveImageCoord,
      rightTransform,
      syncZoom,
      toAnchorInActivePane,
    ],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }

      const wasMoved = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      setIsPanning(false);

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }

      if (!wasMoved && onTogglePixelLock && e.altKey) {
        onTogglePixelLock(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [onTogglePixelLock, resolveImageCoord],
  );

  const handlePointerLeave = useCallback(() => {
    if (!isPixelLocked) {
      onCursorImageCoordChange(null);
    }
  }, [isPixelLocked, onCursorImageCoordChange]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const { anchorX, anchorY } = toAnchorInActivePane(
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect,
      );

      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);

      if (syncZoom) {
        const next = applyClampedZoom(leftTransform, leftTransform.zoom * factor, anchorX, anchorY);
        onLeftTransformChange(next);
        onRightTransformChange(next);
      } else if (resolveActiveSlot(e.clientX, e.clientY) === 'left') {
        onLeftTransformChange(
          applyClampedZoom(leftTransform, leftTransform.zoom * factor, anchorX, anchorY),
        );
      } else {
        onRightTransformChange(
          applyClampedZoom(rightTransform, rightTransform.zoom * factor, anchorX, anchorY),
        );
      }
    },
    [
      applyClampedZoom,
      containerRef,
      leftTransform,
      onLeftTransformChange,
      onRightTransformChange,
      resolveActiveSlot,
      rightTransform,
      syncZoom,
      toAnchorInActivePane,
    ],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const visibleCenterX = (rect.width - rightInsetPx) / 2;
      const next = applyClampedZoom(
        leftTransform,
        leftTransform.zoom * factor,
        visibleCenterX,
        rect.height / 2,
      );
      onLeftTransformChange(next);
      if (syncZoom) {
        onRightTransformChange(next);
      }
    },
    [
      applyClampedZoom,
      containerRef,
      leftTransform,
      onLeftTransformChange,
      onRightTransformChange,
      rightInsetPx,
      syncZoom,
    ],
  );

  const zoomToLevel = useCallback(
    (targetZoom: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const visibleCenterX = (rect.width - rightInsetPx) / 2;
      const next = applyClampedZoom(leftTransform, targetZoom, visibleCenterX, rect.height / 2);
      onLeftTransformChange(next);
      if (syncZoom) {
        onRightTransformChange(next);
      }
    },
    [
      applyClampedZoom,
      containerRef,
      leftTransform,
      onLeftTransformChange,
      onRightTransformChange,
      rightInsetPx,
      syncZoom,
    ],
  );

  const zoomToActual = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next = computeActualSizeTransform(imageWidth, imageHeight, {
        width: Math.max(200, rect.width - rightInsetPx),
        height: rect.height,
      });
      const clampedZoom = Math.max(minZoom, next.zoom);
      const finalTransform =
        clampedZoom === next.zoom
          ? next
          : { zoom: clampedZoom, panX: next.panX, panY: next.panY };
      onLeftTransformChange(finalTransform);
      onRightTransformChange(finalTransform);
    },
    [containerRef, minZoom, onLeftTransformChange, onRightTransformChange, rightInsetPx],
  );

  const zoomToFit = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next = computeFitTransform(
        imageWidth,
        imageHeight,
        {
          width: Math.max(200, rect.width - rightInsetPx),
          height: rect.height,
        },
        0,
      );
      onLeftTransformChange(next);
      onRightTransformChange(next);
    },
    [containerRef, onLeftTransformChange, onRightTransformChange, rightInsetPx],
  );

  return {
    isPanning,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleWheel,
    zoomByFactor,
    zoomToLevel,
    zoomToActual,
    zoomToFit,
  };
}
