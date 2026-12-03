import { Loader2, Maximize2, User } from 'lucide-react';
import { BODY_PART_CATEGORIES } from '@/core/pose/bodyPartClassifier';
import type { PoseEngineStatus } from '@/core/pose/poseService';
import type { BodyPartComparison, BodyPartId } from '@/core/types';
import { cn } from '@/lib/cn';

export interface BodyPartsPanelProps {
  comparisons: BodyPartComparison[];
  leftPreviewUrls: Partial<Record<BodyPartId, string>>;
  rightPreviewUrls: Partial<Record<BodyPartId, string>>;
  activeBodyPart: BodyPartId | null;
  poseStatus: PoseEngineStatus;
  poseError: string | null;
  hasAnyImage: boolean;
  showPoseOverlay: boolean;
  degreeThreshold: number;
  onTogglePoseOverlay: () => void;
  onDegreeThresholdChange: (deg: number) => void;
  onSelectBodyPart: (id: BodyPartId | null) => void;
}

const ANGLE_TOLERANCES = [10, 15, 25] as const;

/**
 * Categorized Body Parts tab showing Before & After cropped previews, angle deltas,
 * centroid shifts, and skeleton overlay controls. Clicking any region frames it synchronously.
 */
export function BodyPartsPanel({
  comparisons,
  leftPreviewUrls,
  rightPreviewUrls,
  activeBodyPart,
  poseStatus,
  poseError,
  hasAnyImage,
  showPoseOverlay,
  degreeThreshold,
  onTogglePoseOverlay,
  onDegreeThresholdChange,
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

  if (!hasAnyImage) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs text-text-muted">
        Upload Before or After image to detect and compare body parts.
      </div>
    );
  }

  const readyItems = comparisons.filter((item) =>
    Boolean(rightPreviewUrls[item.id] || leftPreviewUrls[item.id]),
  );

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
        No human pose landmarks detected in the current image(s).
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Pose Overlay & Tolerance Controls */}
      <div className="space-y-2 rounded-xl bg-surface-elevated p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Skeleton Overlay</span>
          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-pressed={showPoseOverlay}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
              showPoseOverlay
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            <User className="size-3" aria-hidden="true" />
            <span>{showPoseOverlay ? 'Visible (P)' : 'Hidden (P)'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Angle Alert</span>
          <div className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
            {ANGLE_TOLERANCES.map((deg) => (
              <button
                key={deg}
                type="button"
                onClick={() => onDegreeThresholdChange(deg)}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none',
                  degreeThreshold === deg
                    ? 'bg-control-thumb text-accent-foreground'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {deg}°
              </button>
            ))}
          </div>
        </div>
      </div>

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
                const leftSrc = leftPreviewUrls[item.id];
                const rightSrc = rightPreviewUrls[item.id];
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
                      {leftSrc && rightSrc ? (
                        <div className="grid size-full grid-cols-2 gap-px bg-panel">
                          <img
                            src={leftSrc}
                            alt={`Before ${item.label}`}
                            className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                          />
                          <img
                            src={rightSrc}
                            alt={`After ${item.label}`}
                            className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                          />
                        </div>
                      ) : (
                        <img
                          src={rightSrc ?? leftSrc}
                          alt={item.label}
                          className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                        />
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

                      {item.centroidShiftPx !== null && (
                        <span className="absolute bottom-1.5 left-1.5 rounded bg-panel/85 px-1.5 py-0.5 text-[10px] tabular-nums text-text-secondary">
                          {item.centroidShiftPx.toFixed(0)}px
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
