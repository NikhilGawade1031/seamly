import { useMemo, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Search, X } from 'lucide-react';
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
  const [query, setQuery] = useState('');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setQuery('');
    }
    onOpenChange(nextOpen);
  };

  const filteredByCategory = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATEGORIES.map((category) => ({
      category,
      items: KEYBOARD_SHORTCUTS.filter((item) => {
        if (item.category !== category) return false;
        if (!q) return true;
        return (
          item.description.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.keys.some((k) => k.toLowerCase().includes(q))
        );
      }),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-canvas/80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,34rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 text-text-primary shadow-2xl ring-1 ring-surface-active focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-balance text-base font-semibold text-text-primary">
                Keyboard Shortcuts
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-pretty text-xs text-text-secondary">
                Navigate the viewport, switch comparison modes, and inspect pixels quickly.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close shortcuts dialog"
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="relative mt-3 mb-3">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter shortcuts or keys..."
              aria-label="Filter keyboard shortcuts"
              className="h-8 w-full rounded-xl bg-surface pr-8 pl-8 text-xs text-text-primary placeholder:text-text-muted ring-1 ring-transparent transition-shadow duration-150 focus:outline-none focus:ring-accent/70"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear shortcut filter"
                className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="seamly-scroll max-h-[60dvh] space-y-4 overflow-y-auto pr-1">
            {filteredByCategory.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-surface py-8 text-center">
                <p className="text-pretty text-xs text-text-muted">
                  No shortcuts match &ldquo;{query.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded-lg bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  Clear filter
                </button>
              </div>
            ) : (
              filteredByCategory.map(({ category, items }) => (
                <section key={category} className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase text-text-muted">{category}</h3>
                  <div className="space-y-1 rounded-xl bg-surface p-1.5">
                    {items.map((item) => (
                      <div
                        key={item.description}
                        className="flex items-center justify-between gap-4 rounded-lg px-2.5 py-2 text-xs"
                      >
                        <span className="text-pretty text-text-secondary">{item.description}</span>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.keys.map((k) => (
                            <kbd
                              key={k}
                              className="min-w-6 rounded-md bg-control-badge px-1.5 py-0.5 text-center font-mono text-[11px] font-medium tabular-nums text-text-primary ring-1 ring-surface-active"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
