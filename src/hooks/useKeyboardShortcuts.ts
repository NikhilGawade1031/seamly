import { useEffect } from 'react';
import type { ComparisonMode } from '@/core/types';

export interface KeyboardShortcutHandlers {
  onToggleDividerTheme: () => void;
  onSetMode: (mode: ComparisonMode) => void;
  onCycleMode: () => void;
  onTogglePoseOverlay: () => void;
  onToggleSidebar: () => void;
  onTogglePixelLock: () => void;
  onCenterSplit: () => void;
  onNudgeSplit: (delta: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomActual: () => void;
  onZoomFit: () => void;
  onCycleBodyPart: (direction: -1 | 1) => void;
  onToggleShortcutsDialog: () => void;
}

export interface ShortcutDefinition {
  keys: string[];
  description: string;
  category: 'Viewport' | 'Modes' | 'Inspection';
}

export const KEYBOARD_SHORTCUTS: readonly ShortcutDefinition[] = [
  { keys: ['D'], description: 'Toggle divider line (White / Black)', category: 'Viewport' },
  { keys: ['C'], description: 'Center split slider to 50%', category: 'Viewport' },
  { keys: ['←', '→'], description: 'Nudge split slider (Shift for 5%)', category: 'Viewport' },
  { keys: ['+', '-'], description: 'Zoom in / Zoom out', category: 'Viewport' },
  { keys: ['F', '0'], description: 'Fit image to viewport', category: 'Viewport' },
  { keys: ['Z'], description: 'Reset zoom to 100% actual pixels', category: 'Viewport' },
  { keys: ['1'], description: 'Split view mode', category: 'Modes' },
  { keys: ['2'], description: 'Pixel Diff mode', category: 'Modes' },
  { keys: ['3'], description: 'Overlay / Onion-skin mode', category: 'Modes' },
  { keys: ['4'], description: 'Side-by-side dual mode', category: 'Modes' },
  { keys: ['V'], description: 'Cycle comparison modes', category: 'Modes' },
  { keys: ['P'], description: 'Toggle Pose Landmarker overlay', category: 'Inspection' },
  { keys: ['[', ']'], description: 'Previous / Next detected body part', category: 'Inspection' },
  { keys: ['L'], description: 'Lock / unlock pixel inspector coordinates', category: 'Inspection' },
  { keys: ['S'], description: 'Collapse / expand right sidebar', category: 'Inspection' },
  { keys: ['?'], description: 'Toggle keyboard shortcuts reference', category: 'Inspection' },
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (target.getAttribute('role') === 'slider') return true;
  return false;
}

/**
 * Registers global keyboard shortcuts for Seamly without interfering with form inputs or sliders.
 */
export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === '?' || (key === '/' && e.shiftKey)) {
        e.preventDefault();
        handlers.onToggleShortcutsDialog();
        return;
      }

      switch (lower) {
        case 'd':
          e.preventDefault();
          handlers.onToggleDividerTheme();
          break;
        case '1':
          e.preventDefault();
          handlers.onSetMode('split');
          break;
        case '2':
          e.preventDefault();
          handlers.onSetMode('diff');
          break;
        case '3':
          e.preventDefault();
          handlers.onSetMode('overlay');
          break;
        case '4':
          e.preventDefault();
          handlers.onSetMode('side-by-side');
          break;
        case 'v':
          e.preventDefault();
          handlers.onCycleMode();
          break;
        case 'p':
          e.preventDefault();
          handlers.onTogglePoseOverlay();
          break;
        case 's':
          e.preventDefault();
          handlers.onToggleSidebar();
          break;
        case 'l':
          e.preventDefault();
          handlers.onTogglePixelLock();
          break;
        case 'c':
          e.preventDefault();
          handlers.onCenterSplit();
          break;
        case 'f':
        case '0':
          e.preventDefault();
          handlers.onZoomFit();
          break;
        case 'z':
          e.preventDefault();
          handlers.onZoomActual();
          break;
        case '=':
        case '+':
          e.preventDefault();
          handlers.onZoomIn();
          break;
        case '-':
        case '_':
          e.preventDefault();
          handlers.onZoomOut();
          break;
        case '[':
          e.preventDefault();
          handlers.onCycleBodyPart(-1);
          break;
        case ']':
          e.preventDefault();
          handlers.onCycleBodyPart(1);
          break;
        default:
          if (key === 'ArrowLeft') {
            e.preventDefault();
            handlers.onNudgeSplit(e.shiftKey ? -0.05 : -0.01);
          } else if (key === 'ArrowRight') {
            e.preventDefault();
            handlers.onNudgeSplit(e.shiftKey ? 0.05 : 0.01);
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
