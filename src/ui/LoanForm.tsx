import type { LoanInput } from '../engine';
import { Field, NumInput, PctInput, Select } from './components';
import type { Defaults } from './store';

export function LoanForm(props: { value: LoanInput; onChange: (v: LoanInput) => void; defaults: Defaults; hidePrincipal?: boolean; allowCurrency?: boolean }) {
  const { value: l, onChange, defaults: d } = props;
  const set = <K extends keyof LoanInput>(k: K, v: LoanInput[K]) => onChange({ ...l, [k]: v });
  const freqLabel = { 12: 'ay', 4: 'çeyrek', 2: 'yarıyıl', 1: 'yıl' }[l.paymentsPerYear];
  const sym = { TRY: '₺', USD: '$', EUR: '€' }[l.currency ?? 'TRY'];

  return (
    <div className="grid">
      {props.allowCurrency && (
        <Field label="Kredinin para birimi" help="Dövizli kredide tutar ve masraflar o para biriminde girilir; ödemeler ödeme anındaki kurla TL'ye çevrilir.">
          <Select value={l.currency ?? 'TRY'} onChange={(v) => set('currency', v)}
            options={[{ value: 'TRY', label: 'TL' }, { value: 'USD', label: 'ABD doları (USD)' }, { value: 'EUR', label: 'Euro (EUR)' }]} />
        </Field>
      )}
      {!props.hidePrincipal && (
        <Field label="Kredi tutarı">
          <NumInput value={l.principal} onChange={(v) => set('principal', v)} suffix={sym} min={0} />
        </Field>
      )}
      <Field label="Faiz oranı" help="Bankaların ilan ettiği oran genellikle aylık akdi faizdir (vergiler hariç).">
        <div className="row gap">
          <PctInput value={l.rate} onChange={(v) => set('rate', v)} min={0} />
          <Select
            value={l.rateBasis}
            onChange={(v) => set('rateBasis', v)}
            options={[
              { value: 'aylik', label: 'aylık' },
              { value: 'yillik-nominal', label: 'yıllık nominal' },
              { value: 'yillik-efektif', label: 'yıllık efektif' },
            ]}
          />
        </div>
      </Field>
      <Field label="Ödeme sıklığı">
        <Select
          value={l.paymentsPerYear}
          onChange={(v) => set('paymentsPerYear', v)}
          options={[
            { value: 12, label: 'Aylık' },
            { value: 4, label: '3 ayda bir' },
            { value: 2, label: '6 ayda bir' },
            { value: 1, label: 'Yıllık' },
          ]}
        />
      </Field>
      <Field label={`Vade (${freqLabel} sayısı)`} help={`≈ ${(l.termPeriods / l.paymentsPerYear).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} yıl`}>
        <NumInput value={l.termPeriods} onChange={(v) => set('termPeriods', Math.round(v))} min={1} max={600} />
      </Field>
      <Field label="Geri ödeme yöntemi">
        <Select
          value={l.method}
          onChange={(v) => set('method', v)}
          options={[
            { value: 'esit-taksit', label: 'Eşit taksit (annüite)' },
            { value: 'esit-anapara', label: 'Eşit anapara (azalan taksit)' },
            { value: 'balon', label: 'Balon ödemeli' },
          ]}
        />
      </Field>
      {l.method === 'balon' && (
        <Field label="Vade sonu balon oranı" help="Anaparanın vade sonunda tek seferde ödenecek kısmı.">
          <PctInput value={l.balloonRatio} onChange={(v) => set('balloonRatio', Math.min(1, Math.max(0, v)))} min={0} />
        </Field>
      )}
      <Field label={`Ödemesiz dönem (${freqLabel})`}>
        <div className="row gap">
          <NumInput value={l.gracePeriods} onChange={(v) => set('gracePeriods', Math.round(v))} min={0} width={90} />
          <Select
            value={l.graceType}
            onChange={(v) => set('graceType', v)}
            options={[
              { value: 'faiz-ode', label: 'faiz ödenir' },
              { value: 'faiz-ekle', label: 'faiz anaparaya eklenir' },
            ]}
          />
        </div>
      </Field>
      <Field label="KKDF (faiz üzerinden)">
        <PctInput value={l.kkdf} onChange={(v) => set('kkdf', v)} min={0} />
      </Field>
      <Field label="BSMV (faiz üzerinden)">
        <PctInput value={l.bsmv} onChange={(v) => set('bsmv', v)} min={0} />
      </Field>
      <Field label="Kredi türü (vergi ön ayarı)" help="Oranlar Varsayılanlar ekranından güncellenir.">
        <div className="row gap">
          <button type="button" className="btn ghost sm" onClick={() => onChange({ ...l, kkdf: d.kredi.ticariKkdf, bsmv: d.kredi.ticariBsmv })}>
            Ticari
          </button>
          <button type="button" className="btn ghost sm" onClick={() => onChange({ ...l, kkdf: d.kredi.bireyselKkdf, bsmv: d.kredi.bireyselBsmv })}>
            Bireysel
          </button>
        </div>
      </Field>
      <Field label="Masraf (kredi tutarına oran)">
        <PctInput value={l.feeRate} onChange={(v) => set('feeRate', v)} min={0} />
      </Field>
      <Field label="Sabit masraf">
        <NumInput value={l.feeFixed} onChange={(v) => set('feeFixed', v)} suffix={sym} min={0} />
      </Field>
    </div>
  );
}
