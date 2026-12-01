import { Dialog } from '@base-ui/react/dialog';

export interface AlignImagesDialogProps {
  open: boolean;
  leftDimensions: { width: number; height: number } | null;
  rightDimensions: { width: number; height: number } | null;
  isAligning: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmAlign: () => void;
  onKeepOriginal: () => void;
}

/**
 * Borderless modal prompting to automatically align images when Before and After
 * resolutions differ so they fit and line up cleanly across the split screen.
 */
export function AlignImagesDialog({
  open,
  leftDimensions,
  rightDimensions,
  isAligning,
  onOpenChange,
  onConfirmAlign,
  onKeepOriginal,
}: AlignImagesDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-divider-black/75" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 text-text-primary focus:outline-none">
          <Dialog.Title className="text-balance text-base font-semibold text-text-primary">
            Automatically align images?
          </Dialog.Title>

          <Dialog.Description className="mt-2 text-pretty text-xs leading-relaxed text-text-secondary">
            These images appear to have different resolutions and may not line up correctly.
          </Dialog.Description>

          {leftDimensions && rightDimensions && (
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface p-2.5 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-text-muted">Before</div>
                <div className="font-medium text-text-primary">
                  {leftDimensions.width} × {leftDimensions.height}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">After</div>
                <div className="font-medium text-text-primary">
                  {rightDimensions.width} × {rightDimensions.height}
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isAligning}
              onClick={onKeepOriginal}
              className="rounded-xl bg-surface-elevated px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none"
            >
              Keep Original
            </button>
            <button
              type="button"
              disabled={isAligning}
              onClick={onConfirmAlign}
              className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none"
            >
              {isAligning ? 'Aligning...' : 'Align & Fit'}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
