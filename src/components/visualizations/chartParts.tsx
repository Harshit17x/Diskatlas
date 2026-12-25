import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronRight, RotateCcw } from 'lucide-react';
import type { HierarchicalNode } from '../../types/bindings';
import { CATEGORY_GROUPS, categoryColor, categoryLabel } from '../../utils/categories';
import { formatBytes } from '../../utils/formatters';
import { Button } from '../common/Button';
import { PathActions } from '../common/PathActions';

export interface FolderChartProps {
  data: HierarchicalNode;
  onDrillDown: (path: string) => void;
  onNavigateUp: () => void;
  onReset: () => void;
  breadcrumbs: string[];
}

export const CHART_HEIGHT = 520;

export function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(([entry]) => {
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(Math.floor(entry.contentRect.width)), 80);
    });
    observer.observe(ref.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  return { ref, width };
}

/** Folder path that can be clicked at any level, plus Up and Reset. */
export const FolderToolbar: React.FC<Omit<FolderChartProps, 'data'> & { children?: React.ReactNode }> = ({
  breadcrumbs,
  onDrillDown,
  onNavigateUp,
  onReset,
  children,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <nav aria-label="Folder" className="flex min-w-0 flex-1 basis-full items-center gap-0.5 overflow-x-auto text-xs md:basis-0">
      {breadcrumbs.map((crumb, i) => {
        const isLast = i === breadcrumbs.length - 1;
        const isPhoneStorage = crumb === '/storage/emulated/0';
        const label = isPhoneStorage ? 'Internal storage' : crumb.split(/[/\\]/).filter(Boolean).pop() || 'All files';
        return (
          <React.Fragment key={crumb}>
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-muted" />}
            <button
              ref={isLast ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'end' }) : undefined}
              onClick={() => (i === 0 ? onReset() : onDrillDown(crumb))}
              disabled={isLast}
              title={crumb}
              className={`max-w-[160px] flex-shrink-0 truncate rounded px-2 py-1 transition-colors ${
                isLast ? 'font-medium text-primary' : 'text-secondary hover:bg-elevated hover:text-primary'
              }`}
            >
              {label}
            </button>
          </React.Fragment>
        );
      })}
    </nav>
    <div className="flex items-center gap-2">
      {children}
      <PathActions path={breadcrumbs[breadcrumbs.length - 1] ?? '/'} />
      <Button size="sm" variant="outline" icon={<ArrowUp className="h-3.5 w-3.5" />} onClick={onNavigateUp} disabled={breadcrumbs.length <= 1}>
        Up
      </Button>
      <Button
        size="sm"
        variant="ghost"
        icon={<RotateCcw className="h-3.5 w-3.5" />}
        onClick={onReset}
        disabled={breadcrumbs.length <= 1}
        title="Back to the whole scan"
        aria-label="Back to the whole scan"
      />
    </div>
  </div>
);

export interface HoveredNode {
  node: HierarchicalNode;
  bytes: number;
  share: number;
  x: number;
  y: number;
}

export const NodeTooltip: React.FC<{ hovered: HoveredNode | null; width: number }> = ({ hovered, width }) => {
  if (!hovered) return null;
  const { node, bytes, share, x, y } = hovered;
  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-20 w-60 rounded-md border border-border bg-panel px-3 py-2.5 shadow-float"
      style={{
        transform: `translate(${Math.max(0, x + 256 > width ? x - 252 : x + 14)}px, ${Math.min(y + 14, CHART_HEIGHT - 104)}px)`,
      }}
    >
      <div className="text-sm font-semibold tabular-nums tracking-tight">{formatBytes(bytes)}</div>
      <div className="truncate text-xs">{node.name}</div>
      <div className="mt-1.5 flex items-center gap-2 text-3xs text-secondary">
        <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: categoryColor(node.category) }} />
        <span>{categoryLabel(node.category)}</span>
        <span className="ml-auto tabular-nums">{share < 0.1 ? '<0.1' : share.toFixed(1)}%</span>
      </div>
    </div>
  );
};

/** Shown in place of a chart when the scan listed nothing inside a folder. */
export const EmptyFolder: React.FC<{ data: HierarchicalNode }> = ({ data }) =>
  data.children?.length ? null : (
    <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
      <h3 className="text-sm font-semibold">{formatBytes(data.value)}</h3>
      <p className="mt-1 text-xs text-secondary">Nothing inside {data.name} is listed on its own.</p>
    </div>
  );

export const CategoryLegend: React.FC = () => (
  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-2xs text-secondary">
    {CATEGORY_GROUPS.map((group) => (
      <span key={group.id} className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: group.color }} />
        {group.id === 'other' ? 'Mixed or unclassified' : group.label}
      </span>
    ))}
  </div>
);
