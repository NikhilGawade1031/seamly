import { Loader2, Maximize2 } from 'lucide-react';
import { BODY_PART_CATEGORIES } from '@/core/pose/bodyPartClassifier';
import type { PoseEngineStatus } from '@/core/pose/poseService';
import type { BodyPartComparison, BodyPartId } from '@/core/types';
import { cn } from '@/lib/cn';

export interface BodyPartsPanelProps {
  comparisons: BodyPartComparison[];
  previewUrls: Partial<Record<BodyPartId, string>>;
  activeBodyPart: BodyPartId | null;
  poseStatus: PoseEngineStatus;
  poseError: string | null;
  hasRightImage: boolean;
  degreeThreshold: number;
  onSelectBodyPart: (id: BodyPartId | null) => void;
}

/**
 * Categorized Body Parts tab showing cropped visual previews from Image B (After).
 * Clicking any classified region directly zooms the synchronized viewport to frame it,
 * with zero skeleton lines drawn over the main images.
 */
export function BodyPartsPanel({
  comparisons,
  previewUrls,
  activeBodyPart,
  poseStatus,
  poseError,
  hasRightImage,
  degreeThreshold,
  onSelectBodyPart,
}: BodyPartsPanelProps) {
  const isBusy = poseStatus === 'initializing' || poseStatus === 'detecting';

  if (poseError) {
    return (
      <p role="alert" className="rounded-xl bg-surface-elevated px-3 py-2.5 text-xs text-status-danger">
        {poseError}
      </p>
    );
  }

  if (!hasRightImage) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs text-text-muted">
        Upload After image to preview classified body parts.
      </div>
    );
  }

  const readyItems = comparisons.filter((item) => Boolean(previewUrls[item.id]));

  if (isBusy && readyItems.length === 0) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center gap-2 text-xs text-text-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        <span>Classifying body parts...</span>
      </div>
    );
  }

  if (readyItems.length === 0) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs text-text-muted">
        No body parts detected in After image.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {activeBodyPart && (
        <button
          type="button"
          onClick={() => onSelectBodyPart(null)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
        >
          <Maximize2 className="size-3.5" aria-hidden="true" />
          <span>Reset to Full View</span>
        </button>
      )}

      {BODY_PART_CATEGORIES.map((category) => {
        const items = readyItems.filter((item) => item.category === category.id);
        if (items.length === 0) return null;

        return (
          <section key={category.id} className="space-y-2">
            <h3 className="px-0.5 text-[11px] font-medium uppercase text-text-muted">
              {category.label}
            </h3>

            <div className="grid grid-cols-2 gap-2">
              {items.map((item) => {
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
                    <div className="relative aspect-square w-full overflow-hidden bg-canvas">
                      <img
                        src={previewSrc}
                        alt={item.label}
                        className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                      />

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
          </section>
        );
      })}
    </div>
  );
}
