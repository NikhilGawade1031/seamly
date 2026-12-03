import { useEffect, useRef, useState } from 'react';
import { computeAlignedDrawRect } from '@/core/canvas/diffCanvasRenderer';
import { samplePixelPair } from '@/core/diff/pixelDiffEngine';
import type { PixelBuffer } from '@/core/diff/pixelDiffEngine';
import type {
  ComparisonMode,
  ImageCoordinate,
  LoadedImageAsset,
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
  rightOffset: ImageCoordinate;
  magnification?: number;
}

const LENS_SIZE = 160;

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
  const [readout, setReadout] = useState<{
    x: number;
    y: number;
    deltaPercent: number | null;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container || (!leftImage && !rightImage)) {
      setReadout(null);
      return;
    }

    const drawLens = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) {
        setReadout(null);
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

      const lensEl = lensRef.current;
      const canvas = canvasRef.current;
      if (!lensEl || !canvas) return;

      // Position near cursor, avoiding viewport edge clipping
      const offset = 18;
      const placeLeft = localX + offset + LENS_SIZE > rect.width;
      const placeTop = localY + offset + LENS_SIZE + 28 > rect.height;
      const posX = placeLeft ? Math.max(8, localX - LENS_SIZE - offset) : localX + offset;
      const posY = placeTop ? Math.max(8, localY - LENS_SIZE - 28 - offset) : localY + offset;
      lensEl.style.transform = `translate3d(${Math.round(posX)}px, ${Math.round(posY)}px, 0)`;

      const dpr = window.devicePixelRatio || 1;
      const targetPx = Math.round(LENS_SIZE * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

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

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, LENS_SIZE, LENS_SIZE);
      ctx.imageSmoothingEnabled = false;

      const half = LENS_SIZE / 2;
      const scale = Math.max(2, activeTransform.zoom * magnification);

      // Left half of lens: Before (Image A)
      if (leftImage && leftRect) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, half, LENS_SIZE);
        ctx.clip();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        ctx.drawImage(leftImage.bitmap, leftRect.x, leftRect.y, leftRect.width, leftRect.height);
        ctx.restore();
      }

      // Right half of lens: After (Image B)
      if (rightImage && rightRect) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(half, 0, half, LENS_SIZE);
        ctx.clip();
        ctx.translate(half - imgCoord.x * scale, half - imgCoord.y * scale);
        ctx.scale(scale, scale);
        ctx.drawImage(
          rightImage.bitmap,
          rightRect.x + rightOffset.x,
          rightRect.y + rightOffset.y,
          rightRect.width,
          rightRect.height,
        );
        ctx.restore();
      }

      // Center 1px split line + target crosshair
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fillRect(half, 0, 1, LENS_SIZE);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(half - 5, half - 5, 10, 10);
      ctx.restore();

      const sample = samplePixelPair(leftBuffer, rightBuffer, px, py, 1);
      setReadout({
        x: px,
        y: py,
        deltaPercent: sample ? sample.deltaPercent : null,
      });
    };

    const handleMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      drawLens(e.clientX, e.clientY);
    };

    const handleLeave = () => {
      setReadout(null);
    };

    container.addEventListener('pointermove', handleMove);
    container.addEventListener('pointerleave', handleLeave);
    return () => {
      container.removeEventListener('pointermove', handleMove);
      container.removeEventListener('pointerleave', handleLeave);
    };
  }, [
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
    splitOrientation,
    splitRatio,
    syncZoom,
  ]);

  if (!enabled) return null;

  return (
    <div
      ref={lensRef}
      aria-hidden="true"
      className={
        readout
          ? 'pointer-events-none absolute top-0 left-0 z-30 overflow-hidden rounded-2xl bg-panel shadow-xl ring-1 ring-surface-active'
          : 'pointer-events-none hidden'
      }
      style={{ width: `${LENS_SIZE}px` }}
    >
      <div className="relative" style={{ width: `${LENS_SIZE}px`, height: `${LENS_SIZE}px` }}>
        <canvas ref={canvasRef} className="block size-full" />
        <span className="absolute top-1.5 left-1.5 rounded bg-panel/85 px-1 py-0.5 text-[9px] font-semibold text-pose-a">
          A
        </span>
        <span className="absolute top-1.5 right-1.5 rounded bg-panel/85 px-1 py-0.5 text-[9px] font-semibold text-pose-b">
          B
        </span>
      </div>
      <div className="flex items-center justify-between bg-panel px-2 py-1 font-mono text-[10px] tabular-nums text-text-secondary">
        <span>
          {readout?.x ?? 0},{readout?.y ?? 0}
        </span>
        <span className="text-text-primary">
          {readout?.deltaPercent !== null && readout?.deltaPercent !== undefined
            ? `Δ ${readout.deltaPercent.toFixed(1)}%`
            : `${magnification}×`}
        </span>
      </div>
    </div>
  );
}
