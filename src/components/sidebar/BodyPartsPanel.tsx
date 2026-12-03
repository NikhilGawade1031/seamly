import { memo, useMemo } from 'react';
import {
  AlertTriangle,
  Hand,
  Layers,
  Link2,
  Maximize2,
  RotateCcw,
  Smile,
  User,
} from 'lucide-react';
import { BODY_PART_CATEGORIES } from '@/core/pose/bodyPartClassifier';
import type { PoseEngineStatus } from '@/core/pose/poseService';
import type {
  BodyPartComparison,
  BodyPartId,
  FaceDetectionResult,
  HandDetectionResult,
  ImageSlotId,
  SilhouetteComparisonStats,
  VisionMode,
} from '@/core/types';
import { cn } from '@/lib/cn';

export interface BodyPartsPanelProps {
  visionMode: VisionMode;
  visionBusy: boolean;
  comparisons: BodyPartComparison[];
  leftPreviewUrls: Partial<Record<BodyPartId, string>>;
  rightPreviewUrls: Partial<Record<BodyPartId, string>>;
  activeBodyPart: BodyPartId | null;
  poseStatus: PoseEngineStatus;
  poseError: string | null;
  hasAnyImage: boolean;
  showPoseOverlay: boolean;
  showSilhouetteOverlay: boolean;
  silhouetteStats: SilhouetteComparisonStats | null;
  leftSubjectCount: number;
  rightSubjectCount: number;
  leftSubjectIndex: number;
  rightSubjectIndex: number;
  faceLeft: FaceDetectionResult | null;
  faceRight: FaceDetectionResult | null;
  handLeft: HandDetectionResult | null;
  handRight: HandDetectionResult | null;
  degreeThreshold: number;
  onVisionModeChange: (mode: VisionMode) => void;
  onTogglePoseOverlay: () => void;
  onToggleSilhouetteOverlay: () => void;
  onSelectSubject: (slot: ImageSlotId, index: number) => void;
  onAutoPairSubjects: () => void;
  onDegreeThresholdChange: (deg: number) => void;
  onSelectBodyPart: (id: BodyPartId | null) => void;
  onRetryPose?: () => void;
}

const ANGLE_TOLERANCES = [10, 15, 25] as const;

const VISION_MODES: ReadonlyArray<{ id: VisionMode; label: string }> = [
  { id: 'pose', label: 'Pose' },
  { id: 'face', label: 'Face' },
  { id: 'hand', label: 'Hand' },
];

/**
 * Categorized Vision & Body Parts tab supporting multi-person Pose Landmarker,
 * Foreground Silhouette IoU, Face Mesh symmetry, and Hand Landmarker inspection.
 */
export const BodyPartsPanel = memo(function BodyPartsPanel({
  visionMode,
  visionBusy,
  comparisons,
  leftPreviewUrls,
  rightPreviewUrls,
  activeBodyPart,
  poseStatus,
  poseError,
  hasAnyImage,
  showPoseOverlay,
  showSilhouetteOverlay,
  silhouetteStats,
  leftSubjectCount,
  rightSubjectCount,
  leftSubjectIndex,
  rightSubjectIndex,
  faceLeft,
  faceRight,
  handLeft,
  handRight,
  degreeThreshold,
  onVisionModeChange,
  onTogglePoseOverlay,
  onToggleSilhouetteOverlay,
  onSelectSubject,
  onAutoPairSubjects,
  onDegreeThresholdChange,
  onSelectBodyPart,
  onRetryPose,
}: BodyPartsPanelProps) {
  const isBusy = poseStatus === 'initializing' || poseStatus === 'detecting';

  const readyItems = useMemo(
    () =>
      comparisons.filter((item) =>
        Boolean(rightPreviewUrls[item.id] || leftPreviewUrls[item.id]),
      ),
    [comparisons, leftPreviewUrls, rightPreviewUrls],
  );

  const itemsByCategory = useMemo(() => {
    const map = new Map<string, BodyPartComparison[]>();
    for (const item of readyItems) {
      const list = map.get(item.category);
      if (list) list.push(item);
      else map.set(item.category, [item]);
    }
    return map;
  }, [readyItems]);

  if (!hasAnyImage) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-pretty text-xs text-text-muted">
        Upload Before or After image to detect and compare body parts.
      </div>
    );
  }

  const errorBanner = poseError ? (
    <div
      role="alert"
      className="flex items-start justify-between gap-2 rounded-xl bg-status-danger/10 px-3 py-2.5 text-xs text-status-danger ring-1 ring-inset ring-status-danger/30"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="text-pretty leading-relaxed">{poseError}</span>
      </div>
      {onRetryPose && (
        <button
          type="button"
          onClick={onRetryPose}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-surface-elevated px-2 py-1 text-[11px] font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </div>
  ) : null;

  const visionModeBar = (
    <div
      role="group"
      aria-label="MediaPipe vision mode"
      className="grid grid-cols-3 gap-1 rounded-xl bg-surface-elevated p-1"
    >
      {VISION_MODES.map((item) => {
        const active = visionMode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onVisionModeChange(item.id)}
            className={cn(
              'flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              active
                ? 'bg-control-thumb text-accent-foreground'
                : 'text-text-secondary hover:text-text-primary',
            )}
          >
            {item.id === 'pose' && <User className="size-3" aria-hidden="true" />}
            {item.id === 'face' && <Smile className="size-3" aria-hidden="true" />}
            {item.id === 'hand' && <Hand className="size-3" aria-hidden="true" />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  if (visionMode === 'face') {
    const leftMetrics = faceLeft?.metrics ?? null;
    const rightMetrics = faceRight?.metrics ?? null;
    const hasFaces = Boolean(faceLeft?.faces.length || faceRight?.faces.length);

    return (
      <div className="space-y-3">
        {visionModeBar}
        {errorBanner}
        <div className="flex items-center justify-between rounded-xl bg-surface-elevated p-2.5">
          <span className="text-xs font-medium text-text-secondary">Face Mesh Overlay</span>
          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-pressed={showPoseOverlay}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              showPoseOverlay
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            <Smile className="size-3" aria-hidden="true" />
            <span>{showPoseOverlay ? 'Visible (P)' : 'Hidden (P)'}</span>
          </button>
        </div>

        {visionBusy ? (
          <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3 py-2.5 text-xs text-text-secondary">
            <span>Running Face Landmarker...</span>
            <span className="size-2 animate-pulse rounded-full bg-pose-a" aria-hidden="true" />
          </div>
        ) : !hasFaces ? (
          <div className="flex min-h-36 items-center justify-center rounded-xl bg-surface-elevated px-4 text-center text-xs text-text-muted">
            No face landmarks detected in current images.
          </div>
        ) : (
          <section className="space-y-2 rounded-xl bg-surface-elevated p-3 text-xs">
            <h3 className="text-[11px] font-medium uppercase text-text-muted">Face Symmetry</h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Before', metrics: leftMetrics, dot: 'bg-pose-a' },
                { label: 'After', metrics: rightMetrics, dot: 'bg-pose-b' },
              ].map((entry) => (
                <div key={entry.label} className="space-y-1.5 rounded-lg bg-control-badge p-2.5 tabular-nums">
                  <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                    <span className={cn('size-1.5 rounded-full', entry.dot)} aria-hidden="true" />
                    <span>{entry.label}</span>
                  </div>
                  {entry.metrics ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Overall</span>
                        <span className="font-mono font-semibold text-text-primary">
                          {entry.metrics.overallSymmetryPercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Eye Sym</span>
                        <span className="font-mono text-text-secondary">
                          {entry.metrics.eyeSymmetryPercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Mouth Tilt</span>
                        <span className="font-mono text-text-secondary">
                          {entry.metrics.mouthTiltDeg.toFixed(1)}°
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-text-muted">No face</div>
                  )}
                </div>
              ))}
            </div>
            {leftMetrics && rightMetrics && (
              <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5 text-[11px] tabular-nums">
                <span className="text-text-muted">Symmetry Δ</span>
                <span className="font-mono font-semibold text-text-primary">
                  {(rightMetrics.overallSymmetryPercent - leftMetrics.overallSymmetryPercent >= 0
                    ? '+'
                    : '') +
                    (rightMetrics.overallSymmetryPercent - leftMetrics.overallSymmetryPercent).toFixed(
                      1,
                    )}
                  %
                </span>
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  if (visionMode === 'hand') {
    const hasHands = Boolean(handLeft?.hands.length || handRight?.hands.length);

    return (
      <div className="space-y-3">
        {visionModeBar}
        {errorBanner}
        <div className="flex items-center justify-between rounded-xl bg-surface-elevated p-2.5">
          <span className="text-xs font-medium text-text-secondary">Hand Skeleton Overlay</span>
          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-pressed={showPoseOverlay}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              showPoseOverlay
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            <Hand className="size-3" aria-hidden="true" />
            <span>{showPoseOverlay ? 'Visible (P)' : 'Hidden (P)'}</span>
          </button>
        </div>

        {visionBusy ? (
          <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3 py-2.5 text-xs text-text-secondary">
            <span>Running Hand Landmarker...</span>
            <span className="size-2 animate-pulse rounded-full bg-pose-a" aria-hidden="true" />
          </div>
        ) : !hasHands ? (
          <div className="flex min-h-36 items-center justify-center rounded-xl bg-surface-elevated px-4 text-center text-xs text-text-muted">
            No hand landmarks detected in current images.
          </div>
        ) : (
          <div className="space-y-2">
            {[
              { label: 'Before (A)', data: handLeft, dot: 'bg-pose-a' },
              { label: 'After (B)', data: handRight, dot: 'bg-pose-b' },
            ].map((slot) => (
              <section key={slot.label} className="space-y-1.5 rounded-xl bg-surface-elevated p-3 text-xs">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary">
                  <span className={cn('size-1.5 rounded-full', slot.dot)} aria-hidden="true" />
                  <span>{slot.label}</span>
                </div>
                {slot.data && slot.data.hands.length > 0 ? (
                  slot.data.hands.map((hand, idx) => (
                    <div
                      key={`${hand.handedness}-${idx}`}
                      className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5 tabular-nums"
                    >
                      <span className="font-medium text-text-primary">
                        {hand.handedness} Hand ({Math.round(hand.score * 100)}%)
                      </span>
                      <span className="font-mono text-text-secondary">
                        Spread {hand.fingerSpreadDeg.toFixed(1)}°
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-[11px] text-text-muted">No hands detected</p>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (isBusy && readyItems.length === 0) {
    return (
      <div className="space-y-3" role="status" aria-live="polite">
        {visionModeBar}
        <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3 py-2.5 text-xs text-text-secondary">
          <span>
            {poseStatus === 'initializing'
              ? 'Loading MediaPipe Pose engine...'
              : 'Detecting body landmarks...'}
          </span>
          <span className="size-2 animate-pulse rounded-full bg-pose-a" aria-hidden="true" />
        </div>
        <div className="grid grid-cols-2 gap-2" aria-hidden="true">
          {Array.from({ length: 4 }, (_, idx) => (
            <div key={idx} className="overflow-hidden rounded-xl bg-surface-elevated">
              <div className="aspect-square w-full animate-pulse bg-surface-hover" />
              <div className="px-2.5 py-2.5">
                <div className="h-3 w-2/3 animate-pulse rounded bg-surface-hover" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (readyItems.length === 0) {
    return (
      <div className="space-y-3">
        {visionModeBar}
        {errorBanner}
        <div className="flex min-h-40 flex-col items-center justify-center gap-1.5 rounded-xl bg-surface-elevated px-4 py-6 text-center">
          <p className="text-xs font-medium text-text-secondary">
            No human pose landmarks detected
          </p>
          <p className="text-pretty text-[11px] text-text-muted">
            Switch to Face/Hand mode, Sample range, or Pro Mode for inspection.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {visionModeBar}
      {errorBanner}

      {/* Multi-person subject switcher (shown when >1 subject detected) */}
      {(leftSubjectCount > 1 || rightSubjectCount > 1) && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-text-secondary">Subjects</span>
            {leftSubjectCount > 0 && rightSubjectCount > 0 && (
              <button
                type="button"
                onClick={onAutoPairSubjects}
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <Link2 className="size-3" aria-hidden="true" />
                <span>Auto-Pair</span>
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            {leftSubjectCount > 1 && (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] text-text-muted">
                  <span className="size-1.5 rounded-full bg-pose-a" aria-hidden="true" />
                  <span>Before</span>
                </span>
                <div className="flex flex-wrap gap-1">
                  {Array.from({ length: leftSubjectCount }, (_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-pressed={leftSubjectIndex === idx}
                      onClick={() => onSelectSubject('left', idx)}
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                        leftSubjectIndex === idx
                          ? 'bg-control-thumb text-accent-foreground'
                          : 'bg-control-badge text-text-secondary hover:text-text-primary',
                      )}
                    >
                      P{idx + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {rightSubjectCount > 1 && (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] text-text-muted">
                  <span className="size-1.5 rounded-full bg-pose-b" aria-hidden="true" />
                  <span>After</span>
                </span>
                <div className="flex flex-wrap gap-1">
                  {Array.from({ length: rightSubjectCount }, (_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-pressed={rightSubjectIndex === idx}
                      onClick={() => onSelectSubject('right', idx)}
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                        rightSubjectIndex === idx
                          ? 'bg-control-thumb text-accent-foreground'
                          : 'bg-control-badge text-text-secondary hover:text-text-primary',
                      )}
                    >
                      P{idx + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Silhouette IoU & Contour Growth/Shrinkage */}
      {silhouetteStats && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Silhouette IoU</span>
            <button
              type="button"
              onClick={onToggleSilhouetteOverlay}
              aria-pressed={showSilhouetteOverlay}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                showSilhouetteOverlay
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-secondary hover:text-text-primary',
              )}
            >
              <Layers className="size-3" aria-hidden="true" />
              <span>{showSilhouetteOverlay ? 'Contour On' : 'Contour Off'}</span>
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
            <div className="rounded-lg bg-control-badge px-1.5 py-1">
              <div className="text-[10px] text-text-muted">IoU</div>
              <div className="font-mono text-xs font-semibold text-text-primary">
                {silhouetteStats.iouPercent.toFixed(1)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-1.5 py-1">
              <div className="text-[10px] text-text-muted">Growth</div>
              <div className="font-mono text-xs font-semibold text-status-success">
                +{silhouetteStats.growthPercent.toFixed(1)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-1.5 py-1">
              <div className="text-[10px] text-text-muted">Shrink</div>
              <div className="font-mono text-xs font-semibold text-status-danger">
                -{silhouetteStats.shrinkagePercent.toFixed(1)}%
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Pose Overlay & Tolerance Controls */}
      <div className="space-y-2 rounded-xl bg-surface-elevated p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Skeleton Overlay</span>
          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-pressed={showPoseOverlay}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
          <div
            role="group"
            aria-label="Angle alert tolerance"
            className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5"
          >
            {ANGLE_TOLERANCES.map((deg) => (
              <button
                key={deg}
                type="button"
                aria-pressed={degreeThreshold === deg}
                onClick={() => onDegreeThresholdChange(deg)}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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

      {isBusy && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between rounded-lg bg-surface-elevated px-2.5 py-1.5 text-[11px] text-text-muted"
        >
          <span>Updating pose landmarks...</span>
          <span className="size-1.5 animate-pulse rounded-full bg-pose-a" aria-hidden="true" />
        </div>
      )}

      {activeBodyPart && (
        <button
          type="button"
          onClick={() => onSelectBodyPart(null)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <Maximize2 className="size-3.5" aria-hidden="true" />
          <span>Reset to Full View</span>
        </button>
      )}

      {BODY_PART_CATEGORIES.map((category) => {
        const items = itemsByCategory.get(category.id);
        if (!items || items.length === 0) return null;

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
                    aria-pressed={isSelected}
                    onClick={() => onSelectBodyPart(isSelected ? null : item.id)}
                    className={cn(
                      'group flex flex-col overflow-hidden rounded-xl text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                      isSelected
                        ? 'bg-surface-active ring-1 ring-inset ring-accent/60'
                        : angleExceedsTolerance
                          ? 'bg-surface-elevated ring-1 ring-inset ring-status-warning/40 hover:bg-surface-hover'
                          : 'bg-surface-elevated hover:bg-surface-hover',
                    )}
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-canvas">
                      {leftSrc && rightSrc ? (
                        <div className="grid size-full grid-cols-2 gap-px bg-panel">
                          <img
                            src={leftSrc}
                            alt={`Before ${item.label}`}
                            decoding="async"
                            className="size-full object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                          />
                          <img
                            src={rightSrc}
                            alt={`After ${item.label}`}
                            decoding="async"
                            className="size-full object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                          />
                        </div>
                      ) : (
                        <img
                          src={rightSrc ?? leftSrc}
                          alt={item.label}
                          decoding="async"
                          className="size-full object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                        />
                      )}

                      {item.angleDeltaDeg !== null && (
                        <span
                          title={`Angle delta: ${item.angleDeltaDeg.toFixed(1)}°`}
                          className={cn(
                            'absolute top-1.5 right-1.5 rounded bg-panel/85 px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                            angleExceedsTolerance ? 'text-status-warning' : 'text-text-primary',
                          )}
                        >
                          {item.angleDeltaDeg.toFixed(0)}°
                        </span>
                      )}

                      {item.centroidShiftPx !== null && (
                        <span
                          title={`Centroid shift: ${item.centroidShiftPx.toFixed(1)}px`}
                          className="absolute bottom-1.5 left-1.5 rounded bg-panel/85 px-1.5 py-0.5 text-[10px] tabular-nums text-text-secondary"
                        >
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
});
