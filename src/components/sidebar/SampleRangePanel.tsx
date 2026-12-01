import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { SizeSelector } from '@/components/controls/SizeSelector';
import { sizePresetToRadiusPx } from '@/core/diff/pixelDiffEngine';
import type { DiffSummaryStats, SampleRangeSettings, SampleSizePreset } from '@/core/types';
import { cn } from '@/lib/cn';

export interface SampleRangePanelProps {
  settings: SampleRangeSettings;
  diffStats: DiffSummaryStats | null;
  currentZoom: number;
  hasAnyImage: boolean;
  onChange: (next: SampleRangeSettings) => void;
  onSelectZoomLevel: (zoom: number | 'fit') => void;
}

const PIXEL_ZOOM_LEVELS: ReadonlyArray<{ label: string; value: number | 'fit'; detail: string }> = [
  { label: 'Fit', value: 'fit', detail: 'Full' },
  { label: '50%', value: 0.5, detail: '0.5×' },
  { label: '100%', value: 1, detail: '1:1 px' },
  { label: '200%', value: 2, detail: '2× px' },
  { label: '400%', value: 4, detail: '4× px' },
  { label: '800%', value: 8, detail: '8× px' },
  { label: '1600%', value: 16, detail: '16× px' },
];

/**
 * Sample Range tab with Degree / Percent / Pixel sliders, Size selector,
 * clickable Pixel Zoom Levels list, and pixel diff metrics.
 */
export function SampleRangePanel({
  settings,
  diffStats,
  currentZoom,
  hasAnyImage,
  onChange,
  onSelectZoomLevel,
}: SampleRangePanelProps) {
  const handleSizeChange = (size: SampleSizePreset) => {
    onChange({
      ...settings,
      size,
      pixel: sizePresetToRadiusPx(size),
    });
  };

  return (
    <div className="space-y-2.5">
      <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
        <CapsuleSlider
          label="Degree"
          value={settings.degree}
          min={0}
          max={180}
          step={1}
          unit="°"
          ariaLabel="Angular tolerance in degrees"
          onChange={(degree) => onChange({ ...settings, degree })}
        />
        <CapsuleSlider
          label="Percent"
          value={settings.percent}
          min={0}
          max={100}
          step={1}
          unit="%"
          ariaLabel="Pixel difference threshold percentage"
          onChange={(percent) => onChange({ ...settings, percent })}
        />
        <CapsuleSlider
          label="Pixel"
          value={settings.pixel}
          min={1}
          max={32}
          step={1}
          unit="px"
          ariaLabel="Pixel sampling radius"
          onChange={(pixel) => onChange({ ...settings, pixel })}
        />
      </section>

      <SizeSelector label="Size" value={settings.size} onChange={handleSizeChange} />

      {/* Pixel Zoom Levels list */}
      <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Pixel Zoom Levels</span>
          <span className="text-[11px] tabular-nums text-text-muted">
            {Math.round(currentZoom * 100)}%
          </span>
        </div>

        <div className="space-y-1">
          {PIXEL_ZOOM_LEVELS.map((preset) => {
            const isActive =
              preset.value !== 'fit' && Math.abs(currentZoom - preset.value) < 0.03;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={!hasAnyImage}
                onClick={() => onSelectZoomLevel(preset.value)}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors duration-150 focus-visible:outline-none',
                  !hasAnyImage
                    ? 'cursor-not-allowed text-text-muted opacity-50'
                    : isActive
                      ? 'bg-control-thumb font-semibold text-accent-foreground'
                      : 'bg-control-badge text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <span className="tabular-nums">{preset.label}</span>
                <span
                  className={cn(
                    'text-[11px] tabular-nums',
                    isActive ? 'text-accent-foreground/75' : 'text-text-muted',
                  )}
                >
                  {preset.detail}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {diffStats && (
        <section className="grid grid-cols-2 gap-2 rounded-xl bg-surface-elevated p-3">
          <div className="rounded-lg bg-control-badge px-2.5 py-2">
            <div className="text-[11px] text-text-muted">Changed Area</div>
            <div className="text-sm font-semibold tabular-nums text-text-primary">
              {diffStats.changedPercent.toFixed(2)}%
            </div>
          </div>
          <div className="rounded-lg bg-control-badge px-2.5 py-2">
            <div className="text-[11px] text-text-muted">Changed Pixels</div>
            <div className="text-sm font-semibold tabular-nums text-text-primary">
              {diffStats.changedPixels.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-control-badge px-2.5 py-2">
            <div className="text-[11px] text-text-muted">Mean Delta</div>
            <div className="text-sm font-semibold tabular-nums text-text-primary">
              {diffStats.meanDeltaPercent.toFixed(2)}%
            </div>
          </div>
          <div className="rounded-lg bg-control-badge px-2.5 py-2">
            <div className="text-[11px] text-text-muted">Max Delta</div>
            <div className="text-sm font-semibold tabular-nums text-text-primary">
              {diffStats.maxDeltaPercent.toFixed(1)}%
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
