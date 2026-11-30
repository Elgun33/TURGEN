import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, ComposedChart } from 'recharts';
import { evalMf, FuzzyVar, linspace } from '../../engine/fuzzy';
import { fmtNum } from '../format';

export const SERIES = ['var(--accent)', 'var(--accent-2)', '#7a5af5', 'var(--good)', 'var(--bad)', '#0e9aa7', '#b5651d', '#8a8f98', '#d63384'];
const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

/** Bir dilsel değişkenin tüm terimlerinin üyelik fonksiyonları; isteğe bağlı giriş çizgisi */
export function VarPlot({ v, value, height = 220, highlight }: { v: FuzzyVar; value?: number; height?: number; highlight?: string | null }) {
  const data = useMemo(() => {
    const xs = linspace(v.range[0], v.range[1], 201);
    return xs.map((x) => {
      const row: Record<string, number> = { x };
      v.terms.forEach((t, k) => (row['t' + k] = t.mf.type === 'sabit' || t.mf.type === 'dogrusal' ? NaN : evalMf(t.mf, x)));
      return row;
    });
  }, [v]);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid)" />
        <XAxis dataKey="x" type="number" domain={v.range} tickFormatter={(x) => fmtNum(x, Math.abs(v.range[1] - v.range[0]) < 5 ? 1 : 0)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={34} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(x) => `${v.name} = ${fmtNum(Number(x), 3)}`} formatter={(y: number, n: string) => [fmtNum(y, 3), n]} />
        <Legend />
        {v.terms.map((t, k) => (
          <Line key={t.id} isAnimationActive={false} dataKey={'t' + k} name={t.name} dot={false} type="linear"
            stroke={SERIES[k % SERIES.length]} strokeWidth={highlight === t.id ? 3.5 : 2} strokeOpacity={highlight && highlight !== t.id ? 0.35 : 1} />
        ))}
        {value !== undefined && <ReferenceLine x={value} stroke="var(--text)" strokeDasharray="4 3" label={{ value: fmtNum(value, 2), position: 'top', fill: 'var(--text)', fontSize: 11 }} />}
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Mamdani birleştirilmiş çıkış kümesi ve durulaştırılmış değer */
export function AggregatePlot({ xs, mu, crisp, name, height = 220 }: { xs: number[]; mu: number[]; crisp: number; name: string; height?: number }) {
  const data = xs.map((x, k) => ({ x, mu: mu[k] }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 14, right: 14, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid)" />
        <XAxis dataKey="x" type="number" domain={[xs[0], xs[xs.length - 1]]} tickFormatter={(x) => fmtNum(x, 1)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis domain={[0, 1]} ticks={[0, 0.5, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={34} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(x) => `${name} = ${fmtNum(Number(x), 3)}`} formatter={(y: number) => [fmtNum(y, 3), 'μ']} />
        <Area isAnimationActive={false} dataKey="mu" type="linear" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.25} />
        <ReferenceLine x={crisp} stroke="var(--bad)" strokeWidth={2} label={{ value: fmtNum(crisp, 3), position: 'top', fill: 'var(--bad)', fontSize: 12, fontWeight: 700 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Küçük satır içi küme grafiği (kural görüntüleyici için) */
export function MiniSet({ xs, mu, full, marker, width = 120, height = 36 }: { xs: number[]; mu: number[]; full?: number[]; marker?: number; width?: number; height?: number }) {
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const px = (x: number) => ((x - x0) / (x1 - x0 || 1)) * width;
  const py = (m: number) => height - 2 - m * (height - 4);
  const path = (arr: number[]) => arr.map((m, k) => `${k ? 'L' : 'M'}${px(xs[k]).toFixed(1)},${py(m).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} className="mini-set">
      <rect x={0} y={0} width={width} height={height} className="mini-bg" />
      {full && <path d={path(full)} className="mini-full" />}
      <path d={`${path(mu)} L${width},${height - 2} L0,${height - 2} Z`} className="mini-fill" />
      {marker !== undefined && <line x1={px(marker)} x2={px(marker)} y1={0} y2={height} className="mini-marker" />}
    </svg>
  );
}

/** Kontrol yüzeyi ısı haritası */
export function Heatmap({ xs, ys, z, xName, yName, zName, range }: {
  xs: number[]; ys: number[]; z: number[][]; xName: string; yName: string; zName: string; range: [number, number];
}) {
  const W = 520;
  const H = 360;
  const L = 56;
  const B = 40;
  const cw = (W - L - 70) / xs.length;
  const ch = (H - B - 10) / ys.length;
  const color = (v: number) => {
    const t = Math.min(1, Math.max(0, (v - range[0]) / (range[1] - range[0] || 1)));
    // Mavi (düşük) → sarı → turuncu-kırmızı (yüksek)
    const hue = 230 - t * 220;
    return `hsl(${hue}, 75%, ${45 + 10 * Math.sin(t * Math.PI)}%)`;
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="heatmap" role="img" aria-label="Kontrol yüzeyi">
      {ys.map((y, j) => xs.map((x, i) => (
        <rect key={`${i}-${j}`} x={L + i * cw} y={10 + (ys.length - 1 - j) * ch} width={cw + 0.5} height={ch + 0.5} fill={color(z[j][i])}>
          <title>{`${xName} = ${fmtNum(x, 2)}, ${yName} = ${fmtNum(y, 2)} → ${zName} = ${fmtNum(z[j][i], 3)}`}</title>
        </rect>
      )))}
      <text x={L + (W - L - 70) / 2} y={H - 6} textAnchor="middle" className="hm-axis">{xName}</text>
      <text x={14} y={10 + (H - B - 10) / 2} textAnchor="middle" className="hm-axis" transform={`rotate(-90 14 ${10 + (H - B - 10) / 2})`}>{yName}</text>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <text x={L + f * (W - L - 70)} y={H - B + 14} textAnchor="middle" className="hm-tick">{fmtNum(xs[0] + f * (xs[xs.length - 1] - xs[0]), 1)}</text>
          <text x={L - 6} y={10 + (1 - f) * (H - B - 10) + 4} textAnchor="end" className="hm-tick">{fmtNum(ys[0] + f * (ys[ys.length - 1] - ys[0]), 1)}</text>
        </g>
      ))}
      {Array.from({ length: 20 }, (_, k) => (
        <rect key={k} x={W - 50} y={10 + ((19 - k) * (H - B - 10)) / 20} width={14} height={(H - B - 10) / 20 + 0.5} fill={color(range[0] + ((k + 0.5) / 20) * (range[1] - range[0]))} />
      ))}
      <text x={W - 30} y={16} className="hm-tick">{fmtNum(range[1], 1)}</text>
      <text x={W - 30} y={H - B} className="hm-tick">{fmtNum(range[0], 1)}</text>
      <text x={W - 43} y={H - 6} textAnchor="middle" className="hm-axis">{zName}</text>
    </svg>
  );
}
