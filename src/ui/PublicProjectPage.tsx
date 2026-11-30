import { useState } from 'react';
import { costEffectiveness, DO_NOTHING, incrementalBC, PublicAlt } from '../engine';
import type { SaveFn } from './archive';
import { Callout, Field, NumInput, PageHead, PctInput, Tile } from './components';
import { fmtNum, fmtTL, uid } from './format';
import { exportTablesExcel } from './report';

export interface PublicState {
  rate: number;
  allowDoNothing: boolean;
  effectLabel: string;
  alts: PublicAlt[];
}

const sample = (): PublicState => ({
  rate: 0.05,
  allowDoNothing: true,
  effectLabel: 'önlenen kaza / yıl',
  alts: [
    { id: uid(), name: 'Kavşak düzenlemesi', initialCost: 40_000_000, annualOM: 800_000, annualBenefit: 6_500_000, benefitGrowth: 0.02, annualDisbenefit: 300_000, salvage: 0, life: 20, effectiveness: 18 },
    { id: uid(), name: 'Köprülü kavşak', initialCost: 120_000_000, annualOM: 2_000_000, annualBenefit: 14_000_000, benefitGrowth: 0.02, annualDisbenefit: 900_000, salvage: 10_000_000, life: 30, effectiveness: 35 },
    { id: uid(), name: 'Sinyalizasyon', initialCost: 9_000_000, annualOM: 600_000, annualBenefit: 2_100_000, benefitGrowth: 0.02, annualDisbenefit: 0, salvage: 0, life: 10, effectiveness: 9 },
  ],
});

export function PublicProjectPage({ initial, onSave }: { initial?: PublicState; onSave: SaveFn }) {
  const [st, setSt] = useState<PublicState>(() => initial ?? sample());
  const set = (patch: Partial<PublicState>) => setSt({ ...st, ...patch });
  const setAlt = (k: number, patch: Partial<PublicAlt>) => set({ alts: st.alts.map((a, j) => (j === k ? { ...a, ...patch } : a)) });
  const r = incrementalBC(st.alts, st.rate, st.allowDoNothing);
  const ce = costEffectiveness(st.alts, st.rate);
  const consistent = r.winner === r.npvWinner;
  const ratio = (v: number | null) => (v === null ? '—' : fmtNum(v, 3));

  const exportExcel = () => exportTablesExcel('Kamu projesi fayda-maliyet.xlsx', [
    {
      name: 'Seçenekler', columns: ['Seçenek', 'BD fayda', 'BD dezavantaj', 'BD maliyet', 'NBD', 'Klasik B/C', 'Değiştirilmiş B/C', 'YE maliyet', 'YE net fayda', 'YE net'],
      rows: r.evals.map((e) => [e.name, e.pwBenefit, e.pwDisbenefit, e.pwCost, e.npv, e.bcConventional, e.bcModified, e.awCost, e.awNetBenefit, e.awNet]),
    },
    { name: 'Artımsal', columns: ['Savunan', 'Meydan okuyan', 'ΔB (YE)', 'ΔC (YE)', 'ΔB/ΔC', 'Seçilen'], rows: r.steps.map((s) => [s.defender, s.challenger, s.dB, s.dC, s.ratio, s.winner]) },
    { name: 'Maliyet etkinlik', columns: ['Seçenek', 'YE maliyet', `Etki (${st.effectLabel})`, 'Ortalama oran', 'Artımsal oran', 'Durum'], rows: ce.map((c) => [c.name, c.awCost, c.effect, c.cer, c.icer, c.status]) },
  ]);

  return (
    <div className="page">
      <PageHead
        title="Kamu projeleri: fayda–maliyet"
        sub="Yol, köprü, sağlık, çevre gibi kamu yatırımlarında topluma sağlanan faydalar ile kamunun maliyetlerini sosyal iskonto oranıyla karşılaştırır; birbirini dışlayan seçenekleri artımsal B/C ile seçer."
        actions={
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={exportExcel}>Excel</button>
            <button className="btn" onClick={() => onSave('kamu', `Kamu projesi · ${st.alts.length} seçenek`, `Seçilen: ${r.winner}`, st)}>Arşive kaydet</button>
          </>
        }
      />
      <div className="row gap wrap panel-gap">
        <Field label="Sosyal iskonto oranı (reel)" help="Kamu yatırımlarında kullanılan reel oran; tutarlar bugünkü fiyatlarla girilir.">
          <PctInput value={st.rate} min={0} onChange={(v) => set({ rate: v })} />
        </Field>
        <Field label="Etki ölçüsü (isteğe bağlı)" help="Parasal olmayan fayda birimi, maliyet etkinlik için">
          <input value={st.effectLabel} onChange={(e) => set({ effectLabel: e.target.value })} />
        </Field>
        <label className="toggle"><input type="checkbox" checked={st.allowDoNothing} onChange={(e) => set({ allowDoNothing: e.target.checked })} /><span>"Hiçbir şey yapmama" bir seçenek</span></label>
      </div>

      <section className="panel">
        <h2>Seçenekler (bugünkü fiyatlarla, yıllık tutarlar)</h2>
        <div className="table-wrap">
          <table className="data edit">
            <thead>
              <tr>
                <th>Seçenek</th><th>İlk yatırım</th><th>İşletme–bakım / yıl</th><th>Kullanıcı faydası / yıl</th><th>Fayda artışı</th>
                <th>Dezavantaj / yıl</th><th>Kurtarma değeri</th><th>Ömür (yıl)</th><th>Etki / yıl</th><th />
              </tr>
            </thead>
            <tbody>
              {st.alts.map((a, k) => (
                <tr key={a.id}>
                  <td><input value={a.name} onChange={(e) => setAlt(k, { name: e.target.value })} /></td>
                  <td><NumInput value={a.initialCost} min={0} width={130} onChange={(v) => setAlt(k, { initialCost: v })} /></td>
                  <td><NumInput value={a.annualOM} min={0} width={120} onChange={(v) => setAlt(k, { annualOM: v })} /></td>
                  <td><NumInput value={a.annualBenefit} min={0} width={120} onChange={(v) => setAlt(k, { annualBenefit: v })} /></td>
                  <td><PctInput value={a.benefitGrowth} width={80} onChange={(v) => setAlt(k, { benefitGrowth: v })} /></td>
                  <td><NumInput value={a.annualDisbenefit} min={0} width={110} onChange={(v) => setAlt(k, { annualDisbenefit: v })} /></td>
                  <td><NumInput value={a.salvage} min={0} width={110} onChange={(v) => setAlt(k, { salvage: v })} /></td>
                  <td><NumInput value={a.life} min={1} max={100} width={70} onChange={(v) => setAlt(k, { life: Math.max(1, Math.round(v)) })} /></td>
                  <td><NumInput value={a.effectiveness} min={0} digits={1} width={80} onChange={(v) => setAlt(k, { effectiveness: v })} /></td>
                  <td>{st.alts.length > 1 && <button className="btn icon" onClick={() => set({ alts: st.alts.filter((_, j) => j !== k) })}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn ghost sm" onClick={() => set({ alts: [...st.alts, { id: uid(), name: `Seçenek ${st.alts.length + 1}`, initialCost: 0, annualOM: 0, annualBenefit: 0, benefitGrowth: 0, annualDisbenefit: 0, salvage: 0, life: 20, effectiveness: 0 }] })}>+ Seçenek ekle</button>
        <p className="muted small">
          <b>Fayda:</b> kullanıcıların kazancı (zaman tasarrufu, kaza ve sağlık maliyetinden kaçınma, işletme tasarrufu). <b>Dezavantaj:</b> toplumun
          bir kesimine yüklenen olumsuz etki (gürültü, kamulaştırma, inşaat sırasında gecikme). <b>Maliyet:</b> kamunun (sponsorun) harcamaları.
        </p>
      </section>

      <div className="tiles">
        <Tile label="Artımsal B/C ile seçilen" value={r.winner} tone={r.winner === DO_NOTHING ? 'bad' : 'good'} />
        <Tile label="En yüksek net yıllık eşdeğer" value={r.npvWinner} tone={consistent ? 'good' : 'bad'} sub={consistent ? 'iki yöntem aynı seçeneği gösteriyor' : 'yöntemler farklı sonuç verdi — girdileri kontrol edin'} />
      </div>

      <h2>Seçeneklerin değerlendirmesi</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Seçenek</th><th>BD fayda</th><th>BD dezavantaj</th><th>BD maliyet</th><th>Net bugünkü değer</th><th>Klasik B/C</th><th>Değiştirilmiş B/C</th><th>B/(C + D)</th><th>YE maliyet</th><th>YE net fayda</th></tr>
          </thead>
          <tbody>
            {r.evals.map((e) => (
              <tr key={e.id} className={e.name === r.winner ? 'best-row' : ''}>
                <td><b>{e.name}</b></td><td>{fmtTL(e.pwBenefit)}</td><td>{fmtTL(e.pwDisbenefit)}</td><td>{fmtTL(e.pwCost)}</td>
                <td className={e.npv < 0 ? 'neg' : 'pos'}>{fmtTL(e.npv)}</td>
                <td className={(e.bcConventional ?? 0) < 1 ? 'neg' : 'pos'}>{ratio(e.bcConventional)}</td>
                <td>{ratio(e.bcModified)}</td><td>{ratio(e.bcDisbenefitAsCost)}</td>
                <td>{fmtTL(e.awCost)}</td><td>{fmtTL(e.awNetBenefit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Farklı ömürlü seçenekler yıllık eşdeğerle (YE) karşılaştırılır. Dezavantajların payda mı (faydadan düşülerek) yoksa paydada mı (maliyete
        eklenerek) yer aldığı oranın değerini değiştirir ama kabul/ret kararını değiştirmez; bu yüzden üç oran birlikte gösterilir.
      </p>

      <h2>Artımsal fayda–maliyet analizi</h2>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Savunan</th><th>Meydan okuyan</th><th>Δ Fayda (YE)</th><th>Δ Maliyet (YE)</th><th>ΔB/ΔC</th><th>Seçilen</th></tr></thead>
          <tbody>
            {r.steps.map((s, k) => (
              <tr key={k}><td>{s.defender}</td><td>{s.challenger}</td><td>{fmtTL(s.dB)}</td><td>{fmtTL(s.dC)}</td>
                <td className={(s.ratio ?? 0) >= 1 ? 'pos' : 'neg'}>{ratio(s.ratio)}</td><td><b>{s.winner}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <Callout>
        <b>Neden artımsal?</b> Tek tek B/C ≥ 1 olan birden fazla seçenekten en yüksek B/C'li olanı seçmek yanlış olabilir. Seçenekler
        maliyete göre sıralanır; daha pahalı seçeneğe geçmek için <i>ek</i> maliyetin <i>ek</i> faydayla karşılanması (ΔB/ΔC ≥ 1) gerekir.
        Doğru uygulandığında sonuç, net bugünkü değeri en yüksek seçenekle aynıdır.
      </Callout>

      {ce.length > 0 && (
        <>
          <h2>Maliyet etkinlik ({st.effectLabel})</h2>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Seçenek</th><th>YE maliyet</th><th>Etki</th><th>Ortalama: maliyet / etki</th><th>Artımsal (ICER)</th><th>Durum</th></tr></thead>
              <tbody>
                {ce.map((c) => (
                  <tr key={c.name} className={c.status === 'etkin' ? '' : 'infeasible'}>
                    <td>{c.name}</td><td>{fmtTL(c.awCost)}</td><td>{fmtNum(c.effect, 1)}</td><td>{fmtTL(c.cer)}</td>
                    <td>{c.icer === null ? '—' : fmtTL(c.icer)}</td><td>{c.status === 'etkin' ? 'etkin' : 'baskın olunan (daha pahalı, daha az etkili)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Artımsal oran, bir üst seçeneğe geçmenin ek etki başına ek maliyetidir. Karar verici bir birim etki için ödemeye razı olduğu
            tutarı (ör. önlenen bir kazanın değeri) bu oranla karşılaştırır.
          </p>
        </>
      )}
    </div>
  );
}
