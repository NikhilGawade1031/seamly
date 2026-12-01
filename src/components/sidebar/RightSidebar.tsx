import { useState } from 'react';
import { ChevronsLeft, ChevronsRight, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { SidebarTabId } from '@/core/types';

export interface RightSidebarProps {
  activeTab: SidebarTabId;
  isCollapsed: boolean;
  searchQuery: string;
  onTabChange: (tab: SidebarTabId) => void;
  onToggleCollapse: () => void;
  onSearchQueryChange: (query: string) => void;
  children: React.ReactNode;
}

const SIDEBAR_TABS: ReadonlyArray<{ id: SidebarTabId; label: string }> = [
  { id: 'body-parts', label: 'Body parts' },
  { id: 'sample-range', label: 'Sample range' },
  { id: 'pro-mode', label: 'Pro Mode' },
];

/**
 * Floating right inspection sidebar modeled directly on the reference panel:
 * detached from all viewport edges, zero borders, pill tabs, search icon,
 * ">>" collapse button, and an inset rounded inner panel.
 */
export function RightSidebar({
  activeTab,
  isCollapsed,
  searchQuery,
  onTabChange,
  onToggleCollapse,
  onSearchQueryChange,
  children,
}: RightSidebarProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  if (isCollapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label="Expand sidebar"
        title="Expand sidebar (S)"
        className="fixed top-4 right-4 z-30 flex size-9 items-center justify-center rounded-xl bg-panel text-text-secondary transition-colors duration-150 hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none"
      >
        <ChevronsLeft className="size-4" aria-hidden="true" />
      </button>
    );
  }

  return (
    <aside
      aria-label="Inspection controls"
      className="fixed top-4 right-4 bottom-4 z-30 flex w-[376px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl bg-panel"
    >
      {/* Reference header bar */}
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5">
        <div role="tablist" aria-label="Inspector sections" className="flex items-center gap-0.5">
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
                  'whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none',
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

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label={isSearchOpen ? 'Close filter search' : 'Search inspector controls'}
            aria-pressed={isSearchOpen}
            onClick={() => {
              const next = !isSearchOpen;
              setIsSearchOpen(next);
              if (!next) onSearchQueryChange('');
            }}
            className={cn(
              'flex size-7 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none',
              isSearchOpen && 'bg-surface-active text-text-primary',
            )}
          >
            <Search className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Collapse right sidebar"
            title="Collapse sidebar (S)"
            onClick={onToggleCollapse}
            className="flex size-7 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none"
          >
            <ChevronsRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expandable quick filter bar */}
      {isSearchOpen && (
        <div className="px-3 pb-2">
          <div className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
            <Search className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Filter..."
              aria-label="Filter body parts or controls"
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => onSearchQueryChange('')}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Inset rounded dark panel matching reference */}
      <div className="seamly-scroll mx-2 mb-2 flex-1 overflow-y-auto rounded-xl bg-surface p-3">
        {children}
      </div>
    </aside>
  );
}
