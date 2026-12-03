import { useEffect, useRef } from 'react';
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
  onStepBatchPair?: (direction: -1 | 1) => void;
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
  { keys: ['Alt', '←/→'], description: 'Previous / Next batch pair', category: 'Inspection' },
  { keys: ['L'], description: 'Lock / unlock pixel inspector coordinates', category: 'Inspection' },
  { keys: ['?'], description: 'Toggle keyboard shortcuts reference', category: 'Inspection' },
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"], [contenteditable=""], [role="slider"], [role="spinbutton"]')) {
    return true;
  }
  return false;
}

function isInteractiveControlForSpace(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"]',
    ),
  );
}

function isNavigationWidgetForArrows(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('[role="tab"], [role="tablist"], [role="menuitem"], [role="radiogroup"]'));
}

function hasOpenModalDialog(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"]:not([data-closed]), [aria-modal="true"]:not([data-closed]), dialog[open]',
    ),
  );
}

/**
 * Registers global keyboard shortcuts including Ctrl+A mode switching and Ctrl+B sidebar toggle.
 */
export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (hasOpenModalDialog()) return;

      const lower = e.key.toLowerCase();
      const activeHandlers = handlersRef.current;

      // Ctrl+B / Cmd+B toggles sidebar
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && lower === 'b') {
        if (e.repeat) return;
        e.preventDefault();
        activeHandlers.onToggleSidebar();
        return;
      }

      // Ctrl+A / Cmd+A cycles comparison modes (skip if user is typing in an input)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && lower === 'a') {
        if (isEditableTarget(e.target) || e.repeat) return;
        e.preventDefault();
        activeHandlers.onCycleMode();
        return;
      }

      // Alt+ArrowLeft / Alt+ArrowRight steps through batch filmstrip pairs
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === 'ArrowLeft' && activeHandlers.onStepBatchPair && !isEditableTarget(e.target)) {
          e.preventDefault();
          activeHandlers.onStepBatchPair(-1);
          return;
        }
        if (e.key === 'ArrowRight' && activeHandlers.onStepBatchPair && !isEditableTarget(e.target)) {
          e.preventDefault();
          activeHandlers.onStepBatchPair(1);
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === 'Escape') {
        if (e.repeat) return;
        activeHandlers.onEscape();
        return;
      }

      if (e.key === ' ') {
        if (isInteractiveControlForSpace(e.target) || e.repeat) return;
        e.preventDefault();
        activeHandlers.onTogglePlaybackOrPeek();
        return;
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        if (e.repeat) return;
        e.preventDefault();
        activeHandlers.onToggleShortcutsDialog();
        return;
      }

      switch (lower) {
        case 'd':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onToggleDividerTheme();
          break;
        case 'h':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onToggleSplitOrientation();
          break;
        case 'p':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onTogglePoseOverlay();
          break;
        case 'm':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onToggleLoupe();
          break;
        case '1':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('side-by-side');
          break;
        case '2':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('split');
          break;
        case '3':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('fade');
          break;
        case '4':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('flicker');
          break;
        case '5':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('diff');
          break;
        case '6':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onSetMode('invert');
          break;
        case 'v':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onCycleMode();
          break;
        case 'k':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onToggleSyncZoom();
          break;
        case 'l':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onTogglePixelLock();
          break;
        case 'c':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onCenterSplit();
          break;
        case 'f':
        case '0':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onZoomFit();
          break;
        case 'z':
          if (e.repeat) return;
          e.preventDefault();
          activeHandlers.onZoomActual();
          break;
        case '=':
        case '+':
          e.preventDefault();
          activeHandlers.onZoomIn();
          break;
        case '-':
        case '_':
          e.preventDefault();
          activeHandlers.onZoomOut();
          break;
        case '[':
          e.preventDefault();
          activeHandlers.onCycleBodyPart(-1);
          break;
        case ']':
          e.preventDefault();
          activeHandlers.onCycleBodyPart(1);
          break;
        default:
          if (e.key === 'ArrowLeft' && !isNavigationWidgetForArrows(e.target)) {
            e.preventDefault();
            activeHandlers.onNudgeSplit(e.shiftKey ? -0.05 : -0.01);
          } else if (e.key === 'ArrowRight' && !isNavigationWidgetForArrows(e.target)) {
            e.preventDefault();
            activeHandlers.onNudgeSplit(e.shiftKey ? 0.05 : 0.01);
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
