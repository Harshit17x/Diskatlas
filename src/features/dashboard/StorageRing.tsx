import React, { useMemo } from 'react';
import * as d3 from 'd3';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { formatBytes } from '../../utils/formatters';

export interface RingSegment {
  id: string;
  label: string;
  bytes: number;
  color: string;
}

interface StorageRingProps {
  segments: RingSegment[];
  freeBytes: number;
  capacity: number;
  activeId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}

const SIZE = 280;
const OUTER = 128;
const INNER = 100;

/** Ring of everything on the drive. Hovering or focusing a part shows it in the middle. */
export const StorageRing: React.FC<StorageRingProps> = ({
  segments,
  freeBytes,
  capacity,
  activeId,
  onHover,
  onSelect,
}) => {
  const arcs = useMemo(() => {
    const pie = d3
      .pie<RingSegment>()
      .sort(null)
      .value((d) => d.bytes)
      .padAngle(0.012);
    const free: RingSegment = { id: 'free', label: 'Free', bytes: freeBytes, color: 'rgb(var(--elevated))' };
    return pie([...segments, free].filter((s) => s.bytes > 0));
  }, [segments, freeBytes]);

  const shape = (grow: number) =>
    d3
      .arc<d3.PieArcDatum<RingSegment>>()
      .innerRadius(INNER - grow / 2)
      .outerRadius(OUTER + grow)
      .cornerRadius(4);

  const active = arcs.find((a) => a.data.id === activeId)?.data;
  const used = segments.reduce((sum, s) => sum + s.bytes, 0);
  const center = active ?? { label: 'Used', bytes: used };
  const percent = capacity > 0 ? (center.bytes / capacity) * 100 : 0;

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[280px]">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full" role="group" aria-label="Storage by type">
        <defs>
          <mask id="ring-sweep">
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={(OUTER + INNER) / 2}
              fill="none"
              stroke="white"
              strokeWidth={OUTER - INNER + 26}
              pathLength={1}
              className="anim-sweep"
              transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            />
          </mask>
        </defs>
        <g mask="url(#ring-sweep)">
          <g transform={`translate(${SIZE / 2} ${SIZE / 2})`}>
            {arcs.map((arc) => {
              const { id, label, bytes, color } = arc.data;
              const isActive = id === activeId;
              const isFree = id === 'free';
              return (
                <path
                  key={id}
                  d={shape(isActive ? 6 : 0)(arc) ?? undefined}
                  role={isFree ? 'img' : 'button'}
                  tabIndex={isFree ? -1 : 0}
                  aria-label={`${label}, ${formatBytes(bytes)}`}
                  className={isFree ? 'outline-none' : 'cursor-pointer outline-none'}
                  style={{
                    fill: color,
                    opacity: activeId && !isActive ? 0.3 : 1,
                    transition: 'opacity 200ms ease, d 260ms var(--ease-out), fill 200ms ease',
                  }}
                  onMouseEnter={() => onHover(id)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => !isFree && onHover(id)}
                  onBlur={() => onHover(null)}
                  onClick={() => !isFree && onSelect(id)}
                  onKeyDown={(e) => {
                    if (!isFree && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onSelect(id);
                    }
                  }}
                />
              );
            })}
          </g>
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center xl:px-14">
        <span className="text-2xs leading-tight text-secondary">{center.label}</span>
        <span className="mt-1 whitespace-nowrap text-[22px] font-semibold xl:text-[28px] leading-none tracking-tight">
          <AnimatedNumber value={center.bytes} format={(v) => formatBytes(v, 1)} duration={active ? 260 : 800} />
        </span>
        <span className="mt-1.5 text-2xs tabular-nums text-muted">
          {percent > 0 && percent < 1 ? 'Under 1' : Math.round(percent)}% of {formatBytes(capacity, 0)}
        </span>
      </div>
    </div>
  );
};
