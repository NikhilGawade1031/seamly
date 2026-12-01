import { Download, Lock, Unlock } from 'lucide-react';
import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { cn } from '@/lib/cn';
import type { DiffDisplayMode, DividerTheme, PixelRGBA, PixelSample } from '@/core/types';

export interface ProModePanelProps {
  diffMode: DiffDisplayMode;
  amplificationPercent: number;
  diffOpacityPercent: number;
  overlayOpacityPercent: number;
  dividerTheme: DividerTheme;
  pixelSample: PixelSample | null;
  isPixelLocked: boolean;
  canExportDiff: boolean;
  searchQuery: string;
  onDiffModeChange: (mode: DiffDisplayMode) => void;
  onAmplificationChange: (value: number) => void;
  onDiffOpacityChange: (value: number) => void;
  onOverlayOpacityChange: (value: number) => void;
  onDividerThemeChange: (theme: DividerTheme) => void;
  onTogglePixelLock: () => void;
  onExportDiffPng: () => void;
}

const DIFF_MODES: ReadonlyArray<{ id: DiffDisplayMode; label: string }> = [
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'mask', label: 'Mask' },
  { id: 'rgb', label: 'RGB Delta' },
];

function formatRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return 'Out of bounds';
  return `${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a}`;
}

/**
 * Pro Mode sidebar tab providing pixel-level inspection, diff visualization modes,
 * divider line appearance, and local PNG diff export.
 */
export function ProModePanel({
  diffMode,
  amplificationPercent,
  diffOpacityPercent,
  overlayOpacityPercent,
  dividerTheme,
  pixelSample,
  isPixelLocked,
  canExportDiff,
  searchQuery,
  onDiffModeChange,
  onAmplificationChange,
  onDiffOpacityChange,
  onOverlayOpacityChange,
  onDividerThemeChange,
  onTogglePixelLock,
  onExportDiffPng,
}: ProModePanelProps) {
  const query = searchQuery.trim().toLowerCase();
  const matches = (text: string) => !query || text.toLowerCase().includes(query);

  return (
    <div className="space-y-3">
      {/* Diff rendering mode & gain controls */}
      {matches('diff visualization heatmap mask rgb amplification opacity') && (
        <section className="space-y-3 rounded-xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-text-secondary">Diff Visualization</h3>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg bg-control-badge p-1">
            {DIFF_MODES.map((item) => {
              const active = diffMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onDiffModeChange(item.id)}
                  className={cn(
                    'rounded-md py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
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

          <div className="space-y-1.5 pt-1">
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

      {/* Divider appearance */}
      {matches('divider line white black') && (
        <section className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
          <span className="text-xs font-medium text-text-secondary">Divider Line</span>
          <div className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
            {(['white', 'black'] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                onClick={() => onDividerThemeChange(theme)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  dividerTheme === theme
                    ? 'bg-control-thumb text-accent-foreground'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {theme}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Pixel-level Inspector */}
      {matches('pixel inspector rgba delta lock') && (
        <section className="space-y-2.5 rounded-xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-text-secondary">Pixel Inspector</h3>
            <button
              type="button"
              onClick={onTogglePixelLock}
              aria-pressed={isPixelLocked}
              title="Lock coordinate (L or Alt+Click)"
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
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
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5">
                <span className="text-text-muted">Coordinate</span>
                <span className="font-mono tabular-nums text-text-primary">
                  ({pixelSample.x}, {pixelSample.y})
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-control-badge px-2.5 py-2">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] text-text-muted">Before (A)</span>
                    <span
                      className="size-3 rounded-sm border border-border-strong"
                      style={{
                        backgroundColor: pixelSample.left
                          ? `rgba(${pixelSample.left.r}, ${pixelSample.left.g}, ${pixelSample.left.b}, ${pixelSample.left.a / 255})`
                          : 'transparent',
                      }}
                    />
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-text-primary">
                    {formatRgba(pixelSample.left)}
                  </div>
                </div>

                <div className="rounded-lg bg-control-badge px-2.5 py-2">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] text-text-muted">After (B)</span>
                    <span
                      className="size-3 rounded-sm border border-border-strong"
                      style={{
                        backgroundColor: pixelSample.right
                          ? `rgba(${pixelSample.right.r}, ${pixelSample.right.g}, ${pixelSample.right.b}, ${pixelSample.right.a / 255})`
                          : 'transparent',
                      }}
                    />
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-text-primary">
                    {formatRgba(pixelSample.right)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5">
                <span className="text-text-muted">ΔRGB / Distance</span>
                <span className="font-mono tabular-nums text-text-primary">
                  {pixelSample.deltaR},{pixelSample.deltaG},{pixelSample.deltaB} (
                  {pixelSample.deltaPercent.toFixed(1)}%)
                </span>
              </div>
            </div>
          ) : (
            <p className="text-pretty text-xs text-text-muted">
              Hover over an image to inspect live RGBA values and pixel deltas. Press{' '}
              <kbd className="rounded bg-control-badge px-1 py-0.5 font-mono text-[10px] text-text-primary">
                L
              </kbd>{' '}
              or Alt+Click to lock.
            </p>
          )}
        </section>
      )}

      {/* Export local diff image */}
      {matches('export download png') && (
        <button
          type="button"
          disabled={!canExportDiff}
          onClick={onExportDiffPng}
          className={cn(
            'flex w-full items-center justify-center gap-2 rounded-xl border border-border-subtle px-3.5 py-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            canExportDiff
              ? 'bg-accent text-accent-foreground hover:opacity-90'
              : 'cursor-not-allowed bg-surface text-text-muted',
          )}
        >
          <Download className="size-3.5" aria-hidden="true" />
          <span>Export Pixel Diff PNG</span>
        </button>
      )}
    </div>
  );
}
