import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatRate, formatTime } from '../lib/format';
import type { MetricHistoryPoint } from '../lib/metricHistory';

type ChartKind = 'cpu' | 'memory' | 'network';

interface MetricHistoryChartProps {
  title: string;
  kind: ChartKind;
  points: MetricHistoryPoint[];
  accent: string;
}

interface Coordinate {
  x: number;
  y: number;
}

const WIDTH = 360;
const HEIGHT = 100;
const PADDING = 8;

function smoothPath(points: Coordinate[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const distance = (end.x - start.x) / 3;
    path += ` C ${start.x + distance} ${start.y}, ${end.x - distance} ${end.y}, ${end.x} ${end.y}`;
  }
  return path;
}

function valuesFor(point: MetricHistoryPoint, kind: ChartKind): number[] {
  if (kind === 'cpu') return [point.cpuPercent];
  if (kind === 'memory') return [point.memoryUsedPercent];
  return [point.networkRxBytesPerSec, point.networkTxBytesPerSec];
}

function formatValue(value: number, kind: ChartKind): string {
  return kind === 'cpu' || kind === 'memory'
    ? `${value.toFixed(1).replace('.', ',')}%`
    : formatRate(value);
}

function sampleLabel(point: MetricHistoryPoint, kind: ChartKind): string {
  const time = formatTime(point.timestampUtc);
  if (kind === 'network') {
    return `${time} · ↓ ${formatValue(point.networkRxBytesPerSec, kind)} · ↑ ${formatValue(point.networkTxBytesPerSec, kind)}`;
  }
  const value = kind === 'cpu' ? point.cpuPercent : point.memoryUsedPercent;
  return `${time} · ${formatValue(value, kind)}`;
}

export function MetricHistoryChart({ title, kind, points, accent }: MetricHistoryChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pointerActive = useRef(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selected = selectedIndex == null ? null : points[selectedIndex] ?? null;

  const seriesCount = kind === 'network' ? 2 : 1;
  const sharedNetworkMax =
    kind === 'network'
      ? Math.max(
          1,
          ...points.flatMap((point) => [point.networkRxBytesPerSec, point.networkTxBytesPerSec]),
        )
      : 100;
  const series = Array.from({ length: seriesCount }, (_, seriesIndex) => {
    const values = points.map((point) => valuesFor(point, kind)[seriesIndex] ?? 0);
    const max = kind === 'network' ? sharedNetworkMax : 100;
    const coordinates = values.map((value, index) => ({
      x: PADDING + (index / Math.max(1, values.length - 1)) * (WIDTH - PADDING * 2),
      y: HEIGHT - PADDING - (Math.max(0, value) / max) * (HEIGHT - PADDING * 2),
    }));
    return {
      color: seriesIndex === 0 ? accent : '#71717a',
      coordinates,
      path: smoothPath(coordinates),
    };
  });

  const selectAtPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    setSelectedIndex(Math.round(ratio * (points.length - 1)));
  };

  const handleKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (!points.length) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    setSelectedIndex((current) => {
      if (event.key === 'Home') return 0;
      if (event.key === 'End') return points.length - 1;
      const currentIndex = current ?? points.length - 1;
      return Math.min(points.length - 1, Math.max(0, currentIndex + (event.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  const cursorX =
    selectedIndex == null || points.length < 2
      ? null
      : PADDING + (selectedIndex / (points.length - 1)) * (WIDTH - PADDING * 2);

  return (
    <figure className="min-w-0 rounded-2xl border border-white/[0.06] bg-black/20 p-4">
      <figcaption className="mb-3 flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-zinc-200">{title}</span>
        <span className="text-xs tabular-nums text-zinc-500">{points.length} pontos</span>
      </figcaption>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-28 w-full touch-pan-y overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${title}, histórico dos últimos ${points.length} eventos. Use as setas para inspecionar.`}
        tabIndex={0}
        onPointerMove={selectAtPointer}
        onPointerDown={(event) => {
          pointerActive.current = true;
          selectAtPointer(event);
        }}
        onPointerUp={() => {
          pointerActive.current = false;
        }}
        onPointerCancel={() => {
          pointerActive.current = false;
          setSelectedIndex(null);
        }}
        onPointerLeave={() => {
          if (!pointerActive.current) setSelectedIndex(null);
        }}
        onKeyDown={handleKeyDown}
      >
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line
            key={fraction}
            x1={PADDING}
            x2={WIDTH - PADDING}
            y1={HEIGHT * fraction}
            y2={HEIGHT * fraction}
            stroke="#27272a"
            strokeWidth="1"
          />
        ))}
        {series.map((item, index) => {
          const areaPath =
            item.coordinates.length > 1
              ? `${item.path} L ${WIDTH - PADDING} ${HEIGHT - PADDING} L ${PADDING} ${HEIGHT - PADDING} Z`
              : '';
          return (
            <g key={index}>
              {areaPath && <path d={areaPath} fill={item.color} fillOpacity={index === 0 ? 0.1 : 0.04} />}
              <path
                d={item.path}
                fill="none"
                stroke={item.color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              {selectedIndex != null && item.coordinates[selectedIndex] && (
                <circle
                  cx={item.coordinates[selectedIndex].x}
                  cy={item.coordinates[selectedIndex].y}
                  r="3.5"
                  fill={item.color}
                  stroke="#0a0a0b"
                  strokeWidth="2"
                />
              )}
            </g>
          );
        })}
        {cursorX != null && (
          <line
            x1={cursorX}
            x2={cursorX}
            y1={PADDING}
            y2={HEIGHT - PADDING}
            stroke="#a1a1aa"
            strokeOpacity="0.5"
            strokeDasharray="3 4"
          />
        )}
      </svg>
      <p className="mt-2 min-h-5 text-xs tabular-nums text-zinc-400" role="status">
        {selected
          ? sampleLabel(selected, kind)
          : points.length === 0
            ? 'Aguardando eventos SSE…'
            : 'Toque, arraste ou use as setas para inspecionar'}
      </p>
      {kind === 'network' && (
        <div className="mt-2 flex gap-4 text-[10px] text-zinc-500" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-3 rounded-full bg-zinc-400" />
            Download
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-3 rounded-full bg-zinc-500" />
            Upload
          </span>
        </div>
      )}
    </figure>
  );
}
