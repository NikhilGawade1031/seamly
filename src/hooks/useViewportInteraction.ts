import { useCallback, useRef, useState } from 'react';
import type { ComparisonMode, ImageCoordinate, ViewportTransform } from '@/core/types';
import {
  computeActualSizeTransform,
  computeFitTransform,
  panByDelta,
  screenToImage,
  zoomAtPoint,
} from '@/core/viewport/viewportMath';

export interface UseViewportInteractionOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  transform: ViewportTransform;
  mode: ComparisonMode;
  isPixelLocked: boolean;
  onTransformChange: (next: ViewportTransform) => void;
  onCursorImageCoordChange: (coord: ImageCoordinate | null) => void;
  onTogglePixelLock?: (coord: ImageCoordinate | null) => void;
}

/**
 * Coordinates synchronized pointer panning, cursor-anchored wheel zooming,
 * and live image-coordinate mapping across the comparison viewport.
 */
export function useViewportInteraction({
  containerRef,
  transform,
  mode,
  isPixelLocked,
  onTransformChange,
  onCursorImageCoordChange,
  onTogglePixelLock,
}: UseViewportInteractionOptions) {
  const [isPanning, setIsPanning] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, lastX: 0, lastY: 0 });

  const resolveImageCoord = useCallback(
    (clientX: number, clientY: number): ImageCoordinate | null => {
      const container = containerRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      let localX = clientX - rect.left;
      const localY = clientY - rect.top;

      let effectiveTransform = transform;
      if (mode === 'side-by-side') {
        const isRightPane = localX >= rect.width / 2;
        effectiveTransform = {
          zoom: transform.zoom,
          panX: transform.panX + (isRightPane ? rect.width * 0.25 : -rect.width * 0.25),
          panY: transform.panY,
        };
      }

      const raw = screenToImage(localX, localY, effectiveTransform);
      return {
        x: Math.floor(raw.x),
        y: Math.floor(raw.y),
      };
    },
    [containerRef, mode, transform],
  );

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    setIsPanning(true);
  }, []);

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
        onTransformChange(panByDelta(transform, dx, dy));
        return;
      }

      if (!isPixelLocked) {
        onCursorImageCoordChange(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [isPixelLocked, onCursorImageCoordChange, onTransformChange, resolveImageCoord, transform],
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
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;

      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);
      onTransformChange(zoomAtPoint(transform, transform.zoom * factor, anchorX, anchorY));
    },
    [containerRef, onTransformChange, transform],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      onTransformChange(
        zoomAtPoint(transform, transform.zoom * factor, rect.width / 2, rect.height / 2),
      );
    },
    [containerRef, onTransformChange, transform],
  );

  const zoomToActual = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      onTransformChange(
        computeActualSizeTransform(imageWidth, imageHeight, {
          width: rect.width,
          height: rect.height,
        }),
      );
    },
    [containerRef, onTransformChange],
  );

  const zoomToFit = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      onTransformChange(
        computeFitTransform(imageWidth, imageHeight, {
          width: rect.width,
          height: rect.height,
        }),
      );
    },
    [containerRef, onTransformChange],
  );

  return {
    isPanning,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleWheel,
    zoomByFactor,
    zoomToActual,
    zoomToFit,
  };
}
