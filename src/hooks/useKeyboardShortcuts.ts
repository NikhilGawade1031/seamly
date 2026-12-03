import { useEffect } from 'react';
import type { ComparisonMode } from '@/core/types';

export interface KeyboardShortcutHandlers {
  onToggleDividerTheme: () => void;
  onToggleSplitOrientation: () => void;
  onSetMode: (mode: ComparisonMode) => void;
  onCycleMode: () => void;
  onToggleSidebar: () => void;
  onToggleSyncZoom: () => void;
  onTogglePixelLock: () => void;
  onTogglePoseOverlay: () => void;
  onToggleLoupe: () => void;
  onTogglePlaybackOrPeek: () => void;
  onEscape: () => void;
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
  { keys: ['Ctrl', 'A'], description: 'Switch comparison mode', category: 'Modes' },
  { keys: ['Ctrl', 'B'], description: 'Toggle inspection sidebar', category: 'Inspection' },
  { keys: ['Ctrl', 'V'], description: 'Paste image from clipboard', category: 'Viewport' },
  { keys: ['1'], description: 'Side mode (default)', category: 'Modes' },
  { keys: ['2'], description: 'Slide mode', category: 'Modes' },
  { keys: ['3'], description: 'Fade mode', category: 'Modes' },
  { keys: ['4'], description: 'Flicker mode', category: 'Modes' },
  { keys: ['5'], description: 'Diff mode', category: 'Modes' },
  { keys: ['6'], description: 'Invert mode (directional diff)', category: 'Modes' },
  { keys: ['Space'], description: 'Play / Pause Fade & Flicker or Peek A/B', category: 'Modes' },
  { keys: ['K'], description: 'Toggle Sync Zoom & Pan', category: 'Modes' },
  { keys: ['D'], description: 'Toggle divider line (White / Black)', category: 'Viewport' },
  { keys: ['H'], description: 'Toggle vertical / horizontal split', category: 'Viewport' },
  { keys: ['C'], description: 'Center split slider to 50%', category: 'Viewport' },
  { keys: ['←', '→'], description: 'Nudge split slider (Shift for 5%)', category: 'Viewport' },
  { keys: ['+', '-'], description: 'Zoom in / Zoom out', category: 'Viewport' },
  { keys: ['F', '0'], description: 'Fit image to split screen', category: 'Viewport' },
  { keys: ['Z'], description: 'Reset zoom to 100% actual pixels', category: 'Viewport' },
  { keys: ['M'], description: 'Toggle precision Magnifier Loupe', category: 'Inspection' },
  { keys: ['P'], description: 'Toggle Pose Landmarker skeleton overlay', category: 'Inspection' },
  { keys: ['[', ']'], description: 'Previous / Next detected body part', category: 'Inspection' },
  { keys: ['L'], description: 'Lock / unlock pixel inspector coordinates', category: 'Inspection' },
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
 * Registers global keyboard shortcuts including Ctrl+A mode switching and Ctrl+B sidebar toggle.
 */
export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();

      // Ctrl+B / Cmd+B toggles sidebar
      if ((e.ctrlKey || e.metaKey) && !e.altKey && lower === 'b') {
        e.preventDefault();
        handlers.onToggleSidebar();
        return;
      }

      // Ctrl+A / Cmd+A cycles comparison modes (skip if user is typing in an input)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && lower === 'a') {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        handlers.onCycleMode();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === 'Escape') {
        handlers.onEscape();
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        handlers.onTogglePlaybackOrPeek();
        return;
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        handlers.onToggleShortcutsDialog();
        return;
      }

      switch (lower) {
        case 'd':
          e.preventDefault();
          handlers.onToggleDividerTheme();
          break;
        case 'h':
          e.preventDefault();
          handlers.onToggleSplitOrientation();
          break;
        case 'p':
          e.preventDefault();
          handlers.onTogglePoseOverlay();
          break;
        case 'm':
          e.preventDefault();
          handlers.onToggleLoupe();
          break;
        case '1':
          e.preventDefault();
          handlers.onSetMode('side-by-side');
          break;
        case '2':
          e.preventDefault();
          handlers.onSetMode('split');
          break;
        case '3':
          e.preventDefault();
          handlers.onSetMode('fade');
          break;
        case '4':
          e.preventDefault();
          handlers.onSetMode('flicker');
          break;
        case '5':
          e.preventDefault();
          handlers.onSetMode('diff');
          break;
        case '6':
          e.preventDefault();
          handlers.onSetMode('invert');
          break;
        case 'v':
          e.preventDefault();
          handlers.onCycleMode();
          break;
        case 'k':
          e.preventDefault();
          handlers.onToggleSyncZoom();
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
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            handlers.onNudgeSplit(e.shiftKey ? -0.05 : -0.01);
          } else if (e.key === 'ArrowRight') {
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
