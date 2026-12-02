import { useCallback, useRef, useState } from 'react';
import { GripVertical, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { DividerTheme, ImageSlotId, LoadedImageAsset } from '@/core/types';
import { pointerXToSplitRatio } from '@/core/viewport/viewportMath';

export interface SplitViewportProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  leftImage: LoadedImageAsset | null;
  rightImage: LoadedImageAsset | null;
  splitRatio: number;
  dividerTheme: DividerTheme;
  isSplitMode: boolean;
  isSideBySideMode: boolean;
  isStackedSide: boolean;
  isPanning: boolean;
  rightInsetPx?: number;
  onSplitRatioChange: (ratio: number) => void;
  onUploadFile: (file: File, slot: ImageSlotId) => void;
  onPointerDownViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMoveViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUpViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveViewport: () => void;
  onWheelViewport: (e: React.WheelEvent<HTMLDivElement>) => void;
  onDoubleClickViewport?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * Responsive pure-black comparison viewport supporting desktop split/side-by-side,
 * mobile portrait stacked top/bottom Side mode, touch pinch-to-zoom, and crisp dividers.
 */
export function SplitViewport({
  canvasRef,
  containerRef,
  leftImage,
  rightImage,
  splitRatio,
  dividerTheme,
  isSplitMode,
  isSideBySideMode,
  isStackedSide,
  isPanning,
  rightInsetPx = 0,
  onSplitRatioChange,
  onUploadFile,
  onPointerDownViewport,
  onPointerMoveViewport,
  onPointerUpViewport,
  onPointerLeaveViewport,
  onWheelViewport,
  onDoubleClickViewport,
}: SplitViewportProps) {
  const leftInputRef = useRef<HTMLInputElement | null>(null);
  const rightInputRef = useRef<HTMLInputElement | null>(null);
  const isDraggingSliderRef = useRef(false);
  const [dragHoverSlot, setDragHoverSlot] = useState<ImageSlotId | null>(null);

  const resolveSlotFromPointer = useCallback(
    (clientX: number, clientY?: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      if (isSideBySideMode && isStackedSide && clientY !== undefined) {
        return clientY - rect.top < rect.height * 0.5 ? 'left' : 'right';
      }
      const ratio = pointerXToSplitRatio(clientX - rect.left, rect.width);
      return ratio <= (isSplitMode ? splitRatio : 0.5) ? 'left' : 'right';
    },
    [containerRef, isSideBySideMode, isSplitMode, isStackedSide, splitRatio],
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

  const updateSliderFromClientX = useCallback(
    (clientX: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      onSplitRatioChange(pointerXToSplitRatio(clientX - rect.left, rect.width));
    },
    [containerRef, onSplitRatioChange],
  );

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    isDraggingSliderRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    e.stopPropagation();
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingSliderRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSplitRatioChange(Math.max(0, splitRatio - step));
    } else if (e.key === 'ArrowRight') {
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
  const leftWidth = isSplitMode ? dividerPercent : '50%';
  const rightWidth = isSplitMode ? rightPercent : '50%';
  const stacked = isSideBySideMode && isStackedSide;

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
        isSplitMode
          ? 'cursor-default'
          : isPanning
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
          stacked ? 'inset-x-0 top-0 h-1/2' : 'inset-y-0 left-0',
          dragHoverSlot === 'left' && 'bg-surface/40',
        )}
        style={stacked ? undefined : { width: leftWidth }}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => leftInputRef.current?.click()}
          aria-label="Upload Before image"
          className="pointer-events-auto absolute top-3 left-3 rounded-sm bg-chip-bg px-2 py-0.5 text-[11px] font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none sm:top-4 sm:left-4"
        >
          Before
        </button>

        {!leftImage && (
          <div className="flex size-full items-center justify-center">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => leftInputRef.current?.click()}
              aria-label="Upload Before image"
              className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-surface-active text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* After pane overlay */}
      <div
        className={cn(
          'pointer-events-none absolute z-10 overflow-hidden transition-colors duration-150',
          stacked ? 'inset-x-0 bottom-0 h-1/2' : 'inset-y-0 right-0',
          dragHoverSlot === 'right' && 'bg-surface/40',
        )}
        style={stacked ? undefined : { width: rightWidth }}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => rightInputRef.current?.click()}
          aria-label="Upload After image"
          className="pointer-events-auto absolute top-3 left-3 rounded-sm bg-chip-bg px-2 py-0.5 text-[11px] font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none sm:top-4 sm:left-4"
        >
          After
        </button>

        {!rightImage && (
          <div
            className="flex size-full items-center justify-center"
            style={{
              paddingRight: !stacked && rightInsetPx > 0 ? `${rightInsetPx}px` : undefined,
            }}
          >
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => rightInputRef.current?.click()}
              aria-label="Upload After image"
              className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-surface-active text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Fixed 1px divider in Side mode (horizontal when stacked on mobile portrait, vertical otherwise) */}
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

      {/* Subtle thin divider line + smooth draggable slider handle in Slide mode */}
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
          style={{ left: dividerPercent }}
          className="group absolute inset-y-0 z-20 w-8 -translate-x-1/2 cursor-ew-resize touch-none focus-visible:outline-none"
        >
          <div
            className={cn(
              'pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-opacity duration-150',
              isWhiteDivider ? 'bg-divider-white' : 'bg-divider-black',
            )}
          />

          <div
            className={cn(
              'pointer-events-none absolute top-1/2 left-1/2 flex h-10 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105',
              isWhiteDivider
                ? 'bg-surface-active text-text-primary'
                : 'bg-divider-black text-text-primary',
            )}
          >
            <GripVertical className="size-3" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
