import React from 'react';
import { SlidingPill } from './SlidingPill';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({ tabs, activeTab, onChange, className = '' }) => (
  <div
    role="tablist"
    className={`relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md bg-elevated p-1 ${className}`}
  >
    <SlidingPill activeKey={activeTab} className="rounded bg-panel shadow-card border border-border" />
    {tabs.map((tab) => {
      const isActive = tab.id === activeTab;
      return (
        <button
          key={tab.id}
          role="tab"
          aria-selected={isActive}
          data-active={isActive}
          onClick={() => onChange(tab.id)}
          className={`relative z-10 flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-2 md:py-1.5 text-2xs font-medium transition-colors ${
            isActive ? 'text-primary' : 'text-secondary hover:text-primary'
          }`}
        >
          {tab.label}
          {typeof tab.count === 'number' && (
            <span className="text-3xs tabular-nums text-muted">{tab.count}</span>
          )}
        </button>
      );
    })}
  </div>
);
