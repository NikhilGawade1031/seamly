import { memo } from 'react';
import { ChevronLeft, ChevronRight, FolderPlus, X } from 'lucide-react';
import type { BatchPairItem } from '@/core/types';
import { cn } from '@/lib/cn';

export interface BatchFilmstripBarProps {
  items: BatchPairItem[];
  activeIndex: number;
  passThresholdPercent: number;
  onSelectPair: (index: number) => void;
  onStepPair: (direction: -1 | 1) => void;
  onAddFiles: () => void;
  onClearQueue: () => void;
}

/**
 * Compact top filmstrip queue bar for stepping through batch Before/After pairs
 * with live diff percentage and pass/fail threshold badges.
 */
export const BatchFilmstripBar = memo(function BatchFilmstripBar({
  items,
  activeIndex,
  passThresholdPercent,
  onSelectPair,
  onStepPair,
  onAddFiles,
  onClearQueue,
}: BatchFilmstripBarProps) {
  if (items.length === 0) return null;

  const passedCount = items.filter((item) => item.passed === true).length;
  const evaluatedCount = items.filter((item) => item.passed !== null).length;

  return (
    <div
      data-loupe-ignore="true"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-3 left-1/2 z-30 flex max-w-[min(94vw,46rem)] -translate-x-1/2 items-center gap-1.5 rounded-2xl bg-panel/95 px-2.5 py-1.5 text-xs shadow-lg ring-1 ring-surface-active"
    >
      <button
        type="button"
        onClick={() => onStepPair(-1)}
        aria-label="Previous batch pair (Alt+Left)"
        title="Previous pair (Alt+←)"
        className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <ChevronLeft className="size-3.5" aria-hidden="true" />
      </button>

      <div className="seamly-scroll flex max-w-[min(60vw,28rem)] items-center gap-1 overflow-x-auto px-0.5 py-0.5">
        {items.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectPair(idx)}
              title={`${item.leftFile.name} vs ${item.rightFile.name}`}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                active
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              {item.passed !== null && (
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    item.passed ? 'bg-status-success' : 'bg-status-danger',
                  )}
                  aria-hidden="true"
                />
              )}
              <span className="max-w-24 truncate">{item.label}</span>
              {item.changedPercent !== null && (
                <span className={cn('font-mono text-[10px]', active ? 'opacity-80' : 'text-text-muted')}>
                  {item.changedPercent.toFixed(1)}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => onStepPair(1)}
        aria-label="Next batch pair (Alt+Right)"
        title="Next pair (Alt+→)"
        className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </button>

      <span className="hidden h-4 w-px bg-surface-active sm:block" aria-hidden="true" />

      <span
        className="hidden shrink-0 font-mono text-[10px] tabular-nums text-text-muted sm:inline"
        title={`Pass budget: ≤ ${passThresholdPercent}% changed`}
      >
        {evaluatedCount > 0 ? `${passedCount}/${evaluatedCount} pass` : `${items.length} pairs`}
      </span>

      <button
        type="button"
        onClick={onAddFiles}
        aria-label="Add batch pairs"
        title="Add batch files"
        className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-control-badge text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <FolderPlus className="size-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onClearQueue}
        aria-label="Close batch queue"
        title="Close batch queue"
        className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-control-badge text-text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
});
