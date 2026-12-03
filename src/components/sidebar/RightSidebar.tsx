import { useEffect, useRef } from 'react';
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
 * - Desktop (>=640px): right floating panel with edge-dwell/swipe-in and horizontal swipe-out
 * - Mobile (<640px): floating bottom sheet with bottom-edge swipe-up and sheet swipe-down gestures
 */
export function RightSidebar({
  activeTab,
  isOpen,
  canGestureOpen,
  onTabChange,
  onOpenChange,
  children,
}: RightSidebarProps) {
  const edgeDwellTimerRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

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
    e.currentTarget.setPointerCapture(e.pointerId);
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
    e.currentTarget.setPointerCapture(e.pointerId);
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

  // Sheet / sidebar swipe-out gesture (right on desktop, down on mobile)
  const handleSidebarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[role="slider"], input, button')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleSidebarPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!swipeStartRef.current || !isOpen) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    const isDesktop = window.innerWidth >= 640;

    if (isDesktop && dx >= 48 && dx > Math.abs(dy) * 1.4) {
      swipeStartRef.current = null;
      onOpenChange(false);
    } else if (!isDesktop && dy >= 40 && dy > Math.abs(dx) * 1.3) {
      swipeStartRef.current = null;
      onOpenChange(false);
    }
  };

  const handleSidebarPointerUp = () => {
    swipeStartRef.current = null;
  };

  const handleSidebarWheel = (e: React.WheelEvent<HTMLElement>) => {
    if (isOpen && e.deltaX > 32 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) {
      onOpenChange(false);
    }
  };

  return (
    <>
      {/* Desktop right-edge hotspot */}
      {!isOpen && canGestureOpen && (
        <div
          aria-hidden="true"
          onPointerEnter={handleRightEdgeEnter}
          onPointerLeave={clearEdgeTimer}
          onPointerDown={handleRightEdgePointerDown}
          onPointerMove={handleRightEdgePointerMove}
          onPointerUp={handleSidebarPointerUp}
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
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenChange(true);
            }
          }}
          className="fixed inset-x-0 bottom-0 z-30 flex h-9 touch-none items-end justify-center pb-2.5 focus-visible:outline-none sm:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-surface-active" aria-hidden="true" />
        </div>
      )}

      <aside
        aria-label="Inspection controls"
        aria-hidden={!isOpen}
        onPointerDown={handleSidebarPointerDown}
        onPointerMove={handleSidebarPointerMove}
        onPointerUp={handleSidebarPointerUp}
        onPointerCancel={handleSidebarPointerUp}
        onWheel={handleSidebarWheel}
        className={cn(
          'fixed z-30 flex flex-col rounded-2xl bg-panel transition-transform duration-200 ease-out',
          // Mobile: floating bottom sheet
          'inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-h-[62dvh]',
          // Desktop: cleanly docked floating panel beside viewport (no occlusion)
          'sm:static sm:inset-auto sm:my-4 sm:mr-4 sm:h-[calc(100dvh-2rem)] sm:max-h-none sm:w-[368px] sm:shrink-0 sm:translate-x-0 sm:translate-y-0',
          isOpen
            ? 'pointer-events-auto translate-y-0'
            : 'pointer-events-none translate-y-[calc(100%+2rem)] sm:hidden',
        )}
      >
        {/* Mobile swipe-down grabber handle */}
        <button
          type="button"
          aria-label="Collapse inspection sheet"
          onClick={() => onOpenChange(false)}
          className="flex w-full touch-none items-center justify-center pt-2.5 pb-0.5 focus-visible:outline-none sm:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-surface-active" aria-hidden="true" />
        </button>

        <div className="flex items-center px-3 pt-2 pb-2.5 sm:pt-3">
          <div role="tablist" aria-label="Inspector sections" className="flex w-full items-center gap-1">
            {SIDEBAR_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  tabIndex={isOpen ? 0 : -1}
                  aria-selected={isActive}
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    'flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none sm:px-2.5 sm:text-[13px]',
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
        </div>

        <div className="seamly-scroll mx-2 mb-2 flex-1 overflow-y-auto rounded-xl bg-surface p-2.5 sm:p-3">
          {children}
        </div>
      </aside>
    </>
  );
}
