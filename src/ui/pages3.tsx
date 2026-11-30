import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { analyzeProject, breakEven, Candidate, capitalRationing, capitalRecovery, crossover, npv, Project } from '../engine';
import type { SaveFn } from './archive';
import { Callout, Field, NumInput, PageHead, PctInput, Tile } from './components';
import { fmtNum, fmtPct, fmtTL, uid } from './format';
import { exportTablesExcel } from './report';
import type { Defaults } from './store';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));

/* ───────── Başabaş analizi ───────── */

export interface BreakEvenState {
  price: number;
  variableCost: number;
  annualFixed: number;
  volume: number;
  /** Yatırımın yıllık sermaye maliyeti sabit maliyete eklensin mi */
  includeCapital: boolean;
  investment: number;
  salvage: number;
  rate: number;
  life: number;
  /** Yap–satın al karşılaştırması */
  a: { name: string; fixed: number; variable: number };
  b: { name: string; fixed: number; variable: number };
}

export function BreakEvenPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: BreakEvenState; onSave: SaveFn }) {
  const [st, setSt] = useState<BreakEvenState>(() => initial ?? {
    price: 250, variableCost: 140, annualFixed: 1_500_000, volume: 30000, includeCapital: true,
    investment: 6_000_000, salvage: 900_000, rate: defaults.marr, life: 8,
    a: { name: 'Kendimiz üretelim', fixed: 2_400_000, variable: 90 },
    b: { name: 'Dışarıdan satın alalım', fixed: 300_000, variable: 175 },
  });
  const set = (patch: Partial<BreakEvenState>) => setSt({ ...st, ...patch });
  const cr = st.includeCapital ? capitalRecovery(st.investment, st.salvage, st.rate, st.life) : 0;
  const F = st.annualFixed + cr;
  const r = breakEven({ fixedCost: F, price: st.price, variableCost: st.variableCost, volume: st.volume });
  const x = crossover(st.a, st.b);
  const qMax = Math.max(st.volume * 1.5, (r.breakEvenQty ?? 0) * 2, 10);
  const chart = Array.from({ length: 41 }, (_, k) => {
    const q = (qMax * k) / 40;
    return { q, gelir: st.price * q, maliyet: F + st.variableCost * q };
  });
  const qMax2 = Math.max((x.qty ?? 0) * 2, 10);
  const chart2 = Array.from({ length: 41 }, (_, k) => {
    const q = (qMax2 * k) / 40;
    return { q, a: st.a.fixed + st.a.variable * q, b: st.b.fixed + st.b.variable * q };
  });
  return (
    <div className="page">
      <PageHead
        title="Başabaş analizi"
        sub="Kâr–zarar sınırındaki üretim/satış miktarı, güvenlik payı ve faaliyet kaldıracı; iki alternatifin maliyet kesişimi (yap mı, satın al mı)."
        actions={
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn" onClick={() => onSave('basabas', 'Başabaş analizi', r.breakEvenQty !== null ? `Q* = ${fmtNum(r.breakEvenQty, 0)} adet/yıl` : 'başabaş yok', st)}>Arşive kaydet</button>
          </>
        }
      />
      <div className="two-col">
        <section className="panel">
          <h2>Ürün ve maliyetler (yıllık)</h2>
          <div className="grid">
            <Field label="Birim satış fiyatı"><NumInput value={st.price} digits={2} min={0} suffix="₺" onChange={(v) => set({ price: v })} /></Field>
            <Field label="Birim değişken maliyet" help="Hammadde, enerji, parça başı işçilik."><NumInput value={st.variableCost} digits={2} min={0} suffix="₺" onChange={(v) => set({ variableCost: v })} /></Field>
            <Field label="Yıllık sabit gider" help="Kira, maaşlar, sigorta…"><NumInput value={st.annualFixed} min={0} suffix="₺" onChange={(v) => set({ annualFixed: v })} /></Field>
            <Field label="Beklenen yıllık satış (adet)"><NumInput value={st.volume} min={0} onChange={(v) => set({ volume: v })} /></Field>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={st.includeCapital} onChange={(e) => set({ includeCapital: e.target.checked })} />
            <span>Yatırımın yıllık sermaye maliyetini sabit gidere ekle (mühendislik ekonomisi yaklaşımı)</span>
          </label>
          {st.includeCapital && (
            <div className="grid">
              <Field label="Yatırım tutarı"><NumInput value={st.investment} min={0} suffix="₺" onChange={(v) => set({ investment: v })} /></Field>
              <Field label="Ömür sonu kalıntı değer"><NumInput value={st.salvage} min={0} suffix="₺" onChange={(v) => set({ salvage: v })} /></Field>
              <Field label="MARR (reel)"><PctInput value={st.rate} onChange={(v) => set({ rate: v })} /></Field>
              <Field label="Ömür (yıl)"><NumInput value={st.life} min={1} max={60} onChange={(v) => set({ life: Math.max(1, Math.round(v)) })} /></Field>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="tiles two">
            <Tile label="Başabaş miktarı" value={r.breakEvenQty === null ? 'Yok' : `${fmtNum(r.breakEvenQty, 0)} adet`} tone={r.breakEvenQty === null ? 'bad' : 'neutral'}
              sub={r.breakEvenQty === null ? 'Birim fiyat değişken maliyetin altında' : `Ciro: ${fmtTL(r.breakEvenRevenue)}`} />
            <Tile label="Birim katkı payı" value={fmtTL(r.margin, true)} sub={`Katkı oranı ${fmtPct(st.price > 0 ? r.margin / st.price : 0, 1)}`} />
            <Tile label="Toplam sabit maliyet" value={fmtTL(F)} sub={st.includeCapital ? `Sermaye maliyeti ${fmtTL(cr)} dahil` : undefined} />
            <Tile label="Beklenen yıllık kâr" value={fmtTL(r.profit)} tone={r.profit >= 0 ? 'good' : 'bad'} />
            <Tile label="Güvenlik payı" value={r.safetyMargin === null ? '—' : fmtPct(r.safetyMargin, 1)} tone={(r.safetyMargin ?? -1) >= 0.2 ? 'good' : 'bad'}
              sub="Satışlar bu oranda düşerse başabaşa inilir" />
            <Tile label="Faaliyet kaldıracı" value={r.dol === null ? '—' : fmtNum(r.dol, 2)} sub={r.dol === null ? 'Zarar durumunda tanımsız' : `Satış %1 değişirse kâr ≈ %${fmtNum(r.dol, 1)} değişir`} />
          </div>
        </section>
      </div>
      <h3>Gelir ve maliyet doğruları</h3>
      <div className="chart">
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={chart} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" />
            <XAxis dataKey="q" type="number" domain={[0, qMax]} tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={60} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `${fmtNum(Number(v), 0)} adet`} formatter={(v: number, n: string) => [fmtTL(v), n]} />
            <Legend />
            <Line isAnimationActive={false} dataKey="gelir" name="Gelir" stroke="var(--good)" strokeWidth={2.5} dot={false} />
            <Line isAnimationActive={false} dataKey="maliyet" name="Toplam maliyet" stroke="var(--bad)" strokeWidth={2.5} dot={false} />
            {r.breakEvenQty !== null && <ReferenceLine x={r.breakEvenQty} stroke="var(--text)" strokeDasharray="4 3" label={{ value: 'Başabaş', position: 'top', fill: 'var(--text)', fontSize: 11 }} />}
            <ReferenceLine x={st.volume} stroke="var(--accent)" strokeDasharray="2 3" label={{ value: 'Beklenen', position: 'insideTopRight', fill: 'var(--accent)', fontSize: 11 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <h2>İki alternatif: maliyet kesişimi</h2>
      <div className="two-col">
        <section className="panel">
          {(['a', 'b'] as const).map((k) => (
            <div key={k} className="grid">
              <Field label="Alternatif"><input value={st[k].name} onChange={(e) => set({ [k]: { ...st[k], name: e.target.value } })} /></Field>
              <Field label="Yıllık sabit maliyet"><NumInput value={st[k].fixed} min={0} suffix="₺" onChange={(v) => set({ [k]: { ...st[k], fixed: v } })} /></Field>
              <Field label="Birim değişken maliyet"><NumInput value={st[k].variable} digits={2} min={0} suffix="₺" onChange={(v) => set({ [k]: { ...st[k], variable: v } })} /></Field>
            </div>
          ))}
        </section>
        <section className="panel">
          {x.qty !== null ? (
            <Callout tone="good" title={`Kesişim noktası: ${fmtNum(x.qty, 0)} adet/yıl`}>
              Yıllık miktar {fmtNum(x.qty, 0)} adetten <b>az</b> ise <b>{x.cheaperBelow}</b>, <b>fazla</b> ise <b>{x.cheaperAbove}</b> daha ucuzdur.
              Beklenen {fmtNum(st.volume, 0)} adette: <b>{st.volume < x.qty ? x.cheaperBelow : x.cheaperAbove}</b>.
            </Callout>
          ) : (
            <Callout>Doğrular kesişmiyor; her miktarda <b>{x.cheaperBelow}</b> daha ucuz.</Callout>
          )}
          <p className="muted small">Kesişim: F₁ + v₁Q = F₂ + v₂Q → Q = (F₂ − F₁) / (v₁ − v₂)</p>
        </section>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={chart2} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" />
            <XAxis dataKey="q" type="number" domain={[0, qMax2]} tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={60} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `${fmtNum(Number(v), 0)} adet`} formatter={(v: number, n: string) => [fmtTL(v), n]} />
            <Legend />
            <Line isAnimationActive={false} dataKey="a" name={st.a.name} stroke="var(--accent)" strokeWidth={2.5} dot={false} />
            <Line isAnimationActive={false} dataKey="b" name={st.b.name} stroke="var(--accent-2)" strokeWidth={2.5} dot={false} />
            {x.qty !== null && <ReferenceLine x={x.qty} stroke="var(--text)" strokeDasharray="4 3" />}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="method">
        <summary>Formüller</summary>
        <ul>
          <li>Başabaş miktarı Q* = F / (p − v); ciro = p·Q*</li>
          <li>Güvenlik payı = (Q − Q*) / Q; faaliyet kaldıracı = (p − v)Q / [(p − v)Q − F]</li>
          <li>Yıllık sermaye maliyeti = P·(A/P, i, n) − S·(A/F, i, n): yatırımın geri kazanılması ve MARR kadar getiri için gereken yıllık tutar.</li>
        </ul>
      </details>
    </div>
  );
}

/* ───────── Bütçe kısıtlı proje seçimi ───────── */

export interface RationingState {
  budget: number;
  candidates: Candidate[];
  /** Çok dönemli bütçe: sonraki dönemlerin bütçeleri (boş = tek dönem) */
  laterBudgets?: number[];
}

export function RationingPage({ projects, initial, onSave }: { projects: Project[]; initial?: RationingState; onSave: SaveFn }) {
  const [st, setSt] = useState<RationingState>(() => initial ?? {
    budget: 10_000_000,
    candidates: [
      { id: uid(), name: 'Yeni CNC hattı', investment: 6_000_000, npv: 2_650_000 },
      { id: uid(), name: 'Enerji verimliliği (GES)', investment: 3_500_000, npv: 1_400_000 },
      { id: uid(), name: 'Depo otomasyonu', investment: 4_000_000, npv: 1_550_000 },
      { id: uid(), name: 'Kalite laboratuvarı', investment: 1_500_000, npv: 450_000 },
      { id: uid(), name: 'ERP yazılımı', investment: 2_000_000, npv: 380_000, group: 'Yazılım' },
      { id: uid(), name: 'MES yazılımı', investment: 2_500_000, npv: 600_000, group: 'Yazılım' },
    ],
  });
  const { res, err } = useMemo(() => {
    const later = st.laterBudgets ?? [];
    try { return { res: capitalRationing(st.candidates, st.budget, later.length ? [st.budget, ...later] : undefined), err: '' }; } catch (e) { return { res: null, err: (e as Error).message }; }
  }, [st]);
  const setC = (id: string, patch: Partial<Candidate>) => setSt({ ...st, candidates: st.candidates.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const importProjects = () => {
    const add = projects.map((p) => {
      const a = analyzeProject(p);
      return { id: uid(), name: p.name, investment: Math.abs(npv(a.byCategory.yatirim, a.nominalRate)), npv: a.projectMetrics.npv };
    });
    setSt({ ...st, candidates: [...st.candidates, ...add] });
  };
  const name = (id: string) => st.candidates.find((c) => c.id === id)?.name ?? id;
  const later = st.laterBudgets ?? [];
  const setPeriods = (k: number) => setSt({
    ...st,
    laterBudgets: Array.from({ length: k }, (_, j) => later[j] ?? st.budget / 2),
    candidates: st.candidates.map((c) => ({ ...c, laterOutlays: Array.from({ length: k }, (_, j) => c.laterOutlays?.[j] ?? 0) })),
  });
  return (
    <div className="page">
      <PageHead
        title="Bütçe kısıtlı proje seçimi"
        sub="Sınırlı yatırım bütçesiyle hangi bağımsız projeler seçilmeli? Toplam NPV'yi en büyükleyen kombinasyon dal-sınır yöntemiyle kesin olarak bulunur (sermaye rasyonlaması); her yıl ayrı bütçe de tanımlanabilir."
        actions={res && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel('Proje seçimi.xlsx', [{
              name: 'Projeler', columns: ['Proje', 'Toplam harcama', 'NPV', 'Karlılık endeksi', 'Grup', 'Ön koşul', 'Seçildi'],
              rows: st.candidates.map((c) => [c.name, [c.investment, ...(c.laterOutlays ?? [])].reduce((s, x) => s + x, 0), c.npv, c.investment > 0 ? 1 + c.npv / c.investment : null, c.group ?? '', c.requires ? name(c.requires) : '', res.selected.includes(c.id) ? 'Evet' : 'Hayır']),
            }])}>Excel</button>
            <button className="btn" onClick={() => onSave('butce', `Proje seçimi · bütçe ${fmtTL(st.budget)}`, `Toplam NPV ${fmtTL(res.totalNpv)}`, st)}>Arşive kaydet</button>
          </>
        )}
      />
      <section className="panel">
        <div className="row gap wrap">
          <Field label={later.length ? 'Bütçe: bugün (0. dönem)' : 'Yatırım bütçesi'}><NumInput value={st.budget} min={0} suffix="₺" onChange={(v) => setSt({ ...st, budget: v })} /></Field>
          {later.map((b, j) => (
            <Field key={j} label={`Bütçe: ${j + 1}. yıl`}><NumInput value={b} min={0} suffix="₺" onChange={(v) => setSt({ ...st, laterBudgets: later.map((x, i) => (i === j ? v : x)) })} /></Field>
          ))}
          <Field label="Bütçe dönemi sayısı" help="1: yalnız bugünkü bütçe. Daha fazlası: projelerin sonraki yıllardaki harcamaları da o yılın bütçesine sığmalı.">
            <NumInput value={later.length + 1} min={1} max={6} width={80} onChange={(v) => setPeriods(Math.max(0, Math.min(5, Math.round(v) - 1)))} />
          </Field>
          {projects.length > 0 && <button className="btn ghost sm" onClick={importProjects}>Çalışma projelerimi aday olarak ekle ({projects.length})</button>}
        </div>
        <div className="table-wrap">
          <table className="data edit">
            <thead><tr><th>Proje</th><th>{later.length ? 'Harcama: bugün' : 'Yatırım (bugünkü değer)'}</th>{later.map((_, j) => <th key={j}>Harcama: {j + 1}. yıl</th>)}<th>NPV</th><th>Karlılık endeksi</th><th>Birbirini dışlayan grup</th><th>Ön koşul</th><th /></tr></thead>
            <tbody>
              {st.candidates.map((c) => (
                <tr key={c.id} className={res?.selected.includes(c.id) ? 'best' : ''}>
                  <td><input value={c.name} onChange={(e) => setC(c.id, { name: e.target.value })} /></td>
                  <td><NumInput value={c.investment} min={0} width={140} onChange={(v) => setC(c.id, { investment: v })} /></td>
                  {later.map((_, j) => (
                    <td key={j}><NumInput value={c.laterOutlays?.[j] ?? 0} min={0} width={120} onChange={(v) => setC(c.id, { laterOutlays: later.map((__, i) => (i === j ? v : c.laterOutlays?.[i] ?? 0)) })} /></td>
                  ))}
                  <td><NumInput value={c.npv} width={140} onChange={(v) => setC(c.id, { npv: v })} /></td>
                  <td>{c.investment > 0 ? fmtNum(1 + c.npv / c.investment, 3) : '—'}</td>
                  <td><input value={c.group ?? ''} placeholder="—" onChange={(e) => setC(c.id, { group: e.target.value || undefined })} /></td>
                  <td>
                    <select value={c.requires ?? ''} onChange={(e) => setC(c.id, { requires: e.target.value || null })}>
                      <option value="">—</option>
                      {st.candidates.filter((x) => x.id !== c.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </td>
                  <td><button className="btn icon" onClick={() => setSt({ ...st, candidates: st.candidates.filter((x) => x.id !== c.id) })}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn ghost sm" onClick={() => setSt({ ...st, candidates: [...st.candidates, { id: uid(), name: `Proje ${st.candidates.length + 1}`, investment: 1_000_000, npv: 200_000 }] })}>+ Proje ekle</button>
        <p className="muted small">Aynı grup adını taşıyan projelerden en fazla biri seçilir. Ön koşul seçilirse o proje de seçilmeden bu proje seçilemez.</p>
      </section>
      {err && <Callout tone="bad">{err}</Callout>}
      {res && (
        <>
          <div className="tiles">
            <Tile label="Seçilen projelerin toplam NPV'si" value={fmtTL(res.totalNpv)} tone="good" />
            <Tile label={later.length ? 'Kullanılan bütçe (dönemler)' : 'Kullanılan bütçe'} value={later.length ? res.usedByPeriod.map((x) => fmtTL(x)).join(' · ') : fmtTL(res.totalInvestment)}
              sub={later.length ? `Bütçeler ${[st.budget, ...later].map((x) => fmtTL(x)).join(' · ')}` : `Kalan ${fmtTL(res.unused)}`} />
            <Tile label="Karlılık endeksi sıralamasıyla" value={fmtTL(res.greedy.totalNpv)} tone={res.greedy.totalNpv < res.totalNpv - 1 ? 'bad' : 'neutral'}
              sub={res.greedy.totalNpv < res.totalNpv - 1 ? `En iyiden ${fmtTL(res.totalNpv - res.greedy.totalNpv)} eksik` : 'En iyi çözümle aynı'} />
            <Tile label="İncelenen düğüm (dal-sınır)" value={res.evaluated.toLocaleString('tr-TR')} sub="tüm olasılıklar sınırla budanarak tarandı" />
          </div>
          <div className="verdict good">
            <div className="verdict-icon">★</div>
            <div>
              <div className="verdict-title">Seçilecek projeler: {res.selected.map(name).join(', ') || '—'}</div>
              <ul>
                <li>Karlılık endeksi sıralaması (en yüksek NPV/yatırım önce): {res.greedy.selected.map(name).join(', ') || '—'}</li>
                <li>Endeks sıralaması bütçeyi tam kullanamadığında en iyi sonucu kaçırabilir; burada dal-sınır yöntemiyle kesin en iyi bulunmuştur.</li>
                {res.unused > 0 && <li>Kullanılmayan {fmtTL(res.unused)} bütçenin MARR ile değerlendirildiği (NPV = 0) varsayılır.</li>}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
