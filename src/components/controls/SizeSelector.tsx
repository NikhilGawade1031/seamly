import { cn } from '@/lib/cn';
import type { SampleSizePreset } from '@/core/types';

export interface SizeSelectorProps {
  label?: string;
  value: SampleSizePreset;
  options?: readonly SampleSizePreset[];
  onChange: (size: SampleSizePreset) => void;
}

const DEFAULT_OPTIONS: readonly SampleSizePreset[] = ['XS', 'S', 'M', 'L', 'XL'];

/**
 * Borderless discrete segmented size selector matching the reference sidebar card.
 */
export function SizeSelector({
  label = 'Size',
  value,
  options = DEFAULT_OPTIONS,
  onChange,
}: SizeSelectorProps) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3.5 py-2.5">
      <span className="text-sm font-normal text-text-secondary">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex items-center gap-2">
        {options.map((option) => {
          const isActive = option === value;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={`Size ${option}`}
              onClick={() => onChange(option)}
              className={cn(
                'flex h-7 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none',
                isActive
                  ? 'min-w-10 bg-control-thumb px-2.5 text-xs font-semibold text-accent-foreground'
                  : 'w-6 text-text-muted hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              {isActive ? (
                <span>{option}</span>
              ) : (
                <span className="size-1.5 rounded-full bg-surface-active" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
