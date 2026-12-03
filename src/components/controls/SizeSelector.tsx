import { useRef } from 'react';
import type { SampleSizePreset } from '@/core/types';
import { cn } from '@/lib/cn';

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
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIdx = options.indexOf(value);
  const focusableIdx = activeIdx >= 0 ? activeIdx : 0;

  const selectIndex = (nextIdx: number) => {
    if (options.length === 0) return;
    const wrapped = (nextIdx + options.length) % options.length;
    onChange(options[wrapped]);
    buttonRefs.current[wrapped]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectIndex(index + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      selectIndex(index - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectIndex(options.length - 1);
    }
  };

  return (
    <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3.5 py-2.5">
      <span className="text-sm font-normal text-text-secondary">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex items-center gap-1.5 sm:gap-2">
        {options.map((option, index) => {
          const isActive = option === value;
          return (
            <button
              key={option}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              tabIndex={index === focusableIdx ? 0 : -1}
              aria-checked={isActive}
              aria-label={`Size ${option}`}
              title={`Size ${option}`}
              onClick={() => onChange(option)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                'group flex h-7 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
                isActive
                  ? 'min-w-10 bg-control-thumb px-2.5 text-xs font-semibold text-accent-foreground'
                  : 'w-6 text-text-muted hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              {isActive ? (
                <span>{option}</span>
              ) : (
                <span
                  className="size-1.5 rounded-full bg-surface-active transition-colors duration-150 group-hover:bg-text-secondary"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
