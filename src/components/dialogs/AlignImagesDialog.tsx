import { useRef } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Crosshair, Loader2, Sparkles, UserCheck, X } from 'lucide-react';

export interface AlignImagesDialogProps {
  open: boolean;
  leftDimensions: { width: number; height: number } | null;
  rightDimensions: { width: number; height: number } | null;
  hasResolutionMismatch: boolean;
  hasBothPoses: boolean;
  isAligning: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmAlign: () => void;
  onKeepOriginal: () => void;
  onAutoAlignCrossCorrelation: () => void;
  onAutoAlignPoseGuided: () => void;
  onStartAnchorSnap: () => void;
}

/**
 * Borderless modal for aligning Before and After frames: proportional resolution fit,
 * grayscale phase/cross-correlation auto-align, pose-guided similarity align, and 2-point snap.
 */
export function AlignImagesDialog({
  open,
  leftDimensions,
  rightDimensions,
  hasResolutionMismatch,
  hasBothPoses,
  isAligning,
  onOpenChange,
  onConfirmAlign,
  onKeepOriginal,
  onAutoAlignCrossCorrelation,
  onAutoAlignPoseGuided,
  onStartAnchorSnap,
}: AlignImagesDialogProps) {
  const alignButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (isAligning && !nextOpen) return;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog.Root open={open} disablePointerDismissal={isAligning} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-canvas/80" />
        <Dialog.Popup
          initialFocus={alignButtonRef}
          className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,27rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 text-text-primary shadow-2xl ring-1 ring-surface-active focus:outline-none"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-balance text-base font-semibold text-text-primary">
              Align &amp; Register Images
            </Dialog.Title>
            <Dialog.Close
              disabled={isAligning}
              aria-label="Close alignment dialog"
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:pointer-events-none disabled:opacity-50"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-2 text-pretty text-xs leading-relaxed text-text-secondary">
            {hasResolutionMismatch
              ? 'Before and After have different resolutions. Proportionally fit into a shared frame or run automatic image registration.'
              : 'Align the After frame onto Before using cross-correlation, detected pose landmarks, or interactive 2-point anchor snap.'}
          </Dialog.Description>

          {leftDimensions && rightDimensions && (
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface p-2.5 text-xs tabular-nums">
              <div className="rounded-lg bg-panel/60 px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                  <span className="size-1.5 rounded-full bg-pose-a" aria-hidden="true" />
                  <span>Before</span>
                </div>
                <div className="mt-0.5 font-medium text-text-primary">
                  {leftDimensions.width} × {leftDimensions.height}
                </div>
              </div>
              <div className="rounded-lg bg-panel/60 px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                  <span className="size-1.5 rounded-full bg-pose-b" aria-hidden="true" />
                  <span>After</span>
                </div>
                <div className="mt-0.5 font-medium text-text-primary">
                  {rightDimensions.width} × {rightDimensions.height}
                </div>
              </div>
            </div>
          )}

          {/* Smart Auto-Registration Actions */}
          <div className="mt-3 space-y-1.5">
            <button
              type="button"
              disabled={isAligning}
              onClick={onAutoAlignCrossCorrelation}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface-elevated px-3.5 py-2.5 text-left text-xs transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="size-3.5 text-pose-a" aria-hidden="true" />
                <div>
                  <div className="font-medium text-text-primary">Auto-Align (Cross-Correlation)</div>
                  <div className="text-[11px] text-text-muted">
                    Phase correlation + ZNCC pixel registration
                  </div>
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={isAligning || !hasBothPoses}
              onClick={onAutoAlignPoseGuided}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface-elevated px-3.5 py-2.5 text-left text-xs transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <UserCheck className="size-3.5 text-pose-b" aria-hidden="true" />
                <div>
                  <div className="font-medium text-text-primary">Pose-Guided Align</div>
                  <div className="text-[11px] text-text-muted">
                    {hasBothPoses
                      ? 'Match scale, rotation & offset via shoulder/hip landmarks'
                      : 'Requires detected pose landmarks on both images'}
                  </div>
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={isAligning}
              onClick={onStartAnchorSnap}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface-elevated px-3.5 py-2.5 text-left text-xs transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <Crosshair className="size-3.5 text-text-secondary" aria-hidden="true" />
                <div>
                  <div className="font-medium text-text-primary">2-Point Anchor Snap</div>
                  <div className="text-[11px] text-text-muted">
                    Click matching point on Before, then After
                  </div>
                </div>
              </div>
            </button>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isAligning}
              onClick={onKeepOriginal}
              className="rounded-xl bg-surface-elevated px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Keep Original
            </button>
            {hasResolutionMismatch && (
              <button
                ref={alignButtonRef}
                type="button"
                disabled={isAligning}
                onClick={onConfirmAlign}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-wait disabled:opacity-70"
              >
                {isAligning && (
                  <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                )}
                <span>{isAligning ? 'Aligning...' : 'Align & Fit'}</span>
              </button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
