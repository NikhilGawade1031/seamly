import { ArrowLeftRight, Download, HelpCircle, Lock, Trash2, Unlock } from 'lucide-react';
import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { cn } from '@/lib/cn';
import type {
  ComparisonMode,
  DiffDisplayMode,
  DividerTheme,
  PixelRGBA,
  PixelSample,
} from '@/core/types';

export interface ProModePanelProps {
  mode: ComparisonMode;
  diffMode: DiffDisplayMode;
  amplificationPercent: number;
  diffOpacityPercent: number;
  overlayOpacityPercent: number;
  dividerTheme: DividerTheme;
  showPoseOverlay: boolean;
  zoom: number;
  pixelSample: PixelSample | null;
  isPixelLocked: boolean;
  hasAnyImage: boolean;
  hasBothImages: boolean;
  canExportDiff: boolean;
  searchQuery: string;
  onModeChange: (mode: ComparisonMode) => void;
  onDiffModeChange: (mode: DiffDisplayMode) => void;
  onAmplificationChange: (value: number) => void;
  onDiffOpacityChange: (value: number) => void;
  onOverlayOpacityChange: (value: number) => void;
  onDividerThemeChange: (theme: DividerTheme) => void;
  onTogglePoseOverlay: () => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
  onSwapImages: () => void;
  onClearImages: () => void;
  onTogglePixelLock: () => void;
  onExportDiffPng: () => void;
  onOpenShortcuts: () => void;
}

const VIEW_MODES: ReadonlyArray<{ id: ComparisonMode; label: string }> = [
  { id: 'split', label: 'Split' },
  { id: 'diff', label: 'Diff' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'side-by-side', label: 'Dual' },
];

const DIFF_MODES: ReadonlyArray<{ id: DiffDisplayMode; label: string }> = [
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'mask', label: 'Mask' },
  { id: 'rgb', label: 'RGB' },
];

function formatRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return '—';
  return `${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a}`;
}

/**
 * Borderless Pro Mode tab holding viewport mode selection, divider theme,
 * diff visualization parameters, live pixel inspector, and actions.
 */
export function ProModePanel({
  mode,
  diffMode,
  amplificationPercent,
  diffOpacityPercent,
  overlayOpacityPercent,
  dividerTheme,
  showPoseOverlay,
  zoom,
  pixelSample,
  isPixelLocked,
  hasAnyImage,
  hasBothImages,
  canExportDiff,
  searchQuery,
  onModeChange,
  onDiffModeChange,
  onAmplificationChange,
  onDiffOpacityChange,
  onOverlayOpacityChange,
  onDividerThemeChange,
  onTogglePoseOverlay,
  onZoomFit,
  onZoomActual,
  onSwapImages,
  onClearImages,
  onTogglePixelLock,
  onExportDiffPng,
  onOpenShortcuts,
}: ProModePanelProps) {
  const query = searchQuery.trim().toLowerCase();
  const matches = (text: string) => !query || text.toLowerCase().includes(query);

  return (
    <div className="space-y-2.5">
      {/* View Mode & Zoom */}
      {matches('view mode split diff overlay dual zoom fit 100%') && (
        <section className="space-y-2.5 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">View Mode</span>
            <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
              <button
                type="button"
                onClick={onZoomActual}
                className="rounded-md bg-control-badge px-2 py-0.5 text-text-primary hover:bg-surface-hover"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={onZoomFit}
                className="rounded-md bg-control-badge px-2 py-0.5 text-text-secondary hover:bg-surface-hover hover:text-text-primary"
              >
                Fit
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-lg bg-control-badge p-1">
            {VIEW_MODES.map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onModeChange(item.id)}
                  className={cn(
                    'rounded-md py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
                    active
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Diff Visualization */}
      {matches('diff visualization heatmap mask rgb gain alpha overlay') && (
        <section className="space-y-2.5 rounded-xl bg-surface-elevated p-3">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-control-badge p-1">
            {DIFF_MODES.map((item) => {
              const active = diffMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onDiffModeChange(item.id)}
                  className={cn(
                    'rounded-md py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
                    active
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <CapsuleSlider
              label="Gain"
              value={amplificationPercent}
              min={100}
              max={600}
              step={10}
              unit="%"
              ariaLabel="Diff amplification gain"
              onChange={onAmplificationChange}
            />
            <CapsuleSlider
              label="Diff Alpha"
              value={diffOpacityPercent}
              min={10}
              max={100}
              step={1}
              unit="%"
              ariaLabel="Diff layer opacity"
              onChange={onDiffOpacityChange}
            />
            <CapsuleSlider
              label="Overlay"
              value={overlayOpacityPercent}
              min={0}
              max={100}
              step={1}
              unit="%"
              ariaLabel="Onion-skin overlay opacity"
              onChange={onOverlayOpacityChange}
            />
          </div>
        </section>
      )}

      {/* Divider Line & Pose Overlay */}
      {matches('divider line white black pose skeleton') && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Divider Line</span>
            <div className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
              {(['white', 'black'] as const).map((theme) => (
                <button
                  key={theme}
                  type="button"
                  onClick={() => onDividerThemeChange(theme)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none',
                    dividerTheme === theme
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {theme}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Pose Skeleton</span>
            <button
              type="button"
              onClick={onTogglePoseOverlay}
              aria-pressed={showPoseOverlay}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
                showPoseOverlay
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-secondary hover:text-text-primary',
              )}
            >
              {showPoseOverlay ? 'On' : 'Off'}
            </button>
          </div>
        </section>
      )}

      {/* Pixel Inspector */}
      {matches('pixel inspector rgba delta lock') && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-text-secondary">Pixel Inspector</h3>
            <button
              type="button"
              onClick={onTogglePixelLock}
              aria-pressed={isPixelLocked}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none',
                isPixelLocked
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-secondary hover:text-text-primary',
              )}
            >
              {isPixelLocked ? (
                <Lock className="size-3" aria-hidden="true" />
              ) : (
                <Unlock className="size-3" aria-hidden="true" />
              )}
              <span>{isPixelLocked ? 'Locked' : 'Live'}</span>
            </button>
          </div>

          {pixelSample ? (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5">
                <span className="text-text-muted">XY</span>
                <span className="font-mono tabular-nums text-text-primary">
                  {pixelSample.x}, {pixelSample.y}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-lg bg-control-badge px-2 py-1.5 font-mono text-[11px] tabular-nums text-text-primary">
                  A: {formatRgba(pixelSample.left)}
                </div>
                <div className="rounded-lg bg-control-badge px-2 py-1.5 font-mono text-[11px] tabular-nums text-text-primary">
                  B: {formatRgba(pixelSample.right)}
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5">
                <span className="text-text-muted">Delta</span>
                <span className="font-mono tabular-nums text-text-primary">
                  {pixelSample.deltaPercent.toFixed(1)}%
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-text-muted">Hover image to inspect RGBA values.</p>
          )}
        </section>
      )}

      {/* Actions */}
      {matches('actions swap clear export shortcuts') && (
        <div className="flex items-center gap-1.5">
          {hasBothImages && (
            <button
              type="button"
              onClick={onSwapImages}
              aria-label="Swap Before and After images"
              title="Swap images"
              className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none"
            >
              <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            </button>
          )}
          {hasAnyImage && (
            <button
              type="button"
              onClick={onClearImages}
              aria-label="Clear images"
              title="Clear images"
              className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={!canExportDiff}
            onClick={onExportDiffPng}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
              canExportDiff
                ? 'bg-accent text-accent-foreground hover:opacity-90'
                : 'cursor-not-allowed bg-surface-elevated text-text-muted',
            )}
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>Export Diff</span>
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none"
          >
            <HelpCircle className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
