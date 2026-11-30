import { ReactNode, useEffect, useState } from 'react';
import { fmtNum, parseNum } from './format';

/** Türkçe biçimli sayı girişi: odakta ham değer, odak dışında binlik ayırıcılı gösterim. */
export function NumInput(props: {
  value: number;
  onChange: (v: number) => void;
  digits?: number;
  min?: number;
  max?: number;
  suffix?: string;
  width?: number;
}) {
  const { value, onChange, digits = 0, min, max, suffix, width } = props;
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!focused) setText(fmtNum(value, digits));
  }, [value, focused, digits]);
  return (
    <span className="num-input" style={width ? { width } : undefined}>
      <input
        inputMode="decimal"
        value={text}
        onFocus={(e) => {
          setFocused(true);
          setText(String(Number(value.toFixed(6))).replace('.', ','));
          requestAnimationFrame(() => e.target.select());
        }}
        onBlur={() => setFocused(false)}
        // Sonek (ör. "adet", "TL") sayının üstüne binmesin: genişliğine göre sağ boşluk
        style={suffix ? { paddingRight: 16 + suffix.length * 7.5 } : undefined}
        onChange={(e) => {
          setText(e.target.value);
          let v = parseNum(e.target.value);
          if (v === null) return;
          if (min !== undefined) v = Math.max(min, v);
          if (max !== undefined) v = Math.min(max, v);
          onChange(v);
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

/** Yüzde girişi: kullanıcı 30 yazar, değer 0.30 saklanır. */
export function PctInput(props: { value: number; onChange: (v: number) => void; width?: number; min?: number }) {
  return (
    <NumInput
      value={Number((props.value * 100).toFixed(6))}
      onChange={(v) => props.onChange(v / 100)}
      digits={2}
      suffix="%"
      width={props.width}
      min={props.min !== undefined ? props.min * 100 : -99}
    />
  );
}

export function Field(props: { label: string; help?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'field' + (props.wide ? ' wide' : '')}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.help && <span className="field-help">{props.help}</span>}
    </label>
  );
}

export function Select<T extends string | number>(props: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <select
      value={String(props.value)}
      onChange={(e) => {
        const opt = props.options.find((o) => String(o.value) === e.target.value);
        if (opt) props.onChange(opt.value);
      }}
    >
      {props.options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Tile(props: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' | 'neutral'; help?: string }) {
  return (
    <div className={'tile ' + (props.tone ?? 'neutral')} title={props.help}>
      <div className="tile-label">{props.label}</div>
      <div className="tile-value">{props.value}</div>
      {props.sub && <div className="tile-sub">{props.sub}</div>}
    </div>
  );
}

export function Callout(props: { tone?: 'info' | 'warn' | 'good' | 'bad'; title?: string; children: ReactNode }) {
  return (
    <div className={'callout ' + (props.tone ?? 'info')}>
      {props.title && <strong>{props.title}</strong>}
      <div>{props.children}</div>
    </div>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={'modal' + (props.wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="btn icon" onClick={props.onClose} aria-label="Kapat">✕</button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.actions && <div className="modal-actions">{props.actions}</div>}
      </div>
    </div>
  );
}

/** Sayfa başlığı + sağda eylem düğmeleri */
export function PageHead(props: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{props.title}</h1>
        {props.sub && <p className="muted">{props.sub}</p>}
      </div>
      {props.actions && <div className="row gap wrap no-print">{props.actions}</div>}
    </div>
  );
}

/** Yıl bazlı enflasyon patikası düzenleyici. */
export function InflationEditor(props: { value: number[]; onChange: (v: number[]) => void; years?: number }) {
  const { value, onChange } = props;
  const set = (k: number, v: number) => onChange(value.map((x, i) => (i === k ? v : x)));
  return (
    <div className="infl">
      <div className="infl-row">
        {value.map((v, k) => (
          <div key={k} className="infl-cell">
            <span className="infl-year">{k === value.length - 1 ? `${k + 1}. yıl ve sonrası` : `${k + 1}. yıl`}</span>
            <PctInput value={v} onChange={(x) => set(k, x)} width={110} />
          </div>
        ))}
      </div>
      <div className="row gap">
        <button type="button" className="btn ghost sm" onClick={() => onChange([...value, value[value.length - 1] ?? 0])}>
          + Yıl ekle
        </button>
        {value.length > 1 && (
          <button type="button" className="btn ghost sm" onClick={() => onChange(value.slice(0, -1))}>
            − Son yılı sil
          </button>
        )}
      </div>
    </div>
  );
}
