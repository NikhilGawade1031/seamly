import { Maximize2 } from 'lucide-react';
import type { DiffSampleRegion } from '@/core/types';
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
  onSelectRegion: (region: DiffSampleRegion | null) => void;
}

/**
 * Sample Range tab displaying clustered diff patches with Before & After crop previews,
 * pixel dimensions, and target zoom levels. Clicking any card zooms directly to that region.
 */
export function SampleRangePanel({
  items,
  activeRegionId,
  hasBothImages,
  onSelectRegion,
}: SampleRangePanelProps) {
  if (!hasBothImages) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs text-text-muted">
        Upload both Before and After images to inspect sample regions.
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs text-text-muted">
        No pixel differences detected between Before and After.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {activeRegionId && (
        <button
          type="button"
          onClick={() => onSelectRegion(null)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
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
            onClick={() => onSelectRegion(isSelected ? null : region)}
            className={cn(
              'group w-full rounded-xl p-2.5 text-left transition-colors duration-150 focus-visible:outline-none',
              isSelected
                ? 'bg-surface-active'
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

              <span className="rounded-md bg-control-badge px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-secondary">
                {zoomPercent}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="aspect-square overflow-hidden rounded-lg bg-canvas">
                {leftPreviewUrl && (
                  <img
                    src={leftPreviewUrl}
                    alt={`Before sample ${region.index}`}
                    className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                  />
                )}
              </div>
              <div className="aspect-square overflow-hidden rounded-lg bg-canvas">
                {rightPreviewUrl && (
                  <img
                    src={rightPreviewUrl}
                    alt={`After sample ${region.index}`}
                    className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                  />
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
