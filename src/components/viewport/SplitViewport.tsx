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
 * Full-bleed pure-black comparison viewport displaying two equal halves on launch,
 * subtle low-glare divider line, smooth draggable slider handle, small Before/After
 * white chips, and icon-only "+" upload triggers.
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
    (clientX: number): ImageSlotId => {
      const container = containerRef.current;
      if (!container) return 'left';
      const rect = container.getBoundingClientRect();
      const ratio = pointerXToSplitRatio(clientX - rect.left, rect.width);
      return ratio <= splitRatio ? 'left' : 'right';
    },
    [containerRef, splitRatio],
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragHoverSlot(resolveSlotFromPointer(e.clientX));
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragHoverSlot(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const targetSlot = resolveSlotFromPointer(e.clientX);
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

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerDown={onPointerDownViewport}
      onPointerMove={onPointerMoveViewport}
      onPointerUp={onPointerUpViewport}
      onPointerLeave={onPointerLeaveViewport}
      onWheel={onWheelViewport}
      onDoubleClick={onDoubleClickViewport}
      className={cn(
        'relative h-full w-full overflow-hidden bg-canvas select-none',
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

      {/* Left half overlay: small white Before chip + centered + upload button */}
      <div
        className={cn(
          'pointer-events-none absolute inset-y-0 left-0 z-10 overflow-hidden transition-colors duration-150',
          dragHoverSlot === 'left' && 'bg-surface/40',
        )}
        style={{ width: leftWidth }}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => leftInputRef.current?.click()}
          aria-label="Upload Before image"
          className="pointer-events-auto absolute top-4 left-4 rounded-sm bg-chip-bg px-2 py-0.5 text-[11px] font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none"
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
              className="pointer-events-auto flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Right half overlay: small white After chip + centered + upload button */}
      <div
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 z-10 overflow-hidden transition-colors duration-150',
          dragHoverSlot === 'right' && 'bg-surface/40',
        )}
        style={{ width: rightWidth }}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => rightInputRef.current?.click()}
          aria-label="Upload After image"
          className="pointer-events-auto absolute top-4 left-4 rounded-sm bg-chip-bg px-2 py-0.5 text-[11px] font-medium text-chip-fg transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none"
        >
          After
        </button>

        {!rightImage && (
          <div
            className="flex size-full items-center justify-center"
            style={{ paddingRight: rightInsetPx > 0 ? `${rightInsetPx}px` : undefined }}
          >
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => rightInputRef.current?.click()}
              aria-label="Upload After image"
              className="pointer-events-auto flex size-10 items-center justify-center rounded-full bg-surface-active text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Fixed 1px center divider in Side mode (no slider handle) */}
      {isSideBySideMode && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px -translate-x-1/2',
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
          className="group absolute inset-y-0 z-20 w-7 -translate-x-1/2 cursor-ew-resize touch-none focus-visible:outline-none"
        >
          <div
            className={cn(
              'pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-opacity duration-150',
              isWhiteDivider ? 'bg-divider-white' : 'bg-divider-black',
            )}
          />

          <div
            className={cn(
              'pointer-events-none absolute top-1/2 left-1/2 flex h-9 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105',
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
