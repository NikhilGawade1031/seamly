import { useCallback, useEffect, useRef, useState } from 'react';
import { applyAlignmentToCanvasContext } from '@/core/alignment/imageAlignment';
import { computeAlignedDrawRect } from '@/core/canvas/diffCanvasRenderer';
import { samplePixelPair } from '@/core/diff/pixelDiffEngine';
import type { PixelBuffer } from '@/core/diff/pixelDiffEngine';
import type {
  ComparisonMode,
  ImageCoordinate,
  LoadedImageAsset,
  RightAlignmentTransform,
  SplitOrientation,
  ViewportTransform,
} from '@/core/types';
import { screenToImage } from '@/core/viewport/viewportMath';

export interface MagnifierLoupeProps {
  enabled: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  leftImage: LoadedImageAsset | null;
  rightImage: LoadedImageAsset | null;
  leftBuffer: PixelBuffer | null;
  rightBuffer: PixelBuffer | null;
  isAutoAligned: boolean;
  isStackedSide: boolean;
  syncZoom: boolean;
  splitRatio: number;
  splitOrientation: SplitOrientation;
  mode: ComparisonMode;
  leftTransform: ViewportTransform;
  rightTransform: ViewportTransform;
  rightOffset: ImageCoordinate | Partial<RightAlignmentTransform>;
  magnification?: number;
}

interface LoupePalette {
  canvasBg: string;
  dividerWhite: string;
  textPrimary: string;
}

const LENS_SIZE = 160;
const POINTER_OFFSET = 18;
const EDGE_MARGIN = 8;
const IMAGE_BOUNDS_TOLERANCE_PX = 2;

function resolveLoupePalette(element: HTMLElement): LoupePalette {
  const styles = getComputedStyle(element);
  return {
    canvasBg: styles.getPropertyValue('--color-canvas').trim() || 'Canvas',
    dividerWhite: styles.getPropertyValue('--color-divider-white').trim() || 'CanvasText',
    textPrimary: styles.getPropertyValue('--color-text-primary').trim() || 'CanvasText',
  };
}

/**
 * Interactive dual-lens precision magnifier loupe following the pointer.
 * Draws crisp nearest-neighbor magnified pixels for Before (left half) and After (right half)
 * centered on the hovered image coordinate without triggering parent React re-renders.
 */
export function MagnifierLoupe({
  enabled,
  containerRef,
  leftImage,
  rightImage,
  leftBuffer,
  rightBuffer,
  isAutoAligned,
  isStackedSide,
  syncZoom,
  splitRatio,
  splitOrientation,
  mode,
  leftTransform,
  rightTransform,
  rightOffset,
  magnification = 6,
}: MagnifierLoupeProps) {
  const lensRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coordsRef = useRef<HTMLSpanElement | null>(null);
  const deltaRef = useRef<HTMLSpanElement | null>(null);
  const paletteRef = useRef<LoupePalette | null>(null);
  const lastClientPosRef = useRef<{ x: number; y: number } | null>(null);
  const pendingClientPosRef = useRef<{ x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const [isVisible, setIsVisible] = useState(false);
  const isVisibleRef = useRef(false);

  const setVisibility = useCallback((next: boolean) => {
    if (isVisibleRef.current === next) return;
    isVisibleRef.current = next;
    setIsVisible(next);
  }, []);

  const drawLens = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!enabled || !container || (!leftImage && !rightImage)) {
        setVisibility(false);
        return;
      }

      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        localX < 0 ||
        localY < 0 ||
        localX > rect.width ||
        localY > rect.height
      ) {
        setVisibility(false);
        return;
      }

      // Resolve effective transform under cursor (handles Side mode and independent Split zoom)
      let activeTransform = leftTransform;
      if (mode === 'side-by-side') {
        if (isStackedSide) {
          const isBottom = localY >= rect.height * 0.5;
          const base = isBottom ? rightTransform : leftTransform;
          activeTransform = {
            zoom: base.zoom,
            panX: base.panX,
            panY: base.panY + (isBottom ? rect.height * 0.25 : -rect.height * 0.25),
          };
        } else {
          const isRight = localX >= rect.width * 0.5;
          const base = isRight ? rightTransform : leftTransform;
          activeTransform = {
            zoom: base.zoom,
            panX: base.panX + (isRight ? rect.width * 0.25 : -rect.width * 0.25),
            panY: base.panY,
          };
        }
      } else if (!syncZoom && mode === 'split') {
        const isAfter =
          splitOrientation === 'horizontal'
            ? localY >= rect.height * splitRatio
            : localX >= rect.width * splitRatio;
        if (isAfter) activeTransform = rightTransform;
      }

      const imgCoord = screenToImage(localX, localY, activeTransform);
      const px = Math.floor(imgCoord.x);
      const py = Math.floor(imgCoord.y);

      const refW =
        isAutoAligned && leftImage && rightImage
          ? Math.max(leftImage.width, rightImage.width)
          : leftImage?.width ?? rightImage?.width ?? 1;
      const refH =
        isAutoAligned && leftImage && rightImage
          ? Math.max(leftImage.height, rightImage.height)
          : leftImage?.height ?? rightImage?.height ?? 1;

      const leftRect =
        isAutoAligned && leftImage && rightImage
          ? computeAlignedDrawRect(leftImage.width, leftImage.height, refW, refH)
          : leftImage
            ? { x: 0, y: 0, width: leftImage.width, height: leftImage.height }
            : null;
      const rightRect =
        isAutoAligned && leftImage && rightImage
          ? computeAlignedDrawRect(rightImage.width, rightImage.height, refW, refH)
          : rightImage
            ? { x: 0, y: 0, width: rightImage.width, height: rightImage.height }
            : null;

      // Hide loupe when pointer is outside image bounds beyond a small edge tolerance
      const ox = Number.isFinite(rightOffset.x) ? rightOffset.x! : 0;
      const oy = Number.isFinite(rightOffset.y) ? rightOffset.y! : 0;
      const minX = Math.min(
        leftRect ? leftRect.x : Infinity,
        rightRect ? rightRect.x + ox : Infinity,
      );
      const minY = Math.min(
        leftRect ? leftRect.y : Infinity,
        rightRect ? rightRect.y + oy : Infinity,
      );
      const maxX = Math.max(
        leftRect ? leftRect.x + leftRect.width : -Infinity,
        rightRect ? rightRect.x + ox + rightRect.width : -Infinity,
      );
      const maxY = Math.max(
        leftRect ? leftRect.y + leftRect.height : -Infinity,
        rightRect ? rightRect.y + oy + rightRect.height : -Infinity,
      );

      if (
        px < Math.floor(minX) - IMAGE_BOUNDS_TOLERANCE_PX ||
        py < Math.floor(minY) - IMAGE_BOUNDS_TOLERANCE_PX ||
        px >= Math.ceil(maxX) + IMAGE_BOUNDS_TOLERANCE_PX ||
        py >= Math.ceil(maxY) + IMAGE_BOUNDS_TOLERANCE_PX
      ) {
        setVisibility(false);
        return;
      }

      setVisibility(true);

      const lensEl = lensRef.current;
      const canvas = canvasRef.current;
      if (!lensEl || !canvas) return;

      const lensWidth = lensEl.offsetWidth || LENS_SIZE;
      const lensHeight = lensEl.offsetHeight || LENS_SIZE + 28;
      const placeLeft = localX + POINTER_OFFSET + lensWidth > rect.width - EDGE_MARGIN;
      const placeTop = localY + POINTER_OFFSET + lensHeight > rect.height - EDGE_MARGIN;
      const rawX = placeLeft ? localX - lensWidth - POINTER_OFFSET : localX + POINTER_OFFSET;
      const rawY = placeTop ? localY - lensHeight - POINTER_OFFSET : localY + POINTER_OFFSET;
      const posX = Math.min(Math.max(EDGE_MARGIN, rawX), Math.max(EDGE_MARGIN, rect.width - lensWidth - EDGE_MARGIN));
      const posY = Math.min(Math.max(EDGE_MARGIN, rawY), Math.max(EDGE_MARGIN, rect.height - lensHeight - EDGE_MARGIN));
      lensEl.style.transform = `translate3d(${Math.round(posX)}px, ${Math.round(posY)}px, 0)`;

      const dpr = window.devicePixelRatio || 1;
      const targetPx = Math.round(LENS_SIZE * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const palette = paletteRef.current ?? resolveLoupePalette(container);
      paletteRef.current = palette;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = palette.canvasBg;
      ctx.fillRect(0, 0, LENS_SIZE, LENS_SIZE);
      ctx.imageSmoothingEnabled = false;

      const half = LENS_SIZE / 2;
      const scale = Math.max(2, activeTransform.zoom * magnification);
      const hasBoth = Boolean(leftImage && leftRect && rightImage && rightRect);

      if (hasBoth && leftImage && leftRect && rightImage && rightRect) {
        // Dual split lens: Before (left half) & After (right half)
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, half, LENS_SIZE);
        ctx.clip();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        ctx.drawImage(leftImage.bitmap, leftRect.x, leftRect.y, leftRect.width, leftRect.height);
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.rect(half, 0, half, LENS_SIZE);
        ctx.clip();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        applyAlignmentToCanvasContext(
          ctx,
          rightRect.x + rightRect.width * 0.5,
          rightRect.y + rightRect.height * 0.5,
          rightOffset,
        );
        ctx.drawImage(
          rightImage.bitmap,
          rightRect.x,
          rightRect.y,
          rightRect.width,
          rightRect.height,
        );
        ctx.restore();

        ctx.fillStyle = palette.dividerWhite;
        ctx.fillRect(half, 0, 1, LENS_SIZE);
      } else if (leftImage && leftRect) {
        ctx.save();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        ctx.drawImage(leftImage.bitmap, leftRect.x, leftRect.y, leftRect.width, leftRect.height);
        ctx.restore();
      } else if (rightImage && rightRect) {
        ctx.save();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        applyAlignmentToCanvasContext(
          ctx,
          rightRect.x + rightRect.width * 0.5,
          rightRect.y + rightRect.height * 0.5,
          rightOffset,
        );
        ctx.drawImage(
          rightImage.bitmap,
          rightRect.x,
          rightRect.y,
          rightRect.width,
          rightRect.height,
        );
        ctx.restore();
      }

      // Target pixel reticle
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = palette.textPrimary;
      ctx.lineWidth = 1;
      const boxSize = scale >= 6 ? Math.max(8, Math.min(20, Math.round(scale))) : 10;
      ctx.strokeRect(half - boxSize / 2, half - boxSize / 2, boxSize, boxSize);
      ctx.restore();
      ctx.restore();

      const sample = samplePixelPair(leftBuffer, rightBuffer, px, py, 1);
      if (coordsRef.current) {
        coordsRef.current.textContent = `${px},${py}`;
      }
      if (deltaRef.current) {
        deltaRef.current.textContent =
          sample !== null ? `Δ ${sample.deltaPercent.toFixed(1)}%` : `${magnification}×`;
      }
    },
    [
      containerRef,
      enabled,
      isAutoAligned,
      isStackedSide,
      leftBuffer,
      leftImage,
      leftTransform,
      magnification,
      mode,
      rightBuffer,
      rightImage,
      rightOffset.x,
      rightOffset.y,
      rightTransform,
      setVisibility,
      splitOrientation,
      splitRatio,
      syncZoom,
    ],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container || (!leftImage && !rightImage)) {
      lastClientPosRef.current = null;
      pendingClientPosRef.current = null;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      setVisibility(false);
      return;
    }

    paletteRef.current = resolveLoupePalette(container);

    // Redraw immediately if cursor is already inside viewport when transforms/mode change
    if (lastClientPosRef.current) {
      drawLens(lastClientPosRef.current.x, lastClientPosRef.current.y);
    }

    const flushDraw = () => {
      rafIdRef.current = null;
      const pos = pendingClientPosRef.current;
      if (!pos) return;
      lastClientPosRef.current = pos;
      drawLens(pos.x, pos.y);
    };

    const handleMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;

      // Avoid occluding interactive overlays (toolbar, chips, split handle)
      if (
        e.target instanceof Element &&
        e.target.closest('button, input, [role="slider"], [data-loupe-ignore="true"]')
      ) {
        lastClientPosRef.current = null;
        pendingClientPosRef.current = null;
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        setVisibility(false);
        return;
      }

      pendingClientPosRef.current = { x: e.clientX, y: e.clientY };
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(flushDraw);
      }
    };

    const handleLeave = () => {
      lastClientPosRef.current = null;
      pendingClientPosRef.current = null;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      setVisibility(false);
    };

    container.addEventListener('pointermove', handleMove);
    container.addEventListener('pointerleave', handleLeave);
    return () => {
      container.removeEventListener('pointermove', handleMove);
      container.removeEventListener('pointerleave', handleLeave);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [containerRef, drawLens, enabled, leftImage, rightImage, setVisibility]);

  if (!enabled) return null;

  return (
    <div
      ref={lensRef}
      aria-hidden="true"
      className={
        isVisible
          ? 'pointer-events-none absolute top-0 left-0 z-30 overflow-hidden rounded-2xl bg-panel shadow-xl ring-1 ring-surface-active'
          : 'pointer-events-none invisible absolute top-0 left-0 z-30 overflow-hidden rounded-2xl bg-panel opacity-0'
      }
      style={{ width: `${LENS_SIZE}px` }}
    >
      <div className="relative" style={{ width: `${LENS_SIZE}px`, height: `${LENS_SIZE}px` }}>
        <canvas ref={canvasRef} className="block size-full" />
        {leftImage && (
          <span className="absolute top-1.5 left-1.5 rounded bg-panel/85 px-1 py-0.5 text-[9px] font-semibold text-pose-a">
            A
          </span>
        )}
        {rightImage && (
          <span className="absolute top-1.5 right-1.5 rounded bg-panel/85 px-1 py-0.5 text-[9px] font-semibold text-pose-b">
            B
          </span>
        )}
      </div>
      <div className="flex items-center justify-between bg-panel px-2 py-1 font-mono text-[10px] tabular-nums text-text-secondary">
        <span ref={coordsRef}>0,0</span>
        <span ref={deltaRef} className="text-text-primary">
          {magnification}×
        </span>
      </div>
    </div>
  );
}
