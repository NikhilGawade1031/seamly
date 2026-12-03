import { memo, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { SampleSizePreset, SidebarTabId } from '@/core/types';

export interface RightSidebarProps {
  activeTab: SidebarTabId;
  isOpen: boolean;
  canGestureOpen: boolean;
  onTabChange: (tab: SidebarTabId) => void;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}

const SIDEBAR_TABS: ReadonlyArray<{ id: SidebarTabId; label: string }> = [
  { id: 'body-parts', label: 'Body parts' },
  { id: 'sample-range', label: 'Sample range' },
  { id: 'pro-mode', label: 'Pro Mode' },
];

export type { SampleSizePreset };

/**
 * Responsive floating inspection panel:
 * - Desktop (>=768px): right docked floating panel with edge-dwell/swipe-in and horizontal swipe-out
 * - Tablet (640px-767px): floating right overlay drawer so the comparison viewport stays spacious
 * - Mobile (<640px): floating bottom sheet with bottom-edge swipe-up and sheet swipe-down gestures
 */
export const RightSidebar = memo(function RightSidebar({
  activeTab,
  isOpen,
  canGestureOpen,
  onTabChange,
  onOpenChange,
  children,
}: RightSidebarProps) {
  const edgeDwellTimerRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const tabRefs = useRef<Partial<Record<SidebarTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    return () => {
      if (edgeDwellTimerRef.current !== null) {
        window.clearTimeout(edgeDwellTimerRef.current);
      }
    };
  }, []);

  const clearEdgeTimer = () => {
    if (edgeDwellTimerRef.current !== null) {
      window.clearTimeout(edgeDwellTimerRef.current);
      edgeDwellTimerRef.current = null;
    }
  };

  // Desktop right-edge dwell / inward swipe to slide in
  const handleRightEdgeEnter = () => {
    if (isOpen || !canGestureOpen) return;
    clearEdgeTimer();
    edgeDwellTimerRef.current = window.setTimeout(() => {
      onOpenChange(true);
      edgeDwellTimerRef.current = null;
    }, 140);
  };

  const handleRightEdgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isOpen || !canGestureOpen) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handleRightEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current || isOpen || !canGestureOpen) return;
    const dx = e.clientX - swipeStartRef.current.x;
    if (dx <= -28) {
      swipeStartRef.current = null;
      clearEdgeTimer();
      onOpenChange(true);
    }
  };

  // Mobile bottom-edge swipe up (or tap) to slide sheet up
  const handleBottomEdgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isOpen || !canGestureOpen) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handleBottomEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current || isOpen || !canGestureOpen) return;
    const dy = e.clientY - swipeStartRef.current.y;
    if (dy <= -20) {
      swipeStartRef.current = null;
      onOpenChange(true);
    }
  };

  const handleBottomEdgePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeStartRef.current && !isOpen && canGestureOpen) {
      const dy = Math.abs(e.clientY - swipeStartRef.current.y);
      const dx = Math.abs(e.clientX - swipeStartRef.current.x);
      if (dx < 8 && dy < 8) {
        onOpenChange(true);
      }
    }
    swipeStartRef.current = null;
  };

  // Sheet / sidebar swipe-out gesture (right on desktop/tablet, down on mobile)
  const handleSidebarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '[role="slider"], [role="radio"], [role="tab"], input, select, textarea, button, a, label',
      )
    ) {
      return;
    }
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleSidebarPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!swipeStartRef.current || !isOpen) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    const isDesktopOrTablet = window.innerWidth >= 640;

    if (isDesktopOrTablet && dx >= 48 && dx > Math.abs(dy) * 1.4) {
      swipeStartRef.current = null;
      onOpenChange(false);
    } else if (!isDesktopOrTablet && dy >= 40 && dy > Math.abs(dx) * 1.3) {
      swipeStartRef.current = null;
      onOpenChange(false);
    }
  };

  const handleSidebarPointerUp = () => {
    swipeStartRef.current = null;
  };

  const handleSidebarWheel = (e: React.WheelEvent<HTMLElement>) => {
    if (
      isOpen &&
      window.innerWidth >= 640 &&
      e.deltaX > 32 &&
      Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5
    ) {
      onOpenChange(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = SIDEBAR_TABS.findIndex((t) => t.id === activeTab);
    if (idx === -1) return;

    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % SIDEBAR_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + SIDEBAR_TABS.length) % SIDEBAR_TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = SIDEBAR_TABS.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = SIDEBAR_TABS[nextIdx].id;
      onTabChange(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  return (
    <>
      {/* Desktop/Tablet right-edge hotspot */}
      {!isOpen && canGestureOpen && (
        <div
          aria-hidden="true"
          onPointerEnter={handleRightEdgeEnter}
          onPointerLeave={clearEdgeTimer}
          onPointerDown={handleRightEdgePointerDown}
          onPointerMove={handleRightEdgePointerMove}
          onPointerUp={handleSidebarPointerUp}
          onPointerCancel={handleSidebarPointerUp}
          className="fixed top-4 right-0 bottom-4 z-30 hidden w-4 cursor-w-resize touch-none sm:block"
        />
      )}

      {/* Mobile bottom-edge swipe-up hotspot + subtle handle pill */}
      {!isOpen && canGestureOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Open inspection panel"
          onPointerDown={handleBottomEdgePointerDown}
          onPointerMove={handleBottomEdgePointerMove}
          onPointerUp={handleBottomEdgePointerUp}
          onPointerCancel={handleSidebarPointerUp}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenChange(true);
            }
          }}
          className="fixed inset-x-0 bottom-0 z-30 flex h-9 touch-none items-end justify-center pb-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-surface-active" aria-hidden="true" />
        </div>
      )}

      <aside
        aria-label="Inspection controls"
        aria-hidden={!isOpen}
        inert={!isOpen || undefined}
        onPointerDown={handleSidebarPointerDown}
        onPointerMove={handleSidebarPointerMove}
        onPointerUp={handleSidebarPointerUp}
        onPointerCancel={handleSidebarPointerUp}
        onWheel={handleSidebarWheel}
        className={cn(
          'fixed z-30 flex flex-col rounded-2xl bg-panel shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none',
          // Mobile (<640px): floating bottom sheet
          'inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-h-[62dvh]',
          // Tablet (640px-767px): floating right drawer so viewport stays spacious
          'sm:inset-auto sm:top-4 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[336px]',
          // Desktop (>=768px): cleanly docked floating panel beside viewport
          'md:static md:inset-auto md:my-4 md:mr-4 md:h-[calc(100dvh-2rem)] md:w-[348px] md:shrink-0 md:translate-x-0 md:translate-y-0 lg:w-[368px]',
          isOpen
            ? 'pointer-events-auto translate-y-0 sm:translate-x-0 sm:translate-y-0'
            : 'pointer-events-none translate-y-[calc(100%+2rem)] sm:translate-x-[calc(100%+2rem)] sm:translate-y-0 md:hidden',
        )}
      >
        {/* Mobile swipe-down grabber handle */}
        <button
          type="button"
          aria-label="Collapse inspection sheet"
          onClick={() => onOpenChange(false)}
          className="flex w-full touch-none items-center justify-center pt-2.5 pb-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-surface-active" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-1.5 px-3 pt-2 pb-2.5 sm:pt-3">
          <div
            role="tablist"
            aria-label="Inspector sections"
            onKeyDown={handleTabKeyDown}
            className="flex min-w-0 flex-1 items-center gap-1"
          >
            {SIDEBAR_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`seamly-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  tabIndex={isOpen && isActive ? 0 : -1}
                  aria-selected={isActive}
                  aria-controls={`seamly-panel-${tab.id}`}
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    'flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:px-2.5 sm:text-[13px]',
                    isActive
                      ? 'bg-surface-active text-text-primary'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close inspection panel"
            title="Close panel (Ctrl+B)"
            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        <div
          id={`seamly-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`seamly-tab-${activeTab}`}
          tabIndex={0}
          className="seamly-scroll mx-2 mb-2 flex-1 overflow-y-auto rounded-xl bg-surface p-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:p-3"
        >
          {children}
        </div>
      </aside>
    </>
  );
});
