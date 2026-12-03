import { memo } from 'react';
import {
  Columns2,
  Compass,
  Eye,
  HelpCircle,
  Link2,
  MapPin,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Rows2,
  Ruler,
  ScanSearch,
  Unlink2,
  User,
} from 'lucide-react';
import type {
  CanvasToolMode,
  ComparisonMode,
  DiffSummaryStats,
  SplitOrientation,
} from '@/core/types';
import { cn } from '@/lib/cn';

export interface ViewportToolbarProps {
  mode: ComparisonMode;
  syncZoom: boolean;
  zoom: number;
  rightZoom?: number;
  splitOrientation: SplitOrientation;
  isLoupeEnabled: boolean;
  toolMode: CanvasToolMode;
  showPoseOverlay: boolean;
  hasPoseData: boolean;
  isSidebarOpen: boolean;
  isFadePlaying: boolean;
  fadeAlpha: number;
  isFlickerPlaying: boolean;
  flickerShowRight: boolean;
  isPeekingBefore: boolean;
  hasBothImages: boolean;
  diffStats: DiffSummaryStats | null;
  onModeChange: (mode: ComparisonMode) => void;
  onToggleSyncZoom: () => void;
  onZoomActual: () => void;
  onZoomFit: () => void;
  onToggleSplitOrientation: () => void;
  onCenterSplit: () => void;
  onToggleLoupe: () => void;
  onToolModeChange: (tool: CanvasToolMode) => void;
  onTogglePoseOverlay: () => void;
  onToggleSidebar: () => void;
  onToggleFadePlay: () => void;
  onFadeAlphaChange: (alpha: number) => void;
  onToggleFlickerPlay: () => void;
  onStepFlicker: () => void;
  onPeekBeforeChange: (peeking: boolean) => void;
  onOpenShortcuts: () => void;
}

const MODES: ReadonlyArray<{ id: ComparisonMode; label: string; shortcut: string }> = [
  { id: 'side-by-side', label: 'Side', shortcut: '1' },
  { id: 'split', label: 'Slide', shortcut: '2' },
  { id: 'fade', label: 'Fade', shortcut: '3' },
  { id: 'flicker', label: 'Flicker', shortcut: '4' },
  { id: 'diff', label: 'Diff', shortcut: '5' },
  { id: 'invert', label: 'Invert', shortcut: '6' },
];

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

/**
 * Floating bottom studio control dock providing always-accessible mode switching,
 * contextual Fade/Flicker/Slide controls, Loupe/Pose toggles, and Sidebar toggle.
 */
export const ViewportToolbar = memo(function ViewportToolbar({
  mode,
  syncZoom,
  zoom,
  rightZoom,
  splitOrientation,
  isLoupeEnabled,
  toolMode,
  showPoseOverlay,
  hasPoseData,
  isSidebarOpen,
  isFadePlaying,
  fadeAlpha,
  isFlickerPlaying,
  flickerShowRight,
  isPeekingBefore,
  hasBothImages,
  diffStats,
  onModeChange,
  onToggleSyncZoom,
  onZoomActual,
  onZoomFit,
  onToggleSplitOrientation,
  onCenterSplit,
  onToggleLoupe,
  onToolModeChange,
  onTogglePoseOverlay,
  onToggleSidebar,
  onToggleFadePlay,
  onFadeAlphaChange,
  onToggleFlickerPlay,
  onStepFlicker,
  onPeekBeforeChange,
  onOpenShortcuts,
}: ViewportToolbarProps) {
  const fadePercent = Math.round(fadeAlpha * 100);
  const zoomPercent = Math.round(zoom * 100);
  const showDualZoom = !syncZoom && rightZoom !== undefined && Math.abs(rightZoom - zoom) > 0.01;
  const zoomText = showDualZoom
    ? `${zoomPercent}% / ${Math.round(rightZoom * 100)}%`
    : `${zoomPercent}%`;

  return (
    <div
      data-loupe-ignore="true"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="pointer-events-none absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex flex-col items-center gap-2 pb-4 sm:pb-1"
    >
      {/* Contextual mini-bar for active mode */}
      {mode === 'fade' && (
        <div className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-xl bg-panel/95 px-3 py-1.5 text-xs shadow-md ring-1 ring-surface-active">
          <button
            type="button"
            onClick={onToggleFadePlay}
            aria-label={isFadePlaying ? 'Pause fade oscillation' : 'Play fade oscillation'}
            title={isFadePlaying ? 'Pause (Space)' : 'Play (Space)'}
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-md bg-control-badge text-text-primary transition-colors duration-150 hover:bg-surface-hover',
              FOCUS_RING,
            )}
          >
            {isFadePlaying ? (
              <Pause className="size-3" aria-hidden="true" />
            ) : (
              <Play className="size-3" aria-hidden="true" />
            )}
          </button>
          <span className="text-[11px] font-medium text-text-muted">A</span>
          <input
            type="range"
            min={0}
            max={100}
            value={fadePercent}
            aria-label="Manual fade blend percentage"
            aria-valuetext={`${fadePercent}% After`}
            onChange={(e) => onFadeAlphaChange(Number(e.target.value) / 100)}
            className={cn(
              'h-1.5 w-24 cursor-pointer rounded-full accent-accent sm:w-36',
              FOCUS_RING,
            )}
          />
          <span className="text-[11px] font-medium text-text-muted">B</span>
          <span className="w-9 text-right font-mono text-[11px] tabular-nums text-text-primary">
            {fadePercent}%
          </span>
        </div>
      )}

      {mode === 'flicker' && (
        <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-xl bg-panel/95 px-3 py-1.5 text-xs shadow-md ring-1 ring-surface-active">
          <button
            type="button"
            onClick={onToggleFlickerPlay}
            aria-label={isFlickerPlaying ? 'Pause flicker' : 'Play flicker'}
            title={isFlickerPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className={cn(
              'flex size-6 items-center justify-center rounded-md bg-control-badge text-text-primary transition-colors duration-150 hover:bg-surface-hover',
              FOCUS_RING,
            )}
          >
            {isFlickerPlaying ? (
              <Pause className="size-3" aria-hidden="true" />
            ) : (
              <Play className="size-3" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onStepFlicker}
            aria-label={
              flickerShowRight
                ? 'Showing After (B); click to switch to Before (A)'
                : 'Showing Before (A); click to switch to After (B)'
            }
            className={cn(
              'flex items-center gap-1.5 rounded-md bg-control-badge px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 hover:bg-surface-hover',
              FOCUS_RING,
            )}
            title="Click to toggle A / B frame"
          >
            <span
              className={cn(
                'size-2 rounded-full',
                flickerShowRight ? 'bg-pose-b' : 'bg-pose-a',
              )}
              aria-hidden="true"
            />
            <span className="text-text-primary">
              {flickerShowRight ? 'After (B)' : 'Before (A)'}
            </span>
          </button>
        </div>
      )}

      {mode === 'split' && (
        <div className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-xl bg-panel/95 px-2 py-1 text-xs shadow-md ring-1 ring-surface-active">
          <button
            type="button"
            onClick={onToggleSplitOrientation}
            aria-label={
              splitOrientation === 'vertical'
                ? 'Switch to horizontal split'
                : 'Switch to vertical split'
            }
            title="Toggle split orientation (H)"
            className={cn(
              'flex items-center gap-1.5 rounded-md bg-control-badge px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary',
              FOCUS_RING,
            )}
          >
            {splitOrientation === 'vertical' ? (
              <Columns2 className="size-3" aria-hidden="true" />
            ) : (
              <Rows2 className="size-3" aria-hidden="true" />
            )}
            <span>{splitOrientation === 'vertical' ? 'Vertical' : 'Horizontal'}</span>
          </button>
          <button
            type="button"
            onClick={onCenterSplit}
            aria-label="Center split divider to 50%"
            title="Center divider to 50% (C)"
            className={cn(
              'rounded-md bg-control-badge px-2 py-1 text-[11px] font-medium tabular-nums text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary',
              FOCUS_RING,
            )}
          >
            50%
          </button>
        </div>
      )}

      {(mode === 'diff' || mode === 'invert') && (
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl bg-panel/95 px-3 py-1.5 text-[11px] tabular-nums shadow-md ring-1 ring-surface-active">
          {!hasBothImages ? (
            <span className="text-text-muted">Load Before &amp; After to compute diff</span>
          ) : diffStats ? (
            <>
              {mode === 'invert' && (
                <>
                  <span className="text-text-muted">Neutral = Match</span>
                  <span className="h-3 w-px bg-surface-active" aria-hidden="true" />
                </>
              )}
              <span className="text-text-secondary">
                Changed{' '}
                <strong className="font-semibold text-text-primary">
                  {diffStats.changedPercent.toFixed(2)}%
                </strong>
              </span>
              <span className="h-3 w-px bg-surface-active" aria-hidden="true" />
              <span className="text-text-secondary">
                SSIM{' '}
                <strong className="font-semibold text-text-primary">
                  {diffStats.ssim.toFixed(3)}
                </strong>
              </span>
              <span className="h-3 w-px bg-surface-active" aria-hidden="true" />
              <span className="text-text-secondary">
                Max Δ{' '}
                <strong className="font-semibold text-text-primary">
                  {diffStats.maxDeltaPercent.toFixed(1)}%
                </strong>
              </span>
            </>
          ) : null}
        </div>
      )}

      {/* Main studio dock */}
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl bg-panel/95 p-1.5 shadow-lg ring-1 ring-surface-active">
        {/* Mode pills */}
        <div
          role="group"
          aria-label="Comparison mode"
          className="flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl bg-surface p-0.5"
        >
          {MODES.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                title={`${item.label} mode (${item.shortcut})`}
                aria-pressed={active}
                className={cn(
                  'rounded-lg px-2 py-1 text-[11px] font-medium transition-colors duration-150 sm:px-2.5 sm:text-xs',
                  FOCUS_RING,
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <span className="hidden h-4 w-px bg-surface-active sm:block" aria-hidden="true" />

        {/* Inspection & viewport quick tools */}
        <div className="flex flex-wrap items-center justify-center gap-1">
          <button
            type="button"
            onClick={onToggleLoupe}
            aria-label="Toggle magnifier loupe"
            aria-pressed={isLoupeEnabled}
            title="Magnifier loupe (M)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              isLoupeEnabled
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <ScanSearch className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToolModeChange(toolMode === 'ruler' ? 'inspect' : 'ruler')}
            aria-label="Toggle pixel ruler tool"
            aria-pressed={toolMode === 'ruler'}
            title="Ruler measurement (2 clicks)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              toolMode === 'ruler'
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <Ruler className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToolModeChange(toolMode === 'protractor' ? 'inspect' : 'protractor')}
            aria-label="Toggle angle protractor tool"
            aria-pressed={toolMode === 'protractor'}
            title="Angle protractor (3 clicks)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              toolMode === 'protractor'
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <Compass className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToolModeChange(toolMode === 'pin' ? 'inspect' : 'pin')}
            aria-label="Toggle review pin tool"
            aria-pressed={toolMode === 'pin'}
            title="Drop numbered review pin"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              toolMode === 'pin'
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <MapPin className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePoseOverlay}
            aria-label="Toggle pose skeleton overlay"
            aria-pressed={showPoseOverlay}
            title={hasPoseData ? 'Pose skeleton overlay (P)' : 'Pose overlay (P)'}
            className={cn(
              'relative flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              showPoseOverlay
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <User className="size-3.5" aria-hidden="true" />
            {hasPoseData && !showPoseOverlay && (
              <span
                className="absolute top-1 right-1 size-1.5 rounded-full bg-pose-a"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSyncZoom}
            aria-label={syncZoom ? 'Unsync zoom and pan' : 'Sync zoom and pan'}
            aria-pressed={syncZoom}
            title={syncZoom ? 'Zoom & pan synced (K)' : 'Zoom & pan independent (K)'}
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              syncZoom
                ? 'bg-surface-active text-text-primary'
                : 'bg-surface text-text-muted hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            {syncZoom ? (
              <Link2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Unlink2 className="size-3.5" aria-hidden="true" />
            )}
          </button>

          {hasBothImages && mode !== 'side-by-side' && (
            <button
              type="button"
              onPointerDown={() => onPeekBeforeChange(true)}
              onPointerUp={() => onPeekBeforeChange(false)}
              onPointerLeave={() => onPeekBeforeChange(false)}
              onPointerCancel={() => onPeekBeforeChange(false)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!e.repeat) onPeekBeforeChange(true);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  onPeekBeforeChange(false);
                }
              }}
              onBlur={() => {
                if (isPeekingBefore) onPeekBeforeChange(false);
              }}
              aria-label="Hold to peek Before image"
              aria-pressed={isPeekingBefore}
              title="Hold to peek Before image"
              className={cn(
                'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
                FOCUS_RING,
                isPeekingBefore
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Eye className="size-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onZoomActual}
            aria-label={`Current zoom ${zoomText}; reset zoom to 100% actual pixels`}
            title="Reset zoom to 100% actual pixels (Z)"
            className={cn(
              'rounded-lg bg-surface px-2 py-1 font-mono text-[11px] font-medium tabular-nums text-text-primary transition-colors duration-150 hover:bg-surface-hover',
              FOCUS_RING,
            )}
          >
            {zoomText}
          </button>

          <button
            type="button"
            onClick={onZoomFit}
            aria-label="Fit image to viewport"
            title="Fit to viewport (F)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg bg-surface text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary',
              FOCUS_RING,
            )}
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg bg-surface text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary',
              FOCUS_RING,
            )}
          >
            <HelpCircle className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={isSidebarOpen ? 'Collapse inspector sidebar' : 'Open inspector sidebar'}
            aria-pressed={isSidebarOpen}
            title="Toggle inspector sidebar (Ctrl+B)"
            className={cn(
              'flex size-7 items-center justify-center rounded-lg transition-colors duration-150',
              FOCUS_RING,
              isSidebarOpen
                ? 'bg-accent text-accent-foreground'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            {isSidebarOpen ? (
              <PanelRightClose className="size-3.5" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
