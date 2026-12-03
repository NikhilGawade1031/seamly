import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  GripHorizontal,
  GripVertical,
  ImagePlus,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  DividerTheme,
  ImageSlotId,
  LoadedImageAsset,
  SplitOrientation,
} from '@/core/types';
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  pointerXToSplitRatio,
} from '@/core/viewport/viewportMath';
import { cn } from '@/lib/cn';

export interface SplitViewportProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  leftImage: LoadedImageAsset | null;
  rightImage: LoadedImageAsset | null;
  splitRatio: number;
  splitOrientation: SplitOrientation;
  dividerTheme: DividerTheme;
  isSplitMode: boolean;
  isSideBySideMode: boolean;
  isStackedSide: boolean;
  isPanning: boolean;
  isLoadingSample?: boolean;
  onSplitRatioChange: (ratio: number) => void;
  onUploadFile: (file: File, slot: ImageSlotId) => void;
  onUploadBatchFiles?: (files: File[]) => void;
  onClearSlot: (slot: ImageSlotId) => void;
  onSwapImages: () => void;
  onLoadSamplePair: () => void;
  onPointerDownViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMoveViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUpViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveViewport: () => void;
  onDoubleClickViewport?: (e: React.MouseEvent<HTMLDivElement>) => void;
  children?: React.ReactNode;
}

/**
 * Responsive pure-black comparison viewport supporting desktop split/side-by-side,
 * vertical & horizontal split wiping, rich empty states, interactive slot chips, and drag/paste.
 */
export function SplitViewport({
  canvasRef,
  containerRef,
  leftImage,
  rightImage,
  splitRatio,
  splitOrientation,
  dividerTheme,
  isSplitMode,
  isSideBySideMode,
  isStackedSide,
  isPanning,
  isLoadingSample = false,
  onSplitRatioChange,
  onUploadFile,
  onUploadBatchFiles,
  onClearSlot,
  onSwapImages,
  onLoadSamplePair,
  onPointerDownViewport,
  onPointerMoveViewport,
  onPointerUpViewport,
  onPointerLeaveViewport,
  onDoubleClickViewport,
  children,
}: SplitViewportProps) {
  const leftInputRef = useRef<HTMLInputElement | null>(null);
  const rightInputRef = useRef<HTMLInputElement | null>(null);
  const isDraggingSliderRef = useRef(false);
  const pendingRatioRef = useRef<number | null>(null);
  const sliderRafRef = useRef<number | null>(null);
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [dragHoverSlot, setDragHoverSlot] = useState<ImageSlotId | null>(null);

  const isHorizontalSplit = isSplitMode && splitOrientation === 'horizontal';

  const cancelPendingSliderRaf = useCallback(() => {
    if (sliderRafRef.current !== null) {
      cancelAnimationFrame(sliderRafRef.current);
      sliderRafRef.current = null;
    }
    pendingRatioRef.current = null;
  }, []);

  useEffect(() => {
    if (!isSplitMode) {
      isDraggingSliderRef.current = false;
      setIsDraggingSlider(false);
      cancelPendingSliderRaf();
    }
  }, [cancelPendingSliderRaf, isSplitMode]);

  useEffect(() => {
    return () => {
      cancelPendingSliderRaf();
    };
  }, [cancelPendingSliderRaf]);

  const resolveSlotFromPointer = useCallback(
    (clientX: number, clientY?: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      if (
        ((isSideBySideMode && isStackedSide) || isHorizontalSplit) &&
        clientY !== undefined
      ) {
        if (rect.height <= 0) return 'left';
        const boundaryY = isHorizontalSplit ? splitRatio : 0.5;
        return clampSplitRatio((clientY - rect.top) / rect.height) <= boundaryY
          ? 'left'
          : 'right';
      }
      const ratio = pointerXToSplitRatio(clientX - rect.left, rect.width);
      return ratio <= (isSplitMode ? splitRatio : 0.5) ? 'left' : 'right';
    },
    [containerRef, isHorizontalSplit, isSideBySideMode, isSplitMode, isStackedSide, splitRatio],
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const nextSlot = resolveSlotFromPointer(e.clientX, e.clientY);
    setDragHoverSlot((prev) => (prev === nextSlot ? prev : nextSlot));
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragHoverSlot(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const targetSlot = resolveSlotFromPointer(e.clientX, e.clientY);
    setDragHoverSlot(null);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    if (files.length > 2 && onUploadBatchFiles) {
      onUploadBatchFiles(files);
      return;
    }

    if (files.length >= 2) {
      onUploadFile(files[0], 'left');
      onUploadFile(files[1], 'right');
      return;
    }

    onUploadFile(files[0], targetSlot);
  };

  const computeRatioFromPointer = useCallback(
    (clientX: number, clientY: number): number => {
      const container = containerRef.current;
      if (!container) return DEFAULT_SPLIT_RATIO;
      const rect = container.getBoundingClientRect();
      if (isHorizontalSplit) {
        if (rect.height <= 0) return DEFAULT_SPLIT_RATIO;
        return clampSplitRatio((clientY - rect.top) / rect.height);
      }
      return pointerXToSplitRatio(clientX - rect.left, rect.width);
    },
    [containerRef, isHorizontalSplit],
  );

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    isDraggingSliderRef.current = true;
    setIsDraggingSlider(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    cancelPendingSliderRaf();
    onSplitRatioChange(computeRatioFromPointer(e.clientX, e.clientY));
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    e.stopPropagation();
    pendingRatioRef.current = computeRatioFromPointer(e.clientX, e.clientY);
    if (sliderRafRef.current === null) {
      sliderRafRef.current = requestAnimationFrame(() => {
        sliderRafRef.current = null;
        if (pendingRatioRef.current !== null) {
          const next = pendingRatioRef.current;
          pendingRatioRef.current = null;
          onSplitRatioChange(next);
        }
      });
    }
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    e.stopPropagation();
    isDraggingSliderRef.current = false;
    setIsDraggingSlider(false);
    cancelPendingSliderRaf();
    onSplitRatioChange(computeRatioFromPointer(e.clientX, e.clientY));
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleSliderDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onSplitRatioChange(DEFAULT_SPLIT_RATIO);
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSplitRatioChange(clampSplitRatio(splitRatio - step));
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSplitRatioChange(clampSplitRatio(splitRatio + step));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onSplitRatioChange(clampSplitRatio(splitRatio - 0.1));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onSplitRatioChange(clampSplitRatio(splitRatio + 0.1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSplitRatioChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSplitRatioChange(1);
    }
  };

  const splitPercentInt = Math.round(splitRatio * 100);
  const dividerPercent = `${splitRatio * 100}%`;
  const rightPercent = `${(1 - splitRatio) * 100}%`;
  const isWhiteDivider = dividerTheme === 'white';
  const leftWidth = isSplitMode && !isHorizontalSplit ? dividerPercent : '50%';
  const rightWidth = isSplitMode && !isHorizontalSplit ? rightPercent : '50%';
  const stacked = isSideBySideMode && isStackedSide;
  const isEmpty = !leftImage && !rightImage;

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerDown={onPointerDownViewport}
      onPointerMove={onPointerMoveViewport}
      onPointerUp={onPointerUpViewport}
      onPointerCancel={onPointerUpViewport}
      onPointerLeave={onPointerLeaveViewport}
      onDoubleClick={onDoubleClickViewport}
      className={cn(
        'relative h-full w-full touch-none overflow-hidden bg-canvas select-none',
        isPanning
          ? 'cursor-grabbing'
          : leftImage || rightImage
            ? 'cursor-grab'
            : 'cursor-default',
      )}
    >
      {/* Hidden native file inputs */}
      <input
        ref={leftInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Upload Before image"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUploadFile(file, 'left');
          e.target.value = '';
        }}
      />
      <input
        ref={rightInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Upload After image"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUploadFile(file, 'right');
          e.target.value = '';
        }}
      />

      {/* Synchronized Canvas2D surface */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 size-full" />

      {/* Before pane drop/empty overlay */}
      <div
        className={cn(
          'pointer-events-none absolute z-10 overflow-hidden transition-colors duration-150',
          stacked
            ? 'inset-x-0 top-0 h-1/2'
            : isHorizontalSplit
              ? 'inset-x-0 top-0'
              : 'inset-y-0 left-0',
          dragHoverSlot === 'left' && 'bg-surface/45 ring-2 ring-inset ring-accent/50',
        )}
        style={
          stacked
            ? undefined
            : isHorizontalSplit
              ? { height: dividerPercent }
              : { width: leftWidth }
        }
      >
        {!leftImage && (
          <div className="flex size-full items-center justify-center p-4">
            <button
              type="button"
              disabled={isLoadingSample}
              data-loupe-ignore="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => leftInputRef.current?.click()}
              aria-label="Upload Before image"
              className="pointer-events-auto group flex max-w-56 flex-col items-center gap-2 rounded-2xl bg-panel/85 px-5 py-4 text-center ring-1 ring-surface-active/80 transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:pointer-events-none disabled:opacity-60"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-transform duration-150 group-hover:scale-105 motion-reduce:transform-none">
                <Upload className="size-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-text-primary">Load Before</span>
              <span className="text-pretty text-[11px] text-text-muted">
                Drop image, click, or paste
              </span>
            </button>
          </div>
        )}
      </div>

      {/* After pane drop/empty overlay */}
      <div
        className={cn(
          'pointer-events-none absolute z-10 overflow-hidden transition-colors duration-150',
          stacked
            ? 'inset-x-0 bottom-0 h-1/2'
            : isHorizontalSplit
              ? 'inset-x-0 bottom-0'
              : 'inset-y-0 right-0',
          dragHoverSlot === 'right' && 'bg-surface/45 ring-2 ring-inset ring-accent/50',
        )}
        style={
          stacked
            ? undefined
            : isHorizontalSplit
              ? { height: rightPercent }
              : { width: rightWidth }
        }
      >
        {!rightImage && (
          <div className="flex size-full items-center justify-center p-4">
            <button
              type="button"
              disabled={isLoadingSample}
              data-loupe-ignore="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => rightInputRef.current?.click()}
              aria-label="Upload After image"
              className="pointer-events-auto group flex max-w-56 flex-col items-center gap-2 rounded-2xl bg-panel/85 px-5 py-4 text-center ring-1 ring-surface-active/80 transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:pointer-events-none disabled:opacity-60"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-transform duration-150 group-hover:scale-105 motion-reduce:transform-none">
                <ImagePlus className="size-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-text-primary">Load After</span>
              <span className="text-pretty text-[11px] text-text-muted">
                Drop two files to load both
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Pinned Before corner chip (never clipped by split divider) */}
      <div
        data-loupe-ignore="true"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute top-3 left-3 z-20 flex items-center gap-1 rounded-md bg-panel/90 p-0.5 text-[11px] shadow-sm ring-1 ring-surface-active/70 sm:top-4 sm:left-4"
      >
        <button
          type="button"
          onClick={() => leftInputRef.current?.click()}
          aria-label="Upload or replace Before image"
          title={leftImage ? `${leftImage.name} (click to replace)` : 'Upload Before image'}
          className="flex items-center gap-1.5 rounded-sm bg-chip-bg px-2 py-0.5 font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
        >
          <span>Before</span>
          {leftImage && (
            <span className="font-mono text-[10px] opacity-70 tabular-nums">
              {leftImage.originalWidth}×{leftImage.originalHeight}
            </span>
          )}
        </button>
        {leftImage && (
          <button
            type="button"
            onClick={() => onClearSlot('left')}
            aria-label="Clear Before image"
            title="Clear Before image"
            className="flex size-5 items-center justify-center rounded-sm text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Pinned After corner chip (avoids Swap button collision and split clipping) */}
      <div
        data-loupe-ignore="true"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cn(
          'pointer-events-auto absolute z-20 flex items-center gap-1 rounded-md bg-panel/90 p-0.5 text-[11px] shadow-sm ring-1 ring-surface-active/70',
          stacked
            ? 'top-[calc(50%+0.75rem)] left-3 sm:top-[calc(50%+1rem)] sm:left-4'
            : isHorizontalSplit
              ? 'bottom-24 left-3 sm:bottom-4 sm:left-4'
              : 'top-3 right-3 sm:top-4 sm:right-4',
        )}
      >
        <button
          type="button"
          onClick={() => rightInputRef.current?.click()}
          aria-label="Upload or replace After image"
          title={rightImage ? `${rightImage.name} (click to replace)` : 'Upload After image'}
          className="flex items-center gap-1.5 rounded-sm bg-chip-bg px-2 py-0.5 font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
        >
          <span>After</span>
          {rightImage && (
            <span className="font-mono text-[10px] opacity-70 tabular-nums">
              {rightImage.originalWidth}×{rightImage.originalHeight}
            </span>
          )}
        </button>
        {rightImage && (
          <button
            type="button"
            onClick={() => onClearSlot('right')}
            aria-label="Clear After image"
            title="Clear After image"
            className="flex size-5 items-center justify-center rounded-sm text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Quick center Swap pill when both images are present */}
      {leftImage && rightImage && (
        <button
          type="button"
          data-loupe-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={onSwapImages}
          aria-label="Swap Before and After images"
          title="Swap Before and After"
          className="absolute top-3 left-1/2 z-20 flex size-7 -translate-x-1/2 items-center justify-center rounded-full bg-panel/90 text-text-secondary shadow-sm ring-1 ring-surface-active/70 transition-colors duration-150 hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:top-4"
        >
          <ArrowLeftRight className="size-3.5" aria-hidden="true" />
        </button>
      )}

      {/* Empty-state quick-start sample CTA */}
      {isEmpty && (
        <div
          data-loupe-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-none absolute inset-x-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-20 flex justify-center"
        >
          <button
            type="button"
            disabled={isLoadingSample}
            onClick={onLoadSamplePair}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-surface-elevated px-4 py-2 text-xs font-medium text-text-primary shadow-md ring-1 ring-surface-active transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-wait disabled:opacity-80"
          >
            {isLoadingSample ? (
              <Loader2 className="size-3.5 animate-spin text-pose-a motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Sparkles className="size-3.5 text-pose-a" aria-hidden="true" />
            )}
            <span>{isLoadingSample ? 'Generating sample...' : 'Try Sample Pair'}</span>
          </button>
        </div>
      )}

      {/* Fixed 1px divider in Side mode */}
      {isSideBySideMode && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute z-20',
            stacked
              ? 'inset-x-0 top-1/2 h-px -translate-y-1/2'
              : 'inset-y-0 left-1/2 w-px -translate-x-1/2',
            isWhiteDivider ? 'bg-divider-white' : 'bg-divider-black',
          )}
        />
      )}

      {/* Draggable divider line + handle in Slide mode */}
      {isSplitMode && (
        <div
          role="slider"
          tabIndex={0}
          data-loupe-ignore="true"
          aria-label="Before and after split divider"
          aria-orientation={isHorizontalSplit ? 'vertical' : 'horizontal'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={splitPercentInt}
          aria-valuetext={`${splitPercentInt}% Before, ${100 - splitPercentInt}% After`}
          onPointerDown={handleSliderPointerDown}
          onPointerMove={handleSliderPointerMove}
          onPointerUp={handleSliderPointerUp}
          onPointerCancel={handleSliderPointerUp}
          onDoubleClick={handleSliderDoubleClick}
          onKeyDown={handleSliderKeyDown}
          style={isHorizontalSplit ? { top: dividerPercent } : { left: dividerPercent }}
          className={cn(
            'group absolute z-20 touch-none focus-visible:outline-none',
            isHorizontalSplit
              ? 'inset-x-0 h-8 -translate-y-1/2 cursor-ns-resize'
              : 'inset-y-0 w-8 -translate-x-1/2 cursor-ew-resize',
          )}
        >
          <div
            className={cn(
              'pointer-events-none absolute transition-opacity duration-150',
              isHorizontalSplit
                ? 'inset-x-0 top-1/2 h-px -translate-y-1/2'
                : 'inset-y-0 left-1/2 w-px -translate-x-1/2',
              isWhiteDivider ? 'bg-divider-white' : 'bg-divider-black',
            )}
          />

          <div
            className={cn(
              'pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-sm transition-transform duration-150 group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-accent motion-reduce:transform-none',
              isDraggingSlider && 'scale-110',
              isHorizontalSplit ? 'h-4 w-10' : 'h-10 w-4',
              isWhiteDivider
                ? 'bg-surface-active text-text-primary ring-1 ring-divider-black/40'
                : 'bg-divider-black text-text-primary ring-1 ring-divider-white/40',
            )}
          >
            {isHorizontalSplit ? (
              <GripHorizontal className="size-3" aria-hidden="true" />
            ) : (
              <GripVertical className="size-3" aria-hidden="true" />
            )}
          </div>

          {isDraggingSlider && (
            <div
              className={cn(
                'pointer-events-none absolute rounded-md bg-panel/95 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-text-primary shadow-md ring-1 ring-surface-active',
                isHorizontalSplit
                  ? 'top-1/2 left-1/2 translate-x-7 -translate-y-1/2'
                  : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-9',
              )}
            >
              {splitPercentInt}%
            </div>
          )}
        </div>
      )}

      {children}
    </div>
  );
}
