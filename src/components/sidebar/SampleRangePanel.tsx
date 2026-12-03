import { memo } from 'react';
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { SizeSelector } from '@/components/controls/SizeSelector';
import type { DiffSampleRegion, SampleSizePreset } from '@/core/types';
import { cn } from '@/lib/cn';

export interface SampleRegionPreviewItem {
  region: DiffSampleRegion;
  zoomPercent: number;
  leftPreviewUrl: string;
  rightPreviewUrl: string;
}

export interface SampleRangePanelProps {
  items: SampleRegionPreviewItem[];
  activeRegionId: string | null;
  hasBothImages: boolean;
  sampleSize: SampleSizePreset;
  onSampleSizeChange: (size: SampleSizePreset) => void;
  onSelectRegion: (region: DiffSampleRegion | null) => void;
}

/**
 * Sample Range tab displaying clustered diff patches with Before & After crop previews,
 * sensitivity size preset, sequential Prev/Next region stepping, and target zoom levels.
 */
export const SampleRangePanel = memo(function SampleRangePanel({
  items,
  activeRegionId,
  hasBothImages,
  sampleSize,
  onSampleSizeChange,
  onSelectRegion,
}: SampleRangePanelProps) {
  if (!hasBothImages) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-pretty text-xs text-text-muted">
        Upload both Before and After images to inspect sample regions.
      </div>
    );
  }

  const activeIdx = activeRegionId
    ? items.findIndex((item) => item.region.id === activeRegionId)
    : -1;

  const stepRegion = (dir: -1 | 1) => {
    if (items.length === 0) return;
    if (activeIdx === -1) {
      onSelectRegion(items[dir === 1 ? 0 : items.length - 1].region);
      return;
    }
    const nextIdx = (activeIdx + dir + items.length) % items.length;
    onSelectRegion(items[nextIdx].region);
  };

  return (
    <div className="space-y-2.5">
      <SizeSelector
        label="Sensitivity"
        value={sampleSize}
        onChange={onSampleSizeChange}
      />

      {items.length === 0 ? (
        <div className="flex min-h-36 items-center justify-center rounded-xl bg-surface-elevated px-4 text-center text-pretty text-xs text-text-muted">
          No pixel differences detected at current threshold.
        </div>
      ) : (
        <>
          {/* Quick sequential region stepper */}
          <div className="flex items-center justify-between gap-1.5 rounded-xl bg-surface-elevated p-1.5">
            <button
              type="button"
              onClick={() => stepRegion(-1)}
              aria-label="Previous changed region"
              className="flex size-7 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>

            <span className="text-xs font-medium tabular-nums text-text-secondary">
              {activeIdx >= 0
                ? `Region ${activeIdx + 1} of ${items.length}`
                : `${items.length} changed region${items.length === 1 ? '' : 's'}`}
            </span>

            <button
              type="button"
              onClick={() => stepRegion(1)}
              aria-label="Next changed region"
              className="flex size-7 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          {activeRegionId && (
            <button
              type="button"
              onClick={() => onSelectRegion(null)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Maximize2 className="size-3.5" aria-hidden="true" />
              <span>Reset to Full View</span>
            </button>
          )}

          {items.map(({ region, zoomPercent, leftPreviewUrl, rightPreviewUrl }) => {
            const isSelected = activeRegionId === region.id;
            return (
              <button
                key={region.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectRegion(isSelected ? null : region)}
                className={cn(
                  'group w-full rounded-xl p-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                  isSelected
                    ? 'bg-surface-active ring-1 ring-inset ring-accent/60'
                    : 'bg-surface-elevated hover:bg-surface-hover',
                )}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex size-5 items-center justify-center rounded-md bg-control-badge text-[11px] font-medium tabular-nums text-text-secondary">
                      {region.index}
                    </span>
                    <span className="text-xs font-medium tabular-nums text-text-primary">
                      {region.widthPx}×{region.heightPx}px
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="rounded-md bg-control-badge px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-status-warning">
                      {region.diffPercent.toFixed(0)}% Δ
                    </span>
                    <span className="rounded-md bg-control-badge px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-secondary">
                      {zoomPercent}%
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-canvas">
                    {leftPreviewUrl ? (
                      <img
                        src={leftPreviewUrl}
                        alt={`Before sample ${region.index}`}
                        decoding="async"
                        className="size-full object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-[10px] text-text-muted">
                        Before
                      </div>
                    )}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1 left-1 rounded bg-panel/80 px-1 py-px text-[9px] font-medium text-text-secondary"
                    >
                      A
                    </span>
                  </div>
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-canvas">
                    {rightPreviewUrl ? (
                      <img
                        src={rightPreviewUrl}
                        alt={`After sample ${region.index}`}
                        decoding="async"
                        className="size-full object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-[10px] text-text-muted">
                        After
                      </div>
                    )}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1 left-1 rounded bg-panel/80 px-1 py-px text-[9px] font-medium text-text-secondary"
                    >
                      B
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </>
      )}
    </div>
  );
});
