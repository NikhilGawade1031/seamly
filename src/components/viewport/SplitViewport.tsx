import { useCallback, useRef, useState } from 'react';
import { GripVertical, ImagePlus, Upload } from 'lucide-react';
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
  onSplitRatioChange: (ratio: number) => void;
  onUploadFile: (file: File, slot: ImageSlotId) => void;
  onPointerDownViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMoveViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUpViewport: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveViewport: () => void;
  onWheelViewport: (e: React.WheelEvent<HTMLDivElement>) => void;
  overlayHud?: React.ReactNode;
}

interface EmptySlotCardProps {
  slot: ImageSlotId;
  title: string;
  isDragActive: boolean;
  onPickFile: () => void;
}

function EmptySlotCard({ slot, title, isDragActive, onPickFile }: EmptySlotCardProps) {
  return (
    <div
      className={cn(
        'pointer-events-auto flex max-w-xs flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-5 text-center transition-colors duration-150',
        isDragActive
          ? 'border-accent bg-surface-elevated'
          : 'border-border-strong bg-panel/85',
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-lg bg-surface-elevated text-text-secondary">
        <ImagePlus className="size-5" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium text-text-primary">{title}</p>
        <p className="text-pretty text-xs text-text-muted">
          Drop an image onto the {slot} half or browse locally.
        </p>
      </div>
      <button
        type="button"
        onClick={onPickFile}
        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Upload className="size-3.5" aria-hidden="true" />
        <span>Select {slot === 'left' ? 'Before' : 'After'}</span>
      </button>
    </div>
  );
}

/**
 * Full-bleed comparison viewport displaying two equal halves on launch,
 * separated by a crisp 1px white or black divider line and draggable slider handle.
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
  onSplitRatioChange,
  onUploadFile,
  onPointerDownViewport,
  onPointerMoveViewport,
  onPointerUpViewport,
  onPointerLeaveViewport,
  onWheelViewport,
  overlayHud,
}: SplitViewportProps) {
  const leftInputRef = useRef<HTMLInputElement | null>(null);
  const rightInputRef = useRef<HTMLInputElement | null>(null);
  const [dragHoverSlot, setDragHoverSlot] = useState<ImageSlotId | null>(null);
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);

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

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSlider(true);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSlider) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    onSplitRatioChange(pointerXToSplitRatio(e.clientX - rect.left, rect.width));
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingSlider(false);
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
  const isWhiteDivider = dividerTheme === 'white';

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
      className={cn(
        'viewport-checkerboard relative flex-1 overflow-hidden select-none',
        isPanning ? 'cursor-grabbing' : leftImage || rightImage ? 'cursor-grab' : 'cursor-default',
      )}
    >
      {/* Hidden native file inputs for Left (Before) and Right (After) */}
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

      {/* Synchronized comparison Canvas2D surface */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 size-full"
      />

      {overlayHud}

      {/* Empty state upload prompts aligned to left/right halves */}
      {!leftImage && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center justify-center p-6"
          style={{ width: isSplitMode ? dividerPercent : '50%' }}
        >
          <EmptySlotCard
            slot="left"
            title="Before (Image A)"
            isDragActive={dragHoverSlot === 'left'}
            onPickFile={() => leftInputRef.current?.click()}
          />
        </div>
      )}

      {!rightImage && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center justify-center p-6"
          style={{ width: isSplitMode ? `${(1 - splitRatio) * 100}%` : '50%' }}
        >
          <EmptySlotCard
            slot="right"
            title="After (Image B)"
            isDragActive={dragHoverSlot === 'right'}
            onPickFile={() => rightInputRef.current?.click()}
          />
        </div>
      )}

      {/* Corner image labels when images are loaded */}
      {(leftImage || rightImage) && (
        <>
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2">
            {leftImage && (
              <button
                type="button"
                onClick={() => leftInputRef.current?.click()}
                className="pointer-events-auto rounded-md border border-border-subtle bg-panel/90 px-2.5 py-1 text-xs text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-text-primary"
              >
                A: <span className="font-medium text-text-primary">{leftImage.name}</span>{' '}
                <span className="tabular-nums text-text-muted">
                  ({leftImage.width}×{leftImage.height})
                </span>
              </button>
            )}
          </div>
          <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2">
            {rightImage && (
              <button
                type="button"
                onClick={() => rightInputRef.current?.click()}
                className="pointer-events-auto rounded-md border border-border-subtle bg-panel/90 px-2.5 py-1 text-xs text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-text-primary"
              >
                B: <span className="font-medium text-text-primary">{rightImage.name}</span>{' '}
                <span className="tabular-nums text-text-muted">
                  ({rightImage.width}×{rightImage.height})
                </span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Side-by-side center separator */}
      {isSideBySideMode && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px -translate-x-1/2',
            isWhiteDivider ? 'bg-divider-white' : 'bg-divider-black',
          )}
        />
      )}

      {/* Crisp thin white or black divider line + draggable slider bar in Split mode */}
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
          onKeyDown={handleSliderKeyDown}
          style={{ left: dividerPercent }}
          className="group absolute inset-y-0 z-20 w-6 -translate-x-1/2 cursor-ew-resize touch-none focus-visible:outline-none"
        >
          {/* Crisp 1px divider line */}
          <div
            className={cn(
              'pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2',
              isWhiteDivider
                ? 'bg-divider-white shadow-[0_0_0_1px_var(--color-divider-halo-white)]'
                : 'bg-divider-black shadow-[0_0_0_1px_var(--color-divider-halo-black)]',
            )}
          />

          {/* Tactile draggable slider bar handle */}
          <div
            className={cn(
              'pointer-events-none absolute top-1/2 left-1/2 flex h-11 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border transition-transform duration-150 group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-accent',
              isWhiteDivider
                ? 'border-divider-black/25 bg-divider-white text-divider-black'
                : 'border-divider-white/25 bg-divider-black text-divider-white',
            )}
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
