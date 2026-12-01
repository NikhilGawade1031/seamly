import { Loader2 } from 'lucide-react';
import type { PoseEngineStatus } from '@/core/pose/poseService';
import type { BodyPartComparison, BodyPartId } from '@/core/types';
import { cn } from '@/lib/cn';

export interface BodyPartsPanelProps {
  comparisons: BodyPartComparison[];
  previewUrls: Partial<Record<BodyPartId, string>>;
  activeBodyPart: BodyPartId | null;
  poseStatus: PoseEngineStatus;
  poseError: string | null;
  degreeThreshold: number;
  searchQuery: string;
  onSelectBodyPart: (id: BodyPartId | null) => void;
}

/**
 * Borderless Body Parts tab panel.
 * Automatically classifies landmarks upon image upload (no manual detect button)
 * and displays cropped visual previews of each detected body part from Image B.
 */
export function BodyPartsPanel({
  comparisons,
  previewUrls,
  activeBodyPart,
  poseStatus,
  poseError,
  degreeThreshold,
  searchQuery,
  onSelectBodyPart,
}: BodyPartsPanelProps) {
  const query = searchQuery.trim().toLowerCase();
  const isBusy = poseStatus === 'initializing' || poseStatus === 'detecting';

  const detectedItems = comparisons.filter((item) => {
    const hasRegion = Boolean(item.rightRegion || item.leftRegion);
    if (!hasRegion) return false;
    return !query || item.label.toLowerCase().includes(query) || item.id.includes(query);
  });

  if (poseError) {
    return (
      <p role="alert" className="rounded-xl bg-surface-elevated px-3 py-2.5 text-xs text-status-danger">
        {poseError}
      </p>
    );
  }

  if (isBusy && detectedItems.length === 0) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center gap-2 text-xs text-text-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        <span>Detecting body parts...</span>
      </div>
    );
  }

  if (detectedItems.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {isBusy && (
        <div className="flex items-center gap-2 rounded-lg bg-surface-elevated px-3 py-1.5 text-[11px] text-text-secondary">
          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          <span>Updating body-part previews...</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {detectedItems.map((item) => {
          const isSelected = activeBodyPart === item.id;
          const previewSrc = previewUrls[item.id];
          const angleExceedsTolerance =
            item.angleDeltaDeg !== null && item.angleDeltaDeg > degreeThreshold;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectBodyPart(isSelected ? null : item.id)}
              className={cn(
                'group flex flex-col overflow-hidden rounded-xl text-left transition-colors duration-150 focus-visible:outline-none',
                isSelected
                  ? 'bg-surface-active'
                  : 'bg-surface-elevated hover:bg-surface-hover',
              )}
            >
              {/* Cropped Image B preview */}
              <div className="relative aspect-square w-full overflow-hidden bg-panel">
                {previewSrc ? (
                  <img
                    src={previewSrc}
                    alt={`${item.label} preview from After image`}
                    className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-[11px] text-text-muted">
                    No Image B
                  </div>
                )}

                {item.angleDeltaDeg !== null && (
                  <span
                    className={cn(
                      'absolute top-1.5 right-1.5 rounded bg-panel/85 px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                      angleExceedsTolerance ? 'text-status-warning' : 'text-text-primary',
                    )}
                  >
                    {item.angleDeltaDeg.toFixed(0)}°
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-1 px-2.5 py-2">
                <span className="truncate text-xs font-medium text-text-primary">
                  {item.label}
                </span>
                {item.regionDiffPercent !== null && (
                  <span className="shrink-0 text-[11px] tabular-nums text-text-muted">
                    {item.regionDiffPercent.toFixed(0)}%
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
