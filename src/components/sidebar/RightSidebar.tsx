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
 * Floating right inspection sidebar detached from all viewport edges,
 * with zero borders, no search/close icons (Ctrl+B or mouse edge/swipe gestures),
 * and smooth GPU slide-in/out transitions.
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

  // Edge gesture: dwell or swipe inward from the right viewport edge to slide sidebar in
  const handleEdgePointerEnter = () => {
    if (isOpen || !canGestureOpen) return;
    clearEdgeTimer();
    edgeDwellTimerRef.current = window.setTimeout(() => {
      onOpenChange(true);
      edgeDwellTimerRef.current = null;
    }, 140);
  };

  const handleEdgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isOpen || !canGestureOpen) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current || isOpen || !canGestureOpen) return;
    const dx = e.clientX - swipeStartRef.current.x;
    if (dx <= -28) {
      swipeStartRef.current = null;
      clearEdgeTimer();
      onOpenChange(true);
    }
  };

  // Sidebar swipe-out gesture (drag rightwards or two-finger trackpad swipe right)
  const handleSidebarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[role="slider"], input, button')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleSidebarPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!swipeStartRef.current || !isOpen) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = Math.abs(e.clientY - swipeStartRef.current.y);
    if (dx >= 48 && dx > dy * 1.4) {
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
      {/* Invisible right-edge hotspot to slide sidebar in via mouse hover or inward swipe */}
      {!isOpen && canGestureOpen && (
        <div
          aria-hidden="true"
          onPointerEnter={handleEdgePointerEnter}
          onPointerLeave={clearEdgeTimer}
          onPointerDown={handleEdgePointerDown}
          onPointerMove={handleEdgePointerMove}
          onPointerUp={handleSidebarPointerUp}
          className="fixed top-4 right-0 bottom-4 z-30 w-4 cursor-w-resize touch-none"
        />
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
          'fixed top-4 right-4 bottom-4 z-30 flex w-[368px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl bg-panel transition-transform duration-200 ease-out',
          isOpen
            ? 'pointer-events-auto translate-x-0'
            : 'pointer-events-none translate-x-[calc(100%+2rem)]',
        )}
      >
        <div className="flex items-center px-3 pt-3 pb-2.5">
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
                    'flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none',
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

        <div className="seamly-scroll mx-2 mb-2 flex-1 overflow-y-auto rounded-xl bg-surface p-3">
          {children}
        </div>
      </aside>
    </>
  );
}
