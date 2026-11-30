import { Area, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Project, ProjectAnalysis } from '../engine';
import { Callout, Tile } from './components';
import { fmtPct, fmtTL } from './format';

const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));

const TIMING_LABEL = { 'yil-sonu': 'yıl sonu', 'yil-ortasi': 'yıl ortası', aylik: 'aylara eşit dağılım' } as const;

/** Teşviklerin NPV'ye katkısı ve yıllık teşvik akışları */
export function IncentiveResults({ a, equity }: { a: ProjectAnalysis; equity: boolean }) {
  const ia = a.incentiveAnalysis;
  if (!ia) return null;
  const f = ia.flows;
  const useEq = equity && ia.equityNpvWith !== undefined;
  const withV = useEq ? ia.equityNpvWith! : ia.npvWith;
  const withoutV = useEq ? ia.equityNpvWithout! : ia.npvWithout;
  const years = f.taxSaving.map((_, t) => t);
  const rows: { label: string; v: (t: number) => number; show: boolean }[] = [
    { label: 'Vergi indirimi tasarrufu', v: (t) => f.taxSaving[t], show: f.taxSaving.some((x) => x) },
    { label: 'Kalan katkı tutarı (yıl sonu)', v: (t) => f.contributionLeft[t], show: f.contribution > 0 },
    { label: 'KDV ödeme / geri alma (istisna yoksa)', v: (t) => f.vat[t], show: f.vat.some((x) => x) },
    { label: 'Ödenen gümrük vergisi (yatırıma dahil)', v: (t) => -f.dutyPaid[t], show: f.dutyPaid.some((x) => x) },
    { label: 'SGK işveren hissesi desteği', v: (t) => f.sgk[t], show: f.sgk.some((x) => x) },
    { label: 'Hibe', v: (t) => f.grant[t], show: f.grant.some((x) => x) },
    { label: 'Faiz desteği (özkaynak akışında)', v: (t) => ia.interestSupport?.[t] ?? 0, show: !!ia.interestSupport?.some((x) => x) },
  ];
  return (
    <>
      <h3>Teşviklerin etkisi</h3>
      <div className="tiles">
        <Tile label={`Teşviksiz NPV${useEq ? ' (özkaynak)' : ''}`} value={fmtTL(withoutV)} tone={withoutV >= 0 ? 'good' : 'bad'} />
        <Tile label={`Teşvikli NPV${useEq ? ' (özkaynak)' : ''}`} value={fmtTL(withV)} tone={withV >= 0 ? 'good' : 'bad'} />
        <Tile label="Teşviklerin değeri" value={fmtTL(withV - withoutV)} tone="good" sub={f.contribution > 0 ? `Vergi indirimi katkı tutarı ${fmtTL(f.contribution)}` : undefined} />
      </div>
      {ia.parts.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Teşvik</th><th>Tek başına NPV katkısı</th>{ia.parts.some((x) => x.equityNpv !== undefined) && <th>Özkaynak NPV katkısı</th>}</tr></thead>
            <tbody>
              {ia.parts.map((x) => (
                <tr key={x.key}><td>{x.label}</td><td className={x.npv < 0 ? 'neg' : 'pos'}>{fmtTL(x.npv)}</td>
                  {ia.parts.some((y) => y.equityNpv !== undefined) && <td>{x.equityNpv === undefined ? '—' : fmtTL(x.equityNpv)}</td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        Tek başına katkı: teşviksiz duruma yalnız o teşvik eklendiğinde NPV'deki artış. Teşvikler birbirini etkileyebildiğinden (ör. vergi
        indirimi ile SGK desteğinin matraha etkisi) katkıların toplamı toplam değerden biraz farklı olabilir.
      </p>
      {rows.some((r) => r.show) && (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Yıllık teşvik akışları (nominal)</th>{years.map((t) => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>
              {rows.filter((r) => r.show).map((r) => (
                <tr key={r.label}><td>{r.label}</td>{years.map((t) => <td key={t} className={r.v(t) < 0 ? 'neg' : ''}>{r.v(t) ? fmtTL(r.v(t)) : '—'}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Callout tone="warn">
        Teşvik oranları (yatırıma katkı oranı, vergi indirim oranı, destek süreleri ve tavanları) yatırım teşvik belgesine, bölgeye
        ve yatırım türüne göre değişir; güncel mevzuattan ve belgenizden doğrulayın. Faiz desteği vergi dışı kabul edilmiştir.
      </Callout>
    </>
  );
}

/** Aylık kümülatif nakit, finansman ihtiyacı ve kesin IRR */
export function MonthlyResults({ project: p, a }: { project: Project; a: ProjectAnalysis }) {
  const m = a.monthly;
  const timing = p.economy.timing ?? 'yil-sonu';
  const data = m.cumulative.map((v, k) => ({ ay: k, v }));
  const step = m.flows.length > 240 ? 3 : 1;
  return (
    <>
      <h3>Aylık nakit akışı ve finansman ihtiyacı</h3>
      <div className="tiles">
        <Tile label="En yüksek finansman ihtiyacı" value={fmtTL(-Math.min(0, m.minCumulative))}
          sub={m.minCumulative < 0 ? `${m.minMonth}. ay (${Math.ceil(m.minMonth / 12) || 0}. yıl) · kümülatif nakdin en düşük noktası` : 'kümülatif nakit hiç eksiye düşmüyor'} />
        <Tile label="Nakit dengesine ulaşma" value={(() => { const k = m.cumulative.findIndex((v, i) => i > m.minMonth && v >= 0); return k < 0 ? 'ulaşmıyor' : `${k}. ay`; })()}
          sub="kümülatif (iskontosuz) nakit ≥ 0" />
        <Tile label="Aylık seriden IRR" value={fmtPct(p.economy.marrBasis === 'reel' ? m.irrReal : m.irrNominal)} sub={`${p.economy.marrBasis === 'reel' ? 'reel' : 'nominal'}, yıllık · zamanlama: ${TIMING_LABEL[timing]}`} />
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={step > 1 ? data.filter((_, k) => k % step === 0) : data} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="ay" tick={{ fill: 'var(--muted)', fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={64} />
            <Tooltip formatter={(v: number) => [fmtTL(v), 'Kümülatif nakit (nominal)']} labelFormatter={(l) => `${l}. ay`}
              contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
            <ReferenceLine y={0} stroke="var(--muted)" />
            <Area isAnimationActive={false} dataKey="v" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.15} strokeWidth={2} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="muted small">
        Vergi sonrası proje akışı, iskontosuz ve nominal. Yıllık kalemler seçilen zamanlamaya göre aylara yerleştirilir
        (Ekonomik ortam → Yıl içi zamanlama); yatırım, kalıntı ve vergi ilgili yılın sonunda yer alır. Aylık iskontoyla NPV
        {' '}{fmtTL(m.npv)} (yıllık hesapla fark {fmtTL(m.npv - a.projectMetrics.npv, true)}).
      </p>
    </>
  );
}
