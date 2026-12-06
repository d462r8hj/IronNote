// Small dependency-free SVG charts.
interface Pt { x: number; y: number; label?: string }

export function LineChart({ points, height = 160, unit = '', color = 'var(--accent)', empty = 'No data yet' }: { points: Pt[]; height?: number; unit?: string; color?: string; empty?: string }) {
  if (points.length === 0) return <div className="chart-empty" style={{ height }}>{empty}</div>;
  const W = 600, H = height, pad = { l: 8, r: 46, t: 12, b: 22 };
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + 1;
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const span = y1 - y0; y0 -= span * 0.1; y1 += span * 0.1;
  const sx = (x: number) => pad.l + (x1 === x0 ? (W - pad.l - pad.r) / 2 : ((x - x0) / (x1 - x0)) * (W - pad.l - pad.r));
  const sy = (y: number) => pad.t + (1 - (y - y0) / (y1 - y0)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('');
  const fmt = (v: number) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + unit;
  const ticks = [y1, (y0 + y1) / 2, y0];
  const dfmt = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} className="grid" />
          <text x={W - pad.r + 6} y={sy(t) + 4} className="tick">{fmt(t)}</text>
        </g>
      ))}
      <path d={d} fill="none" stroke={color} strokeWidth={2.2} vectorEffect="non-scaling-stroke" />
      {points.map((p, i) => <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={3} fill={color}><title>{`${dfmt(p.x)}: ${fmt(p.y)}`}</title></circle>)}
      <text x={pad.l} y={H - 4} className="tick">{dfmt(x0)}</text>
      <text x={W - pad.r} y={H - 4} className="tick" textAnchor="end">{dfmt(x1)}</text>
    </svg>
  );
}

export function BarChart({ bars, goal, height = 150, color = 'var(--purple)' }: { bars: { label: string; value: number; soft?: boolean }[]; goal?: number; height?: number; color?: string }) {
  const W = 600, H = height, pad = { l: 6, r: 34, t: 10, b: 22 };
  const max = Math.max(goal || 0, ...bars.map((b) => b.value), 1);
  const bw = (W - pad.l - pad.r) / bars.length;
  const sy = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }}>
      <line x1={pad.l} x2={W - pad.r} y1={sy(0)} y2={sy(0)} className="grid" />
      <text x={W - pad.r + 6} y={sy(max) + 8} className="tick">{Math.round(max)}</text>
      <text x={W - pad.r + 6} y={sy(0)} className="tick">0</text>
      {goal ? (<g><line x1={pad.l} x2={W - pad.r} y1={sy(goal)} y2={sy(goal)} className="goal" /><text x={W - pad.r + 6} y={sy(goal) + 4} className="tick goal-t">{goal}</text></g>) : null}
      {bars.map((b, i) => (
        <g key={i}>
          <rect x={pad.l + i * bw + bw * 0.22} width={bw * 0.56} y={sy(b.value)} height={Math.max(0, sy(0) - sy(b.value))} rx={4} fill={color} opacity={b.soft ? 0.45 : 1}><title>{`${b.label}: ${b.value}`}</title></rect>
          <text x={pad.l + i * bw + bw / 2} y={H - 5} className="tick" textAnchor="middle">{b.label}</text>
        </g>
      ))}
    </svg>
  );
}
