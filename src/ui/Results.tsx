import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Metrics, priceIndex, Project, ProjectAnalysis, ratePaths } from '../engine';
import { Callout, Tile } from './components';
import { IncentiveResults, MonthlyResults } from './ResultsExtra';
import { fmtNum, fmtPct, fmtTL, fmtYears } from './format';

const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));

export function Results({ project: p, a }: { project: Project; a: ProjectAnalysis }) {
  const [view, setView] = useState<'proje' | 'ozkaynak'>('proje');
  const [money, setMoney] = useState<'reel' | 'nominal'>('reel');
  const useEquity = view === 'ozkaynak' && !!a.equity;
  const series = useEquity ? a.equity! : a.project;
  const metrics: Metrics = useEquity ? a.equityMetrics! : a.projectMetrics;
  const cumDisc = useEquity ? a.equityDiscountedCumulative! : a.discountedCumulative;
  const eco = p.economy;
  const baseIrr = eco.marrBasis === 'reel' ? metrics.irrReal : metrics.irrNominal;
  const flows = money === 'reel' ? series.real : series.nominal;
  const idx = priceIndex(eco.inflation, series.nominal.length - 1);
  const rates = ratePaths(eco, series.nominal.length - 1);

  const chartData = flows.map((v, t) => ({ yil: t, akis: v, kumulatif: cumDisc[t] }));

  return (
    <div className="results">
      <div className={'verdict ' + (a.decision.feasible ? 'good' : 'bad')}>
        <div className="verdict-icon">{a.decision.feasible ? '✓' : '✕'}</div>
        <div>
          <div className="verdict-title">{a.decision.headline}</div>
          <ul>{a.decision.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      </div>
      {a.decision.warnings.map((w) => <Callout key={w} tone="warn">{w}</Callout>)}

      <div className="row gap wrap toolbar">
        {a.equity && (
          <div className="seg">
            <button className={view === 'proje' ? 'on' : ''} onClick={() => setView('proje')}>Proje bakışı</button>
            <button className={view === 'ozkaynak' ? 'on' : ''} onClick={() => setView('ozkaynak')}>Özkaynak (kredili)</button>
          </div>
        )}
        <div className="seg">
          <button className={money === 'reel' ? 'on' : ''} onClick={() => setMoney('reel')}>Bugünkü fiyatlarla (reel)</button>
          <button className={money === 'nominal' ? 'on' : ''} onClick={() => setMoney('nominal')}>Cari fiyatlarla (nominal)</button>
        </div>
      </div>

      <div className="tiles">
        <Tile label={a.tax ? 'Vergi sonrası NPV' : 'Net bugünkü değer (NPV)'} value={fmtTL(metrics.npv)} tone={metrics.npv >= 0 ? 'good' : 'bad'}
          sub={`${eco.marrBasis === 'reel' ? 'Reel' : 'Nominal'} MARR ${fmtPct(eco.marr)} ile`} />
        {a.tax && !useEquity && (
          <Tile label="Vergi öncesi NPV" value={fmtTL(a.preTaxNpv)}
            sub={a.inflationShieldLoss ? `Enflasyonun vergi kalkanına etkisi: −${fmtTL(a.inflationShieldLoss)}` : 'Vergi etkisi hariç'} />
        )}
        <Tile label={eco.marrBasis === 'reel' ? 'Reel IRR' : 'Nominal IRR'} value={fmtPct(baseIrr.value)}
          tone={baseIrr.value === null ? 'neutral' : baseIrr.value >= eco.marr ? 'good' : 'bad'}
          sub={eco.marrBasis === 'reel' ? `Nominal IRR ${fmtPct(metrics.irrNominal.value)}` : `Reel IRR ${fmtPct(metrics.irrReal.value)}`} />
        <Tile label="Yıllık eşdeğer (EAW)" value={fmtTL(metrics.eaw)} sub={eco.marrBasis === 'reel' ? 'yıllık, bugünkü fiyatlarla' : 'yıllık, nominal'} />
        <Tile label="MIRR" value={fmtPct(metrics.mirr)} sub="Yeniden yatırım oranı = MARR" />
        {metrics.bcRatio !== null && <Tile label={a.tax ? 'Fayda / maliyet (vergi öncesi)' : 'Fayda / maliyet (B/C)'} value={fmtNum(metrics.bcRatio)} tone={metrics.bcRatio >= 1 ? 'good' : 'bad'} />}
        {useEquity && a.loanTl && (
          <Tile label={`Kredinin TL efektif maliyeti (${p.financing.loan.currency})`} value={fmtPct(a.loanTl.effectiveTlCost)}
            sub={`Döviz cinsinden ${fmtPct(a.loan?.effectiveAnnualCost ?? null)} · kur farkı ${fmtTL(a.loanTl.fxDiff.reduce((s, x) => s + x, 0))}`} />
        )}
        <Tile label="İskontolu geri ödeme" value={fmtYears(metrics.paybackDiscounted)} sub={`Basit (reel): ${fmtYears(metrics.paybackSimple)}`} />
      </div>

      <h3>Nakit akışı ve iskontolu kümülatif değer</h3>
      <div className="chart">
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="yil" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={64} />
            <Tooltip
              formatter={(v: number, name: string) => [fmtTL(v), name]}
              labelFormatter={(l) => `${l}. yıl`}
              contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }}
            />
            <Legend />
            <ReferenceLine y={0} stroke="var(--muted)" />
            <Bar isAnimationActive={false} dataKey="akis" name={`Yıllık net akış (${money})`} fill="var(--accent)" radius={[3, 3, 0, 0]} />
            <Line isAnimationActive={false} dataKey="kumulatif" name="İskontolu kümülatif (NPV birikimi)" stroke="var(--accent-2)" strokeWidth={2.5} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <h3>Yıllık nakit akışı tablosu</h3>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Yıl</th>
              <th>Fiyat endeksi</th>
              {!useEquity && <><th>Yatırım</th><th>Gelir</th><th>Gider</th><th>Kalıntı</th></>}
              {!useEquity && a.tax && <><th>Amortisman</th><th>Vergi matrahı</th><th>Vergi</th></>}
              {useEquity && <th>Kredi akışı</th>}
              {useEquity && a.equityTax && <><th>Faiz + masraf gideri</th>{a.loanTl && <th>Kur farkı gideri</th>}<th>Vergi matrahı</th><th>Vergi</th></>}
              <th>Net (nominal)</th>
              <th>Net (reel)</th>
              <th>İskonto oranı</th>
              <th>İskontolu kümülatif</th>
            </tr>
          </thead>
          <tbody>
            {series.nominal.map((v, t) => (
              <tr key={t}>
                <td>{t}</td>
                <td>{fmtNum(idx[t], 3)}</td>
                {!useEquity && (
                  <>
                    <td>{fmtTL(a.byCategory.yatirim[t])}</td>
                    <td>{fmtTL(a.byCategory.gelir[t])}</td>
                    <td>{fmtTL(a.byCategory.gider[t])}</td>
                    <td>{fmtTL(a.byCategory.kalinti[t])}</td>
                  </>
                )}
                {!useEquity && a.tax && (
                  <>
                    <td>{fmtTL(a.tax.depreciation[t])}</td>
                    <td>{fmtTL(a.tax.taxable[t])}</td>
                    <td>{fmtTL(-a.tax.tax[t])}</td>
                  </>
                )}
                {useEquity && <td>{fmtTL(v - (a.preTax.nominal[t] ?? 0) + (a.equityTax?.tax[t] ?? 0))}</td>}
                {useEquity && a.equityTax && (
                  <>
                    <td>{fmtTL(a.equityTax.interest[t])}</td>
                    {a.loanTl && <td>{fmtTL(a.equityTax.fxDiff[t])}</td>}
                    <td>{fmtTL(a.equityTax.taxable[t])}</td>
                    <td>{fmtTL(-a.equityTax.tax[t])}</td>
                  </>
                )}
                <td className={v < 0 ? 'neg' : ''}>{fmtTL(v)}</td>
                <td className={series.real[t] < 0 ? 'neg' : ''}>{fmtTL(series.real[t])}</td>
                <td>{t === 0 ? '—' : fmtPct(eco.marrBasis === 'reel' ? rates.real[t - 1] : rates.nominal[t - 1], 1)}</td>
                <td className={cumDisc[t] < 0 ? 'neg' : ''}>{fmtTL(cumDisc[t])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <IncentiveResults a={a} equity={useEquity} />
      {!useEquity && <MonthlyResults project={p} a={a} />}

      <details className="method">
        <summary>Hesaplama yöntemi ve formüller</summary>
        <ul>
          <li><b>Nominal tutar:</b> Nₜ = A · Iₜ · (1+e)ᵗ, burada Iₜ = Π(1+fₖ) fiyat endeksi, e reel ek artış.</li>
          <li><b>Reel tutar:</b> Rₜ = Nₜ / Iₜ (bugünkü fiyatlarla).</li>
          <li><b>NPV:</b> Σ Nₜ / Π(1+iₖ) = Σ Rₜ / Π(1+rₖ), (1+iₖ) = (1+rₖ)(1+fₖ). İki yol aynı sonucu verir; program bunu kontrol eder (fark: {fmtTL(a.npvRealCheck - a.projectMetrics.npv, true)}).</li>
          <li><b>IRR:</b> NPV(r) = 0 denkleminin -%99…%10.000 aralığındaki tüm kökleri taranır; birden çok kök varsa uyarı verilir.</li>
          <li><b>EAW:</b> NPV · (A/P, MARR, n). <b>MIRR:</b> negatif akışlar MARR ile bugüne, pozitif akışlar MARR ile vade sonuna taşınır.</li>
          <li><b>B/C:</b> BD(gelir) / [BD(yatırım) + BD(gider) − BD(kalıntı)].</li>
          <li>{(eco.timing ?? 'yil-sonu') === 'yil-sonu'
            ? 'Nakit akışları yıl sonunda gerçekleşir kabul edilir (dönem sonu varsayımı).'
            : `Yıllık tekrarlayan kalemler ${eco.timing === 'aylik' ? 'aylara eşit dağıtılır: yıl sonu eşdeğeri = tutar × (1/12)Σ(1+iₜ)^((12−m)/12)' : 'yıl ortasında gerçekleşir: yıl sonu eşdeğeri = tutar × (1+iₜ)^0,5'}; tabloda bu eşdeğerler gösterilir. Vergi, yatırım ve kalıntı yıl sonundadır. IRR aylık seriden hesaplanır.`}</li>
          {a.tax && (
            <>
              <li><b>Vergi:</b> Matrahₜ = Gelirₜ − Giderₜ − Amortismanₜ + Satış kazancıₜ; Vergiₜ = T · Matrahₜ ({p.tax!.lossPolicy === 'hemen' ? 'zarar hemen mahsup' : `zarar ${p.tax!.carryYears} yıl devreder`}).</li>
              <li><b>Amortisman:</b> varlık edinildiği yılı izleyen yıldan itibaren, {p.tax!.indexDepreciation ? 'fiyat endeksiyle güncellenmiş' : 'tarihî'} maliyet üzerinden.</li>
              <li><b>Vergi sonrası akış:</b> vergi öncesi akış − vergi. Kredili bakışta faiz ve kredi masrafları da matrahtan düşülür.</li>
            </>
          )}
        </ul>
      </details>
    </div>
  );
}
