import { memo, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  Compass,
  Copy,
  Crosshair,
  Download,
  FileText,
  Film,
  FolderPlus,
  HelpCircle,
  ImageDown,
  Lock,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  Share2,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { SizeSelector } from '@/components/controls/SizeSelector';
import { HistogramScope } from '@/components/sidebar/HistogramScope';
import {
  IDENTITY_ALIGNMENT,
  isIdentityAlignment,
  normalizeAlignment,
} from '@/core/alignment/imageAlignment';
import type { HistogramComparison } from '@/core/diff/histogramEngine';
import { rgbaToHex } from '@/core/diff/pixelDiffEngine';
import type { AnimatedExportFormat } from '@/core/export/animatedExporter';
import type {
  CanvasToolMode,
  ComparisonMode,
  DiffChannelFilter,
  DiffDisplayMode,
  DiffMetric,
  DiffSummaryStats,
  DividerTheme,
  NamedPreset,
  PixelRGBA,
  PixelSample,
  ProtractorMeasurement,
  ReviewPin,
  RightAlignmentTransform,
  RulerMeasurement,
  SampleSizePreset,
  SplitOrientation,
} from '@/core/types';
import { cn } from '@/lib/cn';

export interface ProModePanelProps {
  mode: ComparisonMode;
  syncZoom: boolean;
  diffMode: DiffDisplayMode;
  diffChannel: DiffChannelFilter;
  diffMetric: DiffMetric;
  ignoreAntiAliasing: boolean;
  useSubjectMask: boolean;
  subjectMaskAvailable: boolean;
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
  hasBothPoses: boolean;
  isAutoAligned: boolean;
  isAnchorSnapActive: boolean;
  rightAlignment: RightAlignmentTransform;
  diffStats: DiffSummaryStats | null;
  histograms: HistogramComparison | null;
  canExportDiff: boolean;
  toolMode: CanvasToolMode;
  rulers: RulerMeasurement[];
  protractors: ProtractorMeasurement[];
  reviewPins: ReviewPin[];
  activePinId: string | null;
  onModeChange: (mode: ComparisonMode) => void;
  onToolModeChange: (tool: CanvasToolMode) => void;
  onRemoveRuler: (id: string) => void;
  onRemoveProtractor: (id: string) => void;
  onSelectPin: (pin: ReviewPin) => void;
  onUpdatePinNote: (id: string, note: string) => void;
  onRemovePin: (id: string) => void;
  onClearAnnotations: () => void;
  onToggleSyncZoom: () => void;
  onDiffModeChange: (mode: DiffDisplayMode) => void;
  onDiffChannelChange: (channel: DiffChannelFilter) => void;
  onDiffMetricChange: (metric: DiffMetric) => void;
  onToggleIgnoreAntiAliasing: () => void;
  onToggleSubjectMask: () => void;
  onToggleSoloDiff: () => void;
  onThresholdChange: (value: number) => void;
  onAmplificationChange: (value: number) => void;
  onDiffOpacityChange: (value: number) => void;
  onFadeSpeedChange: (value: number) => void;
  onFlickerIntervalChange: (value: number) => void;
  onDividerThemeChange: (theme: DividerTheme) => void;
  onSplitOrientationChange: (orientation: SplitOrientation) => void;
  onPixelSampleSizeChange: (size: SampleSizePreset) => void;
  onRightAlignmentChange: (alignment: RightAlignmentTransform) => void;
  onAutoAlignCrossCorrelation: () => void;
  onAutoAlignPoseGuided: () => void;
  onToggleAnchorSnap: () => void;
  onToggleAutoAlign: () => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
  onOpenAlignModal: () => void;
  onSwapImages: () => void;
  onClearImages: () => void;
  onTogglePixelLock: () => void;
  onExportDiffPng: () => void;
  onExportCompositePng: () => void;
  onExportQaReport: () => void;
  onExportAnimation: (format: AnimatedExportFormat) => void;
  isExportingAnimation: boolean;
  presets: readonly NamedPreset[];
  activePresetId: string | null;
  passThresholdPercent: number;
  onApplyPreset: (preset: NamedPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onPassThresholdChange: (value: number) => void;
  onCopyShareUrl: () => void;
  onOpenBatchPicker: () => void;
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

const DIFF_METRICS: ReadonlyArray<{ id: DiffMetric; label: string }> = [
  { id: 'rgba', label: 'RGBA' },
  { id: 'cielab', label: 'CIELAB ΔE' },
  { id: 'yiq', label: 'YIQ' },
];

function formatRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return '—';
  return `${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a}`;
}

function toCssRgba(rgba: PixelRGBA | null): string {
  if (!rgba) return 'transparent';
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a / 255})`;
}

function clampOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-4096, Math.min(4096, Math.round(value * 10) / 10));
}

/**
 * Borderless Pro Mode tab holding inspection modes, quantitative diff summary,
 * alignment offset nudging, live RGBA/Hex pixel inspector, and PNG exports.
 */
export const ProModePanel = memo(function ProModePanel({
  mode,
  syncZoom,
  diffMode,
  diffChannel,
  diffMetric,
  ignoreAntiAliasing,
  useSubjectMask,
  subjectMaskAvailable,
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
  hasBothPoses,
  isAutoAligned,
  isAnchorSnapActive,
  rightAlignment,
  diffStats,
  histograms,
  canExportDiff,
  toolMode,
  rulers,
  protractors,
  reviewPins,
  activePinId,
  onModeChange,
  onToolModeChange,
  onRemoveRuler,
  onRemoveProtractor,
  onSelectPin,
  onUpdatePinNote,
  onRemovePin,
  onClearAnnotations,
  onToggleSyncZoom,
  onDiffModeChange,
  onDiffChannelChange,
  onDiffMetricChange,
  onToggleIgnoreAntiAliasing,
  onToggleSubjectMask,
  onToggleSoloDiff,
  onThresholdChange,
  onAmplificationChange,
  onDiffOpacityChange,
  onFadeSpeedChange,
  onFlickerIntervalChange,
  onDividerThemeChange,
  onSplitOrientationChange,
  onPixelSampleSizeChange,
  onRightAlignmentChange,
  onAutoAlignCrossCorrelation,
  onAutoAlignPoseGuided,
  onToggleAnchorSnap,
  onToggleAutoAlign,
  onZoomFit,
  onZoomActual,
  onOpenAlignModal,
  onSwapImages,
  onClearImages,
  onTogglePixelLock,
  onExportDiffPng,
  onExportCompositePng,
  onExportQaReport,
  onExportAnimation,
  isExportingAnimation,
  presets,
  activePresetId,
  passThresholdPercent,
  onApplyPreset,
  onSavePreset,
  onDeletePreset,
  onPassThresholdChange,
  onCopyShareUrl,
  onOpenBatchPicker,
  onOpenShortcuts,
}: ProModePanelProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [presetNameInput, setPresetNameInput] = useState('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const scheduleCopyReset = (ms: number) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, ms);
  };

  const handleCopyPixel = async () => {
    if (!pixelSample) return;
    const summary = [
      `XY: ${pixelSample.x}, ${pixelSample.y}`,
      `A: ${rgbaToHex(pixelSample.left)} (${formatRgba(pixelSample.left)})`,
      `B: ${rgbaToHex(pixelSample.right)} (${formatRgba(pixelSample.right)})`,
      `Delta: ${pixelSample.deltaPercent.toFixed(1)}% (dR:${pixelSample.deltaR} dG:${pixelSample.deltaG} dB:${pixelSample.deltaB})`,
    ].join(' | ');
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(summary);
      setCopyStatus('copied');
      scheduleCopyReset(1400);
    } catch {
      setCopyStatus('error');
      scheduleCopyReset(2000);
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

          <div className="grid grid-cols-4 gap-1.5 text-center">
            <div className="rounded-lg bg-control-badge px-1.5 py-1.5">
              <div className="text-[10px] text-text-muted">Changed</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.changedPercent.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-1.5 py-1.5">
              <div className="text-[10px] text-text-muted">SSIM</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.ssim.toFixed(3)}
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-1.5 py-1.5">
              <div className="text-[10px] text-text-muted">Mean Δ</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.meanDeltaPercent.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-lg bg-control-badge px-1.5 py-1.5">
              <div className="text-[10px] text-text-muted">Max Δ</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-text-primary">
                {diffStats.maxDeltaPercent.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] tabular-nums text-text-muted">
            <span>{useSubjectMask && subjectMaskAvailable ? 'Subject pixels' : 'Changed pixels'}</span>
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
              disabled={!hasAnyImage}
              onClick={onZoomActual}
              title="Zoom to 100% actual pixels (Z)"
              className={cn(
                'rounded-md bg-control-badge px-2 py-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                hasAnyImage
                  ? 'text-text-primary hover:bg-surface-hover'
                  : 'cursor-not-allowed text-text-muted',
              )}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              disabled={!hasAnyImage}
              onClick={onZoomFit}
              title="Fit image to viewport (F)"
              className={cn(
                'rounded-md bg-control-badge px-2 py-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                hasAnyImage
                  ? 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                  : 'cursor-not-allowed text-text-muted',
              )}
            >
              Fit
            </button>
          </div>
        </div>

        <div role="group" aria-label="Comparison modes" className="grid grid-cols-3 gap-1 rounded-lg bg-control-badge p-1">
          {VIEW_MODES.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onModeChange(item.id)}
                className={cn(
                  'rounded-md py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
                'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
        <div role="group" aria-label="Diff display mode" className="grid grid-cols-3 gap-1 rounded-lg bg-control-badge p-1">
          {DIFF_MODES.map((item) => {
            const active = diffMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onDiffModeChange(item.id)}
                className={cn(
                  'rounded-md py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
          <div role="group" aria-label="Diff channel filter" className="grid grid-cols-5 gap-0.5 rounded-lg bg-control-badge p-0.5">
            {DIFF_CHANNELS.map((item) => {
              const active = diffChannel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDiffChannelChange(item.id)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-secondary">Metric</span>
          <div role="group" aria-label="Perceptual diff metric" className="grid grid-cols-3 gap-0.5 rounded-lg bg-control-badge p-0.5">
            {DIFF_METRICS.map((item) => {
              const active = diffMetric === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDiffMetricChange(item.id)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
          <span className="text-xs font-medium text-text-secondary">Anti-Aliasing</span>
          <button
            type="button"
            onClick={onToggleIgnoreAntiAliasing}
            aria-pressed={ignoreAntiAliasing}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              ignoreAntiAliasing
                ? 'bg-control-thumb text-accent-foreground'
                : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            {ignoreAntiAliasing ? 'Ignored' : 'Included'}
          </button>
        </div>

        <div className="flex items-center justify-between">
          <span
            className="text-xs font-medium text-text-secondary"
            title={
              subjectMaskAvailable
                ? 'Compute diff, ΔE, and SSIM strictly inside the detected subject silhouette'
                : 'Detect a pose or load an image with alpha transparency to enable subject masking'
            }
          >
            Subject Mask
          </span>
          <button
            type="button"
            disabled={!subjectMaskAvailable}
            onClick={onToggleSubjectMask}
            aria-pressed={useSubjectMask && subjectMaskAvailable}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              !subjectMaskAvailable
                ? 'cursor-not-allowed bg-control-badge text-text-muted opacity-60'
                : useSubjectMask
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-secondary hover:text-text-primary',
            )}
          >
            {!subjectMaskAvailable
              ? 'No Mask'
              : useSubjectMask
                ? 'Subject Only'
                : 'Full Frame'}
          </button>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Solo Diff Canvas</span>
          <button
            type="button"
            onClick={onToggleSoloDiff}
            aria-pressed={soloDiff}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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

      {/* RGB / Luma Scope */}
      <HistogramScope
        histograms={histograms}
        hasAnyImage={hasAnyImage}
        subjectMaskActive={useSubjectMask && subjectMaskAvailable}
      />

      {/* Fine Pixel Alignment & Registration */}
      {hasBothImages && (
        <section className="space-y-2.5 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-medium text-text-secondary"
              title="Click arrows for ±1px, Shift+Click for ±10px"
            >
              After Registration
            </span>
            {!isIdentityAlignment(rightAlignment) && (
              <button
                type="button"
                onClick={() => onRightAlignmentChange({ ...IDENTITY_ALIGNMENT })}
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] text-text-secondary transition-colors duration-150 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={onAutoAlignCrossCorrelation}
              title="Auto-align via phase & cross-correlation"
              className="flex items-center justify-center gap-1 rounded-lg bg-control-badge px-1.5 py-1.5 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Sparkles className="size-3 text-pose-a" aria-hidden="true" />
              <span>Auto</span>
            </button>
            <button
              type="button"
              disabled={!hasBothPoses}
              onClick={onAutoAlignPoseGuided}
              title={
                hasBothPoses
                  ? 'Align scale, rotation & offset using pose landmarks'
                  : 'Requires pose landmarks on both images'
              }
              className={cn(
                'flex items-center justify-center gap-1 rounded-lg bg-control-badge px-1.5 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                hasBothPoses
                  ? 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                  : 'cursor-not-allowed text-text-muted opacity-50',
              )}
            >
              <UserCheck className="size-3 text-pose-b" aria-hidden="true" />
              <span>Pose</span>
            </button>
            <button
              type="button"
              aria-pressed={isAnchorSnapActive}
              onClick={onToggleAnchorSnap}
              title="Click matching anchor on Before, then After"
              className={cn(
                'flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                isAnchorSnapActive
                  ? 'bg-control-thumb text-accent-foreground'
                  : 'bg-control-badge text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Crosshair className="size-3" aria-hidden="true" />
              <span>2-Pt</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['x', 'y'] as const).map((axis) => (
              <div
                key={axis}
                className="flex items-center justify-between rounded-lg bg-control-badge px-2 py-1 text-xs"
              >
                <span className="uppercase text-text-muted">{axis}</span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Decrease After ${axis.toUpperCase()} offset`}
                    title="Decrease 1px (Shift+Click for 10px)"
                    onClick={(e) => {
                      const step = e.shiftKey ? 10 : 1;
                      onRightAlignmentChange(
                        normalizeAlignment({
                          ...rightAlignment,
                          [axis]: clampOffset(rightAlignment[axis] - step),
                        }),
                      );
                    }}
                    className="flex size-5 items-center justify-center rounded text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <Minus className="size-3" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    aria-label={`After ${axis.toUpperCase()} offset in pixels`}
                    min={-4096}
                    max={4096}
                    step={1}
                    value={rightAlignment[axis]}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '' || raw === '-') return;
                      const parsed = Number(raw);
                      if (!Number.isNaN(parsed)) {
                        onRightAlignmentChange(
                          normalizeAlignment({
                            ...rightAlignment,
                            [axis]: clampOffset(parsed),
                          }),
                        );
                      }
                    }}
                    className="w-10 bg-transparent text-center font-mono text-xs tabular-nums text-text-primary outline-none focus-visible:ring-1 focus-visible:ring-accent/60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    aria-label={`Increase After ${axis.toUpperCase()} offset`}
                    title="Increase 1px (Shift+Click for 10px)"
                    onClick={(e) => {
                      const step = e.shiftKey ? 10 : 1;
                      onRightAlignmentChange(
                        normalizeAlignment({
                          ...rightAlignment,
                          [axis]: clampOffset(rightAlignment[axis] + step),
                        }),
                      );
                    }}
                    className="flex size-5 items-center justify-center rounded text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <CapsuleSlider
              label="Rotate"
              value={Math.round(rightAlignment.rotationDeg * 10) / 10}
              min={-45}
              max={45}
              step={0.5}
              unit="°"
              ariaLabel="After rotation angle in degrees"
              onChange={(deg) =>
                onRightAlignmentChange(normalizeAlignment({ ...rightAlignment, rotationDeg: deg }))
              }
            />
            <CapsuleSlider
              label="Scale"
              value={Math.round(rightAlignment.scale * 1000) / 10}
              min={50}
              max={200}
              step={0.5}
              unit="%"
              ariaLabel="After fine scale percentage"
              onChange={(pct) =>
                onRightAlignmentChange(normalizeAlignment({ ...rightAlignment, scale: pct / 100 }))
              }
            />
          </div>
        </section>
      )}

      {/* Divider Settings */}
      <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Divider Line</span>
          <div role="group" aria-label="Divider line theme" className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
            {(['white', 'black'] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                aria-pressed={dividerTheme === theme}
                onClick={() => onDividerThemeChange(theme)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
          <div role="group" aria-label="Split orientation" className="flex items-center gap-1 rounded-lg bg-control-badge p-0.5">
            {(['vertical', 'horizontal'] as const).map((axis) => (
              <button
                key={axis}
                type="button"
                aria-pressed={splitOrientation === axis}
                onClick={() => onSplitOrientationChange(axis)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                {copyStatus === 'copied' ? (
                  <Check className="size-3 text-status-success" aria-hidden="true" />
                ) : copyStatus === 'error' ? (
                  <AlertCircle className="size-3 text-status-danger" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                <span>
                  {copyStatus === 'copied'
                    ? 'Copied'
                    : copyStatus === 'error'
                      ? 'Failed'
                      : 'Copy'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onTogglePixelLock}
              aria-pressed={isPixelLocked}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
          <p className="text-xs text-text-muted">Hover image to inspect RGBA &amp; Hex values.</p>
        )}
      </section>

      {/* Measure & Review Pins */}
      {hasAnyImage && (
        <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-text-secondary">Measure &amp; Pins</h3>
            {(rulers.length > 0 || protractors.length > 0 || reviewPins.length > 0) && (
              <button
                type="button"
                onClick={onClearAnnotations}
                className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] text-text-secondary transition-colors duration-150 hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div role="group" aria-label="Canvas measurement and annotation tools" className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'ruler', label: 'Ruler', Icon: Ruler },
                { id: 'protractor', label: 'Angle', Icon: Compass },
                { id: 'pin', label: 'Pin', Icon: MapPin },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = toolMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToolModeChange(active ? 'inspect' : id)}
                  className={cn(
                    'flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    active
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'bg-control-badge text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <Icon className="size-3" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {(rulers.length > 0 || protractors.length > 0) && (
            <div className="space-y-1">
              {rulers.map((r, idx) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-control-badge px-2 py-1 text-[11px] tabular-nums"
                >
                  <span className="truncate font-mono text-text-primary">
                    R{idx + 1}: {r.distancePx.toFixed(1)}px ({Math.round(r.dx)}, {Math.round(r.dy)})
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete ruler ${idx + 1}`}
                    onClick={() => onRemoveRuler(r.id)}
                    className="text-text-muted hover:text-status-danger focus-visible:outline-none"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {protractors.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-control-badge px-2 py-1 text-[11px] tabular-nums"
                >
                  <span className="truncate font-mono text-text-primary">
                    A{idx + 1}: {p.angleDeg.toFixed(1)}°
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete angle ${idx + 1}`}
                    onClick={() => onRemoveProtractor(p.id)}
                    className="text-text-muted hover:text-status-danger focus-visible:outline-none"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {reviewPins.length > 0 && (
            <div className="space-y-1.5">
              {reviewPins.map((pin) => {
                const isSelected = activePinId === pin.id;
                return (
                  <div
                    key={pin.id}
                    className={cn(
                      'space-y-1 rounded-lg bg-control-badge p-2',
                      isSelected && 'ring-1 ring-inset ring-accent/60',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onSelectPin(pin)}
                        className="font-mono font-semibold text-pose-a hover:underline focus-visible:outline-none"
                      >
                        #{pin.index} ({pin.x}, {pin.y})
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove pin ${pin.index}`}
                        onClick={() => onRemovePin(pin.id)}
                        className="text-text-muted hover:text-status-danger focus-visible:outline-none"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={pin.note}
                      onChange={(e) => onUpdatePinNote(pin.id, e.target.value)}
                      placeholder={`Note for pin #${pin.index}...`}
                      aria-label={`Review note for pin ${pin.index}`}
                      className="w-full rounded bg-surface px-2 py-1 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/60"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Presets, Pass Budget & Share */}
      <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-text-secondary">Presets &amp; Batch QA</h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCopyShareUrl}
              title="Copy shareable settings URL"
              className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Share2 className="size-3" aria-hidden="true" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={onOpenBatchPicker}
              title="Load multiple Before/After pairs"
              className="inline-flex items-center gap-1 rounded-md bg-control-badge px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <FolderPlus className="size-3" aria-hidden="true" />
              <span>Batch</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {presets.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <div key={preset.id} className="flex items-center overflow-hidden rounded-md bg-control-badge">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApplyPreset(preset)}
                  className={cn(
                    'px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    active
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {preset.name}
                </button>
                {!preset.builtIn && (
                  <button
                    type="button"
                    aria-label={`Delete preset ${preset.name}`}
                    onClick={() => onDeletePreset(preset.id)}
                    className="px-1 py-1 text-text-muted hover:text-status-danger focus-visible:outline-none"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            placeholder="Save preset name..."
            aria-label="New preset name"
            className="min-w-0 flex-1 rounded-lg bg-control-badge px-2.5 py-1 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/60"
          />
          <button
            type="button"
            disabled={!presetNameInput.trim()}
            onClick={() => {
              if (!presetNameInput.trim()) return;
              onSavePreset(presetNameInput.trim());
              setPresetNameInput('');
            }}
            className="rounded-lg bg-control-badge px-2.5 py-1 text-[11px] font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            Save
          </button>
        </div>

        <CapsuleSlider
          label="Pass Budget"
          value={passThresholdPercent}
          min={0}
          max={25}
          step={0.5}
          unit="%"
          ariaLabel="Maximum changed pixel percentage for QA pass"
          onChange={onPassThresholdChange}
        />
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
              className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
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
              className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={!canExportDiff}
            onClick={onExportDiffPng}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
            className="flex size-9 items-center justify-center rounded-xl bg-surface-elevated text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <HelpCircle className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        {hasAnyImage && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportCompositePng}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <ImageDown className="size-3.5" aria-hidden="true" />
                <span>Export View</span>
              </button>
              <button
                type="button"
                onClick={onExportQaReport}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <FileText className="size-3.5" aria-hidden="true" />
                <span>QA Report</span>
              </button>
            </div>
            {hasBothImages && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isExportingAnimation}
                  onClick={() => onExportAnimation('gif')}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Film className="size-3.5" aria-hidden="true" />
                  <span>{isExportingAnimation ? 'Exporting...' : 'Export GIF'}</span>
                </button>
                <button
                  type="button"
                  disabled={isExportingAnimation}
                  onClick={() => onExportAnimation('webm')}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-surface-elevated py-2 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Film className="size-3.5" aria-hidden="true" />
                  <span>{isExportingAnimation ? 'Exporting...' : 'Export WebM'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
