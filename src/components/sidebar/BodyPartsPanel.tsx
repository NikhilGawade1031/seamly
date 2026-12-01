import { Crosshair, Eye, EyeOff, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { SizeSelector } from '@/components/controls/SizeSelector';
import type { PoseEngineStatus } from '@/core/pose/poseService';
import type {
  BodyPartComparison,
  BodyPartId,
  SampleSizePreset,
} from '@/core/types';
import { cn } from '@/lib/cn';

export interface BodyPartsPanelProps {
  comparisons: BodyPartComparison[];
  activeBodyPart: BodyPartId | null;
  poseStatus: PoseEngineStatus;
  poseError: string | null;
  showPoseOverlay: boolean;
  hasAnyImage: boolean;
  degreeThreshold: number;
  sizePreset: SampleSizePreset;
  searchQuery: string;
  onSelectBodyPart: (id: BodyPartId | null) => void;
  onRunDetection: () => void;
  onTogglePoseOverlay: () => void;
  onSizePresetChange: (size: SampleSizePreset) => void;
}

/**
 * Body Parts sidebar panel powered by MediaPipe Pose Landmarker classification.
 * Allows targeted region comparison by focusing the synchronized viewport onto any detected body part.
 */
export function BodyPartsPanel({
  comparisons,
  activeBodyPart,
  poseStatus,
  poseError,
  showPoseOverlay,
  hasAnyImage,
  degreeThreshold,
  sizePreset,
  searchQuery,
  onSelectBodyPart,
  onRunDetection,
  onTogglePoseOverlay,
  onSizePresetChange,
}: BodyPartsPanelProps) {
  const query = searchQuery.trim().toLowerCase();
  const filtered = comparisons.filter(
    (item) => !query || item.label.toLowerCase().includes(query) || item.id.includes(query),
  );

  const isBusy = poseStatus === 'initializing' || poseStatus === 'detecting';
  const hasAnyDetections = comparisons.some((c) => c.leftRegion || c.rightRegion);

  return (
    <div className="space-y-3">
      {/* Pose Engine Control Card */}
      <section className="space-y-2.5 rounded-xl border border-border-subtle bg-surface p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-text-primary">Pose Landmarker</h3>
            <p className="text-[11px] text-text-muted">
              {poseStatus === 'initializing'
                ? 'Loading local WASM runtime...'
                : poseStatus === 'detecting'
                  ? 'Classifying body landmarks...'
                  : hasAnyDetections
                    ? 'Select a region to focus & compare'
                    : 'Runs locally in-browser via MediaPipe'}
            </p>
          </div>

          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-label={showPoseOverlay ? 'Hide pose skeleton overlay' : 'Show pose skeleton overlay'}
            aria-pressed={showPoseOverlay}
            title="Toggle skeleton overlay (P)"
            className="flex size-8 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {showPoseOverlay ? (
              <Eye className="size-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasAnyImage || isBusy}
            onClick={onRunDetection}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              hasAnyImage && !isBusy
                ? 'bg-accent text-accent-foreground hover:opacity-90'
                : 'cursor-not-allowed bg-control-badge text-text-muted',
            )}
          >
            {isBusy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            <span>{isBusy ? 'Analyzing...' : hasAnyDetections ? 'Re-detect Poses' : 'Detect Body Parts'}</span>
          </button>

          {activeBodyPart && (
            <button
              type="button"
              onClick={() => onSelectBodyPart(null)}
              title="Clear region focus"
              aria-label="Reset region focus"
              className="flex size-8 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {poseError && (
          <p role="alert" className="text-pretty rounded-lg bg-control-badge px-2.5 py-2 text-[11px] text-status-danger">
            {poseError}
          </p>
        )}
      </section>

      {/* Bounding Padding Size Selector */}
      <SizeSelector label="Size" value={sizePreset} onChange={onSizePresetChange} />

      {/* Classified Body Part Cards */}
      <section className="space-y-2" aria-label="Detected body parts">
        {filtered.map((item) => {
          const isSelected = activeBodyPart === item.id;
          const isDetected = Boolean(item.leftRegion || item.rightRegion);
          const angleExceedsTolerance =
            item.angleDeltaDeg !== null && item.angleDeltaDeg > degreeThreshold;

          return (
            <button
              key={item.id}
              type="button"
              disabled={!isDetected}
              onClick={() => onSelectBodyPart(isSelected ? null : item.id)}
              className={cn(
                'w-full rounded-xl border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                isSelected
                  ? 'border-accent bg-surface-elevated'
                  : isDetected
                    ? 'border-border-subtle bg-surface hover:border-border-strong hover:bg-surface-elevated'
                    : 'cursor-not-allowed border-border-subtle bg-surface/50 opacity-55',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crosshair
                    className={cn(
                      'size-3.5',
                      isSelected ? 'text-text-primary' : 'text-text-muted',
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-text-primary">{item.label}</span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                  {item.leftRegion && (
                    <span className="rounded bg-control-badge px-1.5 py-0.5 text-pose-a">
                      A {Math.round(item.leftRegion.confidence * 100)}%
                    </span>
                  )}
                  {item.rightRegion && (
                    <span className="rounded bg-control-badge px-1.5 py-0.5 text-pose-b">
                      B {Math.round(item.rightRegion.confidence * 100)}%
                    </span>
                  )}
                </div>
              </div>

              {isDetected ? (
                <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                  <div className="rounded-md bg-control-badge px-2 py-1">
                    <div className="text-text-muted">Angle Δ</div>
                    <div
                      className={cn(
                        'font-medium',
                        angleExceedsTolerance ? 'text-status-warning' : 'text-text-primary',
                      )}
                    >
                      {item.angleDeltaDeg !== null ? `${item.angleDeltaDeg.toFixed(1)}°` : '—'}
                    </div>
                  </div>

                  <div className="rounded-md bg-control-badge px-2 py-1">
                    <div className="text-text-muted">Shift</div>
                    <div className="font-medium text-text-primary">
                      {item.centroidShiftPx !== null ? `${Math.round(item.centroidShiftPx)} px` : '—'}
                    </div>
                  </div>

                  <div className="rounded-md bg-control-badge px-2 py-1">
                    <div className="text-text-muted">Region Diff</div>
                    <div className="font-medium text-text-primary">
                      {item.regionDiffPercent !== null
                        ? `${item.regionDiffPercent.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-text-muted">
                  {hasAnyImage ? 'No landmarks classified in this region yet.' : 'Upload images to classify.'}
                </p>
              )}
            </button>
          );
        })}
      </section>
    </div>
  );
}
