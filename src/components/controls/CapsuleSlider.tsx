import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

export interface CapsuleSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (value: number) => void;
  ariaLabel?: string;
}

function getDecimalPlaces(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const str = String(n);
  const dotIdx = str.indexOf('.');
  return dotIdx === -1 ? 0 : Math.min(6, str.length - dotIdx - 1);
}

/**
 * Borderless precision capsule slider matching the reference control row.
 */
export function CapsuleSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  ariaLabel,
}: CapsuleSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const pendingValueRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [draftText, setDraftText] = useState<string | null>(null);

  const safeStep = step > 0 && Number.isFinite(step) ? step : 1;
  const precision = Math.max(
    getDecimalPlaces(safeStep),
    getDecimalPlaces(min),
    getDecimalPlaces(max),
  );
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  const cancelPendingRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingValueRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingRaf();
    };
  }, [cancelPendingRaf]);

  const quantize = useCallback(
    (raw: number): number => {
      if (max <= min) return min;
      const snapped = min + Math.round((raw - min) / safeStep) * safeStep;
      const rounded = Number(snapped.toFixed(precision));
      return Math.min(max, Math.max(min, rounded));
    },
    [max, min, precision, safeStep],
  );

  const computeFromClientX = useCallback(
    (clientX: number): number | null => {
      const track = trackRef.current;
      if (!track || max <= min) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const norm = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return quantize(min + norm * (max - min));
    },
    [max, min, quantize],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    isDraggingRef.current = true;
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    cancelPendingRaf();
    const next = computeFromClientX(e.clientX);
    if (next !== null && next !== value) {
      onChange(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) {
      if ((e.buttons & 1) !== 1 && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    }
    const next = computeFromClientX(e.clientX);
    if (next === null) return;
    pendingValueRef.current = next;
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingValueRef.current !== null) {
          const v = pendingValueRef.current;
          pendingValueRef.current = null;
          onChange(v);
        }
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    cancelPendingRaf();
    const next = computeFromClientX(e.clientX);
    if (next !== null) {
      onChange(next);
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = e.shiftKey ? safeStep * 10 : safeStep;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(quantize(value + delta));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(quantize(value - delta));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onChange(quantize(value + safeStep * 10));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onChange(quantize(value - safeStep * 10));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const commitDraft = () => {
    if (draftText === null) return;
    const trimmed = draftText.trim();
    setDraftText(null);
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(max, Math.max(min, Number(parsed.toFixed(precision))));
    onChange(clamped);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    setDraftText(nextText);
    const trimmed = nextText.trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onChange(Number(parsed.toFixed(precision)));
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraftText(null);
      e.currentTarget.blur();
    }
  };

  return (
    <div className="grid grid-cols-[58px_66px_1fr] items-center gap-2 py-1 sm:grid-cols-[68px_72px_1fr] sm:gap-2.5">
      <span className="truncate text-sm font-normal text-text-secondary">{label}</span>

      <label className="flex h-8 items-center justify-between rounded-lg bg-control-badge px-2.5 text-sm ring-1 ring-transparent transition-shadow duration-150 focus-within:ring-accent/70">
        <input
          type="number"
          min={min}
          max={max}
          step={safeStep}
          value={draftText ?? value}
          onFocus={() => setDraftText(String(value))}
          onBlur={commitDraft}
          onChange={handleInputChange}
          onKeyDown={handleInputKeyDown}
          aria-label={ariaLabel ?? `${label} value`}
          className="w-9 bg-transparent text-left font-medium tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="select-none text-xs text-text-muted">{unit}</span>
      </label>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel ?? label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value}${unit ? ` ${unit}` : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={cn(
          'group relative h-6 w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-lg bg-control-track',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
        )}
      >
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-control-fill"
          style={{ width: `${ratio * 100}%` }}
        />
        <div
          className={cn(
            'pointer-events-none absolute inset-y-0.5 w-2.5 -translate-x-1/2 rounded-sm bg-control-thumb transition-transform duration-150 motion-reduce:transform-none',
            isDragging ? 'scale-y-110' : 'group-hover:scale-x-110',
          )}
          style={{ left: `${Math.min(96, Math.max(4, ratio * 100))}%` }}
        />
      </div>
    </div>
  );
}
