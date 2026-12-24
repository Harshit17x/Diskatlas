import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { StorageSnapshotRecord } from '../../types/bindings';
import { formatBytes, formatTimestamp, parseTimestamp } from '../../utils/formatters';

const HEIGHT = 176;
const MARGIN = { top: 14, right: 14, bottom: 24, left: 54 };

/** Total scanned size over time, with a crosshair that snaps to the nearest scan. */
export const TrendChart: React.FC<{ snapshots: StorageSnapshotRecord[] }> = ({ snapshots }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    if (!wrapRef.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, []);

  const chart = useMemo(() => {
    const points = snapshots
      .map((s) => ({ date: parseTimestamp(s.createdAt), bytes: s.totalBytes, raw: s.createdAt }))
      .filter((p): p is { date: Date; bytes: number; raw: string } => p.date !== null)
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    if (points.length < 2 || width < 120) return null;

    const x = d3
      .scaleTime()
      .domain([points[0].date, points[points.length - 1].date])
      .range([MARGIN.left, width - MARGIN.right]);
    const [low, high] = d3.extent(points, (p) => p.bytes) as [number, number];
    const room = Math.max((high - low) * 0.25, high * 0.02);
    const y = d3
      .scaleLinear()
      .domain([Math.max(0, low - room), high + room])
      .nice(3)
      .range([HEIGHT - MARGIN.bottom, MARGIN.top]);
    const line = d3
      .line<(typeof points)[number]>()
      .x((p) => x(p.date))
      .y((p) => y(p.bytes))
      .curve(d3.curveMonotoneX);
    return { points, x, y, path: line(points) ?? '', yTicks: y.ticks(3), xTicks: x.ticks(Math.max(2, Math.floor(width / 130))), xFormat: x.tickFormat() };
  }, [snapshots, width]);

  if (snapshots.length < 2) {
    return (
      <div ref={wrapRef} className="flex h-[176px] items-center justify-center text-center text-2xs text-muted">
        Your second scan starts the history here.
      </div>
    );
  }

  const point = chart && hovered !== null ? chart.points[hovered] : null;
  const previous = chart && hovered ? chart.points[hovered - 1] : null;
  const nearest = (clientX: number, box: DOMRect) => {
    if (!chart) return;
    const px = clientX - box.left;
    setHovered(d3.leastIndex(chart.points, (p) => Math.abs(chart.x(p.date) - px)) ?? null);
  };

  return (
    <div ref={wrapRef} className="relative h-[176px]">
      {chart && (
        <svg
          width={width}
          height={HEIGHT}
          tabIndex={0}
          role="img"
          aria-label={`Storage over ${chart.points.length} scans, now ${formatBytes(chart.points[chart.points.length - 1].bytes)}. Use the arrow keys to read each scan.`}
          className="block rounded"
          onPointerMove={(e) => nearest(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHovered(null)}
          onBlur={() => setHovered(null)}
          onKeyDown={(e) => {
            const last = chart.points.length - 1;
            if (e.key === 'ArrowLeft') setHovered((h) => Math.max(0, (h ?? last + 1) - 1));
            if (e.key === 'ArrowRight') setHovered((h) => Math.min(last, (h ?? -1) + 1));
          }}
        >
          {chart.yTicks.map((tick) => (
            <g key={tick} transform={`translate(0 ${chart.y(tick)})`}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} className="stroke-border" />
              <text x={MARGIN.left - 10} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                {formatBytes(tick, 1)}
              </text>
            </g>
          ))}
          {chart.xTicks.map((tick) => (
            <text key={+tick} x={chart.x(tick)} y={HEIGHT - 6} textAnchor="middle" className="fill-muted text-[11px]">
              {chart.xFormat(tick)}
            </text>
          ))}
          <path
            d={chart.path}
            pathLength={1}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            className="anim-sweep stroke-primary"
          />
          {point && (
            <line x1={chart.x(point.date)} x2={chart.x(point.date)} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} className="stroke-border-light" />
          )}
          {chart.points.map((p, i) => (
            <circle
              key={p.raw}
              cx={chart.x(p.date)}
              cy={chart.y(p.bytes)}
              r={hovered === i ? 5 : 4}
              strokeWidth={2}
              className="fill-primary stroke-panel transition-[r] duration-150"
            />
          ))}
        </svg>
      )}
      {chart && point && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-44 rounded border border-border bg-panel px-3 py-2 shadow-float transition-[left] duration-150 ease-out"
          style={{ left: Math.min(Math.max(chart.x(point.date) + 12, 0), width - 180) }}
        >
          <div className="text-xs font-semibold tabular-nums">{formatBytes(point.bytes)}</div>
          <div className="text-3xs text-secondary">{formatTimestamp(point.raw)}</div>
          {previous && (
            <div className="mt-1 text-3xs tabular-nums text-muted">
              {point.bytes >= previous.bytes ? '+' : '−'}
              {formatBytes(Math.abs(point.bytes - previous.bytes))} since the scan before
            </div>
          )}
        </div>
      )}
    </div>
  );
};
