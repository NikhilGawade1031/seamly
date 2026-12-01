import { Lock } from 'lucide-react';
import type { PixelSample } from '@/core/types';

export interface PixelInspectorHudProps {
  sample: PixelSample | null;
  isLocked: boolean;
}

/**
 * Compact top-left floating pixel readout overlay on the viewport when inspecting coordinates.
 */
export function PixelInspectorHud({ sample, isLocked }: PixelInspectorHudProps) {
  if (!sample) return null;

  return (
    <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2.5 rounded-lg border border-border-subtle bg-panel/90 px-2.5 py-1.5 text-[11px] text-text-secondary">
      <span className="font-mono tabular-nums text-text-primary">
        {sample.x},{sample.y}
      </span>
      <span className="text-border-strong">|</span>
      <span className="font-mono tabular-nums">
        Δ {sample.deltaPercent.toFixed(1)}%
      </span>
      {isLocked && <Lock className="size-3 text-text-primary" aria-label="Locked" />}
    </div>
  );
}
