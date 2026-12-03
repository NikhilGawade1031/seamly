import { useCallback, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  GripHorizontal,
  GripVertical,
  ImagePlus,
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
import { clampSplitRatio, pointerXToSplitRatio } from '@/core/viewport/viewportMath';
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
  onClearSlot: (slot: ImageSlotId) => void;
  onSwapImages: () => void;
  onLoadSamplePair: () => void;
  onPointerDownViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMoveViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUpViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveViewport: () => void;
  onWheelViewport: (e: React.WheelEvent<HTMLDivElement>) => void;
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
  onClearSlot,
  onSwapImages,
  onLoadSamplePair,
  onPointerDownViewport,
  onPointerMoveViewport,
  onPointerUpViewport,
  onPointerLeaveViewport,
  onWheelViewport,
  onDoubleClickViewport,
  children,
}: SplitViewportProps) {
  const leftInputRef = useRef<HTMLInputElement | null>(null);
  const rightInputRef = useRef<HTMLInputElement | null>(null);
  const isDraggingSliderRef = useRef(false);
  const [dragHoverSlot, setDragHoverSlot] = useState<ImageSlotId | null>(null);

  const isHorizontalSplit = isSplitMode && splitOrientation === 'horizontal';

  const resolveSlotFromPointer = useCallback(
    (clientX: number, clientY?: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      if (
        ((isSideBySideMode && isStackedSide) || isHorizontalSplit) &&
        clientY !== undefined
      ) {
        const boundaryY = isHorizontalSplit ? splitRatio : 0.5;
        return clampSplitRatio((clientY - rect.top) / Math.max(1, rect.height)) <= boundaryY
          ? 'left'
          : 'right';
      }
      const ratio = pointerXToSplitRatio(clientX - rect.left, rect.width);
      return ratio <= (isSplitMode ? splitRatio : 0.5) ? 'left' : 'right';
    },
    [containerRef, isHorizontalSplit, isSideBySideMode, isSplitMode, isStackedSide, splitRatio],
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragHoverSlot(resolveSlotFromPointer(e.clientX, e.clientY));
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

    if (files.length >= 2) {
      onUploadFile(files[0], 'left');
      onUploadFile(files[1], 'right');
      return;
    }

    onUploadFile(files[0], targetSlot);
  };

  const updateSliderFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (isHorizontalSplit) {
        onSplitRatioChange(clampSplitRatio((clientY - rect.top) / Math.max(1, rect.height)));
      } else {
        onSplitRatioChange(pointerXToSplitRatio(clientX - rect.left, rect.width));
      }
    },
    [containerRef, isHorizontalSplit, onSplitRatioChange],
  );

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    isDraggingSliderRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSliderFromPointer(e.clientX, e.clientY);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    e.stopPropagation();
    updateSliderFromPointer(e.clientX, e.clientY);
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingSliderRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSplitRatioChange(Math.max(0, splitRatio - step));
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSplitRatioChange(Math.min(1, splitRatio + step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSplitRatioChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSplitRatioChange(1);
    }
  };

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
      onWheel={onWheelViewport}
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

      {/* Before pane overlay */}
      <div
        className={cn(
          'pointer-events-none absolute z-10 overflow-hidden transition-colors duration-150',
          stacked
            ? 'inset-x-0 top-0 h-1/2'
            : isHorizontalSplit
              ? 'inset-x-0 top-0'
              : 'inset-y-0 left-0',
          dragHoverSlot === 'left' && 'bg-surface/45 ring-1 ring-inset ring-accent/40',
        )}
        style={
          stacked
            ? undefined
            : isHorizontalSplit
              ? { height: dividerPercent }
              : { width: leftWidth }
        }
      >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute top-3 left-3 flex items-center gap-1 rounded-md bg-panel/90 p-0.5 text-[11px] shadow-sm sm:top-4 sm:left-4"
        >
          <button
            type="button"
            onClick={() => leftInputRef.current?.click()}
            aria-label="Upload or replace Before image"
            title={leftImage ? `${leftImage.name} (click to replace)` : 'Upload Before image'}
            className="flex items-center gap-1.5 rounded-sm bg-chip-bg px-2 py-0.5 font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none"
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
              className="flex size-5 items-center justify-center rounded-sm text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>

        {!leftImage && (
          <div className="flex size-full items-center justify-center p-4">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => leftInputRef.current?.click()}
              aria-label="Upload Before image"
              className="pointer-events-auto group flex max-w-56 flex-col items-center gap-2 rounded-2xl bg-panel/80 px-5 py-4 text-center transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-none"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-transform duration-150 group-hover:scale-105">
                <Upload className="size-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-text-primary">Load Before</span>
              <span className="text-[11px] text-text-muted">
                Drop image, click, or paste
              </span>
            </button>
          </div>
        )}
      </div>

      {/* After pane overlay */}
      <div
        className={cn(
          'pointer-events-none absolute z-10 overflow-hidden transition-colors duration-150',
          stacked
            ? 'inset-x-0 bottom-0 h-1/2'
            : isHorizontalSplit
              ? 'inset-x-0 bottom-0'
              : 'inset-y-0 right-0',
          dragHoverSlot === 'right' && 'bg-surface/45 ring-1 ring-inset ring-accent/40',
        )}
        style={
          stacked
            ? undefined
            : isHorizontalSplit
              ? { height: rightPercent }
              : { width: rightWidth }
        }
      >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            'pointer-events-auto absolute flex items-center gap-1 rounded-md bg-panel/90 p-0.5 text-[11px] shadow-sm',
            isHorizontalSplit ? 'bottom-3 left-3 sm:bottom-4 sm:left-4' : 'top-3 left-3 sm:top-4 sm:left-4',
          )}
        >
          <button
            type="button"
            onClick={() => rightInputRef.current?.click()}
            aria-label="Upload or replace After image"
            title={rightImage ? `${rightImage.name} (click to replace)` : 'Upload After image'}
            className="flex items-center gap-1.5 rounded-sm bg-chip-bg px-2 py-0.5 font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none"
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
              className="flex size-5 items-center justify-center rounded-sm text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>

        {!rightImage && (
          <div className="flex size-full items-center justify-center p-4">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => rightInputRef.current?.click()}
              aria-label="Upload After image"
              className="pointer-events-auto group flex max-w-56 flex-col items-center gap-2 rounded-2xl bg-panel/80 px-5 py-4 text-center transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-none"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-transform duration-150 group-hover:scale-105">
                <ImagePlus className="size-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-text-primary">Load After</span>
              <span className="text-[11px] text-text-muted">
                Drop two files to load both
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Quick center Swap pill when both images are present */}
      {leftImage && rightImage && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onSwapImages}
          aria-label="Swap Before and After images"
          title="Swap Before and After"
          className="absolute top-3 left-1/2 z-20 flex size-7 -translate-x-1/2 items-center justify-center rounded-full bg-panel/90 text-text-secondary shadow-sm transition-colors duration-150 hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none sm:top-4"
        >
          <ArrowLeftRight className="size-3.5" aria-hidden="true" />
        </button>
      )}

      {/* Empty-state quick-start sample CTA */}
      {isEmpty && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-none absolute inset-x-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-20 flex justify-center"
        >
          <button
            type="button"
            disabled={isLoadingSample}
            onClick={onLoadSamplePair}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-surface-elevated px-4 py-2 text-xs font-medium text-text-primary shadow-md transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
          >
            <Sparkles className="size-3.5 text-pose-a" aria-hidden="true" />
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
          aria-label="Before and after split divider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(splitRatio * 100)}
          onPointerDown={handleSliderPointerDown}
          onPointerMove={handleSliderPointerMove}
          onPointerUp={handleSliderPointerUp}
          onPointerCancel={handleSliderPointerUp}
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
              'pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105',
              isHorizontalSplit ? 'h-4 w-10' : 'h-10 w-4',
              isWhiteDivider
                ? 'bg-surface-active text-text-primary'
                : 'bg-divider-black text-text-primary',
            )}
          >
            {isHorizontalSplit ? (
              <GripHorizontal className="size-3" aria-hidden="true" />
            ) : (
              <GripVertical className="size-3" aria-hidden="true" />
            )}
          </div>
        </div>
      )}

      {children}
    </div>
  );
}
