import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ComparisonMode,
  ImageCoordinate,
  ImageSlotId,
  SplitOrientation,
  ViewportTransform,
} from '@/core/types';
import {
  clamp,
  clampTransformToModeBounds,
  computeActualSizeTransform,
  computeFitTransform,
  panByDelta,
  screenToImage,
  syncTransformAcrossBounds,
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
  rightMinZoom?: number;
  leftBounds: { width: number; height: number } | null;
  rightBounds: { width: number; height: number } | null;
  fitTransform: ViewportTransform | null;
  rightFitTransform?: ViewportTransform | null;
  isPixelLocked: boolean;
  rightInsetPx: number;
  onLeftTransformChange: (next: ViewportTransform) => void;
  onRightTransformChange: (next: ViewportTransform) => void;
  onCursorImageCoordChange: (coord: ImageCoordinate | null) => void;
  onTogglePixelLock?: (coord: ImageCoordinate | null) => void;
  onViewportClick?: (coord: ImageCoordinate, slot: ImageSlotId) => void;
}

interface PointerPos {
  x: number;
  y: number;
}

function normalizeWheelDeltaY(e: WheelEvent): number {
  let delta = e.deltaY;
  if (e.deltaMode === 1) delta *= 32;
  else if (e.deltaMode === 2) delta *= 400;
  if (!Number.isFinite(delta)) return 0;
  return clamp(delta, -600, 600);
}

function transformsEqual(a: ViewportTransform, b: ViewportTransform): boolean {
  return a.zoom === b.zoom && a.panX === b.panX && a.panY === b.panY;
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
  rightMinZoom,
  leftBounds,
  rightBounds,
  fitTransform,
  rightFitTransform = null,
  isPixelLocked,
  rightInsetPx,
  onLeftTransformChange,
  onRightTransformChange,
  onCursorImageCoordChange,
  onTogglePixelLock,
  onViewportClick,
}: UseViewportInteractionOptions) {
  const [isPanning, setIsPanning] = useState(false);
  const [activeSlot, setActiveSlot] = useState<ImageSlotId>('left');

  const latestLeftRef = useRef<ViewportTransform>(leftTransform);
  const latestRightRef = useRef<ViewportTransform>(rightTransform);
  latestLeftRef.current = leftTransform;
  latestRightRef.current = rightTransform;

  const activeSlotRef = useRef<ImageSlotId>(activeSlot);
  activeSlotRef.current = activeSlot;

  const paramsRef = useRef({
    syncZoom,
    mode,
    isStackedSide,
    splitRatio,
    splitOrientation,
    minZoom,
    rightMinZoom,
    leftBounds,
    rightBounds,
    fitTransform,
    rightFitTransform,
    isPixelLocked,
    rightInsetPx,
    onLeftTransformChange,
    onRightTransformChange,
    onCursorImageCoordChange,
    onTogglePixelLock,
    onViewportClick,
  });
  paramsRef.current = {
    syncZoom,
    mode,
    isStackedSide,
    splitRatio,
    splitOrientation,
    minZoom,
    rightMinZoom,
    leftBounds,
    rightBounds,
    fitTransform,
    rightFitTransform,
    isPixelLocked,
    rightInsetPx,
    onLeftTransformChange,
    onRightTransformChange,
    onCursorImageCoordChange,
    onTogglePixelLock,
    onViewportClick,
  };

  const lastCursorCoordRef = useRef<ImageCoordinate | null>(null);
  const activePointersRef = useRef<Map<number, PointerPos>>(new Map());
  const pinchStateRef = useRef<{
    pointerIds: [number, number];
    distance: number;
    midX: number;
    midY: number;
    slot: ImageSlotId;
  } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    wasPinching: boolean;
    pointerId: number | null;
    slot: ImageSlotId;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    wasPinching: false,
    pointerId: null,
    slot: 'left',
    lastX: 0,
    lastY: 0,
  });

  const emitCursorCoord = useCallback((next: ImageCoordinate | null) => {
    const prev = lastCursorCoordRef.current;
    if (prev === null && next === null) return;
    if (prev !== null && next !== null && prev.x === next.x && prev.y === next.y) return;
    lastCursorCoordRef.current = next;
    paramsRef.current.onCursorImageCoordChange(next);
  }, []);

  const clampForSlot = useCallback(
    (next: ViewportTransform, slot: ImageSlotId, rect: { width: number; height: number }) => {
      const {
        leftBounds: lb,
        rightBounds: rb,
        rightInsetPx: inset,
        mode: m,
        isStackedSide: stacked,
        minZoom: mz,
        rightMinZoom: rmz,
      } = paramsRef.current;
      const bounds = slot === 'left' ? lb ?? rb : rb ?? lb;
      if (!bounds) return next;
      const slotMinZoom = slot === 'right' ? (rmz ?? mz) : mz;
      return clampTransformToModeBounds(
        next,
        bounds.width,
        bounds.height,
        { width: Math.max(1, rect.width - inset), height: rect.height },
        m,
        stacked,
        slotMinZoom,
      );
    },
    [],
  );

  const commitTransforms = useCallback(
    (
      nextLeftRaw: ViewportTransform | null,
      nextRightRaw: ViewportTransform | null,
      rect: { width: number; height: number },
    ) => {
      if (paramsRef.current.syncZoom) {
        const source = nextLeftRaw ?? nextRightRaw;
        if (!source) return;
        const clampedLeft = clampForSlot(source, 'left', rect);
        const {
          leftBounds: lb,
          rightBounds: rb,
          rightInsetPx: inset,
          mode: m,
          isStackedSide: stacked,
          minZoom: mz,
          rightMinZoom: rmz,
        } = paramsRef.current;
        const sourceBounds = lb ?? rb;
        const targetBounds = rb ?? lb;
        const effectiveViewport = {
          width: Math.max(1, rect.width - inset),
          height: rect.height,
        };
        const clampedRight =
          sourceBounds && targetBounds
            ? syncTransformAcrossBounds(
                clampedLeft,
                sourceBounds,
                targetBounds,
                effectiveViewport,
                m,
                stacked,
                rmz ?? mz,
              )
            : clampedLeft;

        const leftChanged = !transformsEqual(latestLeftRef.current, clampedLeft);
        const rightChanged = !transformsEqual(latestRightRef.current, clampedRight);
        if (leftChanged) {
          latestLeftRef.current = clampedLeft;
          paramsRef.current.onLeftTransformChange(clampedLeft);
        }
        if (rightChanged) {
          latestRightRef.current = clampedRight;
          paramsRef.current.onRightTransformChange(clampedRight);
        }
        return;
      }

      if (nextLeftRaw) {
        const clampedLeft = clampForSlot(nextLeftRaw, 'left', rect);
        if (!transformsEqual(latestLeftRef.current, clampedLeft)) {
          latestLeftRef.current = clampedLeft;
          paramsRef.current.onLeftTransformChange(clampedLeft);
        }
      }
      if (nextRightRaw) {
        const clampedRight = clampForSlot(nextRightRaw, 'right', rect);
        if (!transformsEqual(latestRightRef.current, clampedRight)) {
          latestRightRef.current = clampedRight;
          paramsRef.current.onRightTransformChange(clampedRight);
        }
      }
    },
    [clampForSlot],
  );

  const resolveActiveSlot = useCallback(
    (clientX: number, clientY?: number): ImageSlotId => {
      const {
        mode: m,
        isStackedSide: stacked,
        splitOrientation: orientation,
        splitRatio: ratio,
        leftBounds: lb,
        rightBounds: rb,
      } = paramsRef.current;

      if (m !== 'side-by-side' && m !== 'split') {
        if (!lb && rb) return 'right';
        return 'left';
      }

      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      if (
        ((m === 'side-by-side' && stacked) || (m === 'split' && orientation === 'horizontal')) &&
        clientY !== undefined
      ) {
        const localY = clientY - rect.top;
        const boundaryY = m === 'side-by-side' ? rect.height * 0.5 : rect.height * ratio;
        return localY < boundaryY ? 'left' : 'right';
      }
      const localX = clientX - rect.left;
      const boundary = m === 'side-by-side' ? rect.width * 0.5 : rect.width * ratio;
      return localX < boundary ? 'left' : 'right';
    },
    [containerRef],
  );

  const toAnchorInActivePane = useCallback(
    (localX: number, localY: number, rect: DOMRect): { anchorX: number; anchorY: number } => {
      const { mode: m, isStackedSide: stacked } = paramsRef.current;
      if (m !== 'side-by-side') {
        return { anchorX: localX, anchorY: localY };
      }
      if (stacked) {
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
    [],
  );

  const resolveImageCoord = useCallback(
    (clientX: number, clientY: number): ImageCoordinate | null => {
      const container = containerRef.current;
      const { mode: m, isStackedSide: stacked, syncZoom: synced } = paramsRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;

      let effectiveTransform = latestLeftRef.current;
      if (m === 'side-by-side') {
        if (stacked) {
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
      } else if (!synced && resolveActiveSlot(clientX, clientY) === 'right') {
        effectiveTransform = latestRightRef.current;
      }

      const raw = screenToImage(localX, localY, effectiveTransform);
      return {
        x: Math.floor(raw.x),
        y: Math.floor(raw.y),
      };
    },
    [containerRef, resolveActiveSlot],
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
      const { minZoom: mz, rightMinZoom: rmz, fitTransform: fit, rightFitTransform: rFit } =
        paramsRef.current;
      const slotMinZoom = slot === 'right' ? (rmz ?? mz) : mz;
      const slotFit = slot === 'right' ? (rFit ?? fit) : fit;
      const next = zoomAtPoint(current, nextZoomRaw, anchorX, anchorY, slotMinZoom);
      if (slotFit && next.zoom <= slotMinZoom + 1e-4 && nextZoomRaw < current.zoom) {
        return clampForSlot(slotFit, slot, rect);
      }
      return clampForSlot(next, slot, rect);
    },
    [clampForSlot],
  );

  const resetGestureState = useCallback(() => {
    activePointersRef.current.clear();
    pinchStateRef.current = null;
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    dragStateRef.current.wasPinching = false;
    setIsPanning(false);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
      if (!paramsRef.current.leftBounds && !paramsRef.current.rightBounds) return;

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
        const entries = Array.from(activePointersRef.current.entries());
        const [id0, pt0] = entries[0];
        const [id1, pt1] = entries[1];
        const dist = Math.hypot(pt1.x - pt0.x, pt1.y - pt0.y);
        const midX = (pt0.x + pt1.x) / 2;
        const midY = (pt0.y + pt1.y) / 2;
        pinchStateRef.current = {
          pointerIds: [id0, id1],
          distance: Math.max(1, dist),
          midX,
          midY,
          slot: resolveActiveSlot(midX, midY),
        };
        dragStateRef.current.active = false;
        dragStateRef.current.wasPinching = true;
        dragStateRef.current.pointerId = null;
        setIsPanning(false);
        return;
      }

      if (activePointersRef.current.size > 2) {
        return;
      }

      dragStateRef.current = {
        active: true,
        moved: false,
        wasPinching: false,
        pointerId: e.pointerId,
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

      // Recover cleanly if a mouse button was released outside the window without pointer capture
      if (
        e.pointerType === 'mouse' &&
        e.buttons === 0 &&
        dragStateRef.current.active &&
        dragStateRef.current.pointerId === e.pointerId
      ) {
        activePointersRef.current.delete(e.pointerId);
        dragStateRef.current.active = false;
        dragStateRef.current.pointerId = null;
        setIsPanning(false);
      }

      const container = containerRef.current;

      // Handle two-finger pinch-to-zoom & pan
      if (activePointersRef.current.size >= 2 && pinchStateRef.current && container) {
        const [id0, id1] = pinchStateRef.current.pointerIds;
        const pt0 = activePointersRef.current.get(id0);
        const pt1 = activePointersRef.current.get(id1);
        if (!pt0 || !pt1) return;

        const rect = container.getBoundingClientRect();
        const nextDist = Math.max(1, Math.hypot(pt1.x - pt0.x, pt1.y - pt0.y));
        const nextMidX = (pt0.x + pt1.x) / 2;
        const nextMidY = (pt0.y + pt1.y) / 2;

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

        if (paramsRef.current.syncZoom || pinchStateRef.current.slot === 'left') {
          commitTransforms(updatePinchTransform(latestLeftRef.current, 'left'), null, rect);
        } else {
          commitTransforms(null, updatePinchTransform(latestRightRef.current, 'right'), rect);
        }

        pinchStateRef.current = {
          ...pinchStateRef.current,
          distance: nextDist,
          midX: nextMidX,
          midY: nextMidY,
        };
        return;
      }

      if (
        dragStateRef.current.active &&
        dragStateRef.current.pointerId === e.pointerId &&
        container
      ) {
        const rect = container.getBoundingClientRect();
        const dx = e.clientX - dragStateRef.current.lastX;
        const dy = e.clientY - dragStateRef.current.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          dragStateRef.current.moved = true;
        }
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;

        if (paramsRef.current.syncZoom || dragStateRef.current.slot === 'left') {
          commitTransforms(panByDelta(latestLeftRef.current, dx, dy), null, rect);
        } else {
          commitTransforms(null, panByDelta(latestRightRef.current, dx, dy), rect);
        }
        return;
      }

      if (!paramsRef.current.isPixelLocked && e.pointerType === 'mouse') {
        if (!paramsRef.current.leftBounds && !paramsRef.current.rightBounds) {
          emitCursorCoord(null);
          return;
        }
        setActiveSlot(resolveActiveSlot(e.clientX, e.clientY));
        emitCursorCoord(resolveImageCoord(e.clientX, e.clientY));
      }
    },
    [
      applyClampedZoom,
      commitTransforms,
      containerRef,
      emitCursorCoord,
      resolveActiveSlot,
      resolveImageCoord,
      toAnchorInActivePane,
    ],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const wasTracked = activePointersRef.current.delete(e.pointerId);

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }

      if (pinchStateRef.current) {
        if (activePointersRef.current.size < 2) {
          pinchStateRef.current = null;
          if (activePointersRef.current.size === 1) {
            // Seamlessly hand off remaining touch pointer into single-finger pan
            const remaining = activePointersRef.current.entries().next().value as
              | [number, PointerPos]
              | undefined;
            if (remaining) {
              const [remId, remPos] = remaining;
              dragStateRef.current = {
                active: true,
                moved: true,
                wasPinching: true,
                pointerId: remId,
                slot: resolveActiveSlot(remPos.x, remPos.y),
                lastX: remPos.x,
                lastY: remPos.y,
              };
              setIsPanning(true);
              return;
            }
          }
          dragStateRef.current.active = false;
          dragStateRef.current.pointerId = null;
          setIsPanning(false);
        } else {
          // 3+ fingers: if one of the pinch pair lifted, re-pair using remaining pointers
          const [id0, id1] = pinchStateRef.current.pointerIds;
          if (e.pointerId === id0 || e.pointerId === id1) {
            const entries = Array.from(activePointersRef.current.entries());
            const [nextId0, pt0] = entries[0];
            const [nextId1, pt1] = entries[1];
            pinchStateRef.current = {
              pointerIds: [nextId0, nextId1],
              distance: Math.max(1, Math.hypot(pt1.x - pt0.x, pt1.y - pt0.y)),
              midX: (pt0.x + pt1.x) / 2,
              midY: (pt0.y + pt1.y) / 2,
              slot: pinchStateRef.current.slot,
            };
          }
        }
        return;
      }

      if (dragStateRef.current.pointerId !== e.pointerId) return;

      const wasMoved = dragStateRef.current.moved || dragStateRef.current.wasPinching;
      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = null;
      setIsPanning(false);

      if (
        !wasMoved &&
        wasTracked &&
        (paramsRef.current.leftBounds || paramsRef.current.rightBounds)
      ) {
        const coord = resolveImageCoord(e.clientX, e.clientY);
        if (paramsRef.current.onTogglePixelLock && e.altKey) {
          lastCursorCoordRef.current = coord;
          paramsRef.current.onTogglePixelLock(coord);
        } else if (paramsRef.current.onViewportClick && coord && e.button === 0) {
          const slot = resolveActiveSlot(e.clientX, e.clientY);
          paramsRef.current.onViewportClick(coord, slot);
        }
      }
    },
    [resolveActiveSlot, resolveImageCoord],
  );

  const handlePointerLeave = useCallback(() => {
    if (!paramsRef.current.isPixelLocked) {
      emitCursorCoord(null);
    }
  }, [emitCursorCoord]);

  // Non-passive native wheel listener so Ctrl+Wheel / trackpad pinch zooms the canvas, not the page
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!paramsRef.current.leftBounds && !paramsRef.current.rightBounds) return;

      const deltaY = normalizeWheelDeltaY(e);
      if (deltaY === 0) return;

      const rect = container.getBoundingClientRect();
      const { anchorX, anchorY } = toAnchorInActivePane(
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect,
      );

      const sensitivity = e.ctrlKey ? 0.009 : 0.0028;
      const factor = Math.exp(-deltaY * sensitivity);
      const hoveredSlot = resolveActiveSlot(e.clientX, e.clientY);
      setActiveSlot(hoveredSlot);

      if (paramsRef.current.syncZoom || hoveredSlot === 'left') {
        const next = applyClampedZoom(
          latestLeftRef.current,
          latestLeftRef.current.zoom * factor,
          anchorX,
          anchorY,
          'left',
          rect,
        );
        commitTransforms(next, null, rect);
      } else {
        const next = applyClampedZoom(
          latestRightRef.current,
          latestRightRef.current.zoom * factor,
          anchorX,
          anchorY,
          'right',
          rect,
        );
        commitTransforms(null, next, rect);
      }

      if (!paramsRef.current.isPixelLocked) {
        emitCursorCoord(resolveImageCoord(e.clientX, e.clientY));
      }
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('blur', resetGestureState);
    return () => {
      container.removeEventListener('wheel', onWheel);
      window.removeEventListener('blur', resetGestureState);
    };
  }, [
    applyClampedZoom,
    commitTransforms,
    containerRef,
    emitCursorCoord,
    resetGestureState,
    resolveActiveSlot,
    resolveImageCoord,
    toAnchorInActivePane,
  ]);

  const applyZoomCentered = useCallback(
    (computeTargetZoom: (currentZoom: number) => number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const visibleCenterX = (rect.width - paramsRef.current.rightInsetPx) / 2;
      const anchorY = rect.height / 2;

      if (paramsRef.current.syncZoom || activeSlotRef.current === 'left') {
        const target = computeTargetZoom(latestLeftRef.current.zoom);
        if (!Number.isFinite(target) || target <= 0) return;
        const next = applyClampedZoom(
          latestLeftRef.current,
          target,
          visibleCenterX,
          anchorY,
          'left',
          rect,
        );
        commitTransforms(next, null, rect);
      } else {
        const target = computeTargetZoom(latestRightRef.current.zoom);
        if (!Number.isFinite(target) || target <= 0) return;
        const next = applyClampedZoom(
          latestRightRef.current,
          target,
          visibleCenterX,
          anchorY,
          'right',
          rect,
        );
        commitTransforms(null, next, rect);
      }
    },
    [applyClampedZoom, commitTransforms, containerRef],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0) return;
      applyZoomCentered((currentZoom) => currentZoom * factor);
    },
    [applyZoomCentered],
  );

  const zoomToLevel = useCallback(
    (targetZoom: number) => {
      if (!Number.isFinite(targetZoom) || targetZoom <= 0) return;
      applyZoomCentered(() => targetZoom);
    },
    [applyZoomCentered],
  );

  const zoomToActual = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next = computeActualSizeTransform(imageWidth, imageHeight, {
        width: Math.max(1, rect.width - paramsRef.current.rightInsetPx),
        height: rect.height,
      });
      commitTransforms(next, next, rect);
    },
    [commitTransforms, containerRef],
  );

  const zoomToFit = useCallback(
    (imageWidth: number, imageHeight: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const availW = Math.max(1, rect.width - paramsRef.current.rightInsetPx);
      const availH = Math.max(1, rect.height);
      const { mode: m, isStackedSide: stacked } = paramsRef.current;

      let next: ViewportTransform;
      if (m === 'side-by-side') {
        const paneW = stacked ? availW : Math.max(1, availW * 0.5);
        const paneH = stacked ? Math.max(1, availH * 0.5) : availH;
        const base = computeFitTransform(imageWidth, imageHeight, { width: paneW, height: paneH }, 0);
        next = {
          zoom: base.zoom,
          panX: (availW - imageWidth * base.zoom) / 2,
          panY: (availH - imageHeight * base.zoom) / 2,
        };
      } else {
        next = computeFitTransform(imageWidth, imageHeight, { width: availW, height: availH }, 0);
      }

      commitTransforms(next, next, rect);
    },
    [commitTransforms, containerRef],
  );

  return useMemo(
    () => ({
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
    }),
    [
      activeSlot,
      handlePointerDown,
      handlePointerLeave,
      handlePointerMove,
      handlePointerUp,
      isPanning,
      zoomByFactor,
      zoomToActual,
      zoomToFit,
      zoomToLevel,
    ],
  );
}
