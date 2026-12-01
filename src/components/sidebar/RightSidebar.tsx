import { cn } from '@/lib/cn';
import type { SampleSizePreset, SidebarTabId } from '@/core/types';

export interface RightSidebarProps {
  activeTab: SidebarTabId;
  isOpen: boolean;
  onTabChange: (tab: SidebarTabId) => void;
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
 * with zero borders, no search/close buttons (toggled via Ctrl+B),
 * and clean rounded tab navigation.
 */
export function RightSidebar({
  activeTab,
  isOpen,
  onTabChange,
  children,
}: RightSidebarProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <aside
      aria-label="Inspection controls"
      className="fixed top-4 right-4 bottom-4 z-30 flex w-[368px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl bg-panel"
    >
      {/* Clean single-line tab switcher */}
      <div className="flex items-center px-3 pt-3 pb-2.5">
        <div role="tablist" aria-label="Inspector sections" className="flex w-full items-center gap-1">
          {SIDEBAR_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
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

      {/* Scrollable panel content (no outer grey box clutter) */}
      <div className="seamly-scroll mx-2 mb-2 flex-1 overflow-y-auto rounded-xl bg-surface p-3">
        {children}
      </div>
    </aside>
  );
}
