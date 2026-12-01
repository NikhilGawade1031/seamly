import { CapsuleSlider } from '@/components/controls/CapsuleSlider';
import { SizeSelector } from '@/components/controls/SizeSelector';
import { sizePresetToRadiusPx } from '@/core/diff/pixelDiffEngine';
import type { DiffSummaryStats, SampleRangeSettings, SampleSizePreset } from '@/core/types';

export interface SampleRangePanelProps {
  settings: SampleRangeSettings;
  diffStats: DiffSummaryStats | null;
  searchQuery: string;
  onChange: (next: SampleRangeSettings) => void;
}

/**
 * Sample Range tab panel matching the reference screenshot:
 * Degree / Percent / Pixel capsule sliders inside a dark surface card,
 * followed by the Size discrete dot-pill selector and live diff statistics.
 */
export function SampleRangePanel({
  settings,
  diffStats,
  searchQuery,
  onChange,
}: SampleRangePanelProps) {
  const query = searchQuery.trim().toLowerCase();
  const matches = (text: string) => !query || text.toLowerCase().includes(query);

  const handleSizeChange = (size: SampleSizePreset) => {
    onChange({
      ...settings,
      size,
      pixel: sizePresetToRadiusPx(size),
    });
  };

  return (
    <div className="space-y-3">
      {/* Primary Degree / Percent / Pixel control card */}
      <section className="space-y-2 rounded-xl border border-border-subtle bg-surface p-3.5">
        {matches('degree angle tolerance') && (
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
        )}
        {matches('percent threshold diff') && (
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
        )}
        {matches('pixel radius sample') && (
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
        )}
      </section>

      {/* Size preset selector */}
      {matches('size preset xs s m l xl') && (
        <SizeSelector label="Size" value={settings.size} onChange={handleSizeChange} />
      )}

      {/* Diff summary readout */}
      {matches('summary metrics changed mean max') && (
        <section className="space-y-2.5 rounded-xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-text-secondary">Pixel Diff Summary</h3>
            <span className="text-[11px] tabular-nums text-text-muted">
              Threshold {settings.percent}%
            </span>
          </div>

          {diffStats ? (
            <div className="grid grid-cols-2 gap-2">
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
            </div>
          ) : (
            <p className="text-pretty text-xs text-text-muted">
              Upload both Before and After images to compute pixel-level difference metrics.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
