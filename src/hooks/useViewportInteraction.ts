import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ComparisonMode,
  ImageCoordinate,
  ImageSlotId,
  SplitOrientation,
  ViewportTransform,
} from '@/core/types';
import {
  clampTransformToModeBounds,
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
  leftBounds: { width: number; height: number } | null;
  rightBounds: { width: number; height: number } | null;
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

function normalizeWheelDeltaY(e: WheelEvent): number {
  if (e.deltaMode === 1) return e.deltaY * 32;
  if (e.deltaMode === 2) return e.deltaY * 400;
  return e.deltaY;
}

/**
 * Coordinates mouse + multi-touch pointer interactions:
 * - Single-pointer pan with strict mode-aware boundary containment
 * - Two-finger pinch-to-zoom & pan on touchscreens
 * - Non-passive cursor-anchored wheel zoom (handles deltaMode & trackpad pinch)
 * - Ref-backed latest transform accumulation so rapid events never drop deltas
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
  leftBounds,
  rightBounds,
  fitTransform,
  isPixelLocked,
  rightInsetPx,
  onLeftTransformChange,
  onRightTransformChange,
  onCursorImageCoordChange,
  onTogglePixelLock,
}: UseViewportInteractionOptions) {
  const [isPanning, setIsPanning] = useState(false);
  const [activeSlot, setActiveSlot] = useState<ImageSlotId>('left');

  const latestLeftRef = useRef<ViewportTransform>(leftTransform);
  const latestRightRef = useRef<ViewportTransform>(rightTransform);
  latestLeftRef.current = leftTransform;
  latestRightRef.current = rightTransform;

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

  const clampForSlot = useCallback(
    (next: ViewportTransform, slot: ImageSlotId, rect: { width: number; height: number }) => {
      const bounds = slot === 'left' ? leftBounds ?? rightBounds : rightBounds ?? leftBounds;
      if (!bounds) return next;
      return clampTransformToModeBounds(
        next,
        bounds.width,
        bounds.height,
        { width: Math.max(1, rect.width - rightInsetPx), height: rect.height },
        mode,
        isStackedSide,
        minZoom,
      );
    },
    [isStackedSide, leftBounds, minZoom, mode, rightBounds, rightInsetPx],
  );

  const commitLeft = useCallback(
    (next: ViewportTransform, rect: { width: number; height: number }) => {
      const clamped = clampForSlot(next, 'left', rect);
      latestLeftRef.current = clamped;
      onLeftTransformChange(clamped);
      return clamped;
    },
    [clampForSlot, onLeftTransformChange],
  );

  const commitRight = useCallback(
    (next: ViewportTransform, rect: { width: number; height: number }) => {
      const clamped = clampForSlot(next, 'right', rect);
      latestRightRef.current = clamped;
      onRightTransformChange(clamped);
      return clamped;
    },
    [clampForSlot, onRightTransformChange],
  );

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

      let effectiveTransform = latestLeftRef.current;
      if (mode === 'side-by-side') {
        if (isStackedSide) {
          const isBottomPane = localY >= rect.height * 0.5;
          const base = isBottomPane ? latestRightRef.current : latestLeftRef.current;
          effectiveTransform = {
            zoom: base.zoom,
            panX: base.panX,
            panY: base.panY + (isBottomPane ? rect.height * 0.25 : -rect.height * 0.25),
          };
        } else {
          const isRightPane = localX >= rect.width * 0.5;
          const base = isRightPane ? latestRightRef.current : latestLeftRef.current;
          effectiveTransform = {
            zoom: base.zoom,
            panX: base.panX + (isRightPane ? rect.width * 0.25 : -rect.width * 0.25),
            panY: base.panY,
          };
        }
      } else if (!syncZoom && resolveActiveSlot(clientX, clientY) === 'right') {
        effectiveTransform = latestRightRef.current;
      }

      const raw = screenToImage(localX, localY, effectiveTransform);
      return {
        x: Math.floor(raw.x),
        y: Math.floor(raw.y),
      };
    },
    [containerRef, isStackedSide, mode, resolveActiveSlot, syncZoom],
  );

  const applyClampedZoom = useCallback(
    (
      current: ViewportTransform,
      nextZoomRaw: number,
      anchorX: number,
      anchorY: number,
      slot: ImageSlotId,
      rect: { width: number; height: number },
    ) => {
      const next = zoomAtPoint(current, nextZoomRaw, anchorX, anchorY, minZoom);
      if (fitTransform && next.zoom <= minZoom + 1e-4 && nextZoomRaw < current.zoom) {
        return clampForSlot(fitTransform, slot, rect);
      }
      return clampForSlot(next, slot, rect);
    },
    [clampForSlot, fitTransform, minZoom],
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

      const slot = resolveActiveSlot(e.clientX, e.clientY);
      setActiveSlot(slot);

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
        slot,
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

      const container = containerRef.current;

      // Handle two-finger pinch-to-zoom & pan
      if (activePointersRef.current.size === 2 && pinchStateRef.current && container) {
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

        const updatePinchTransform = (base: ViewportTransform, slot: ImageSlotId) => {
          const panned = panByDelta(base, dx, dy);
          return applyClampedZoom(panned, panned.zoom * scaleFactor, anchorX, anchorY, slot, rect);
        };

        if (syncZoom) {
          const next = updatePinchTransform(latestLeftRef.current, 'left');
          latestLeftRef.current = next;
          latestRightRef.current = next;
          onLeftTransformChange(next);
          onRightTransformChange(next);
        } else if (pinchStateRef.current.slot === 'left') {
          commitLeft(updatePinchTransform(latestLeftRef.current, 'left'), rect);
        } else {
          commitRight(updatePinchTransform(latestRightRef.current, 'right'), rect);
        }

        pinchStateRef.current = {
          ...pinchStateRef.current,
          distance: nextDist,
          midX: nextMidX,
          midY: nextMidY,
        };
        return;
      }

      if (dragStateRef.current.active && container) {
        const rect = container.getBoundingClientRect();
        const dx = e.clientX - dragStateRef.current.lastX;
        const dy = e.clientY - dragStateRef.current.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          dragStateRef.current.moved = true;
        }
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;

        if (syncZoom) {
          const next = clampForSlot(panByDelta(latestLeftRef.current, dx, dy), 'left', rect);
          latestLeftRef.current = next;
          latestRightRef.current = next;
          onLeftTransformChange(next);
          onRightTransformChange(next);
        } else if (dragStateRef.current.slot === 'left') {
          commitLeft(panByDelta(latestLeftRef.current, dx, dy), rect);
        } else {
          commitRight(panByDelta(latestRightRef.current, dx, dy), rect);
        }
        return;
      }

      if (!isPixelLocked && e.pointerType === 'mouse') {
        setActiveSlot(resolveActiveSlot(e.clientX, e.clientY));
        onCursorImageCoordChange(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [
      applyClampedZoom,
      clampForSlot,
      commitLeft,
      commitRight,
      containerRef,
      isPixelLocked,
      onCursorImageCoordChange,
      onLeftTransformChange,
      onRightTransformChange,
      resolveActiveSlot,
      resolveImageCoord,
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

  // Non-passive native wheel listener so Ctrl+Wheel / trackpad pinch zooms the canvas, not the page
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const { anchorX, anchorY } = toAnchorInActivePane(
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect,
      );

      const deltaY = normalizeWheelDeltaY(e);
      const sensitivity = e.ctrlKey ? 0.009 : 0.0028;
      const factor = Math.exp(-deltaY * sensitivity);
      const hoveredSlot = resolveActiveSlot(e.clientX, e.clientY);
      setActiveSlot(hoveredSlot);

      if (syncZoom) {
        const next = applyClampedZoom(
          latestLeftRef.current,
          latestLeftRef.current.zoom * factor,
          anchorX,
          anchorY,
          'left',
          rect,
        );
        latestLeftRef.current = next;
        latestRightRef.current = next;
        onLeftTransformChange(next);
        onRightTransformChange(next);
      } else if (hoveredSlot === 'left') {
        commitLeft(
          applyClampedZoom(
            latestLeftRef.current,
            latestLeftRef.current.zoom * factor,
            anchorX,
            anchorY,
            'left',
            rect,
          ),
          rect,
        );
      } else {
        commitRight(
          applyClampedZoom(
            latestRightRef.current,
            latestRightRef.current.zoom * factor,
            anchorX,
            anchorY,
            'right',
            rect,
          ),
          rect,
        );
      }
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [
    applyClampedZoom,
    commitLeft,
    commitRight,
    containerRef,
    onLeftTransformChange,
    onRightTransformChange,
    resolveActiveSlot,
    syncZoom,
    toAnchorInActivePane,
  ]);

  const zoomByFactor = useCallback(
    (factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const visibleCenterX = (rect.width - rightInsetPx) / 2;
      const anchorY = rect.height / 2;

      if (syncZoom || activeSlot === 'left') {
        const next = applyClampedZoom(
          latestLeftRef.current,
          latestLeftRef.current.zoom * factor,
          visibleCenterX,
          anchorY,
          'left',
          rect,
        );
        latestLeftRef.current = next;
        onLeftTransformChange(next);
        if (syncZoom) {
          latestRightRef.current = next;
          onRightTransformChange(next);
        }
      } else {
        const next = applyClampedZoom(
          latestRightRef.current,
          latestRightRef.current.zoom * factor,
          visibleCenterX,
          anchorY,
          'right',
          rect,
        );
        latestRightRef.current = next;
        onRightTransformChange(next);
      }
    },
    [
      activeSlot,
      applyClampedZoom,
      containerRef,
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
      const anchorY = rect.height / 2;

      if (syncZoom || activeSlot === 'left') {
        const next = applyClampedZoom(
          latestLeftRef.current,
          targetZoom,
          visibleCenterX,
          anchorY,
          'left',
          rect,
        );
        latestLeftRef.current = next;
        onLeftTransformChange(next);
        if (syncZoom) {
          latestRightRef.current = next;
          onRightTransformChange(next);
        }
      } else {
        const next = applyClampedZoom(
          latestRightRef.current,
          targetZoom,
          visibleCenterX,
          anchorY,
          'right',
          rect,
        );
        latestRightRef.current = next;
        onRightTransformChange(next);
      }
    },
    [
      activeSlot,
      applyClampedZoom,
      containerRef,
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
      const finalLeft = clampForSlot(next, 'left', rect);
      const finalRight = clampForSlot(next, 'right', rect);
      latestLeftRef.current = finalLeft;
      latestRightRef.current = syncZoom ? finalLeft : finalRight;
      onLeftTransformChange(finalLeft);
      onRightTransformChange(syncZoom ? finalLeft : finalRight);
    },
    [clampForSlot, containerRef, onLeftTransformChange, onRightTransformChange, rightInsetPx, syncZoom],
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
      const clamped = clampForSlot(next, 'left', rect);
      latestLeftRef.current = clamped;
      latestRightRef.current = clamped;
      onLeftTransformChange(clamped);
      onRightTransformChange(clamped);
    },
    [clampForSlot, containerRef, onLeftTransformChange, onRightTransformChange, rightInsetPx],
  );

  return {
    isPanning,
    activeSlot,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    zoomByFactor,
    zoomToLevel,
    zoomToActual,
    zoomToFit,
  };
}
