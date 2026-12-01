import { useCallback, useRef, useState } from 'react';
import type { ComparisonMode, ImageCoordinate, ImageSlotId, ViewportTransform } from '@/core/types';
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
  splitRatio: number;
  minZoom: number;
  fitTransform: ViewportTransform | null;
  isPixelLocked: boolean;
  rightInsetPx: number;
  onLeftTransformChange: (next: ViewportTransform) => void;
  onRightTransformChange: (next: ViewportTransform) => void;
  onCursorImageCoordChange: (coord: ImageCoordinate | null) => void;
  onTogglePixelLock?: (coord: ImageCoordinate | null) => void;
}

/**
 * Coordinates synchronized (or independent) pointer panning, cursor-anchored wheel zooming,
 * double-click quick zoom, and live image-coordinate mapping across the viewport.
 */
export function useViewportInteraction({
  containerRef,
  leftTransform,
  rightTransform,
  syncZoom,
  mode,
  splitRatio,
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
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    slot: ImageSlotId;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, slot: 'left', lastX: 0, lastY: 0 });

  const resolveActiveSlot = useCallback(
    (clientX: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const boundary = mode === 'side-by-side' ? rect.width * 0.5 : rect.width * splitRatio;
      return localX < boundary ? 'left' : 'right';
    },
    [containerRef, mode, splitRatio],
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
        const splitX = rect.width * 0.5;
        const isRightPane = localX >= splitX;
        const base = isRightPane ? rightTransform : leftTransform;
        const paneOffsetX = isRightPane ? rect.width * 0.25 : -rect.width * 0.25;
        effectiveTransform = {
          zoom: base.zoom,
          panX: base.panX + paneOffsetX,
          panY: base.panY,
        };
      } else if (!syncZoom && resolveActiveSlot(clientX) === 'right') {
        effectiveTransform = rightTransform;
      }

      const raw = screenToImage(localX, localY, effectiveTransform);
      return {
        x: Math.floor(raw.x),
        y: Math.floor(raw.y),
      };
    },
    [containerRef, leftTransform, mode, resolveActiveSlot, rightTransform, splitRatio, syncZoom],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (mode === 'split') return;
      if (e.button !== 0 && e.button !== 1) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        active: true,
        moved: false,
        slot: resolveActiveSlot(e.clientX),
        lastX: e.clientX,
        lastY: e.clientY,
      };
      setIsPanning(true);
    },
    [mode, resolveActiveSlot],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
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

      if (!isPixelLocked) {
        onCursorImageCoordChange(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [
      isPixelLocked,
      leftTransform,
      onCursorImageCoordChange,
      onLeftTransformChange,
      onRightTransformChange,
      resolveImageCoord,
      rightTransform,
      syncZoom,
    ],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const wasMoved = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      setIsPanning(false);

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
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
      let anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;

      if (mode === 'side-by-side') {
        const splitX = rect.width * 0.5;
        const isRightPane = anchorX >= splitX;
        anchorX -= isRightPane ? rect.width * 0.25 : -rect.width * 0.25;
      }

      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);

      const applyClampedZoom = (current: ViewportTransform) => {
        const next = zoomAtPoint(current, current.zoom * factor, anchorX, anchorY, minZoom);
        if (fitTransform && next.zoom <= minZoom + 1e-4 && factor < 1) {
          return fitTransform;
        }
        return next;
      };

      if (syncZoom) {
        const next = applyClampedZoom(leftTransform);
        onLeftTransformChange(next);
        onRightTransformChange(next);
      } else if (resolveActiveSlot(e.clientX) === 'left') {
        onLeftTransformChange(applyClampedZoom(leftTransform));
      } else {
        onRightTransformChange(applyClampedZoom(rightTransform));
      }
    },
    [
      containerRef,
      fitTransform,
      leftTransform,
      minZoom,
      mode,
      onLeftTransformChange,
      onRightTransformChange,
      resolveActiveSlot,
      rightTransform,
      syncZoom,
    ],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const visibleCenterX = (rect.width - rightInsetPx) / 2;
      const next = zoomAtPoint(
        leftTransform,
        leftTransform.zoom * factor,
        visibleCenterX,
        rect.height / 2,
        minZoom,
      );
      const finalTransform =
        fitTransform && next.zoom <= minZoom + 1e-4 && factor < 1 ? fitTransform : next;
      onLeftTransformChange(finalTransform);
      if (syncZoom) {
        onRightTransformChange(finalTransform);
      }
    },
    [
      containerRef,
      fitTransform,
      leftTransform,
      minZoom,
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
      const next = zoomAtPoint(leftTransform, targetZoom, visibleCenterX, rect.height / 2, minZoom);
      onLeftTransformChange(next);
      if (syncZoom) {
        onRightTransformChange(next);
      }
    },
    [
      containerRef,
      leftTransform,
      minZoom,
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
      onLeftTransformChange(next);
      onRightTransformChange(next);
    },
    [containerRef, onLeftTransformChange, onRightTransformChange, rightInsetPx],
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
