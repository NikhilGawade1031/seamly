import { useCallback, useRef } from 'react';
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

/**
 * Precision capsule slider matching the reference sidebar control row:
 * label on the left, tabular numeric badge with unit in the center,
 * and a wide rounded capsule track with a pill thumb on the right.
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
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const norm = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const raw = min + norm * (max - min);
      const stepped = Math.round(raw / step) * step;
      const clamped = Math.min(max, Math.max(min, Number(stepped.toFixed(4))));
      onChange(clamped);
    },
    [max, min, onChange, step],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.buttons & 1) !== 1 && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateFromClientX(e.clientX);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = e.shiftKey ? step * 10 : step;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(max, Number((value + delta).toFixed(4))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(min, Number((value - delta).toFixed(4))));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = Number(e.target.value);
    if (!Number.isNaN(parsed)) {
      onChange(Math.min(max, Math.max(min, parsed)));
    }
  };

  return (
    <div className="grid grid-cols-[72px_74px_1fr] items-center gap-2.5 py-1">
      <span className="truncate text-sm font-normal text-text-secondary">{label}</span>

      <label className="flex h-8 items-center justify-between rounded-lg bg-control-badge px-2.5 text-sm ring-1 ring-border-subtle focus-within:ring-border-strong">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={handleInputChange}
          aria-label={ariaLabel ?? `${label} value`}
          className="w-10 bg-transparent text-left font-medium tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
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
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onKeyDown={handleKeyDown}
        className={cn(
          'relative h-6 w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-lg bg-control-track',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        )}
      >
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-control-fill"
          style={{ width: `${ratio * 100}%` }}
        />
        <div
          className="pointer-events-none absolute inset-y-0.5 w-2.5 -translate-x-1/2 rounded-sm bg-control-thumb shadow-sm"
          style={{ left: `${Math.min(96, Math.max(4, ratio * 100))}%` }}
        />
      </div>
    </div>
  );
}
