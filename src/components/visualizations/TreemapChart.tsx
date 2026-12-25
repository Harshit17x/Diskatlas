import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
// Adds .transition(); release builds drop it unless it is imported by name.
import 'd3-transition';
import { usePreviewStore } from '../../stores/previewStore';
import type { HierarchicalNode } from '../../types/bindings';
import { categoryColor } from '../../utils/categories';
import { formatBytes } from '../../utils/formatters';
import {
  CategoryLegend,
  CHART_HEIGHT,
  FolderToolbar,
  EmptyFolder,
  NodeTooltip,
  useChartWidth,
  type FolderChartProps,
  type HoveredNode,
} from './chartParts';

interface TreemapProps extends FolderChartProps {
  maxDepth: number;
  onSetMaxDepth: (depth: number) => void;
}

type Tile = d3.HierarchyRectangularNode<HierarchicalNode>;

/** Folders open in the map and files open their preview. Sums of small files do neither. */
const canOpen = (tile: Tile) => !tile.data.isSynthetic;

/** Every folder as a box sized by the space it uses. Opening one zooms into it. */
export const TreemapChart: React.FC<TreemapProps> = ({ data, maxDepth, onSetMaxDepth, ...nav }) => {
  const { onDrillDown } = nav;
  const { ref, width } = useChartWidth();
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomFrom = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [hovered, setHovered] = useState<HoveredNode | null>(null);

  useEffect(() => {
    if (!svgRef.current || width < 100) return;
    setHovered(null);

    const root = d3
      .hierarchy<HierarchicalNode>(data)
      .sum((d) => (d.children?.length ? 0 : d.value))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const layout = d3
      .treemap<HierarchicalNode>()
      .size([width, CHART_HEIGHT])
      .paddingOuter(4)
      .paddingTop((d) => (d.depth === 0 ? 4 : d.x1 - d.x0 > 44 && d.y1 - d.y0 > 40 ? 24 : 4))
      .paddingInner(3)
      .round(true)(root);
    const total = root.value || 1;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    const stage = svg.append('g');
    const from = zoomFrom.current;
    zoomFrom.current = null;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still) {
      // Open out of the folder that was clicked, or settle in from slightly closer.
      const start = from
        ? `translate(${from.x},${from.y}) scale(${from.w / width},${from.h / CHART_HEIGHT})`
        : `translate(${-width * 0.015},${-CHART_HEIGHT * 0.015}) scale(1.03)`;
      stage
        .attr('transform', start)
        .style('opacity', from ? 0.3 : 0)
        .transition()
        .duration(from ? 480 : 380)
        .ease(d3.easeCubicOut)
        .attr('transform', 'translate(0,0) scale(1)')
        .style('opacity', 1);
    }

    const open = (tile: Tile) => {
      if (!canOpen(tile)) return;
      if (!tile.data.isDirectory) return usePreviewStore.getState().open(tile.data.path);
      zoomFrom.current = { x: tile.x0, y: tile.y0, w: tile.x1 - tile.x0, h: tile.y1 - tile.y0 };
      onDrillDown(tile.data.path);
    };
    const show = (tile: Tile, x: number, y: number) =>
      setHovered({ node: tile.data, bytes: tile.value ?? 0, share: ((tile.value ?? 0) / total) * 100, x, y });

    const tiles = stage
      .selectAll<SVGGElement, Tile>('g')
      .data(layout.descendants().filter((d) => d.depth > 0 && d.x1 > d.x0 && d.y1 > d.y0))
      .join('g')
      .attr('transform', (d) => `translate(${d.x0},${d.y0})`)
      .attr('class', (d) => `treemap-tile outline-none ${canOpen(d) ? 'cursor-pointer' : ''}`)
      .attr('role', (d) => (canOpen(d) ? 'button' : 'img'))
      .attr('tabindex', (d) => (d.depth === 1 && canOpen(d) ? 0 : null))
      .attr('aria-label', (d) => `${d.data.name}, ${formatBytes(d.value ?? 0)}`)
      .on('click', (_event, d) => open(d))
      .on('keydown', (event: KeyboardEvent, d) => event.key === 'Enter' && open(d))
      .on('pointermove', (event, d) => {
        const [x, y] = d3.pointer(event, ref.current);
        show(d, x, y);
      })
      .on('focus', (_event, d) => show(d, d.x0, d.y0))
      .on('pointerleave blur', () => setHovered(null));

    tiles
      .append('rect')
      .attr('width', (d) => d.x1 - d.x0)
      .attr('height', (d) => d.y1 - d.y0)
      .attr('rx', (d) => Math.min(6, (d.x1 - d.x0) / 4, (d.y1 - d.y0) / 4))
      .attr('class', (d) => (d.children ? 'treemap-folder' : 'treemap-leaf'))
      .style('fill', (d) => (d.children ? null : categoryColor(d.data.category)));

    const label = (cls: string, y: number, minWidth: number, minHeight: number, text: (d: Tile) => string) =>
      tiles
        .filter((d) => d.x1 - d.x0 > minWidth && d.y1 - d.y0 > minHeight)
        .append('text')
        .attr('x', 8)
        .attr('y', y)
        .attr('class', cls)
        .text(text)
        .each(function (d) {
          const room = d.x1 - d.x0 - 14;
          let value = text(d);
          while (value.length > 2 && this.getComputedTextLength() > room) {
            value = value.slice(0, -1);
            this.textContent = `${value.trimEnd()}…`;
          }
        });
    label('fill-primary text-[12px] font-medium', 17, 44, 22, (d) => d.data.name);
    label('fill-secondary text-[11px] tabular-nums', 32, 56, 40, (d) => (d.children ? '' : formatBytes(d.value ?? 0, 1)));

    return () => {
      stage.interrupt();
    };
  }, [data, width, onDrillDown, ref]);

  return (
    <div className="space-y-4">
      <FolderToolbar {...nav}>
        <label className="flex items-center gap-2 text-2xs text-secondary">
          Levels
          <select
            value={maxDepth}
            onChange={(e) => onSetMaxDepth(Number(e.target.value))}
            className="h-8 rounded border border-border bg-panel px-2 text-2xs text-primary"
          >
            {[2, 3, 4].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </FolderToolbar>
      <div ref={ref} className="relative overflow-hidden rounded-xl border border-border bg-panel" style={{ height: CHART_HEIGHT }}>
        <svg ref={svgRef} width={width} height={CHART_HEIGHT} className="block" />
        <EmptyFolder data={data} />
        <NodeTooltip hovered={hovered} width={width} />
      </div>
      <CategoryLegend />
    </div>
  );
};
