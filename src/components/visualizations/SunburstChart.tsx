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

type Slice = d3.HierarchyRectangularNode<HierarchicalNode>;

/** A folder takes a type's colour only when most of its contents are that type. */
function sliceColor(slice: Slice): string {
  if (!slice.children) return categoryColor(slice.data.category);
  const totals = d3.rollup(
    slice.leaves(),
    (leaves) => d3.sum(leaves, (leaf) => leaf.value ?? 0),
    (leaf) => categoryColor(leaf.data.category)
  );
  const [color, bytes] = d3.greatest(totals, ([, sum]) => sum) ?? ['', 0];
  return bytes > (slice.value ?? 0) * 0.6 ? color : 'var(--cat-unscanned)';
}

/** Folders as rings: the inner ring is this folder's contents, each ring outward is one level deeper. */
export const SunburstChart: React.FC<FolderChartProps> = ({ data, ...nav }) => {
  const { onDrillDown, onNavigateUp, breadcrumbs } = nav;
  const { ref, width } = useChartWidth();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hovered, setHovered] = useState<HoveredNode | null>(null);
  const canGoUp = breadcrumbs.length > 1;

  useEffect(() => {
    if (!svgRef.current || width < 100) return;
    setHovered(null);
    const radius = Math.min(width, CHART_HEIGHT) / 2 - 16;

    const hierarchy = d3
      .hierarchy<HierarchicalNode>(data)
      .sum((d) => (d.children?.length ? 0 : d.value))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const root = d3.partition<HierarchicalNode>().size([2 * Math.PI, radius])(hierarchy);
    const total = root.value || 1;

    const arc = d3
      .arc<Slice>()
      .startAngle((d) => d.x0)
      .endAngle((d) => d.x1)
      .padAngle((d) => Math.min((d.x1 - d.x0) / 2, 0.006))
      .padRadius(radius / 2)
      .innerRadius((d) => d.y0)
      .outerRadius((d) => Math.max(d.y0, d.y1 - 2))
      .cornerRadius(3);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    const stage = svg.append('g').attr('transform', `translate(${width / 2},${CHART_HEIGHT / 2})`);

    const show = (d: Slice, x: number, y: number) =>
      setHovered({ node: d.data, bytes: d.value ?? 0, share: ((d.value ?? 0) / total) * 100, x, y });

    const slices = stage
      .selectAll<SVGPathElement, Slice>('path')
      .data(root.descendants().filter((d) => d.depth > 0 && d.depth <= 4 && d.x1 - d.x0 > 0.002))
      .join('path')
      .style('fill', sliceColor)
      .style('--slice-opacity', (d) => 1 - (d.depth - 1) * 0.2)
      .attr('class', (d) => `sunburst-slice outline-none ${d.data.isSynthetic ? '' : 'cursor-pointer'}`)
      .attr('aria-label', (d) => `${d.data.name}, ${formatBytes(d.value ?? 0)}`)
      .on('click', (_event, d) => {
        if (d.data.isSynthetic) return;
        if (d.data.isDirectory) onDrillDown(d.data.path);
        else usePreviewStore.getState().open(d.data.path);
      })
      .on('pointermove', (event, d) => {
        const [x, y] = d3.pointer(event, ref.current);
        show(d, x, y);
      })
      .on('pointerleave', () => setHovered(null));

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
      slices.attr('d', arc);
    } else {
      // Slices open clockwise from the top.
      slices
        .transition()
        .duration(620)
        .ease(d3.easeCubicOut)
        .attrTween('d', (d) => {
          const at = d3.interpolateNumber(0, 1);
          return (t) => arc({ ...d, x0: d.x0 * at(t), x1: d.x1 * at(t) } as Slice) ?? '';
        });
    }

    const hole = root.y1 - 2;
    const center = stage
      .append('g')
      .attr('class', canGoUp ? 'cursor-pointer' : '')
      .on('click', () => canGoUp && onNavigateUp());
    center.append('circle').attr('r', hole).attr('class', 'fill-panel');
    const name = data.name.length > 16 ? `${data.name.slice(0, 15)}…` : data.name;
    center.append('text').attr('text-anchor', 'middle').attr('dy', '-0.5em').attr('class', 'fill-secondary text-[12px]').text(name);
    center
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.9em')
      .attr('class', 'fill-primary text-[18px] font-semibold tabular-nums')
      .text(formatBytes(root.value ?? 0, 1));
    if (canGoUp) {
      center.append('text').attr('text-anchor', 'middle').attr('dy', '2.9em').attr('class', 'fill-muted text-[11px]').text('Go up');
    }

    return () => {
      slices.interrupt();
    };
  }, [data, width, canGoUp, onDrillDown, onNavigateUp, ref]);

  return (
    <div className="space-y-4">
      <FolderToolbar {...nav} />
      <div ref={ref} className="relative overflow-hidden rounded-xl border border-border bg-panel" style={{ height: CHART_HEIGHT }}>
        <svg ref={svgRef} width={width} height={CHART_HEIGHT} className={data.children?.length ? 'block' : 'hidden'} role="img" aria-label={`Contents of ${data.name}`} />
        <EmptyFolder data={data} />
        <NodeTooltip hovered={hovered} width={width} />
      </div>
      <CategoryLegend />
    </div>
  );
};
