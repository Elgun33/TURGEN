import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ReferenceDot, ResponsiveContainer, Scatter,
  ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
import {
  Asset, Bond, bondAnalytics, bondPrice, bondYield, CompareInput, compareInvestments, covariance, depositReturn, DepositInput,
  efficientFrontier, historyStats, maxSharpe, minVariance, parametricVaR, parsePriceTable, portfolioStats,
} from '../../engine/portfolio';
import type { SaveFn } from '../archive';
import { Callout, Field, InflationEditor, Modal, NumInput, PageHead, PctInput, Select, Tile } from '../components';
import { fmtNum, fmtPct, fmtTL } from '../format';
import { exportTablesExcel } from '../report';
import type { Defaults } from '../store';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));

const Disclaimer = () => (
  <p className="muted small disclaimer">
    Sonuçlar girdiğiniz faiz, getiri ve enflasyon beklentilerine dayanan senaryolardır; geçmiş veya beklenen getiri
    gelecekteki getiriyi garanti etmez. Yatırım tavsiyesi değildir.
  </p>
);

/* ───────── Mevduat ───────── */

export interface DepositState { inp: DepositInput; inflation: number[] }

const TERMS = [32, 46, 92, 181, 365];

export function DepositPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: DepositState; onSave: SaveFn }) {
  const [st, setSt] = useState<DepositState>(() => initial ?? {
    inp: { principal: 100000, rate: defaults.portfoy.mevduatBrutFaiz, termDays: 32, withholding: defaults.portfoy.mevduatStopaj, horizonDays: 365, compound: true },
    inflation: [...defaults.enflasyonPatikasi],
  });
  const set = (patch: Partial<DepositInput>) => setSt({ ...st, inp: { ...st.inp, ...patch } });
  const r = useMemo(() => depositReturn(st.inp, st.inflation), [st]);
  const chart = r.rows.map((row) => {
    const t = row.endDay / 365;
    const real = depositReturn({ ...st.inp, horizonDays: row.endDay }, st.inflation);
    return { gun: row.endDay, nominal: row.endBalance + r.rows.slice(0, row.term).reduce((s, x) => s + x.withdrawn, 0), reel: real.realFinalValue, t };
  });
  return (
    <div className="page">
      <PageHead
        title="Mevduat getirisi"
        sub="Vadeli mevduatın net (stopaj sonrası), bileşik ve enflasyondan arındırılmış getirisi."
        actions={
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel('Mevduat.xlsx', [{
              name: 'Vadeler', columns: ['Vade', 'Başlangıç günü', 'Bitiş günü', 'Anapara', 'Brüt faiz', 'Stopaj', 'Net faiz', 'Vade sonu bakiye'],
              rows: r.rows.map((x) => [x.term, x.startDay, x.endDay, x.principal, x.gross, x.tax, x.net, x.endBalance]),
            }])}>Excel</button>
            <button className="btn" onClick={() => onSave('mevduat', `Mevduat ${fmtTL(st.inp.principal)} · ${st.inp.termDays} gün`,
              `Net efektif ${fmtPct(r.effectiveAnnual)} · reel ${fmtPct(r.realAnnual)}`, st)}>Arşive kaydet</button>
          </>
        }
      />
      <div className="two-col">
        <section className="panel">
          <div className="grid">
            <Field label="Anapara"><NumInput value={st.inp.principal} min={0} suffix="₺" onChange={(v) => set({ principal: v })} /></Field>
            <Field label="Yıllık brüt faiz" help="Bankanın ilan ettiği oran (stopaj öncesi)."><PctInput value={st.inp.rate} min={0} onChange={(v) => set({ rate: v })} /></Field>
            <Field label="Vade (gün)">
              <div className="row gap">
                <Select value={TERMS.includes(st.inp.termDays) ? st.inp.termDays : 0} onChange={(v) => v && set({ termDays: v })}
                  options={[...TERMS.map((t) => ({ value: t, label: `${t} gün` })), { value: 0, label: 'Diğer' }]} />
                <NumInput value={st.inp.termDays} min={1} max={3650} width={90} onChange={(v) => set({ termDays: Math.max(1, Math.round(v)) })} />
              </div>
            </Field>
            <Field label="Stopaj" help="Varsayılan Ayarlar'dan gelir; vadeye göre farklı olabilir."><PctInput value={st.inp.withholding} min={0} onChange={(v) => set({ withholding: v })} /></Field>
            <Field label="Toplam süre (gün)" help={`≈ ${fmtNum(st.inp.horizonDays / 365, 2)} yıl; vade katına yuvarlanır`}>
              <NumInput value={st.inp.horizonDays} min={1} max={36500} onChange={(v) => set({ horizonDays: Math.max(1, Math.round(v)) })} />
            </Field>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={st.inp.compound} onChange={(e) => set({ compound: e.target.checked })} />
            <span>Vade sonunda net faiz anaparaya eklensin (bileşik yenileme)</span>
          </label>
          <h3>Enflasyon beklentisi</h3>
          <InflationEditor value={st.inflation} onChange={(v) => setSt({ ...st, inflation: v })} />
        </section>
        <section className="panel">
          <div className="tiles two">
            <Tile label="İlk vade net faiz" value={fmtTL(r.rows[0].net, true)} sub={`Brüt ${fmtTL(r.rows[0].gross, true)} · stopaj ${fmtTL(r.rows[0].tax, true)}`} />
            <Tile label="Net basit yıllık oran" value={fmtPct(r.netSimpleRate)} />
            <Tile label="Dönem sonu değer" value={fmtTL(r.finalValue)} sub={`${r.rows.length} vade · ${r.days} gün`} />
            <Tile label="Toplam net faiz" value={fmtTL(r.totalNet)} sub={`Ödenen stopaj ${fmtTL(r.totalTax)}`} />
            <Tile label="Efektif yıllık net getiri" value={fmtPct(r.effectiveAnnual)} tone="neutral" />
            <Tile label="Reel yıllık getiri" value={fmtPct(r.realAnnual)} tone={r.realAnnual >= 0 ? 'good' : 'bad'} sub="Enflasyondan arındırılmış" />
            <Tile label="Bugünkü fiyatlarla dönem sonu" value={fmtTL(r.realFinalValue)} sub="Satın alma gücü" />
          </div>
          {r.realAnnual < 0 && <Callout tone="warn">Net getiri beklenen enflasyonun altında: mevduat satın alma gücünü korumuyor.</Callout>}
        </section>
      </div>
      <h3>Bakiye: nominal ve bugünkü fiyatlarla</h3>
      <div className="chart">
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={[{ gun: 0, nominal: st.inp.principal, reel: st.inp.principal }, ...chart]} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="gun" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickFormatter={(v) => `${v} g`} />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={60} domain={['auto', 'auto']} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `${v}. gün`} formatter={(v: number, n: string) => [fmtTL(v), n]} />
            <Legend />
            <Line isAnimationActive={false} dataKey="nominal" name="Nominal bakiye" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
            <Line isAnimationActive={false} dataKey="reel" name="Bugünkü fiyatlarla" stroke="var(--accent-2)" strokeWidth={2.5} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="method">
        <summary>Hesaplama</summary>
        <ul>
          <li>Brüt faiz = anapara × yıllık oran × gün / 365; stopaj = brüt faiz × stopaj oranı.</li>
          <li>Efektif yıllık net getiri = (dönem sonu değer / anapara)^(365 / gün) − 1.</li>
          <li>Reel getiri: dönem sonu değer, yıllara göre değişen enflasyonla oluşan fiyat endeksine bölünerek bulunur.</li>
        </ul>
      </details>
      <Disclaimer />
    </div>
  );
}

/* ───────── Tahvil / bono ───────── */

export interface BondState { bond: Bond; mode: 'getiri' | 'fiyat'; y: number; price: number; couponTax: number }

export function BondPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: BondState; onSave: SaveFn }) {
  const [st, setSt] = useState<BondState>(() => initial ?? {
    bond: { face: 100, couponRate: 0.3, freq: 2, years: 3 }, mode: 'getiri', y: defaults.portfoy.tahvilGetirisi, price: 100, couponTax: defaults.portfoy.tahvilKuponStopaj,
  });
  const b = st.bond;
  const setB = (patch: Partial<Bond>) => setSt({ ...st, bond: { ...b, ...patch } });
  const y = st.mode === 'getiri' ? st.y : bondYield(b, st.price);
  const a = useMemo(() => (y === null ? null : bondAnalytics(b, y)), [b, y]);
  const curve = useMemo(() => {
    if (y === null) return [];
    const lo = Math.max(0, y - 0.15);
    return Array.from({ length: 61 }, (_, k) => {
      const yy = lo + (k * 0.3) / 60;
      return { y: yy * 100, fiyat: bondPrice(b, yy) };
    });
  }, [b, y]);
  return (
    <div className="page">
      <PageHead
        title="Tahvil ve bono"
        sub="Fiyat ile vadeye kadar getiri arasındaki ilişki, süre (duration) ve konveksite. Değerleme kupon ödeme tarihinde yapılır."
        actions={a && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel('Tahvil.xlsx', [{
              name: 'Nakit akışları', columns: ['Dönem', 'Yıl', 'Kupon', 'Anapara', 'Nakit akışı', 'İskonto faktörü', 'Bugünkü değer'],
              rows: a.flows.map((f) => [f.k, f.t, f.coupon, f.principal, f.cash, f.df, f.pv]),
            }])}>Excel</button>
            <button className="btn" onClick={() => onSave('tahvil', `Tahvil %${fmtNum(b.couponRate * 100, 1)} kupon · ${b.years} yıl`,
              `Fiyat ${fmtNum(a.price, 3)} · getiri ${fmtPct(a.yieldNominal)} · süre ${fmtNum(a.macaulay, 2)}`, st)}>Arşive kaydet</button>
          </>
        )}
      />
      <div className="two-col">
        <section className="panel">
          <div className="grid">
            <Field label="Nominal değer"><NumInput value={b.face} min={0.01} digits={2} onChange={(v) => setB({ face: v })} /></Field>
            <Field label="Yıllık kupon oranı" help="0 → kuponsuz (iskontolu) bono"><PctInput value={b.couponRate} min={0} onChange={(v) => setB({ couponRate: v })} /></Field>
            <Field label="Kupon sıklığı">
              <Select value={b.freq} onChange={(v) => setB({ freq: v })} options={[{ value: 1, label: 'Yılda 1' }, { value: 2, label: '6 ayda bir' }, { value: 4, label: '3 ayda bir' }]} />
            </Field>
            <Field label="Vadeye kalan süre (yıl)" help={`${Math.round(b.years * b.freq)} kupon dönemi`}>
              <NumInput value={b.years} min={1 / b.freq} digits={2} onChange={(v) => setB({ years: Math.max(1 / b.freq, Math.round(v * b.freq) / b.freq) })} />
            </Field>
            <Field label="Hesap yönü">
              <Select value={st.mode} onChange={(v) => setSt({ ...st, mode: v, price: a ? Number(a.price.toFixed(4)) : st.price, y: y ?? st.y })}
                options={[{ value: 'getiri', label: 'Getiriden fiyat' }, { value: 'fiyat', label: 'Fiyattan getiri' }]} />
            </Field>
            {st.mode === 'getiri'
              ? <Field label="Yıllık getiri (nominal)" help={`Dönem başına ${fmtPct(st.y / b.freq)}`}><PctInput value={st.y} onChange={(v) => setSt({ ...st, y: v })} /></Field>
              : <Field label="Piyasa fiyatı"><NumInput value={st.price} min={0.01} digits={4} onChange={(v) => setSt({ ...st, price: v })} /></Field>}
          </div>
        </section>
        <section className="panel">
          {a ? (
            <div className="tiles two">
              <Tile label="Fiyat" value={fmtNum(a.price, 4)} sub={a.price > b.face ? 'Primli (kupon > getiri)' : a.price < b.face ? 'İskontolu (kupon < getiri)' : 'Nominal değerinde (par)'} />
              <Tile label="Vadeye kadar getiri" value={fmtPct(a.yieldNominal)} sub={`Bileşik yıllık ${fmtPct(a.yieldEffective)}`} />
              <Tile label="Cari getiri" value={fmtPct(a.currentYield)} sub="Yıllık kupon / fiyat" />
              <Tile label="Macaulay süresi" value={`${fmtNum(a.macaulay, 4)} yıl`} sub="Nakit akışlarının ağırlıklı ortalama zamanı" />
              <Tile label="Düzeltilmiş süre" value={fmtNum(a.modified, 4)} sub="Getiri %1 artarsa fiyat ≈ bu kadar % düşer" />
              <Tile label="Konveksite" value={fmtNum(a.convexity, 4)} />
              <Tile label="DV01" value={fmtNum(a.dv01, 5)} sub="1 baz puan getiri artışında fiyat kaybı" />
            </div>
          ) : <Callout tone="bad">Bu fiyat için getiri bulunamadı.</Callout>}
        </section>
      </div>
      {a && (
        <>
          <h3>Fiyat–getiri eğrisi</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={curve} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" />
                <XAxis dataKey="y" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={50} domain={['auto', 'auto']} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `Getiri %${fmtNum(Number(v), 2)}`} formatter={(v: number) => [fmtNum(v, 3), 'Fiyat']} />
                <Line isAnimationActive={false} dataKey="fiyat" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
                <ReferenceDot x={a.yieldNominal * 100} y={a.price} r={6} fill="var(--bad)" stroke="none" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small">Eğrinin dışbükey (konveks) olması: getiri düşerken fiyat artışı, getiri yükselirken fiyat düşüşünden büyüktür.</p>
          <h3>Getiri değişimine duyarlılık</h3>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Getiri değişimi</th><th>Gerçek fiyat</th><th>Süre yaklaşımı</th><th>Süre + konveksite</th><th>Fiyat değişimi</th></tr></thead>
              <tbody>
                {[-0.05, -0.02, -0.01, 0.01, 0.02, 0.05].map((dy) => {
                  const exact = bondPrice(b, a.yieldNominal + dy);
                  return (
                    <tr key={dy}>
                      <td>{dy > 0 ? '+' : '−'}{fmtNum(Math.abs(dy) * 100, 0)} puan</td>
                      <td><b>{fmtNum(exact, 3)}</b></td>
                      <td>{fmtNum(a.price * (1 - a.modified * dy), 3)}</td>
                      <td>{fmtNum(a.price * (1 - a.modified * dy + 0.5 * a.convexity * dy * dy), 3)}</td>
                      <td className={exact < a.price ? 'neg' : ''}>{fmtPct(exact / a.price - 1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3>Nakit akışları</h3>
          <div className="table-wrap tall">
            <table className="data">
              <thead><tr><th>Dönem</th><th>Yıl</th><th>Kupon</th><th>Anapara</th><th>Nakit akışı</th><th>İskonto faktörü</th><th>Bugünkü değer</th></tr></thead>
              <tbody>
                {a.flows.map((f) => (
                  <tr key={f.k}><td>{f.k}</td><td>{fmtNum(f.t, 2)}</td><td>{fmtNum(f.coupon, 4)}</td><td>{fmtNum(f.principal, 2)}</td><td>{fmtNum(f.cash, 4)}</td><td>{fmtNum(f.df, 6)}</td><td>{fmtNum(f.pv, 4)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="method">
            <summary>Formüller</summary>
            <ul>
              <li>Fiyat P = Σ (C/m)·F / (1 + y/m)ᵏ + F / (1 + y/m)ⁿ (Excel PRICE ile aynı, kupon tarihinde)</li>
              <li>Macaulay süresi D = Σ tₖ · BD(CFₖ) / P; düzeltilmiş süre D* = D / (1 + y/m) (Excel DURATION, MDURATION)</li>
              <li>ΔP/P ≈ −D*·Δy + ½·Konveksite·Δy²</li>
              <li>Kupon tarihleri arasında işlem (birikmiş faiz, kirli/temiz fiyat) ileri aşamada eklenecek.</li>
            </ul>
          </details>
        </>
      )}
      <Disclaimer />
    </div>
  );
}

/* ───────── Yatırım karşılaştırma ───────── */

export function InvestComparePage({ defaults, initial, onSave }: { defaults: Defaults; initial?: CompareInput; onSave: SaveFn }) {
  const p = defaults.portfoy;
  const avgInfl = defaults.enflasyonPatikasi[0] ?? 0.25;
  const [inp, setInp] = useState<CompareInput>(() => initial ?? {
    amount: 100000, years: 2, inflation: [...defaults.enflasyonPatikasi],
    deposit: { rate: p.mevduatBrutFaiz, termDays: 32, withholding: p.mevduatStopaj, enabled: true },
    bond: { couponRate: p.tahvilGetirisi, freq: 2, yield: p.tahvilGetirisi, couponTax: p.tahvilKuponStopaj, enabled: true },
    // Örnek beklentiler; portföy riski sayfasıyla aynı varsayımlar
    gold: { annualChange: avgInfl + 0.06, spread: p.altinMakas, sigma: 0.2, enabled: true },
    fx: { name: 'ABD doları', annualChange: avgInfl, spread: p.dovizMakas, sigma: 0.12, enabled: true },
    equity: { name: 'Hisse senedi fonu', annualReturn: avgInfl + 0.09, dividendYield: 0.03, dividendTax: p.temettuStopaj, sigma: 0.35, cost: 0.005, enabled: true },
  });
  const rows = useMemo(() => compareInvestments(inp), [inp]);
  const setK = <K extends 'deposit' | 'bond' | 'gold' | 'fx' | 'equity'>(k: K, patch: Partial<CompareInput[K]>) => setInp({ ...inp, [k]: { ...inp[k], ...patch } });
  const best = rows[0];
  return (
    <div className="page">
      <PageHead
        title="Yatırım araçlarını karşılaştır"
        sub="Aynı tutar ve süre için mevduat, tahvil, altın, döviz ve hisse/fon senaryolarının nominal ve reel sonuçları."
        actions={
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel('Yatırım karşılaştırma.xlsx', [{
              name: 'Karşılaştırma', columns: ['Araç', 'Dönem sonu', 'Kazanç', 'Yıllık nominal', 'Yıllık reel', 'Bugünkü fiyatlarla', 'Oynaklık', 'Varsayım'],
              rows: rows.map((r) => [r.name, r.finalValue, r.gain, r.nominalAnnual, r.realAnnual, r.realFinalValue, r.sigma, r.note]),
            }])}>Excel</button>
            <button className="btn" onClick={() => onSave('yatirim-karsilastir', `Karşılaştırma ${fmtTL(inp.amount)} · ${inp.years} yıl`,
              best ? `En yüksek: ${best.name} (reel ${fmtPct(best.realAnnual)})` : '', inp)}>Arşive kaydet</button>
          </>
        }
      />
      <div className="two-col">
        <section className="panel">
          <div className="grid">
            <Field label="Yatırım tutarı"><NumInput value={inp.amount} min={0} suffix="₺" onChange={(v) => setInp({ ...inp, amount: v })} /></Field>
            <Field label="Süre (yıl)"><NumInput value={inp.years} min={0.25} max={30} digits={2} onChange={(v) => setInp({ ...inp, years: Math.max(0.25, v) })} /></Field>
          </div>
          <h3>Enflasyon beklentisi</h3>
          <InflationEditor value={inp.inflation} onChange={(v) => setInp({ ...inp, inflation: v })} />
        </section>
        <section className="panel inst-list">
          <h3>Araçlar ve beklentiler</h3>
          <div className="inst">
            <label className="toggle"><input type="checkbox" checked={inp.deposit.enabled} onChange={(e) => setK('deposit', { enabled: e.target.checked })} /><b>Mevduat</b></label>
            <div className="inst-fields">
              <Field label="Brüt faiz"><PctInput value={inp.deposit.rate} onChange={(v) => setK('deposit', { rate: v })} /></Field>
              <Field label="Vade (gün)"><NumInput value={inp.deposit.termDays} min={1} onChange={(v) => setK('deposit', { termDays: Math.max(1, Math.round(v)) })} /></Field>
              <Field label="Stopaj"><PctInput value={inp.deposit.withholding} onChange={(v) => setK('deposit', { withholding: v })} /></Field>
            </div>
          </div>
          <div className="inst">
            <label className="toggle"><input type="checkbox" checked={inp.bond.enabled} onChange={(e) => setK('bond', { enabled: e.target.checked })} /><b>Tahvil (vadeye kadar)</b></label>
            <div className="inst-fields">
              <Field label="Kupon"><PctInput value={inp.bond.couponRate} onChange={(v) => setK('bond', { couponRate: v })} /></Field>
              <Field label="Alış getirisi"><PctInput value={inp.bond.yield} onChange={(v) => setK('bond', { yield: v })} /></Field>
              <Field label="Kupon stopajı"><PctInput value={inp.bond.couponTax} onChange={(v) => setK('bond', { couponTax: v })} /></Field>
            </div>
          </div>
          <div className="inst">
            <label className="toggle"><input type="checkbox" checked={inp.gold.enabled} onChange={(e) => setK('gold', { enabled: e.target.checked })} /><b>Altın</b></label>
            <div className="inst-fields">
              <Field label="Yıllık TL fiyat artışı"><PctInput value={inp.gold.annualChange} onChange={(v) => setK('gold', { annualChange: v })} /></Field>
              <Field label="Makas"><PctInput value={inp.gold.spread} onChange={(v) => setK('gold', { spread: v })} /></Field>
              <Field label="Oynaklık"><PctInput value={inp.gold.sigma} onChange={(v) => setK('gold', { sigma: v })} /></Field>
            </div>
          </div>
          <div className="inst">
            <label className="toggle"><input type="checkbox" checked={inp.fx.enabled} onChange={(e) => setK('fx', { enabled: e.target.checked })} /><b>Döviz</b></label>
            <div className="inst-fields">
              <Field label="Ad"><input value={inp.fx.name} onChange={(e) => setK('fx', { name: e.target.value })} /></Field>
              <Field label="Yıllık kur artışı"><PctInput value={inp.fx.annualChange} onChange={(v) => setK('fx', { annualChange: v })} /></Field>
              <Field label="Makas"><PctInput value={inp.fx.spread} onChange={(v) => setK('fx', { spread: v })} /></Field>
              <Field label="Oynaklık"><PctInput value={inp.fx.sigma} onChange={(v) => setK('fx', { sigma: v })} /></Field>
            </div>
          </div>
          <div className="inst">
            <label className="toggle"><input type="checkbox" checked={inp.equity.enabled} onChange={(e) => setK('equity', { enabled: e.target.checked })} /><b>Hisse / fon</b></label>
            <div className="inst-fields">
              <Field label="Ad"><input value={inp.equity.name} onChange={(e) => setK('equity', { name: e.target.value })} /></Field>
              <Field label="Beklenen fiyat getirisi"><PctInput value={inp.equity.annualReturn} onChange={(v) => setK('equity', { annualReturn: v })} /></Field>
              <Field label="Temettü verimi"><PctInput value={inp.equity.dividendYield} onChange={(v) => setK('equity', { dividendYield: v })} /></Field>
              <Field label="İşlem maliyeti"><PctInput value={inp.equity.cost} onChange={(v) => setK('equity', { cost: v })} /></Field>
              <Field label="Oynaklık"><PctInput value={inp.equity.sigma} onChange={(v) => setK('equity', { sigma: v })} /></Field>
            </div>
          </div>
        </section>
      </div>

      <h2>Sonuç ({fmtNum(inp.years, 2)} yıl sonra)</h2>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Araç</th><th>Dönem sonu</th><th>Kazanç</th><th>Yıllık nominal</th><th>Yıllık reel</th><th>Bugünkü fiyatlarla</th><th>Oynaklık (risk)</th></tr></thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={r.key} className={k === 0 ? 'best' : ''} title={r.note}>
                <td><b>{r.name}</b><div className="muted small">{r.note}</div></td>
                <td><b>{fmtTL(r.finalValue)}</b></td>
                <td>{fmtTL(r.gain)}</td>
                <td>{fmtPct(r.nominalAnnual)}</td>
                <td className={r.realAnnual < 0 ? 'neg' : ''}><b>{fmtPct(r.realAnnual)}</b></td>
                <td>{fmtTL(r.realFinalValue)}</td>
                <td>{r.sigma > 0 ? fmtPct(r.sigma, 0) : 'düşük'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={rows.map((r) => ({ name: r.name, reel: r.realAnnual * 100 }))} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: 'var(--text)', fontSize: 12 }} />
            <YAxis tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={50} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`%${fmtNum(v, 2)}`, 'Yıllık reel getiri']} />
            <Bar isAnimationActive={false} dataKey="reel" radius={[4, 4, 0, 0]}>
              {rows.map((r) => <Cell key={r.key} fill={r.realAnnual >= 0 ? 'var(--good)' : 'var(--bad)'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Callout>
        Bu tablo <b>beklenti senaryosudur</b>: altın, döviz ve hisse için girdiğiniz yıllık artışlar gerçekleşirse ortaya çıkacak
        sonucu gösterir. Oynaklığı yüksek araçlarda gerçek sonuç bu değerden önemli ölçüde sapabilir; riskleri birlikte
        değerlendirmek için "Portföy riski" sayfasını kullanın.
      </Callout>
      <Disclaimer />
    </div>
  );
}

/* ───────── Portföy riski ───────── */

export interface RiskState { assets: Asset[]; corr: number[][]; weights: number[]; rf: number; value: number }

function defaultRisk(d: Defaults): RiskState {
  const net = d.portfoy.mevduatBrutFaiz * (1 - d.portfoy.mevduatStopaj);
  const inf = d.enflasyonPatikasi[0] ?? 0.25;
  // Örnek beklentiler (kullanıcı düzenler): riskli varlıklara risk primi eklenmiştir
  return {
    assets: [
      { name: 'Tahvil', mu: d.portfoy.tahvilGetirisi, sigma: 0.08 },
      { name: 'Altın', mu: inf + 0.06, sigma: 0.2 },
      { name: 'Döviz (USD)', mu: inf, sigma: 0.12 },
      { name: 'Hisse senedi', mu: inf + 0.12, sigma: 0.35 },
    ],
    corr: [
      [1, 0.1, 0.1, 0.3],
      [0.1, 1, 0.6, 0.2],
      [0.1, 0.6, 1, 0.1],
      [0.3, 0.2, 0.1, 1],
    ],
    weights: [0.4, 0.2, 0.2, 0.2],
    rf: net,
    value: 100000,
  };
}

export function PortfolioRiskPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: RiskState; onSave: SaveFn }) {
  const [st, setSt] = useState<RiskState>(() => initial ?? defaultRisk(defaults));
  const n = st.assets.length;
  const cov = useMemo(() => covariance(st.assets, st.corr), [st.assets, st.corr]);
  const wSum = st.weights.reduce((a, b) => a + b, 0) || 1;
  const w = st.weights.map((x) => x / wSum);
  const mine = portfolioStats(w, st.assets, cov, st.rf);
  const mv = useMemo(() => minVariance(st.assets, cov), [st.assets, cov]);
  const ms = useMemo(() => maxSharpe(st.assets, cov, st.rf), [st.assets, cov, st.rf]);
  const front = useMemo(() => efficientFrontier(st.assets, cov, 40), [st.assets, cov]);
  const mvS = portfolioStats(mv, st.assets, cov, st.rf);
  const msS = portfolioStats(ms, st.assets, cov, st.rf);
  const corrOk = st.corr.every((row, i) => row.every((v, j) => Math.abs(v - st.corr[j][i]) < 1e-12 && v >= -1 && v <= 1));

  const setAsset = (i: number, patch: Partial<Asset>) => setSt({ ...st, assets: st.assets.map((a, k) => (k === i ? { ...a, ...patch } : a)) });
  const setCorr = (i: number, j: number, v: number) => {
    const c = Math.max(-1, Math.min(1, v));
    setSt({ ...st, corr: st.corr.map((row, a) => row.map((x, b) => ((a === i && b === j) || (a === j && b === i) ? c : x))) });
  };
  const addAsset = () => setSt({
    ...st,
    assets: [...st.assets, { name: `Varlık ${n + 1}`, mu: 0.3, sigma: 0.2 }],
    corr: [...st.corr.map((r) => [...r, 0]), [...Array(n).fill(0), 1]],
    weights: [...st.weights, 0],
  });
  const removeAsset = (i: number) => setSt({
    ...st,
    assets: st.assets.filter((_, k) => k !== i),
    corr: st.corr.filter((_, k) => k !== i).map((r) => r.filter((_, k) => k !== i)),
    weights: st.weights.filter((_, k) => k !== i),
  });

  const [histOpen, setHistOpen] = useState(false);
  const [histText, setHistText] = useState('');
  const [histNote, setHistNote] = useState('');
  const hist = useMemo(() => {
    if (!histText.trim()) return null;
    const p = parsePriceTable(histText);
    return p.series.names.length && p.series.dates.length > 2 ? { ...historyStats(p.series), errors: p.errors } : { errors: p.errors.length ? p.errors : ['Tablo okunamadı.'] };
  }, [histText]);
  const applyHistory = (useGeometric: boolean) => {
    if (!hist || !('assets' in hist)) return;
    const m = hist.assets.length;
    setSt({
      ...st,
      assets: hist.assets.map((a) => ({ name: a.name, mu: useGeometric ? a.annualGeometric : a.annualMean, sigma: a.annualVol })),
      corr: hist.correlation,
      weights: Array(m).fill(1 / m),
    });
    setHistNote(`${hist.frequency} ${fmtNum(hist.years, 1)} yıllık geçmiş veriden hesaplandı (${useGeometric ? 'bileşik' : 'aritmetik'} getiri). Geçmiş getiri geleceğin garantisi değildir; beklentileri gözden geçirin.`);
    setHistOpen(false);
  };

  const pts = (ws: number[]) => ws.map((x) => fmtPct(x, 1)).join(' · ');
  return (
    <div className="page">
      <PageHead
        title="Portföy riski (ortalama–varyans)"
        sub="Varlıkların beklenen getiri, oynaklık ve korelasyonlarından portföy riskini hesaplar; en düşük riskli ve en iyi getiri/risk oranlı (Sharpe) dağılımı bulur."
        actions={
          <>
            <button className="btn ghost" onClick={() => setHistOpen(true)}>Geçmiş fiyatlardan hesapla</button>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => exportTablesExcel('Portföy riski.xlsx', [
              { name: 'Varlıklar', columns: ['Varlık', 'Beklenen getiri', 'Oynaklık', 'Benim ağırlığım', 'En düşük risk', 'En yüksek Sharpe'],
                rows: st.assets.map((a, i) => [a.name, a.mu, a.sigma, w[i], mv[i], ms[i]]) },
              { name: 'Korelasyon', columns: ['', ...st.assets.map((a) => a.name)], rows: st.assets.map((a, i) => [a.name, ...st.corr[i]]) },
              { name: 'Etkin sınır', columns: ['Risk', 'Getiri', ...st.assets.map((a) => a.name)], rows: front.map((p) => [p.sigma, p.mu, ...p.w]) },
            ])}>Excel</button>
            <button className="btn" onClick={() => onSave('portfoy-risk', `Portföy (${n} varlık)`,
              `Getiri ${fmtPct(mine.mu)} · risk ${fmtPct(mine.sigma)} · Sharpe ${fmtNum(mine.sharpe ?? NaN, 2)}`, st)}>Arşive kaydet</button>
          </>
        }
      />
      {histNote && <Callout tone="info">{histNote}</Callout>}
      {histOpen && (
        <Modal title="Geçmiş fiyat verisinden getiri, oynaklık ve korelasyon" wide onClose={() => setHistOpen(false)}
          actions={<>
            <button className="btn ghost" onClick={() => setHistOpen(false)}>Vazgeç</button>
            <button className="btn" disabled={!hist || !('assets' in hist)} onClick={() => applyHistory(false)}>Aritmetik getiriyle aktar</button>
            <button className="btn primary" disabled={!hist || !('assets' in hist)} onClick={() => applyHistory(true)}>Bileşik getiriyle aktar</button>
          </>}>
          <p className="muted small">
            İlk sütun tarih, diğerleri varlıkların <b>kapanış fiyatı</b> (veya endeks değeri). Başlık satırında varlık adları olsun; Excel'den kopyalayıp yapıştırabilirsiniz.
            Günlük, haftalık veya aylık veri otomatik tanınır. Mevcut varlık tablosu bu verilerle değiştirilir.
          </p>
          <textarea className="mono data-area" rows={9} value={histText} onChange={(e) => setHistText(e.target.value)}
            placeholder={'Tarih;BIST100;Altın;USDTRY\n31.01.2025;9850;3050;35,6\n28.02.2025;9620;3120;36,4\n...'} />
          {hist?.errors.map((e) => <div key={e} className="expr-err">{e}</div>)}
          {hist && 'assets' in hist && (
            <div className="table-wrap">
              <p className="small">{hist.frequency} veri · {fmtNum(hist.years, 2)} yıl · yılda {hist.periodsPerYear} dönem</p>
              {hist.years < 2 && <Callout tone="warn">Veri {fmtNum(hist.years, 1)} yıl; kısa dönemden yıllıklaştırılan getiri ve oynaklık güvenilir değildir. En az 2–3 yıllık veri önerilir.</Callout>}
              <table className="data">
                <thead><tr><th>Varlık</th><th>Gözlem</th><th>Yıllık getiri (aritmetik)</th><th>Yıllık bileşik getiri</th><th>Yıllık oynaklık</th><th>En büyük düşüş</th></tr></thead>
                <tbody>
                  {hist.assets.map((a) => (
                    <tr key={a.name}><td>{a.name}</td><td>{a.observations}</td><td>{fmtPct(a.annualMean)}</td><td>{fmtPct(a.annualGeometric)}</td><td>{fmtPct(a.annualVol)}</td><td className="neg">{fmtPct(-a.maxDrawdown)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
      <section className="panel">
        <h3>Varlıklar ve portföyüm</h3>
        <div className="table-wrap">
          <table className="data edit">
            <thead><tr><th>Varlık</th><th>Beklenen yıllık getiri</th><th>Yıllık oynaklık</th><th>Ağırlığım</th><th>Normalize</th><th /></tr></thead>
            <tbody>
              {st.assets.map((a, i) => (
                <tr key={i}>
                  <td><input value={a.name} onChange={(e) => setAsset(i, { name: e.target.value })} /></td>
                  <td><PctInput value={a.mu} onChange={(v) => setAsset(i, { mu: v })} /></td>
                  <td><PctInput value={a.sigma} min={0} onChange={(v) => setAsset(i, { sigma: Math.max(0, v) })} /></td>
                  <td><PctInput value={st.weights[i]} min={0} onChange={(v) => setSt({ ...st, weights: st.weights.map((x, k) => (k === i ? Math.max(0, v) : x)) })} /></td>
                  <td>{fmtPct(w[i], 1)}</td>
                  <td>{n > 2 && <button className="btn icon" onClick={() => removeAsset(i)}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row gap wrap">
          <button className="btn ghost sm" onClick={addAsset}>+ Varlık ekle</button>
          <Field label="Risksiz getiri (Sharpe için)" help="Varsayılan: mevduatın net getirisi"><PctInput value={st.rf} onChange={(v) => setSt({ ...st, rf: v })} /></Field>
          <Field label="Portföy değeri"><NumInput value={st.value} min={0} suffix="₺" onChange={(v) => setSt({ ...st, value: v })} /></Field>
        </div>
        <h3>Korelasyon matrisi</h3>
        <div className="table-wrap">
          <table className="data corr">
            <thead><tr><th /> {st.assets.map((a, j) => <th key={j}>{a.name}</th>)}</tr></thead>
            <tbody>
              {st.assets.map((a, i) => (
                <tr key={i}>
                  <td><b>{a.name}</b></td>
                  {st.assets.map((_, j) => (
                    <td key={j} className={i === j ? 'diag' : ''}>
                      {i === j ? '1' : j > i
                        ? <NumInput value={st.corr[i][j]} digits={2} min={-1} max={1} width={80} onChange={(v) => setCorr(i, j, v)} />
                        : <span className="muted">{fmtNum(st.corr[i][j], 2)}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!corrOk && <Callout tone="bad">Korelasyonlar −1 ile 1 arasında ve simetrik olmalı.</Callout>}
      </section>

      <div className="tiles">
        <Tile label="Portföyümün beklenen getirisi" value={fmtPct(mine.mu)} />
        <Tile label="Portföyümün riski (σ)" value={fmtPct(mine.sigma)} sub="Yıllık standart sapma" />
        <Tile label="Sharpe oranı" value={fmtNum(mine.sharpe ?? NaN, 3)} sub={`Risksiz ${fmtPct(st.rf)} üzeri getiri / risk`} />
        {(() => {
          const v = parametricVaR(mine.mu, mine.sigma, st.value);
          const worst = mine.mu - 1.6448536 * mine.sigma;
          return (
            <Tile label="Riske maruz değer (%95, 1 yıl)" value={fmtTL(v)} tone={v > 0 ? 'bad' : 'neutral'}
              sub={v > 0
                ? 'Normal dağılım varsayımıyla 20 yılda 1 aşılabilecek nominal kayıp'
                : `%95 olasılıkla nominal kayıp yok (en kötü %5'te getiri ${fmtPct(worst)}); enflasyon karşısında reel kayıp yine olabilir`} />
          );
        })()}
      </div>

      <div className="two-col">
        <div>
          <h3>Etkin sınır</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={340}>
              <ScatterChart margin={{ top: 10, right: 16, left: 8, bottom: 10 }}>
                <CartesianGrid stroke="var(--grid)" />
                <XAxis type="number" dataKey="x" name="Risk" tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} domain={[0, 'auto']} label={{ value: 'Risk (σ)', position: 'insideBottom', offset: -4, fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis type="number" dataKey="y" name="Getiri" tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={50} domain={['auto', 'auto']} />
                <ZAxis range={[60, 60]} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [`%${fmtNum(v, 2)}`, n]} />
                <Legend />
                <Scatter isAnimationActive={false} name="Etkin sınır" data={front.map((p) => ({ x: p.sigma * 100, y: p.mu * 100 }))} fill="var(--accent)" line={{ stroke: 'var(--accent)', strokeWidth: 2 }} shape={() => <g />} />
                <Scatter isAnimationActive={false} name="Varlıklar" data={st.assets.map((a) => ({ x: a.sigma * 100, y: a.mu * 100, name: a.name }))} fill="var(--muted)" />
                <Scatter isAnimationActive={false} name="Portföyüm" data={[{ x: mine.sigma * 100, y: mine.mu * 100 }]} fill="var(--accent-2)" shape="diamond" />
                <Scatter isAnimationActive={false} name="En düşük risk" data={[{ x: mvS.sigma * 100, y: mvS.mu * 100 }]} fill="var(--good)" shape="triangle" />
                <Scatter isAnimationActive={false} name="En yüksek Sharpe" data={[{ x: msS.sigma * 100, y: msS.mu * 100 }]} fill="var(--bad)" shape="star" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div>
          <h3>Önerilen dağılımlar</h3>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Varlık</th><th>Portföyüm</th><th>En düşük risk</th><th>En yüksek Sharpe</th></tr></thead>
              <tbody>
                {st.assets.map((a, i) => (
                  <tr key={i}><td>{a.name}</td><td>{fmtPct(w[i], 1)}</td><td>{fmtPct(mv[i], 1)}</td><td>{fmtPct(ms[i], 1)}</td></tr>
                ))}
                <tr><td><b>Getiri</b></td><td>{fmtPct(mine.mu)}</td><td>{fmtPct(mvS.mu)}</td><td>{fmtPct(msS.mu)}</td></tr>
                <tr><td><b>Risk (σ)</b></td><td>{fmtPct(mine.sigma)}</td><td>{fmtPct(mvS.sigma)}</td><td>{fmtPct(msS.sigma)}</td></tr>
                <tr><td><b>Sharpe</b></td><td>{fmtNum(mine.sharpe ?? NaN, 3)}</td><td>{fmtNum(mvS.sharpe ?? NaN, 3)}</td><td>{fmtNum(msS.sharpe ?? NaN, 3)}</td></tr>
              </tbody>
            </table>
          </div>
          <div className="row gap wrap" style={{ marginTop: 8 }}>
            <button className="btn ghost sm" onClick={() => setSt({ ...st, weights: mv.map((x) => Number(x.toFixed(4))) })}>Portföyüme "en düşük risk"i uygula</button>
            <button className="btn ghost sm" onClick={() => setSt({ ...st, weights: ms.map((x) => Number(x.toFixed(4))) })}>"En yüksek Sharpe"ı uygula</button>
          </div>
          <p className="muted small">Açığa satış yok: ağırlıklar 0 ile %100 arası. {pts(ms)}</p>
        </div>
      </div>
      <details className="method">
        <summary>Yöntem</summary>
        <ul>
          <li>Portföy getirisi μₚ = Σ wᵢμᵢ; riski σₚ = √(wᵀΣw), Σᵢⱼ = ρᵢⱼσᵢσⱼ.</li>
          <li>Çeşitlendirme: korelasyon 1'den küçükse portföy riski, varlık risklerinin ağırlıklı ortalamasından düşüktür.</li>
          <li>Etkin sınır: her risk düzeyinde en yüksek getiriyi veren dağılımlar (izdüşümlü gradyan ile çözülür).</li>
          <li>VaR (parametrik): getirilerin normal dağıldığı varsayımıyla 1 yılda %95 güvenle aşılmayacak kayıp; uç olaylar (kriz) için iyimserdir.</li>
          <li>Beklenen getiri ve korelasyonlar tahmindir; "Geçmiş fiyatlardan hesapla" ile geçmiş veriden tahmin edilebilir, ancak geçmiş getiri geleceğin garantisi değildir.</li>
        </ul>
      </details>
      <Disclaimer />
    </div>
  );
}
