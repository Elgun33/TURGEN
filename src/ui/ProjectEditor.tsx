import { useMemo, useState } from 'react';
import { analyzeProject, CashItem, DEFAULT_DEPRECIATION, ItemCategory, pppChange, Project, ratePaths } from '../engine';
import { Callout, Field, InflationEditor, NumInput, PctInput, Select } from './components';
import { fmtNum, fmtPct, fmtTL } from './format';
import { LoanForm } from './LoanForm';
import { StepIncentives } from './IncentiveForm';
import { Results } from './Results';
import { Defaults, defaultTax, newItem } from './store';
import { DepreciationFields, TaxForm, TaxHelp } from './TaxForm';
import type { SaveFn } from './archive';
import { projectSummary } from './pages';
import { exportProjectExcel } from './report';

const STEPS = ['Genel bilgiler', 'Ekonomik ortam', 'Nakit akışı kalemleri', 'Vergi ve amortisman', 'Teşvikler', 'Finansman', 'Sonuç ve rapor'];
const RESULT_STEP = STEPS.length - 1;

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  yatirim: 'Yatırım',
  gelir: 'Gelir / tasarruf',
  gider: 'İşletme gideri',
  kalinti: 'Kalıntı (hurda) değer',
};

export function ProjectEditor(props: {
  project: Project;
  onChange: (p: Project) => void;
  defaults: Defaults;
  onBack: () => void;
  onSave: SaveFn;
}) {
  const { project: p, onChange, defaults } = props;
  const [step, setStep] = useState(0);
  const update = (patch: Partial<Project>) => onChange({ ...p, ...patch, updatedAt: new Date().toISOString() });
  const analysis = useMemo(() => {
    try {
      return analyzeProject(p);
    } catch {
      return null;
    }
  }, [p]);

  return (
    <div className="editor">
      <div className="editor-head">
        <button className="btn ghost sm no-print" onClick={props.onBack}>← Projeler</button>
        <h1>{p.name || 'Adsız proje'}</h1>
        <span className="spacer" />
        <div className="row gap no-print">
          {step === RESULT_STEP && analysis && (
            <>
              <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
              <button className="btn ghost" onClick={() => exportProjectExcel(p, analysis)}>Excel</button>
            </>
          )}
          <button className="btn" disabled={!analysis}
            onClick={() => analysis && props.onSave('proje', p.name, projectSummary(analysis), p)}>
            Arşive kaydet
          </button>
        </div>
      </div>

      <ol className="stepper">
        {STEPS.map((s, k) => (
          <li key={s} className={k === step ? 'active' : k < step ? 'done' : ''}>
            <button onClick={() => setStep(k)}>
              <span className="step-no">{k + 1}</span>
              <span className="step-label">{s}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className={step === RESULT_STEP ? 'editor-body full' : 'editor-body'}>
        <section className="panel">
          {step === 0 && <StepGeneral p={p} update={update} />}
          {step === 1 && <StepEconomy p={p} update={update} defaults={defaults} />}
          {step === 2 && <StepItems p={p} update={update} />}
          {step === 3 && <StepTax p={p} update={update} defaults={defaults} />}
          {step === 4 && <StepIncentives p={p} update={update} />}
          {step === 5 && <StepFinancing p={p} update={update} defaults={defaults} />}
          {step === RESULT_STEP && analysis && <Results project={p} a={analysis} />}

          <div className="step-nav">
            {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>← Geri</button>}
            <span className="spacer" />
            {step < STEPS.length - 1 && (
              <button className="btn primary" onClick={() => setStep(step + 1)}>
                {step === STEPS.length - 2 ? 'Sonucu gör →' : 'İleri →'}
              </button>
            )}
          </div>
        </section>

        {step < RESULT_STEP && analysis && (
          <aside className="live">
            <div className="live-title">Anlık sonuç</div>
            <div className={'live-verdict ' + (analysis.decision.feasible ? 'good' : 'bad')}>
              {analysis.decision.feasible ? 'Fizibl' : 'Fizibl değil'}
            </div>
            <dl>
              {analysis.tax && (
                <>
                  <dt>Vergi öncesi NPV</dt>
                  <dd>{fmtTL(analysis.preTaxNpv)}</dd>
                </>
              )}
              <dt>{analysis.tax ? 'Vergi sonrası NPV' : 'NPV'}</dt>
              <dd>{fmtTL(analysis.projectMetrics.npv)}</dd>
              <dt>{p.economy.marrBasis === 'reel' ? 'Reel IRR' : 'Nominal IRR'}</dt>
              <dd>
                {fmtPct((p.economy.marrBasis === 'reel' ? analysis.projectMetrics.irrReal : analysis.projectMetrics.irrNominal).value)}
              </dd>
              <dt>MARR</dt>
              <dd>{fmtPct(p.economy.marr)} ({p.economy.marrBasis})</dd>
              {analysis.equityMetrics && (
                <>
                  <dt>Özkaynak NPV</dt>
                  <dd>{fmtTL(analysis.equityMetrics.npv)}</dd>
                </>
              )}
            </dl>
          </aside>
        )}
      </div>
    </div>
  );
}

type StepProps = { p: Project; update: (patch: Partial<Project>) => void };

function StepGeneral({ p, update }: StepProps) {
  return (
    <>
      <h2>Genel bilgiler</h2>
      <div className="grid">
        <Field label="Proje adı" wide>
          <input value={p.name} onChange={(e) => update({ name: e.target.value })} />
        </Field>
        <Field label="Açıklama" wide>
          <textarea rows={3} value={p.description} onChange={(e) => update({ description: e.target.value })} />
        </Field>
        <Field label="Analiz süresi / ekonomik ömür" help="Yatırımın değerlendirileceği yıl sayısı. Genellikle varlığın ekonomik ömrüdür.">
          <NumInput value={p.life} onChange={(v) => update({ life: Math.max(1, Math.min(60, Math.round(v))) })} suffix="yıl" min={1} max={60} />
        </Field>
      </div>
      <Callout title="Nasıl çalışır?">
        Tüm tutarları <b>bugünkü fiyatlarla</b> girersiniz. Program her kalemi seçtiğiniz artış kuralıyla
        (enflasyon, enflasyon + reel artış veya sabit oran) gelecek yıllara taşır, ardından enflasyonun etkisini
        ayırarak <b>reel</b> ve <b>nominal</b> sonuçları birlikte gösterir.
      </Callout>
    </>
  );
}

function StepEconomy({ p, update, defaults }: StepProps & { defaults: Defaults }) {
  const eco = p.economy;
  const setEco = (patch: Partial<Project['economy']>) => update({ economy: { ...eco, ...patch } });
  const paths = ratePaths(eco, Math.min(p.life, 10));
  return (
    <>
      <h2>Ekonomik ortam</h2>
      <h3>Enflasyon beklentisi (TÜFE, yıllık)</h3>
      <p className="muted">
        Yıllara göre değişen enflasyon girin. Son girilen değer kalan yıllar için de geçerlidir.
        Varsayılan değerler {defaults.guncellemeTarihi} tarihlidir.
      </p>
      <InflationEditor value={eco.inflation} onChange={(v) => setEco({ inflation: v })} />
      <div className="row gap">
        <button className="btn ghost sm" onClick={() => setEco({ inflation: [...defaults.enflasyonPatikasi] })}>
          Varsayılan patikayı yükle
        </button>
      </div>

      <h3>Minimum kabul edilebilir getiri oranı (MARR)</h3>
      <div className="grid">
        <Field label="MARR türü">
          <Select
            value={eco.marrBasis}
            onChange={(v) => setEco({ marrBasis: v })}
            options={[
              { value: 'reel', label: 'Reel (enflasyon üstü) — önerilir' },
              { value: 'nominal', label: 'Nominal (TL bazında)' },
            ]}
          />
        </Field>
        <Field label="MARR">
          <PctInput value={eco.marr} onChange={(v) => setEco({ marr: v })} />
        </Field>
      </div>
      <Callout title="MARR nasıl seçilir?">
        MARR, bu paranın <b>bir sonraki en iyi kullanımından</b> vazgeçtiğiniz getiridir (fırsat maliyeti).
        <ul>
          <li>Kendi nakdinizle: mevduat veya devlet tahvilinin <b>vergi sonrası reel</b> getirisi alt sınırdır.</li>
          <li>Firma için: ağırlıklı ortalama sermaye maliyeti (AOSM) + projenin risk primi.</li>
          <li>Yüksek ve değişken enflasyonda <b>reel MARR</b> kullanmak tutarlı sonuç verir; tipik aralık %5–15.</li>
        </ul>
      </Callout>

      <table className="mini">
        <thead>
          <tr>
            <th>Yıl</th>
            {paths.nominal.map((_, k) => <th key={k}>{k + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Nominal iskonto</td>
            {paths.nominal.map((v, k) => <td key={k}>{fmtPct(v, 1)}</td>)}
          </tr>
          <tr>
            <td>Reel iskonto</td>
            {paths.real.map((v, k) => <td key={k}>{fmtPct(v, 1)}</td>)}
          </tr>
        </tbody>
      </table>
      <p className="muted small">Diğer oran Fisher denklemiyle hesaplanır: (1 + nominal) = (1 + reel) × (1 + enflasyon).</p>

      <h3>Yıl içi zamanlama</h3>
      <div className="grid">
        <Field label="Yıllık gelir ve giderler ne zaman gerçekleşir?" help="Tek seferlik kalemler (yatırım, kalıntı) ve vergi her durumda yıl sonundadır.">
          <Select value={eco.timing ?? 'yil-sonu'} onChange={(v) => setEco({ timing: v })}
            options={[
              { value: 'yil-sonu', label: 'Yıl sonunda (klasik ders kitabı varsayımı)' },
              { value: 'yil-ortasi', label: 'Yıl ortasında (yıl içine yayılan akışlar için yaklaşık)' },
              { value: 'aylik', label: 'Aylara eşit dağılmış (en gerçekçi)' },
            ]} />
        </Field>
      </div>
      <p className="muted small">Gelirler yıl boyunca tahsil edilir; yıl sonu varsayımı NPV'yi bir miktar düşük gösterir. Aylık seçenekte IRR aylık nakit akışından hesaplanır ve sonuçta aylık finansman ihtiyacı grafiği gösterilir.</p>
      <FxSection p={p} update={update} defaults={defaults} />
    </>
  );
}

/** Varsayılan kur varsayımı: bugünkü kurlar ve satın alma gücü paritesinden kur artışı */
function defaultFx(p: Project, defaults: Defaults): NonNullable<Project['economy']['fx']> {
  const eco = p.economy;
  return {
    enabled: false,
    USD: { rate0: defaults.doviz.usdTry, foreignInflation: defaults.doviz.abdEnflasyon, change: pppChange(eco.inflation, defaults.doviz.abdEnflasyon, eco.inflation.length) },
    EUR: { rate0: defaults.doviz.eurTry, foreignInflation: defaults.doviz.euroEnflasyon, change: pppChange(eco.inflation, defaults.doviz.euroEnflasyon, eco.inflation.length) },
  };
}

/** Döviz kurları: bugünkü kur, yabancı enflasyon ve yıllara göre kur artışı */
function FxSection({ p, update, defaults }: StepProps & { defaults: Defaults }) {
  const eco = p.economy;
  const fx = eco.fx ?? defaultFx(p, defaults);
  const setFx = (patch: Partial<typeof fx>) => update({ economy: { ...eco, fx: { ...fx, ...patch } } });
  const usesFx = p.items.some((x) => x.currency && x.currency !== 'TRY');
  const loanFx = p.financing.enabled && !!p.financing.loan.currency && p.financing.loan.currency !== 'TRY';
  return (
    <>
      <h3>Döviz</h3>
      <label className="toggle">
        <input type="checkbox" checked={fx.enabled} onChange={(e) => setFx({ enabled: e.target.checked })} />
        <span>Projede döviz (USD / EUR) cinsinden kalemler var</span>
      </label>
      {!fx.enabled && usesFx && <Callout tone="warn">Bazı kalemler döviz olarak işaretli ama döviz kapalı; bu kalemler TL kabul ediliyor.</Callout>}
      {loanFx && !fx.enabled && <p className="muted small">Dövizli kredi için aşağıdaki kur varsayımı kullanılır.</p>}
      {(fx.enabled || loanFx) && (
        <div className="two-col">
          {(['USD', 'EUR'] as const).map((cur) => {
            const s = fx[cur];
            const setS = (patch: Partial<typeof s>) => setFx({ [cur]: { ...s, ...patch } });
            return (
              <section key={cur} className="panel">
                <h3>{cur}/TRY</h3>
                <div className="grid">
                  <Field label="Bugünkü kur"><NumInput value={s.rate0} digits={4} min={0} onChange={(v) => setS({ rate0: v })} /></Field>
                  <Field label={`${cur === 'USD' ? 'ABD' : 'Euro Bölgesi'} enflasyonu`} help="Döviz kalemleri 'enflasyonla artar' seçilirse bu oranla artar.">
                    <PctInput value={s.foreignInflation} onChange={(v) => setS({ foreignInflation: v })} />
                  </Field>
                </div>
                <span className="field-label">Yıllık kur artışı</span>
                <InflationEditor value={s.change} onChange={(v) => setS({ change: v })} />
                <button className="btn ghost sm" onClick={() => setS({ change: pppChange(eco.inflation, s.foreignInflation, Math.max(eco.inflation.length, s.change.length)) })}>
                  Satın alma gücü paritesinden doldur
                </button>
              </section>
            );
          })}
        </div>
      )}
      {fx.enabled && (
        <Callout title="Kur varsayımı nasıl seçilir?">
          <b>Satın alma gücü paritesi</b>: kur, iki ülke enflasyonu arasındaki fark kadar artar; bu durumda dövizli kalemlerin reel TL
          değeri korunur. Kur artışını enflasyon farkından düşük girerseniz TL reel değer kazanır (dövizli gelirler reel olarak azalır),
          yüksek girerseniz tersi olur. Kur riski için senaryo ve Monte Carlo analizlerini kullanın.
        </Callout>
      )}
    </>
  );
}

function StepItems({ p, update }: StepProps) {
  const fxOn = !!p.economy.fx?.enabled;
  const setItem = (id: string, patch: Partial<CashItem>) =>
    update({ items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const add = (category: ItemCategory) => {
    const once = category === 'yatirim' || category === 'kalinti';
    const year = category === 'kalinti' ? p.life : 0;
    update({
      items: [
        ...p.items,
        newItem({
          category,
          name: CATEGORY_LABEL[category],
          pattern: once ? 'tek' : 'yillik',
          startYear: once ? year : 1,
          endYear: once ? year : p.life,
        }),
      ],
    });
  };

  return (
    <>
      <h2>Nakit akışı kalemleri</h2>
      <p className="muted">
        Tutarları <b>bugünkü fiyatlarla</b> ve pozitif girin; gelir/gider yönü türünden gelir. 0. yıl = bugün.
      </p>
      <div className="row gap wrap">
        {(Object.keys(CATEGORY_LABEL) as ItemCategory[]).map((c) => (
          <button key={c} className={'btn sm cat-' + c} onClick={() => add(c)}>+ {CATEGORY_LABEL[c]}</button>
        ))}
      </div>

      {p.items.length === 0 && <Callout>Henüz kalem yok. Yukarıdaki düğmelerle ekleyin.</Callout>}

      <div className="items">
        {p.items.map((it) => (
          <div key={it.id} className={'item cat-' + it.category}>
            <div className="item-top">
              <input className="item-name" value={it.name} placeholder="Kalem adı" onChange={(e) => setItem(it.id, { name: e.target.value })} />
              <Select value={it.category} onChange={(v) => setItem(it.id, { category: v })}
                options={(Object.keys(CATEGORY_LABEL) as ItemCategory[]).map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
              <button className="btn icon" title="Sil" onClick={() => update({ items: p.items.filter((x) => x.id !== it.id) })}>✕</button>
            </div>
            <div className="item-grid">
              <Field label="Tutar (bugünkü fiyatla)">
                <NumInput value={it.amount} onChange={(v) => setItem(it.id, { amount: v })}
                  suffix={fxOn && it.currency === 'USD' ? '$' : fxOn && it.currency === 'EUR' ? '€' : '₺'} min={0} />
              </Field>
              {fxOn && (
                <Field label="Para birimi">
                  <Select value={it.currency ?? 'TRY'} onChange={(v) => setItem(it.id, { currency: v })}
                    options={[{ value: 'TRY', label: 'TL' }, { value: 'USD', label: 'USD' }, { value: 'EUR', label: 'EUR' }]} />
                </Field>
              )}
              <Field label="Zamanlama">
                <Select value={it.pattern} onChange={(v) => setItem(it.id, { pattern: v, endYear: v === 'tek' ? it.startYear : Math.max(it.endYear, it.startYear) })}
                  options={[{ value: 'tek', label: 'Tek seferlik' }, { value: 'yillik', label: 'Her yıl' }]} />
              </Field>
              <Field label={it.pattern === 'tek' ? 'Yıl' : 'Başlangıç yılı'}>
                <NumInput value={it.startYear} onChange={(v) => setItem(it.id, { startYear: Math.round(v), ...(it.pattern === 'tek' ? { endYear: Math.round(v) } : {}) })} min={0} max={p.life} width={90} />
              </Field>
              {it.pattern === 'yillik' && (
                <Field label="Bitiş yılı">
                  <NumInput value={it.endYear} onChange={(v) => setItem(it.id, { endYear: Math.round(v) })} min={it.startYear} max={p.life} width={90} />
                </Field>
              )}
              <Field label="Fiyat artışı">
                <Select
                  value={it.escalation.kind}
                  onChange={(v) => setItem(it.id, { escalation: v === 'enflasyon' ? { kind: 'enflasyon', realExtra: 0 } : { kind: 'sabit-oran', rate: 0 } })}
                  options={[
                    { value: 'enflasyon', label: fxOn && it.currency && it.currency !== 'TRY' ? 'Yabancı enflasyonla artar' : 'Enflasyonla artar' },
                    { value: 'sabit-oran', label: fxOn && it.currency && it.currency !== 'TRY' ? `Sabit oranla / sabit ${it.currency}` : 'Sabit oranla / sabit TL' },
                  ]}
                />
              </Field>
              {it.escalation.kind === 'enflasyon' ? (
                <Field label="Enflasyon üstü reel artış" help="Örn. enerji fiyatları enflasyondan %2 hızlı artıyorsa 2.">
                  <PctInput value={it.escalation.realExtra} onChange={(v) => setItem(it.id, { escalation: { kind: 'enflasyon', realExtra: v } })} width={110} />
                </Field>
              ) : (
                <Field label="Yıllık nominal artış" help="0 = sözleşmeyle sabit TL tutar.">
                  <PctInput value={it.escalation.rate} onChange={(v) => setItem(it.id, { escalation: { kind: 'sabit-oran', rate: v } })} width={110} />
                </Field>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function StepTax({ p, update, defaults }: StepProps & { defaults: Defaults }) {
  const tax = p.tax ?? defaultTax(defaults);
  const investments = p.items.filter((x) => x.category === 'yatirim');
  const setItem = (id: string, patch: Partial<CashItem>) =>
    update({ items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  return (
    <>
      <h2>Vergi ve amortisman</h2>
      <p className="muted">
        Firma yatırımlarında karar <b>vergi sonrası</b> nakit akışıyla verilir. Bireysel yatırımlarda (vergi etkisi yoksa) kapalı bırakın.
      </p>
      <label className="toggle">
        <input type="checkbox" checked={tax.enabled} onChange={(e) => update({ tax: { ...tax, enabled: e.target.checked } })} />
        <span>Vergi etkisini hesaba kat</span>
      </label>
      {tax.enabled && (
        <>
          <TaxForm value={tax} onChange={(t) => update({ tax: t })} />
          <h3>Yatırım kalemlerinin amortismanı</h3>
          {investments.length === 0 && <Callout>Yatırım kalemi yok.</Callout>}
          <div className="items">
            {investments.map((it) => (
              <div key={it.id} className="item cat-yatirim">
                <div className="item-top"><b>{it.name || 'Yatırım'}</b><span className="muted small">{fmtTL(it.amount)} · {it.startYear}. yıl</span></div>
                <div className="item-grid">
                  <DepreciationFields
                    value={it.depreciation ?? DEFAULT_DEPRECIATION}
                    onChange={(d) => setItem(it.id, { depreciation: d })}
                    cost={it.amount}
                  />
                </div>
              </div>
            ))}
          </div>
          <TaxHelp />
        </>
      )}
    </>
  );
}

function StepFinancing({ p, update, defaults }: StepProps & { defaults: Defaults }) {
  const f = p.financing;
  return (
    <>
      <h2>Finansman (isteğe bağlı)</h2>
      <p className="muted">
        Yatırımın bir kısmı krediyle finanse ediliyorsa ekleyin. Program iki bakışı ayrı gösterir:
        <b> proje bakışı</b> (yatırımın kendisi iyi mi?) ve <b>özkaynak bakışı</b> (kredi sonrası cebinize ne kalıyor?).
      </p>
      <label className="toggle">
        <input type="checkbox" checked={f.enabled} onChange={(e) => update({ financing: { ...f, enabled: e.target.checked } })} />
        <span>Bu yatırımda kredi kullanılacak</span>
      </label>
      {f.enabled && (
        <>
          <LoanForm value={f.loan} allowCurrency defaults={defaults} onChange={(loan) => {
            // Dövizli krediye geçişte kur varsayımı yoksa varsayılanlarla (satın alma gücü paritesi) oluşturulur
            const needFx = loan.currency && loan.currency !== 'TRY' && !p.economy.fx;
            update({ financing: { ...f, loan }, ...(needFx ? { economy: { ...p.economy, fx: defaultFx(p, defaults) } } : {}) });
          }} />
          {f.loan.currency && f.loan.currency !== 'TRY' && p.economy.fx && (
            <Callout tone="warn" title="Dövizli kredi">
              Kur varsayımı: bugün 1 {f.loan.currency} = {fmtNum(p.economy.fx[f.loan.currency].rate0, 2)} TL; yıllık kur artışı {p.economy.fx[f.loan.currency].change.slice(0, 5).map((x) => fmtPct(x, 1)).join(', ')}…
              (Ekonomik ortam → Döviz bölümünden değiştirin). Faiz oranını dövizli kredinin oranıyla girin (TL kredi oranları dövizde geçerli değildir). Kur farkı her yıl sonu değerlemeyle gider yazılır; sonuçta kredinin TL bazında efektif maliyeti gösterilir.
            </Callout>
          )}
          <Callout tone="info">
            Kredi ödemeleri yıllık toplamlara dönüştürülerek özkaynak nakit akışına eklenir. Vergi açıksa faiz, KKDF,
            BSMV ve kredi masrafları gider yazılır (faizin vergi kalkanı).
          </Callout>
        </>
      )}
    </>
  );
}
