import { useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  defaultVars, Distribution, EvalTarget, isRelative, ItemCategory, McResult, McVar, monteCarlo, Project, quickEvaluate,
  runScenarios, Scenario, sensitivity, UncertainVar,
} from '../engine';
import type { SaveFn } from './archive';
import { Callout, Field, NumInput, PageHead, PctInput, Select, Tile } from './components';
import { fmtNum, fmtPct, fmtTL, uid } from './format';
import { exportTablesExcel, XL } from './report';

export type SimPage = 'duyarlilik' | 'senaryo' | 'montecarlo';

const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));
const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const SERIES = ['var(--accent)', 'var(--accent-2)', '#7a5af5', 'var(--good)', 'var(--bad)', '#0e9aa7', '#b5651d', '#888'];

/* ───────── Ortak: proje seçimi ───────── */

function ProjectPicker(props: {
  projects: Project[];
  project: Project | null;
  onPick: (p: Project) => void;
  target: EvalTarget;
  onTarget: (t: EvalTarget) => void;
  fromArchive: boolean;
}) {
  const { project } = props;
  const base = useMemo(() => (project ? quickEvaluate(project, props.target) : null), [project, props.target]);
  return (
    <section className="panel">
      <div className="grid">
        <Field label="Analiz edilecek proje" help={props.fromArchive ? 'Arşivden açıldı: projenin kayıt anındaki hali kullanılıyor.' : 'Mühendislik Ekonomisi modülündeki çalışma projeleri.'}>
          <Select
            value={project?.id ?? ''}
            onChange={(id) => {
              const p = props.projects.find((x) => x.id === id);
              if (p) props.onPick(p);
            }}
            options={[
              ...(project && !props.projects.some((x) => x.id === project.id) ? [{ value: project.id, label: `${project.name} (arşiv)` }] : []),
              ...(project ? [] : [{ value: '', label: '— proje seçin —' }]),
              ...props.projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </Field>
        {project?.financing.enabled && (
          <Field label="Değerlendirme bakışı">
            <Select value={props.target} onChange={props.onTarget}
              options={[{ value: 'proje', label: 'Proje bakışı' }, { value: 'ozkaynak', label: 'Özkaynak (kredili)' }]} />
          </Field>
        )}
        {base && (
          <Field label="Baz NPV">
            <div className={'big-num ' + (base.npv >= 0 ? 'good' : 'bad')}>{fmtTL(base.npv)}</div>
          </Field>
        )}
      </div>
      {project && (
        <p className="muted small">
          {project.life} yıl · MARR {fmtPct(project.economy.marr)} ({project.economy.marrBasis}) · {project.tax?.enabled ? 'vergi sonrası' : 'vergi öncesi'}
        </p>
      )}
    </section>
  );
}

function deltaText(v: UncertainVar, d: number) {
  const sign = d >= 0 ? '+' : '−';
  return isRelative(v) ? `${sign}${fmtPct(Math.abs(d), 0)}` : `${sign}${fmtNum(Math.abs(d) * 100, 1)} puan`;
}

function breakEvenText(p: Project, v: UncertainVar, d: number | null) {
  if (d === null) return 'Aralıkta yok';
  switch (v.kind) {
    case 'kalem': {
      const it = p.items.find((x) => x.id === v.itemId);
      return `${fmtTL((it?.amount ?? 0) * (1 + d))} (${deltaText(v, d)})`;
    }
    case 'marr':
      return `MARR ${fmtPct(p.economy.marr + d)}`;
    case 'enflasyon':
      return `Her yıl ${deltaText(v, d)}`;
    case 'kredi-faizi':
      return `Faiz ${fmtPct(p.financing.loan.rate * (1 + d))} (${deltaText(v, d)})`;
    default:
      return deltaText(v, d);
  }
}

/* ───────── Duyarlılık ───────── */

export interface SensState { project: Project | null; target: EvalTarget; relRange: number; ppRange: number }

export function SensitivityPage(props: { projects: Project[]; initial?: SensState; onSave: SaveFn }) {
  const [st, setSt] = useState<SensState>(() => props.initial ?? { project: props.projects[0] ?? null, target: 'proje', relRange: 0.2, ppRange: 0.05 });
  const p = st.project;
  const res = useMemo(() => (p ? sensitivity(p, defaultVars(p), st.relRange, st.ppRange, st.target) : null), [p, st.relRange, st.ppRange, st.target]);
  const tornado = res?.rows.map((r) => ({ name: r.v.label, dusuk: r.npvLow - res.baseNpv, yuksek: r.npvHigh - res.baseNpv, r }));
  const relRows = res?.rows.filter((r) => isRelative(r.v)).slice(0, 6) ?? [];

  return (
    <div className="page">
      <PageHead
        title="Duyarlılık analizi"
        sub="Her değişken tek tek değiştirildiğinde NPV ne kadar etkilenir? En kritik varsayımları ve başabaş değerlerini bulun."
        actions={res && p && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel(`${p.name} - duyarlılık.xlsx`, [{
              name: 'Duyarlılık',
              columns: ['Değişken', 'Düşük değişim', 'Yüksek değişim', 'NPV (düşük)', 'NPV (yüksek)', 'Etki aralığı', 'Başabaş'],
              rows: res.rows.map((r) => [r.v.label, deltaText(r.v, r.lowDelta), deltaText(r.v, r.highDelta), r.npvLow, r.npvHigh, r.swing, breakEvenText(p, r.v, r.breakEvenDelta)]),
              formats: [undefined, undefined, undefined, XL.TL, XL.TL, XL.TL],
            }])}>Excel</button>
            <button className="btn" onClick={() => props.onSave('duyarlilik', `Duyarlılık · ${p.name}`,
              `En kritik: ${res.rows[0]?.v.label ?? '—'}`, st)}>Arşive kaydet</button>
          </>
        )}
      />
      <ProjectPicker projects={props.projects} project={p} onPick={(x) => setSt({ ...st, project: x })}
        target={st.target} onTarget={(t) => setSt({ ...st, target: t })} fromArchive={!!props.initial} />
      {!p && <Callout tone="warn">Önce Mühendislik Ekonomisi modülünde bir proje oluşturun.</Callout>}

      {res && p && (
        <>
          <div className="row gap wrap panel-gap">
            <Field label="Tutarlar ve faiz için ± aralık"><PctInput value={st.relRange} onChange={(v) => setSt({ ...st, relRange: Math.abs(v) })} width={140} /></Field>
            <Field label="Enflasyon ve MARR için ± puan"><PctInput value={st.ppRange} onChange={(v) => setSt({ ...st, ppRange: Math.abs(v) })} width={140} /></Field>
          </div>

          <h2>Tornado grafiği</h2>
          <p className="muted small">Çubuklar, değişkenin düşük ve yüksek değerinde NPV'nin baz değere ({fmtTL(res.baseNpv)}) göre değişimini gösterir. En üstteki en kritik varsayımdır.</p>
          <div className="chart">
            <ResponsiveContainer width="100%" height={Math.max(220, tornado!.length * 38 + 60)}>
              <BarChart data={tornado} layout="vertical" margin={{ top: 10, right: 24, left: 8, bottom: 0 }} barGap={-22} barSize={22}>
                <CartesianGrid stroke="var(--grid)" horizontal={false} />
                <XAxis type="number" tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={170} tick={{ fill: 'var(--text)', fontSize: 12.5 }} />
                <Tooltip contentStyle={tooltipStyle}
                  formatter={(v: number, name: string) => [`${v >= 0 ? '+' : ''}${fmtTL(v)} (NPV ${fmtTL(res.baseNpv + v)})`, name]} />
                <Legend />
                <ReferenceLine x={0} stroke="var(--muted)" />
                <Bar isAnimationActive={false} dataKey="dusuk" name="Düşük değer" fill="var(--accent-2)" radius={3} />
                <Bar isAnimationActive={false} dataKey="yuksek" name="Yüksek değer" fill="var(--accent)" radius={3} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <h2>Değişkenler ve başabaş değerleri</h2>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Değişken</th><th>Aralık</th><th>NPV (düşük)</th><th>NPV (yüksek)</th><th>Etki</th><th>Başabaş (NPV = 0)</th></tr></thead>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.v.key}>
                    <td><b>{r.v.label}</b></td>
                    <td>{deltaText(r.v, r.lowDelta)} / {deltaText(r.v, r.highDelta)}</td>
                    <td className={r.npvLow < 0 ? 'neg' : ''}>{fmtTL(r.npvLow)}</td>
                    <td className={r.npvHigh < 0 ? 'neg' : ''}>{fmtTL(r.npvHigh)}</td>
                    <td>{fmtTL(r.swing)}</td>
                    <td>{breakEvenText(p, r.v, r.breakEvenDelta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Callout>
            <b>Başabaş</b>, diğer her şey sabitken NPV'yi sıfıra indiren değerdir. Örneğin gelir başabaşı −%25 ise gelir %25'ten
            fazla düşerse yatırım fizibl olmaktan çıkar. MARR başabaşı projenin IRR'ına eşittir.
          </Callout>

          {relRows.length > 0 && (
            <>
              <h2>Örümcek grafiği</h2>
              <div className="chart">
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={res.spider} margin={{ top: 10, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="delta" tickFormatter={(d) => `${d > 0 ? '+' : ''}${Math.round(d * 100)}%`} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                    <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={64} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => `Değişim ${Math.round(Number(d) * 100)}%`} formatter={(v: number, n: string) => [fmtTL(v), n]} />
                    <Legend />
                    <ReferenceLine y={0} stroke="var(--bad)" strokeDasharray="4 4" />
                    {relRows.map((r, k) => (
                      <Line isAnimationActive={false} key={r.v.key} dataKey={(d: { values: Record<string, number> }) => d.values[r.v.key]} name={r.v.label}
                        stroke={SERIES[k % SERIES.length]} strokeWidth={2} dot={{ r: 3 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ───────── Senaryo ───────── */

const ZERO: Record<ItemCategory, number> = { yatirim: 0, gelir: 0, gider: 0, kalinti: 0 };

export function defaultScenarios(): Scenario[] {
  return [
    { id: uid(), name: 'Kötümser', probability: 0.25, categoryChange: { yatirim: 0.15, gelir: -0.2, gider: 0.1, kalinti: -0.2 }, inflationShift: 0.05 },
    { id: uid(), name: 'Baz', probability: 0.5, categoryChange: { ...ZERO }, inflationShift: 0 },
    { id: uid(), name: 'İyimser', probability: 0.25, categoryChange: { yatirim: -0.05, gelir: 0.15, gider: -0.05, kalinti: 0.1 }, inflationShift: -0.03 },
  ];
}

export interface ScenState { project: Project | null; target: EvalTarget; scenarios: Scenario[] }

export function ScenarioPage(props: { projects: Project[]; initial?: ScenState; onSave: SaveFn }) {
  const [st, setSt] = useState<ScenState>(() => props.initial ?? { project: props.projects[0] ?? null, target: 'proje', scenarios: defaultScenarios() });
  const p = st.project;
  const res = useMemo(() => (p ? runScenarios(p, st.scenarios, st.target) : null), [p, st.scenarios, st.target]);
  const setScen = (id: string, patch: Partial<Scenario>) => setSt({ ...st, scenarios: st.scenarios.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const setCat = (s: Scenario, c: ItemCategory, v: number) => setScen(s.id, { categoryChange: { ...s.categoryChange, [c]: v } });

  return (
    <div className="page">
      <PageHead
        title="Senaryo analizi"
        sub="Birden çok varsayımın birlikte değiştiği durumları (kötümser, baz, iyimser…) olasılıklarıyla değerlendirin."
        actions={res && p && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel(`${p.name} - senaryo.xlsx`, [{
              name: 'Senaryolar',
              columns: ['Senaryo', 'Olasılık', 'Yatırım', 'Gelir', 'Gider', 'Kalıntı', 'Enflasyon (puan)', 'NPV', 'IRR'],
              rows: res.rows.map((r) => [r.scenario.name, r.scenario.probability, r.scenario.categoryChange.yatirim, r.scenario.categoryChange.gelir,
                r.scenario.categoryChange.gider, r.scenario.categoryChange.kalinti, r.scenario.inflationShift, r.npv, r.irr]),
              formats: [undefined, XL.PCT, XL.PCT, XL.PCT, XL.PCT, XL.PCT, XL.PCT, XL.TL, XL.PCT],
            }])}>Excel</button>
            <button className="btn" onClick={() => props.onSave('senaryo', `Senaryo · ${p.name}`,
              `Beklenen NPV ${fmtTL(res.expectedNpv)}`, st)}>Arşive kaydet</button>
          </>
        )}
      />
      <ProjectPicker projects={props.projects} project={p} onPick={(x) => setSt({ ...st, project: x })}
        target={st.target} onTarget={(t) => setSt({ ...st, target: t })} fromArchive={!!props.initial} />

      {res && p && (
        <>
          <h2>Senaryolar</h2>
          <p className="muted small">Kategori değişimleri o kategorideki tüm kalemlere göreli uygulanır; enflasyon değişimi her yıla puan olarak eklenir.</p>
          <div className="table-wrap">
            <table className="data scen">
              <thead>
                <tr><th>Senaryo</th><th>Olasılık</th><th>Yatırım</th><th>Gelir</th><th>Gider</th><th>Kalıntı</th><th>Enflasyon (puan)</th><th>NPV</th><th>{p.economy.marrBasis === 'reel' ? 'Reel' : 'Nominal'} IRR</th><th /></tr>
              </thead>
              <tbody>
                {res.rows.map(({ scenario: s, npv: v, irr: i }) => (
                  <tr key={s.id}>
                    <td><input value={s.name} onChange={(e) => setScen(s.id, { name: e.target.value })} /></td>
                    <td><PctInput value={s.probability} onChange={(x) => setScen(s.id, { probability: Math.max(0, x) })} min={0} /></td>
                    {(['yatirim', 'gelir', 'gider', 'kalinti'] as ItemCategory[]).map((c) => (
                      <td key={c}><PctInput value={s.categoryChange[c]} onChange={(x) => setCat(s, c, x)} /></td>
                    ))}
                    <td><PctInput value={s.inflationShift} onChange={(x) => setScen(s.id, { inflationShift: x })} /></td>
                    <td className={v < 0 ? 'neg' : ''}><b>{fmtTL(v)}</b></td>
                    <td>{fmtPct(i)}</td>
                    <td><button className="btn icon" title="Sil" onClick={() => setSt({ ...st, scenarios: st.scenarios.filter((x) => x.id !== s.id) })}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row gap">
            <button className="btn ghost sm" onClick={() => setSt({ ...st, scenarios: [...st.scenarios, { id: uid(), name: 'Yeni senaryo', probability: 0, categoryChange: { ...ZERO }, inflationShift: 0 }] })}>+ Senaryo ekle</button>
            <button className="btn ghost sm" onClick={() => setSt({ ...st, scenarios: defaultScenarios() })}>Varsayılana dön</button>
          </div>
          {Math.abs(res.probabilitySum - 1) > 1e-6 && (
            <Callout tone="warn">Olasılıkların toplamı {fmtPct(res.probabilitySum, 0)}; hesapta %100'e oranlanarak kullanıldı.</Callout>
          )}

          <div className="tiles">
            <Tile label="Beklenen NPV" value={fmtTL(res.expectedNpv)} tone={res.expectedNpv >= 0 ? 'good' : 'bad'} sub="Olasılık ağırlıklı" />
            <Tile label="NPV standart sapması" value={fmtTL(res.stdNpv)} sub="Senaryolar arası yayılım" />
            <Tile label="Zarar olasılığı" value={fmtPct(res.probNegative, 0)} tone={res.probNegative > 0.3 ? 'bad' : 'neutral'} sub="NPV < 0 olan senaryoların ağırlığı" />
            <Tile label="En kötü / en iyi" value={`${compact(Math.min(...res.rows.map((r) => r.npv)))} / ${compact(Math.max(...res.rows.map((r) => r.npv)))}`} />
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={res.rows.map((r) => ({ name: r.scenario.name, npv: r.npv }))} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: 'var(--text)', fontSize: 12.5 }} />
                <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={64} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [fmtTL(v), 'NPV']} />
                <ReferenceLine y={0} stroke="var(--muted)" />
                <Bar isAnimationActive={false} dataKey="npv" radius={[4, 4, 0, 0]}>
                  {res.rows.map((r) => <Cell key={r.scenario.id} fill={r.npv >= 0 ? 'var(--good)' : 'var(--bad)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────── Monte Carlo ───────── */

export interface McState {
  project: Project | null;
  target: EvalTarget;
  iterations: number;
  seed: number;
  vars: (McVar & { enabled: boolean })[];
}

function defaultMcVars(p: Project): McState['vars'] {
  return defaultVars(p).map((v) => {
    if (v.kind === 'enflasyon') return { v, enabled: true, dist: { type: 'normal', mean: 0, sd: 0.05 } as Distribution };
    if (v.kind === 'marr') return { v, enabled: false, dist: { type: 'normal', mean: 0, sd: 0.02 } as Distribution };
    const item = p.items.find((x) => x.id === v.itemId);
    const wide = item?.category === 'gelir' ? 0.25 : 0.15;
    return { v, enabled: v.kind !== 'kredi-faizi', dist: { type: 'ucgen', min: -wide, mode: 0, max: wide * (item?.category === 'yatirim' ? 1.5 : 1) } as Distribution };
  });
}

function DistEditor({ v, dist, onChange }: { v: UncertainVar; dist: Distribution; onChange: (d: Distribution) => void }) {
  const rel = isRelative(v);
  const In = (p: { value: number; on: (x: number) => void }) => <PctInput value={p.value} onChange={p.on} width={100} />;
  return (
    <div className="dist">
      <Select
        value={dist.type}
        onChange={(t) => onChange(t === 'normal' ? { type: 'normal', mean: 0, sd: rel ? 0.1 : 0.03 } : t === 'duzgun' ? { type: 'duzgun', min: -0.1, max: 0.1 } : { type: 'ucgen', min: -0.15, mode: 0, max: 0.15 })}
        options={[{ value: 'ucgen', label: 'Üçgen' }, { value: 'normal', label: 'Normal' }, { value: 'duzgun', label: 'Düzgün' }]}
      />
      {dist.type === 'ucgen' && (<><span>min</span><In value={dist.min} on={(x) => onChange({ ...dist, min: x })} /><span>en olası</span><In value={dist.mode} on={(x) => onChange({ ...dist, mode: x })} /><span>maks</span><In value={dist.max} on={(x) => onChange({ ...dist, max: x })} /></>)}
      {dist.type === 'normal' && (<><span>ortalama</span><In value={dist.mean} on={(x) => onChange({ ...dist, mean: x })} /><span>std. sapma</span><In value={dist.sd} on={(x) => onChange({ ...dist, sd: Math.abs(x) })} /></>)}
      {dist.type === 'duzgun' && (<><span>min</span><In value={dist.min} on={(x) => onChange({ ...dist, min: x })} /><span>maks</span><In value={dist.max} on={(x) => onChange({ ...dist, max: x })} /></>)}
      <span className="muted small">{rel ? 'göreli değişim' : 'puan'}</span>
    </div>
  );
}

export function MonteCarloPage(props: { projects: Project[]; initial?: McState; onSave: SaveFn }) {
  const [st, setSt] = useState<McState>(() => {
    if (props.initial) return props.initial;
    const p = props.projects[0] ?? null;
    return { project: p, target: 'proje', iterations: 5000, seed: 12345, vars: p ? defaultMcVars(p) : [] };
  });
  const [res, setRes] = useState<McResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [ms, setMs] = useState(0);
  const p = st.project;
  const active = st.vars.filter((x) => x.enabled);

  const run = () => {
    if (!p || active.length === 0) return;
    setBusy(true);
    setTimeout(() => {
      const t0 = performance.now();
      setRes(monteCarlo(p, active, st.iterations, st.seed, st.target));
      setMs(performance.now() - t0);
      setBusy(false);
    }, 30);
  };
  // Arşivden açılınca aynı tohumla otomatik yeniden çalıştır (aynı sonuç)
  useEffect(() => {
    if (props.initial) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hist = res?.histogram.map((h) => ({ mid: (h.from + h.to) / 2, count: h.count, neg: h.to <= 0 }));
  const scurve = useMemo(() => {
    if (!res) return [];
    const sorted = [...res.npvs].sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(sorted.length / 100));
    const out = [];
    for (let k = 0; k < sorted.length; k += step) out.push({ npv: sorted[k], p: (k + 1) / sorted.length });
    out.push({ npv: sorted[sorted.length - 1], p: 1 });
    return out;
  }, [res]);

  return (
    <div className="page">
      <PageHead
        title="Monte Carlo simülasyonu"
        sub="Belirsiz değişkenlere olasılık dağılımı atayın; program binlerce olası geleceği hesaplayıp NPV'nin dağılımını çıkarır."
        actions={res && p && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel(`${p.name} - Monte Carlo.xlsx`, [
              {
                name: 'Özet', columns: ['Ölçü', 'Değer'],
                rows: [['İterasyon', res.iterations], ['Tohum', st.seed], ['Ortalama NPV', res.mean], ['Standart sapma', res.sd], ['P5', res.p5], ['P50 (medyan)', res.p50],
                  ['P95', res.p95], ['Zarar olasılığı', res.probLoss], ['Ortalama IRR', res.irrMean]],
              },
              {
                name: 'Değişkenler', columns: ['Değişken', 'Dağılım', 'Parametreler', 'NPV ile korelasyon'],
                rows: active.map((a) => [a.v.label, a.dist.type, JSON.stringify(a.dist), res.impact.find((x) => x.v.key === a.v.key)?.correlation ?? null]),
                formats: [undefined, undefined, undefined, '0.000'],
              },
              { name: 'Histogram', columns: ['Alt sınır', 'Üst sınır', 'Adet'], rows: res.histogram.map((h) => [h.from, h.to, h.count]), formats: [XL.TL, XL.TL] },
              { name: 'Örnekler', columns: ['#', 'NPV', 'IRR'], rows: res.npvs.slice(0, 20000).map((v, k) => [k + 1, v, res.irrs[k]]), formats: [undefined, XL.TL, XL.PCT] },
            ])}>Excel</button>
            <button className="btn" onClick={() => props.onSave('montecarlo', `Monte Carlo · ${p.name}`,
              `Ort. NPV ${fmtTL(res.mean)} · zarar olasılığı ${fmtPct(res.probLoss, 1)}`, st)}>Arşive kaydet</button>
          </>
        )}
      />
      <ProjectPicker projects={props.projects} project={p}
        onPick={(x) => { setSt({ ...st, project: x, vars: defaultMcVars(x) }); setRes(null); }}
        target={st.target} onTarget={(t) => setSt({ ...st, target: t })} fromArchive={!!props.initial} />

      {p && (
        <>
          <h2>Belirsiz değişkenler</h2>
          <div className="mc-vars">
            {st.vars.map((x, k) => (
              <div key={x.v.key} className={'mc-var' + (x.enabled ? '' : ' off')}>
                <label className="toggle">
                  <input type="checkbox" checked={x.enabled} onChange={(e) => setSt({ ...st, vars: st.vars.map((y, j) => (j === k ? { ...y, enabled: e.target.checked } : y)) })} />
                  <b>{x.v.label}</b>
                </label>
                {x.enabled && <DistEditor v={x.v} dist={x.dist} onChange={(d) => setSt({ ...st, vars: st.vars.map((y, j) => (j === k ? { ...y, dist: d } : y)) })} />}
              </div>
            ))}
          </div>
          <div className="row gap wrap panel-gap">
            <Field label="İterasyon sayısı">
              <Select value={st.iterations} onChange={(v) => setSt({ ...st, iterations: v })}
                options={[1000, 5000, 10000, 20000, 50000].map((v) => ({ value: v, label: v.toLocaleString('tr-TR') }))} />
            </Field>
            <Field label="Tohum (tekrarlanabilirlik)" help="Aynı tohum ve girdiler aynı sonucu verir.">
              <NumInput value={st.seed} onChange={(v) => setSt({ ...st, seed: Math.round(Math.abs(v)) })} width={140} />
            </Field>
            <button className="btn primary run-btn" disabled={busy || active.length === 0} onClick={run}>
              {busy ? 'Hesaplanıyor…' : 'Simülasyonu çalıştır'}
            </button>
          </div>
          <Callout>
            Değişkenler birbirinden <b>bağımsız</b> örneklenir. Gelir ve gider gibi birlikte hareket eden kalemler için senaryo analizini
            de kullanın. Dağılım parametreleri, kalem tutarlarına göreli değişimdir (−%15 = tutarın %15 altı).
          </Callout>
        </>
      )}

      {res && (
        <>
          <h2>Sonuç</h2>
          <div className={'verdict ' + (res.probLoss < 0.1 ? 'good' : res.probLoss < 0.35 ? 'warn' : 'bad')}>
            <div className="verdict-icon pct">%{Math.round((1 - res.probLoss) * 100)}</div>
            <div>
              <div className="verdict-title">Yatırımın fizibl olma (NPV ≥ 0) olasılığı: {fmtPct(1 - res.probLoss, 1)}</div>
              <ul>
                <li>Ortalama NPV {fmtTL(res.mean)}; %90 güven aralığı {fmtTL(res.p5)} ile {fmtTL(res.p95)} arası.</li>
                <li>Sonuca en çok etki eden değişken: <b>{res.impact[0]?.v.label}</b> (korelasyon {fmtNum(res.impact[0]?.correlation, 2)}).</li>
                <li>{res.iterations.toLocaleString('tr-TR')} iterasyon, {fmtNum(ms / 1000, 1)} saniye.</li>
              </ul>
            </div>
          </div>
          <div className="tiles">
            <Tile label="Ortalama NPV" value={fmtTL(res.mean)} tone={res.mean >= 0 ? 'good' : 'bad'} />
            <Tile label="Standart sapma" value={fmtTL(res.sd)} sub={`Değişim katsayısı ${res.mean !== 0 ? fmtNum(res.sd / Math.abs(res.mean), 2) : '—'}`} />
            <Tile label="P5 (kötü durum)" value={fmtTL(res.p5)} tone={res.p5 >= 0 ? 'good' : 'bad'} sub="%95 olasılıkla bundan iyi" />
            <Tile label="P50 (medyan)" value={fmtTL(res.p50)} />
            <Tile label="P95 (iyi durum)" value={fmtTL(res.p95)} />
            <Tile label="Zarar olasılığı" value={fmtPct(res.probLoss, 1)} tone={res.probLoss > 0.2 ? 'bad' : 'good'} sub="P(NPV < 0)" />
            <Tile label="Ortalama IRR" value={fmtPct(res.irrMean)} sub={p?.economy.marrBasis === 'reel' ? 'reel' : 'nominal'} />
          </div>

          <div className="two-col">
            <div>
              <h3>NPV dağılımı (histogram)</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={hist} margin={{ top: 10, right: 12, left: 4, bottom: 0 }} barCategoryGap={1}>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="mid" tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={44} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `NPV ≈ ${fmtTL(Number(v))}`} formatter={(v: number) => [v, 'Adet']} />
                    <Bar isAnimationActive={false} dataKey="count">{hist!.map((h, k) => <Cell key={k} fill={h.neg ? 'var(--bad)' : 'var(--accent)'} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <h3>Kümülatif olasılık (S eğrisi)</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={scurve} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" />
                    <XAxis dataKey="npv" type="number" domain={['dataMin', 'dataMax']} tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis tickFormatter={(v) => `%${Math.round(v * 100)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={44} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `NPV ≤ ${fmtTL(Number(v))}`} formatter={(v: number) => [fmtPct(v, 1), 'Olasılık']} />
                    <ReferenceLine x={0} stroke="var(--bad)" strokeDasharray="4 4" />
                    <Line isAnimationActive={false} dataKey="p" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="two-col">
            <div>
              <h3>Etki sıralaması (NPV ile korelasyon)</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={Math.max(180, res.impact.length * 34 + 40)}>
                  <BarChart data={res.impact.map((x) => ({ name: x.v.label, r: x.correlation }))} layout="vertical" margin={{ top: 6, right: 20, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" horizontal={false} />
                    <XAxis type="number" domain={[-1, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={150} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [fmtNum(v, 3), 'Korelasyon']} />
                    <ReferenceLine x={0} stroke="var(--muted)" />
                    <Bar isAnimationActive={false} dataKey="r" radius={3}>{res.impact.map((x, k) => <Cell key={k} fill={x.correlation >= 0 ? 'var(--accent)' : 'var(--accent-2)'} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <h3>Yakınsama (ortalama NPV)</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={Math.max(180, res.impact.length * 34 + 40)}>
                  <ComposedChart data={res.convergence} margin={{ top: 6, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="i" tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis tickFormatter={compact} domain={['auto', 'auto']} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={56} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `${v} iterasyon`} formatter={(v: number) => [fmtTL(v), 'Ortalama NPV']} />
                    <Line isAnimationActive={false} dataKey="mean" stroke="var(--good)" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <p className="muted small">Yakınsama eğrisi düzleşmiyorsa iterasyon sayısını artırın.</p>
        </>
      )}
    </div>
  );
}
