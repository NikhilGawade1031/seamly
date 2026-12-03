import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  HelpCircle,
  ImageDown,
  Lock,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
} from 'lucide-react';
import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { SizeSelector } from '@/components/controls/SizeSelector';
import { rgbaToHex } from '@/core/diff/pixelDiffEngine';
import type {
  ComparisonMode,
  DiffChannelFilter,
  DiffDisplayMode,
  DiffSummaryStats,
  DividerTheme,
  ImageCoordinate,
  PixelRGBA,
  PixelSample,
  SampleSizePreset,
  SplitOrientation,
} from '@/core/types';
import { cn } from '@/lib/cn';

export interface ProModePanelProps {
  mode: ComparisonMode;
  syncZoom: boolean;
  diffMode: DiffDisplayMode;
  diffChannel: DiffChannelFilter;
  soloDiff: boolean;
  thresholdPercent: number;
  amplificationPercent: number;
  diffOpacityPercent: number;
  fadeSpeedMs: number;
  flickerIntervalMs: number;
  dividerTheme: DividerTheme;
  splitOrientation: SplitOrientation;
  zoom: number;
  pixelSample: PixelSample | null;
  pixelSampleSize: SampleSizePreset;
  isPixelLocked: boolean;
  hasAnyImage: boolean;
  hasBothImages: boolean;
  hasResolutionMismatch: boolean;
  isAutoAligned: boolean;
  rightOffset: ImageCoordinate;
  diffStats: DiffSummaryStats | null;
  canExportDiff: boolean;
  onModeChange: (mode: ComparisonMode) => void;
  onToggleSyncZoom: () => void;
  onDiffModeChange: (mode: DiffDisplayMode) => void;
  onDiffChannelChange: (channel: DiffChannelFilter) => void;
  onToggleSoloDiff: () => void;
  onThresholdChange: (value: number) => void;
  onAmplificationChange: (value: number) => void;
  onDiffOpacityChange: (value: number) => void;
  onFadeSpeedChange: (value: number) => void;
  onFlickerIntervalChange: (value: number) => void;
  onDividerThemeChange: (theme: DividerTheme) => void;
  onSplitOrientationChange: (orientation: SplitOrientation) => void;
  onPixelSampleSizeChange: (size: SampleSizePreset) => void;
  onRightOffsetChange: (offset: ImageCoordinate) => void;
  onToggleAutoAlign: () => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
  onOpenAlignModal: () => void;
  onSwapImages: () => void;
  onClearImages: () => void;
  onTogglePixelLock: () => void;
  onExportDiffPng: () => void;
  onExportCompositePng: () => void;
  onOpenShortcuts: () => void;
}

const VIEW_MODES: ReadonlyArray<{ id: ComparisonMode; label: string }> = [
  { id: 'side-by-side', label: 'Side' },
  { id: 'split', label: 'Slide' },
  { id: 'fade', label: 'Fade' },
  { id: 'flicker', label: 'Flicker' },
  { id: 'diff', label: 'Diff' },
  { id: 'invert', label: 'Invert' },
];

const DIFF_MODES: ReadonlyArray<{ id: DiffDisplayMode; label: string }> = [
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'mask', label: 'Mask' },
  { id: 'rgb', label: 'RGB' },
];

const DIFF_CHANNELS: ReadonlyArray<{ id: DiffChannelFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'luma', label: 'Luma' },
  { id: 'r', label: 'R' },
  { id: 'g', label: 'G' },
  { id: 'b', label: 'B' },
];

function formatRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return '—';
  return `${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a}`;
}

function toCssRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return 'transparent';
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a / 255})`;
}

/**
 * Borderless Pro Mode tab holding inspection modes, quantitative diff summary,
 * alignment offset nudging, live RGBA/Hex pixel inspector, and PNG exports.
 */
export function ProModePanel({
  mode,
  syncZoom,
  diffMode,
  diffChannel,
  soloDiff,
  thresholdPercent,
  amplificationPercent,
  diffOpacityPercent,
  fadeSpeedMs,
  flickerIntervalMs,
  dividerTheme,
  splitOrientation,
  zoom,
  pixelSample,
  pixelSampleSize,
  isPixelLocked,
  hasAnyImage,
  hasBothImages,
  hasResolutionMismatch,
  isAutoAligned,
  rightOffset,
  diffStats,
  canExportDiff,
  onModeChange,
  onToggleSyncZoom,
  onDiffModeChange,
  onDiffChannelChange,
  onToggleSoloDiff,
  onThresholdChange,
  onAmplificationChange,
  onDiffOpacityChange,
  onFadeSpeedChange,
  onFlickerIntervalChange,
  onDividerThemeChange,
  onSplitOrientationChange,
  onPixelSampleSizeChange,
  onRightOffsetChange,
  onToggleAutoAlign,
  onZoomFit,
  onZoomActual,
  onOpenAlignModal,
  onSwapImages,
  onClearImages,
  onTogglePixelLock,
  onExportDiffPng,
  onExportCompositePng,
  onOpenShortcuts,
}: ProModePanelProps) {
  const [copiedPixel, setCopiedPixel] = useState(false);

  const handleCopyPixel = async () => {
    if (!pixelSample) return;
    const summary = [
      `XY: ${pixelSample.x}, ${pixelSample.y}`,
      `A: ${rgbaToHex(pixelSample.left)} (${formatRgba(pixelSample.left)})`,
      `B: ${rgbaToHex(pixelSample.right)} (${formatRgba(pixelSample.right)})`,
      `Delta: ${pixelSample.deltaPercent.toFixed(1)}% (dR:${pixelSample.deltaR} dG:${pixelSample.deltaG} dB:${pixelSample.deltaB})`,
    ].join(' | ');
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedPixel(true);
      window.setTimeout(() => setCopiedPixel(false), 1200);
    } catch {
      // Clipboard write unavailable
    }
  };

  const similarityPercent = diffStats ? Math.max(0, 100 - diffStats.changedPercent) : null;

  return (
    <div className="space-y-2.5">
      {/* Quantitative Diff Summary */}
      {diffStats && similarityPercent !== null && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Diff Summary</span>
            <span
              className={cn(
                'rounded-md bg-control-badge px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                diffStats.changedPercent <= 1
                  ? 'text-status-success'
                  : diffStats.changedPercent <= 10
                    ? 'text-status-warning'
                    : 'text-status-danger',
              )}
            >
              {similarityPercent.toFixed(2)}% match
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-lg bg-control-badge px-2 py-1.5">
              <div className="text-[10px] text-text-muted">Changed</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.changedPercent.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-2 py-1.5">
              <div className="text-[10px] text-text-muted">Mean Δ</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.meanDeltaPercent.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-2 py-1.5">
              <div className="text-[10px] text-text-muted">Max Δ</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.maxDeltaPercent.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] tabular-nums text-text-muted">
            <span>Changed pixels</span>
            <span className="font-mono text-text-secondary">
              {diffStats.changedPixels.toLocaleString()} / {diffStats.totalPixels.toLocaleString()}
            </span>
          </div>
        </section>
      )}

      {/* View Modes & Sync Zoom */}
      <section className="space-y-2.5 rounded-xl bg-surface-elevated p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Mode</span>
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

        <div className="grid grid-cols-3 gap-1 rounded-lg bg-control-badge p-1">
          {VIEW_MODES.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                className={cn(
                  'rounded-md py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none',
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

        <div className="flex items-center justify-between pt-0.5">
          <span className="text-xs font-medium text-text-secondary">Sync Zoom & Pan</span>
          <button
            type="button"
            onClick={onToggleSyncZoom}
            aria-pressed={syncZoom}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
              syncZoom
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            {syncZoom ? 'Synced' : 'Independent'}
          </button>
        </div>

        {mode === 'fade' && (
          <CapsuleSlider
            label="Fade"
            value={Math.round(fadeSpeedMs / 100)}
            min={8}
            max={50}
            step={2}
            unit="ds"
            ariaLabel="Fade cycle duration"
            onChange={(v) => onFadeSpeedChange(v * 100)}
          />
        )}

        {mode === 'flicker' && (
          <CapsuleSlider
            label="Flicker"
            value={flickerIntervalMs}
            min={100}
            max={1200}
            step={50}
            unit="ms"
            ariaLabel="Flicker interval in milliseconds"
            onChange={onFlickerIntervalChange}
          />
        )}

        {hasResolutionMismatch && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={isAutoAligned ? onToggleAutoAlign : onOpenAlignModal}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
                isAutoAligned
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-primary hover:bg-surface-hover',
              )}
            >
              <Maximize2 className="size-3.5" aria-hidden="true" />
              <span>{isAutoAligned ? 'Auto-Aligned (Undo)' : 'Align Image Resolutions'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Diff Visualization */}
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

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-secondary">Channel</span>
          <div className="grid grid-cols-5 gap-0.5 rounded-lg bg-control-badge p-0.5">
            {DIFF_CHANNELS.map((item) => {
              const active = diffChannel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onDiffChannelChange(item.id)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none',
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
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Solo Diff Canvas</span>
          <button
            type="button"
            onClick={onToggleSoloDiff}
            aria-pressed={soloDiff}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none',
              soloDiff
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            {soloDiff ? 'Solo Black' : 'Over Image'}
          </button>
        </div>

        <div className="space-y-1">
          <CapsuleSlider
            label="Threshold"
            value={thresholdPercent}
            min={0}
            max={50}
            step={1}
            unit="%"
            ariaLabel="Pixel difference threshold"
            onChange={onThresholdChange}
          />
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
        </div>

        {diffMode === 'heatmap' && (
          <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-text-muted">
            <span>Low Δ</span>
            <div className="flex h-1.5 flex-1 overflow-hidden rounded-full">
              <span className="flex-1 bg-pose-a" />
              <span className="flex-1 bg-status-warning" />
              <span className="flex-1 bg-status-danger" />
            </div>
            <span>High Δ</span>
          </div>
        )}
      </section>

      {/* Fine Pixel Alignment Nudge */}
      {hasBothImages && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">After Offset (px)</span>
            {(rightOffset.x !== 0 || rightOffset.y !== 0) && (
              <button
                type="button"
                onClick={() => onRightOffsetChange({ x: 0, y: 0 })}
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] text-text-secondary hover:text-text-primary"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(['x', 'y'] as const).map((axis) => (
              <div
                key={axis}
                className="flex items-center justify-between rounded-lg bg-control-badge px-2 py-1 text-xs"
              >
                <span className="uppercase text-text-muted">{axis}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Decrease After ${axis.toUpperCase()} offset`}
                    onClick={() =>
                      onRightOffsetChange({
                        ...rightOffset,
                        [axis]: rightOffset[axis] - 1,
                      })
                    }
                    className="flex size-5 items-center justify-center rounded text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                  >
                    <Minus className="size-3" aria-hidden="true" />
                  </button>
                  <span className="w-8 text-center font-mono tabular-nums text-text-primary">
                    {rightOffset[axis]}
                  </span>
                  <button
                    type="button"
                    aria-label={`Increase After ${axis.toUpperCase()} offset`}
                    onClick={() =>
                      onRightOffsetChange({
                        ...rightOffset,
                        [axis]: rightOffset[axis] + 1,
                      })
                    }
                    className="flex size-5 items-center justify-center rounded text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Divider Settings */}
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
          <span className="text-xs font-medium text-text-secondary">Split Axis</span>
          <div className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
            {(['vertical', 'horizontal'] as const).map((axis) => (
              <button
                key={axis}
                type="button"
                onClick={() => onSplitOrientationChange(axis)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none',
                  splitOrientation === axis
                    ? 'bg-control-thumb text-accent-foreground'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {axis}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Pixel Inspector */}
      <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-text-secondary">Pixel Inspector</h3>
          <div className="flex items-center gap-1">
            {pixelSample && (
              <button
                type="button"
                onClick={handleCopyPixel}
                aria-label="Copy pixel data"
                title="Copy pixel data"
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:text-text-primary focus-visible:outline-none"
              >
                {copiedPixel ? (
                  <Check className="size-3 text-status-success" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                <span>{copiedPixel ? 'Copied' : 'Copy'}</span>
              </button>
            )}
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
        </div>

        <SizeSelector
          label="Sample"
          value={pixelSampleSize}
          onChange={onPixelSampleSizeChange}
        />

        {pixelSample ? (
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5">
              <span className="text-text-muted">XY</span>
              <span className="font-mono tabular-nums text-text-primary">
                {pixelSample.x}, {pixelSample.y}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex items-center gap-2 rounded-lg bg-control-badge px-2 py-1.5">
                <span
                  className="size-4 shrink-0 rounded-sm ring-1 ring-surface-active"
                  style={{ backgroundColor: toCssRgba(pixelSample.left) }}
                  aria-hidden="true"
                />
                <div className="min-w-0 font-mono text-[10px] tabular-nums">
                  <div className="font-medium text-text-primary">{rgbaToHex(pixelSample.left)}</div>
                  <div className="truncate text-text-muted">{formatRgba(pixelSample.left)}</div>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-control-badge px-2 py-1.5">
                <span
                  className="size-4 shrink-0 rounded-sm ring-1 ring-surface-active"
                  style={{ backgroundColor: toCssRgba(pixelSample.right) }}
                  aria-hidden="true"
                />
                <div className="min-w-0 font-mono text-[10px] tabular-nums">
                  <div className="font-medium text-text-primary">{rgbaToHex(pixelSample.right)}</div>
                  <div className="truncate text-text-muted">{formatRgba(pixelSample.right)}</div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-control-badge px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
              <span className="text-text-muted">
                ΔRGB ({pixelSample.deltaR}, {pixelSample.deltaG}, {pixelSample.deltaB})
              </span>
              <span className="font-semibold text-text-primary">
                {pixelSample.deltaPercent.toFixed(1)}%
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-text-muted">Hover image to inspect RGBA & Hex values.</p>
        )}
      </section>

      {/* Actions */}
      <div className="space-y-1.5">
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

        {hasAnyImage && (
          <button
            type="button"
            onClick={onExportCompositePng}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none"
          >
            <ImageDown className="size-3.5" aria-hidden="true" />
            <span>Export Current View PNG</span>
          </button>
        )}
      </div>
    </div>
  );
}
