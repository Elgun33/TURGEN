import type { DepreciationSpec, TaxSettings } from '../engine';
import { depreciationSchedule } from '../engine';
import { Callout, Field, NumInput, PctInput, Select } from './components';
import { fmtTL } from './format';

export function TaxForm(props: { value: TaxSettings; onChange: (v: TaxSettings) => void }) {
  const { value: t, onChange } = props;
  const set = <K extends keyof TaxSettings>(k: K, v: TaxSettings[K]) => onChange({ ...t, [k]: v });
  return (
    <>
      <div className="grid">
        <Field label="Kurumlar / gelir vergisi oranı">
          <PctInput value={t.rate} onChange={(v) => set('rate', v)} min={0} />
        </Field>
        <Field label="Zarar durumunda" help="Firma başka faaliyetlerinden kâr ediyorsa projenin zararı o yıl vergi tasarrufu sağlar.">
          <Select
            value={t.lossPolicy}
            onChange={(v) => set('lossPolicy', v)}
            options={[
              { value: 'hemen', label: 'Firma kârlı: zarar hemen mahsup' },
              { value: 'devret', label: 'Proje tek başına: zarar ileri devreder' },
            ]}
          />
        </Field>
        {t.lossPolicy === 'devret' && (
          <Field label="Zarar devir süresi">
            <NumInput value={t.carryYears} onChange={(v) => set('carryYears', Math.round(v))} suffix="yıl" min={1} max={20} />
          </Field>
        )}
      </div>
      <label className="toggle">
        <input type="checkbox" checked={t.indexDepreciation} onChange={(e) => set('indexDepreciation', e.target.checked)} />
        <span>
          Amortisman ve defter değeri enflasyona endekslensin (yeniden değerleme / enflasyon düzeltmesi)
          <span className="muted small"> — uygulanabilirliği ilgili dönemin mevzuatına göre kontrol edin</span>
        </span>
      </label>
    </>
  );
}

export function DepreciationFields(props: { value: DepreciationSpec; onChange: (v: DepreciationSpec) => void; cost?: number }) {
  const { value: d, onChange, cost } = props;
  const sched = cost ? depreciationSchedule(cost, d) : [];
  return (
    <>
      <Field label="Amortisman yöntemi">
        <Select
          value={d.method}
          onChange={(m) => onChange({ ...d, method: m })}
          options={[
            { value: 'normal', label: 'Normal (doğrusal)' },
            { value: 'azalan', label: 'Azalan bakiyeler' },
            { value: 'yok', label: 'Amortisman yok (arsa vb.)' },
          ]}
        />
      </Field>
      {d.method !== 'yok' && (
        <Field label="Faydalı ömür (VUK listesi)" help={sched.length ? `1. yıl: ${fmtTL(sched[0])}` : undefined}>
          <NumInput value={d.life} onChange={(v) => onChange({ ...d, life: Math.max(1, Math.round(v)) })} suffix="yıl" min={1} max={100} />
        </Field>
      )}
    </>
  );
}

export function TaxHelp() {
  return (
    <Callout title="Vergi hesabı nasıl yapılır?">
      <ul>
        <li>Matrah = gelir − işletme gideri − amortisman ± varlık satış kazancı/zararı (kredili bakışta ayrıca − faiz, KKDF, BSMV).</li>
        <li>Amortisman cari TL üzerinden ve <b>tarihî maliyetle</b> ayrılır; yüksek enflasyonda vergi kalkanı reel olarak erir.</li>
        <li>Kalıntı değer ile net defter değeri arasındaki fark vergilendirilir. Satış yoksa ömür sonunda kalan defter değeri gider yazılır.</li>
        <li>Vergi açıkken girdiğiniz MARR <b>vergi sonrası</b> getiri beklentisi olarak yorumlanır.</li>
        <li>KDV'nin indirilebildiği varsayılır, hesaba katılmaz. Yatırım teşvikleri ve istisnalar bu sürümde yoktur.</li>
      </ul>
    </Callout>
  );
}
