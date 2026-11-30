import { defaultIncentives, Incentives, Project } from '../engine';
import { Callout, Field, NumInput, PctInput } from './components';

/** Proje düzenleyicideki "Teşvikler" adımı */
export function StepIncentives({ p, update }: { p: Project; update: (patch: Partial<Project>) => void }) {
  const inc: Incentives = p.incentives ?? { ...defaultIncentives(), enabled: false };
  const set = (patch: Partial<Incentives>) => update({ incentives: { ...inc, ...patch } });
  const taxOn = !!p.tax?.enabled;
  const loanOn = p.financing.enabled && p.financing.loan.principal > 0;
  const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
    <label className="toggle"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
  );

  return (
    <>
      <h2>Yatırım teşvikleri</h2>
      <p className="muted">
        Yatırım teşvik belgesindeki destekleri ekleyin; program teşvikli ve teşviksiz NPV'yi ve her teşvikin katkısını ayrı gösterir.
        Oranlar belgenize, bölgeye ve yatırım türüne göre değişir — belgenizdeki değerleri girin.
      </p>
      {Toggle({ on: inc.enabled, onChange: (v) => set({ enabled: v }), label: 'Bu projede teşvik / KDV etkisi hesaba katılsın' })}

      {inc.enabled && (
        <div className="incentive-list">
          <section className="panel">
            {Toggle({ on: inc.taxReduction.enabled, onChange: (v) => set({ taxReduction: { ...inc.taxReduction, enabled: v } }), label: 'İndirimli kurumlar vergisi' })}
            {inc.taxReduction.enabled && (
              <>
                <div className="grid">
                  <Field label="Yatırıma katkı oranı" help="Katkı tutarı = oran × yatırım tutarı; vergi indirimi bu tutara ulaşınca biter.">
                    <PctInput value={inc.taxReduction.contributionRate} min={0} onChange={(v) => set({ taxReduction: { ...inc.taxReduction, contributionRate: v } })} />
                  </Field>
                  <Field label="Vergi indirim oranı" help="Hesaplanan verginin indirilen kısmı (ör. %60 → %25 vergi %10'a iner).">
                    <PctInput value={inc.taxReduction.reductionRate} min={0} onChange={(v) => set({ taxReduction: { ...inc.taxReduction, reductionRate: Math.min(1, v) } })} />
                  </Field>
                </div>
                {Toggle({ on: inc.taxReduction.indexed, onChange: (v) => set({ taxReduction: { ...inc.taxReduction, indexed: v } }), label: 'Kalan katkı tutarı her yıl enflasyonla güncellensin (yeniden değerleme yaklaşımı)' })}
                {!taxOn && <p className="expr-err">Vergi indirimi için "Vergi ve amortisman" adımında vergiyi açın.</p>}
              </>
            )}
          </section>

          <section className="panel">
            {Toggle({ on: inc.vat.enabled, onChange: (v) => set({ vat: { ...inc.vat, enabled: v } }), label: 'Yatırım malı KDV\'si' })}
            {inc.vat.enabled && (
              <>
                <div className="grid">
                  <Field label="KDV oranı"><PctInput value={inc.vat.rate} min={0} onChange={(v) => set({ vat: { ...inc.vat, rate: v } })} /></Field>
                  <Field label="İstisna yoksa geri alma süresi" help="Ödenen KDV'nin indirim veya iade yoluyla geri alınması.">
                    <NumInput value={inc.vat.recoveryYears} min={0} max={20} suffix="yıl" onChange={(v) => set({ vat: { ...inc.vat, recoveryYears: Math.max(0, Math.round(v)) } })} />
                  </Field>
                </div>
                {Toggle({ on: inc.vat.exempt, onChange: (v) => set({ vat: { ...inc.vat, exempt: v } }), label: 'KDV istisnası var (teşvik belgesi)' })}
                <p className="muted small">Kalem tutarları KDV hariç girilir. İstisna yoksa KDV yatırım yılında ödenir, belirtilen süre sonra nominal olarak geri alınır; aradaki zaman değeri kaybı istisnanın değeridir.</p>
              </>
            )}
          </section>

          <section className="panel">
            {Toggle({ on: inc.customs.enabled, onChange: (v) => set({ customs: { ...inc.customs, enabled: v } }), label: 'İthal makine ve gümrük vergisi' })}
            {inc.customs.enabled && (
              <>
                <div className="grid">
                  <Field label="Yatırımdaki ithal makine payı"><PctInput value={inc.customs.importShare} min={0} onChange={(v) => set({ customs: { ...inc.customs, importShare: Math.min(1, v) } })} /></Field>
                  <Field label="Gümrük vergisi oranı"><PctInput value={inc.customs.dutyRate} min={0} onChange={(v) => set({ customs: { ...inc.customs, dutyRate: v } })} /></Field>
                </div>
                {Toggle({ on: inc.customs.exempt, onChange: (v) => set({ customs: { ...inc.customs, exempt: v } }), label: 'Gümrük vergisi muafiyeti var' })}
                <p className="muted small">Muafiyet yoksa vergi yatırım maliyetine eklenir ve amortismana tabi olur.</p>
              </>
            )}
          </section>

          <section className="panel">
            {Toggle({ on: inc.interestSupport.enabled, onChange: (v) => set({ interestSupport: { ...inc.interestSupport, enabled: v } }), label: 'Faiz desteği' })}
            {inc.interestSupport.enabled && (
              <>
                <div className="grid">
                  <Field label="Faizin karşılanan oranı"><PctInput value={inc.interestSupport.share} min={0} onChange={(v) => set({ interestSupport: { ...inc.interestSupport, share: Math.min(1, v) } })} /></Field>
                  <Field label="Destek süresi"><NumInput value={inc.interestSupport.years} min={0} suffix="yıl" onChange={(v) => set({ interestSupport: { ...inc.interestSupport, years: Math.max(0, Math.round(v)) } })} /></Field>
                  <Field label="Toplam destek tavanı" help="0 = tavansız (nominal TL)"><NumInput value={inc.interestSupport.cap} min={0} suffix="₺" onChange={(v) => set({ interestSupport: { ...inc.interestSupport, cap: Math.max(0, v) } })} /></Field>
                </div>
                {!loanOn && <p className="expr-err">Faiz desteği için "Finansman" adımında kredi tanımlayın.</p>}
              </>
            )}
          </section>

          <section className="panel">
            {Toggle({ on: inc.sgk.enabled, onChange: (v) => set({ sgk: { ...inc.sgk, enabled: v } }), label: 'SGK işveren hissesi desteği' })}
            {inc.sgk.enabled && (
              <div className="grid">
                <Field label="Yıllık destek tutarı" help="Bugünkü fiyatlarla; enflasyonla artar."><NumInput value={inc.sgk.annualAmount} min={0} suffix="₺" onChange={(v) => set({ sgk: { ...inc.sgk, annualAmount: Math.max(0, v) } })} /></Field>
                <Field label="Destek süresi"><NumInput value={inc.sgk.years} min={0} suffix="yıl" onChange={(v) => set({ sgk: { ...inc.sgk, years: Math.max(0, Math.round(v)) } })} /></Field>
              </div>
            )}
          </section>

          <section className="panel">
            {Toggle({ on: inc.grant.enabled, onChange: (v) => set({ grant: { ...inc.grant, enabled: v } }), label: 'Hibe (ör. kalkınma ajansı)' })}
            {inc.grant.enabled && (
              <>
                <div className="grid">
                  <Field label="Hibe tutarı" help="Nominal TL"><NumInput value={inc.grant.amount} min={0} suffix="₺" onChange={(v) => set({ grant: { ...inc.grant, amount: Math.max(0, v) } })} /></Field>
                  <Field label="Alındığı yıl"><NumInput value={inc.grant.year} min={0} max={p.life} onChange={(v) => set({ grant: { ...inc.grant, year: Math.max(0, Math.round(v)) } })} /></Field>
                </div>
                {Toggle({ on: inc.grant.taxable, onChange: (v) => set({ grant: { ...inc.grant, taxable: v } }), label: 'Hibe vergiye tabi gelir sayılsın' })}
              </>
            )}
          </section>
        </div>
      )}
      <Callout title="Nasıl hesaplanır?">
        <ul>
          <li><b>Vergi indirimi:</b> her yıl tasarruf = min(kalan katkı, vergi × indirim oranı); katkı tutarı = katkı oranı × yatırım.</li>
          <li><b>KDV / gümrük:</b> istisna ve muafiyetin değeri, ödenecek vergilerin (ve KDV'de geri alınana kadar geçen sürenin) bugünkü değeridir.</li>
          <li><b>Faiz desteği:</b> özkaynak (kredili) akışına eklenir; vergi dışı kabul edilir.</li>
          <li><b>SGK desteği</b> gider azalışı olduğundan vergi matrahını artırır; <b>hibe</b> isteğe bağlı vergilendirilir.</li>
        </ul>
      </Callout>
    </>
  );
}
