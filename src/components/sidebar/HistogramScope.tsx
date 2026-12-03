import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ChannelHistogram, HistogramComparison } from '@/core/diff/histogramEngine';
import { cn } from '@/lib/cn';

export interface HistogramScopeProps {
  histograms: HistogramComparison | null;
  hasAnyImage: boolean;
  subjectMaskActive?: boolean;
}

type ScopeView = 'histogram' | 'waveform';
type HistogramChannel = 'luma' | 'rgb';

const HIST_WIDTH = 256;
const HIST_HEIGHT = 76;

function buildHistogramPath(bins: Uint32Array, maxCount: number): string {
  if (maxCount <= 0) return '';
  // Downsample 256 bins into 64 clean polyline points for crisp SVG rendering
  const step = 4;
  const points: string[] = [`0,${HIST_HEIGHT}`];
  for (let i = 0; i < 256; i += step) {
    let bucketMax = 0;
    for (let j = 0; j < step; j += 1) {
      const v = bins[i + j];
      if (v > bucketMax) bucketMax = v;
    }
    const norm = Math.min(1, Math.log1p(bucketMax) / Math.log1p(maxCount));
    const x = i + step * 0.5;
    const y = Number((HIST_HEIGHT - norm * (HIST_HEIGHT - 6)).toFixed(1));
    points.push(`${x},${y}`);
  }
  points.push(`${HIST_WIDTH},${HIST_HEIGHT}`);
  return points.join(' ');
}

function getChannelPeak(hist: ChannelHistogram | null, channel: HistogramChannel): number {
  if (!hist) return 0;
  if (channel === 'luma') {
    let max = 0;
    for (let i = 0; i < 256; i += 1) {
      if (hist.luma[i] > max) max = hist.luma[i];
    }
    return max;
  }
  return hist.maxCount;
}

/**
 * Compact Before vs. After RGB/Luminance Histogram and spatial Waveform scope
 * rendered inside ProModePanel using CSS design tokens.
 */
export const HistogramScope = memo(function HistogramScope({
  histograms,
  hasAnyImage,
  subjectMaskActive = false,
}: HistogramScopeProps) {
  const [scopeView, setScopeView] = useState<ScopeView>('histogram');
  const [histChannel, setHistChannel] = useState<HistogramChannel>('luma');
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const left = histograms?.left ?? null;
  const right = histograms?.right ?? null;
  const waveform = histograms?.waveform ?? null;

  const sharedMax = useMemo(() => {
    const mA = getChannelPeak(left, histChannel);
    const mB = getChannelPeak(right, histChannel);
    return Math.max(mA, mB, 1);
  }, [histChannel, left, right]);

  const lumaPaths = useMemo(() => {
    if (histChannel !== 'luma') return null;
    return {
      left: left ? buildHistogramPath(left.luma, sharedMax) : '',
      right: right ? buildHistogramPath(right.luma, sharedMax) : '',
    };
  }, [histChannel, left, right, sharedMax]);

  const rgbPaths = useMemo(() => {
    if (histChannel !== 'rgb') return null;
    const source = right ?? left;
    if (!source) return null;
    return {
      r: buildHistogramPath(source.r, sharedMax),
      g: buildHistogramPath(source.g, sharedMax),
      b: buildHistogramPath(source.b, sharedMax),
    };
  }, [histChannel, left, right, sharedMax]);

  useEffect(() => {
    if (scopeView !== 'waveform' || !waveform) return;
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const styles = getComputedStyle(canvas);
    const bg = styles.getPropertyValue('--color-control-badge').trim() || 'Canvas';
    const colorA = styles.getPropertyValue('--color-pose-a').trim() || 'Highlight';
    const colorB = styles.getPropertyValue('--color-pose-b').trim() || 'AccentColor';

    const { columns, rows, leftLuma, rightLuma, maxBin } = waveform;
    if (canvas.width !== columns || canvas.height !== rows) {
      canvas.width = columns;
      canvas.height = rows;
    }

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, columns, rows);
    if (maxBin <= 0) return;

    const logMax = Math.log1p(maxBin);
    for (let row = 0; row < rows; row += 1) {
      const y = rows - 1 - row;
      for (let col = 0; col < columns; col += 1) {
        const idx = row * columns + col;
        const lv = leftLuma[idx];
        const rv = rightLuma[idx];
        if (lv > 0) {
          ctx.globalAlpha = Math.min(0.85, 0.15 + (Math.log1p(lv) / logMax) * 0.7);
          ctx.fillStyle = colorA;
          ctx.fillRect(col, y, 1, 1);
        }
        if (rv > 0) {
          ctx.globalAlpha = Math.min(0.85, 0.15 + (Math.log1p(rv) / logMax) * 0.7);
          ctx.fillStyle = colorB;
          ctx.fillRect(col, y, 1, 1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }, [scopeView, waveform]);

  return (
    <section className="space-y-2 rounded-xl bg-surface-elevated p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-xs font-medium text-text-secondary">Scope</h3>
          {subjectMaskActive && (
            <span className="rounded bg-control-badge px-1.5 py-0.5 text-[10px] font-medium text-pose-a">
              Subject
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {scopeView === 'histogram' && (
            <div
              role="group"
              aria-label="Histogram channel"
              className="flex items-center rounded-md bg-control-badge p-0.5 text-[10px]"
            >
              {(['luma', 'rgb'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  aria-pressed={histChannel === ch}
                  onClick={() => setHistChannel(ch)}
                  className={cn(
                    'rounded px-1.5 py-0.5 font-medium uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    histChannel === ch
                      ? 'bg-control-thumb text-accent-foreground'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {ch}
                </button>
              ))}
            </div>
          )}

          <div
            role="group"
            aria-label="Scope mode"
            className="flex items-center rounded-md bg-control-badge p-0.5 text-[10px]"
          >
            {(
              [
                { id: 'histogram', label: 'Hist' },
                { id: 'waveform', label: 'Wave' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={scopeView === item.id}
                onClick={() => setScopeView(item.id)}
                className={cn(
                  'rounded px-1.5 py-0.5 font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                  scopeView === item.id
                    ? 'bg-control-thumb text-accent-foreground'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!hasAnyImage || !histograms ? (
        <div className="flex h-16 items-center justify-center rounded-lg bg-control-badge text-[11px] text-text-muted">
          Load image to view scope
        </div>
      ) : scopeView === 'histogram' ? (
        <div className="overflow-hidden rounded-lg bg-control-badge p-1.5">
          <svg
            viewBox={`0 0 ${HIST_WIDTH} ${HIST_HEIGHT}`}
            className="h-16 w-full"
            role="img"
            aria-label="Before and After tonal histogram"
          >
            {histChannel === 'luma' && lumaPaths && (
              <>
                {lumaPaths.left && (
                  <polygon
                    points={lumaPaths.left}
                    className="fill-pose-a/25 stroke-pose-a"
                    strokeWidth={1.5}
                  />
                )}
                {lumaPaths.right && (
                  <polygon
                    points={lumaPaths.right}
                    className="fill-pose-b/25 stroke-pose-b"
                    strokeWidth={1.5}
                  />
                )}
              </>
            )}
            {histChannel === 'rgb' && rgbPaths && (
              <>
                <polyline
                  points={rgbPaths.r}
                  fill="none"
                  className="stroke-status-danger"
                  strokeWidth={1.4}
                />
                <polyline
                  points={rgbPaths.g}
                  fill="none"
                  className="stroke-status-success"
                  strokeWidth={1.4}
                />
                <polyline
                  points={rgbPaths.b}
                  fill="none"
                  className="stroke-pose-a"
                  strokeWidth={1.4}
                />
              </>
            )}
          </svg>
          <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-text-muted">
            {histChannel === 'luma' ? (
              <>
                <span className="flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-pose-a" aria-hidden="true" />
                  <span>Before</span>
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-pose-b" aria-hidden="true" />
                  <span>After</span>
                </span>
              </>
            ) : (
              <span>{right ? 'After RGB' : 'Before RGB'}</span>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg bg-control-badge p-1.5">
          <canvas
            ref={waveformCanvasRef}
            aria-label="Spatial luminance waveform scope"
            className="h-16 w-full rounded [image-rendering:pixelated]"
          />
          <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-text-muted">
            <span className="flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-pose-a" aria-hidden="true" />
              <span>Before Luma</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-pose-b" aria-hidden="true" />
              <span>After Luma</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
});
