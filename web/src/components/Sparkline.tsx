interface SparklineProps {
  values: number[];
  max?: number;
  accent?: string;
}

export function Sparkline({ values, max = 100, accent = '#dc2626' }: SparklineProps) {
  if (values.length < 2) {
    return <div className="h-8 w-full rounded bg-zinc-900/50" />;
  }

  const width = 120;
  const height = 28;
  const safeMax = Math.max(max, ...values, 1);

  const points = values.map((val, idx) => {
    const x = (idx / (values.length - 1)) * width;
    const y = height - (Math.max(0, val) / safeMax) * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polyline = points.join(' ');
  const area = `0,${height} ${polyline} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-full overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points={area} fill={accent} fillOpacity="0.12" />
      <polyline
        points={polyline}
        fill="none"
        stroke={accent}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
