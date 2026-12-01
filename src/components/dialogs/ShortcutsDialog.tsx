import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { KEYBOARD_SHORTCUTS } from '@/hooks/useKeyboardShortcuts';

export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CATEGORIES: ReadonlyArray<'Viewport' | 'Modes' | 'Inspection'> = [
  'Viewport',
  'Modes',
  'Inspection',
];

/**
 * Borderless accessible keyboard shortcut reference dialog powered by Base UI.
 */
export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-divider-black/75" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,34rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 text-text-primary focus:outline-none">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-balance text-base font-semibold text-text-primary">
              Keyboard Shortcuts
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close shortcuts dialog"
              className="flex size-7 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="seamly-scroll max-h-[65dvh] space-y-4 overflow-y-auto pr-1">
            {CATEGORIES.map((category) => (
              <section key={category} className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase text-text-muted">{category}</h3>
                <div className="space-y-1 rounded-xl bg-surface p-1.5">
                  {KEYBOARD_SHORTCUTS.filter((item) => item.category === category).map((item) => (
                    <div
                      key={item.description}
                      className="flex items-center justify-between gap-4 rounded-lg px-2.5 py-2 text-xs"
                    >
                      <span className="text-pretty text-text-secondary">{item.description}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.keys.map((k) => (
                          <kbd
                            key={k}
                            className="min-w-6 rounded-md bg-control-badge px-1.5 py-0.5 text-center font-mono text-[11px] font-medium text-text-primary"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
