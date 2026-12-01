import {
  ArrowLeftRight,
  Columns2,
  Contrast,
  HelpCircle,
  Layers,
  Maximize2,
  ScanLine,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ComparisonMode, DividerTheme } from '@/core/types';

export interface TopBarProps {
  mode: ComparisonMode;
  dividerTheme: DividerTheme;
  zoom: number;
  showPoseOverlay: boolean;
  hasAnyImage: boolean;
  hasBothImages: boolean;
  isSidebarCollapsed: boolean;
  onModeChange: (mode: ComparisonMode) => void;
  onToggleDividerTheme: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomActual: () => void;
  onZoomFit: () => void;
  onTogglePoseOverlay: () => void;
  onSwapImages: () => void;
  onClearImages: () => void;
  onOpenShortcuts: () => void;
  onExpandSidebar: () => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  id: ComparisonMode;
  label: string;
  icon: typeof Columns2;
}> = [
  { id: 'split', label: 'Split', icon: Columns2 },
  { id: 'diff', label: 'Pixel Diff', icon: ScanLine },
  { id: 'overlay', label: 'Overlay', icon: Layers },
  { id: 'side-by-side', label: 'Dual', icon: ArrowLeftRight },
];

/**
 * Top inspection toolbar providing view-mode switching, white/black divider toggle,
 * synchronized zoom controls, pose overlay toggle, and keyboard shortcut help.
 */
export function TopBar({
  mode,
  dividerTheme,
  zoom,
  showPoseOverlay,
  hasAnyImage,
  hasBothImages,
  isSidebarCollapsed,
  onModeChange,
  onToggleDividerTheme,
  onZoomIn,
  onZoomOut,
  onZoomActual,
  onZoomFit,
  onTogglePoseOverlay,
  onSwapImages,
  onClearImages,
  onOpenShortcuts,
  onExpandSidebar,
}: TopBarProps) {
  return (
    <header className="z-30 flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-panel px-3">
      {/* Brand mark */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex size-6 items-center justify-center rounded-md border border-border-strong bg-surface-elevated"
          >
            <span className="h-3.5 w-px bg-divider-white" />
          </span>
          <span className="text-sm font-semibold text-text-primary">Seamly</span>
        </div>

        {/* Comparison Mode Switcher */}
        <nav aria-label="Comparison modes" className="hidden items-center gap-1 rounded-lg bg-surface p-0.5 sm:flex">
          {MODE_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = mode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onModeChange(option.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  active
                    ? 'bg-surface-active text-text-primary'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                <span>{option.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Center / Right Controls */}
      <div className="flex items-center gap-1.5">
        {/* Divider White / Black toggle */}
        <button
          type="button"
          onClick={onToggleDividerTheme}
          title="Toggle divider color (D)"
          aria-label={`Switch divider line to ${dividerTheme === 'white' ? 'black' : 'white'}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Contrast className="size-3.5" aria-hidden="true" />
          <span className="hidden md:inline">
            Line: {dividerTheme === 'white' ? 'White' : 'Black'}
          </span>
        </button>

        {/* Pose Overlay toggle */}
        <button
          type="button"
          onClick={onTogglePoseOverlay}
          title="Toggle pose overlay (P)"
          aria-pressed={showPoseOverlay}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            showPoseOverlay
              ? 'border-border-strong bg-surface-active text-text-primary'
              : 'border-border-subtle bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary',
          )}
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Pose</span>
        </button>

        {/* Synchronized Zoom Controls */}
        <div className="flex items-center rounded-lg border border-border-subtle bg-surface p-0.5">
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom out"
            title="Zoom out (-)"
            className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ZoomOut className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onZoomActual}
            title="Reset zoom to 100% (1)"
            className="min-w-12 px-1.5 text-center text-xs font-medium tabular-nums text-text-primary hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom in"
            title="Zoom in (+)"
            className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ZoomIn className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onZoomFit}
            aria-label="Fit to viewport"
            title="Fit to viewport (F)"
            className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Swap & Clear */}
        {hasBothImages && (
          <button
            type="button"
            onClick={onSwapImages}
            aria-label="Swap left and right images"
            title="Swap Before and After images"
            className="flex size-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
          </button>
        )}

        {hasAnyImage && (
          <button
            type="button"
            onClick={onClearImages}
            aria-label="Clear loaded images"
            title="Clear images"
            className="flex size-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="flex size-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-secondary transition-colors duration-150 hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <HelpCircle className="size-3.5" aria-hidden="true" />
        </button>

        {isSidebarCollapsed && (
          <button
            type="button"
            onClick={onExpandSidebar}
            className="rounded-lg border border-border-strong bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Panel
          </button>
        )}
      </div>
    </header>
  );
}
