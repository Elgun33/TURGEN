import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  checkMf, Clause, controlSurface, DEFUZZ_LABEL, Defuzz, evalMf, evaluateFis, Fis, FIS_TEMPLATES, FuzzyRule, FuzzyVar,
  linspace, MF_INFO, MfType, responseCurve, ruleText, validateFis,
} from '../../engine/fuzzy';
import type { SaveFn } from '../archive';
import { Callout, Field, NumInput, PageHead, Select, Tile } from '../components';
import { fmtNum, uid } from '../format';
import { exportTablesExcel } from '../report';
import { downloadJSON, pickJSON, usePersistent } from '../store';
import { AggregatePlot, Heatmap, MiniSet, VarPlot } from './plots';

export function useFuzzySystems() {
  return usePersistent<Fis[]>('me.bulanik.v1', []);
}

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const CONTINUOUS: MfType[] = ['trimf', 'trapmf', 'gaussmf', 'gauss2mf', 'gbellmf', 'sigmf', 'zmf', 'smf'];

/** Yeni terim için aralığa göre makul varsayılan parametreler */
function defaultParams(type: MfType, [a, b]: [number, number], nInputs: number): number[] {
  const w = b - a;
  const m = (a + b) / 2;
  switch (type) {
    case 'trimf': return [a + w * 0.25, m, a + w * 0.75];
    case 'trapmf': return [a + w * 0.2, a + w * 0.4, a + w * 0.6, a + w * 0.8];
    case 'gaussmf': return [w / 8, m];
    case 'gauss2mf': return [w / 10, a + w * 0.4, w / 10, a + w * 0.6];
    case 'gbellmf': return [w / 6, 2.5, m];
    case 'sigmf': return [10 / w, m];
    case 'zmf': case 'smf': return [a + w * 0.3, a + w * 0.7];
    case 'sabit': return [m];
    case 'dogrusal': return [...Array(nInputs).fill(0), m];
  }
}

type Tab = 'degiskenler' | 'kurallar' | 'cikarim' | 'yuzey' | 'ayarlar';

export function FuzzyPage(props: { systems: Fis[]; setSystems: (s: Fis[]) => void; openId: string | null; setOpenId: (id: string | null) => void; onSave: SaveFn }) {
  const { systems, setSystems } = props;
  const open = systems.find((s) => s.id === props.openId);
  if (open) {
    return (
      <FisEditor
        key={open.id}
        fis={open}
        onChange={(f) => setSystems(systems.map((x) => (x.id === f.id ? { ...f, updatedAt: new Date().toISOString() } : x)))}
        onBack={() => props.setOpenId(null)}
        onSave={props.onSave}
      />
    );
  }
  return (
    <div className="page">
      <PageHead
        title="Bulanık çıkarım sistemleri"
        sub={<>
          "Sıcaklık <b>yüksek</b> VE nem <b>fazla</b> İSE fan <b>hızlı</b>" gibi sözel kurallarla karar veren sistemler kurun.
          Girişler bulanıklaştırılır, kurallar ateşlenir, sonuç durulaştırılarak sayıya çevrilir (Mamdani ve Sugeno).
        </>}
      />
      <h2>Yeni sistem</h2>
      <div className="cards">
        {FIS_TEMPLATES.map((t) => (
          <button key={t.key} className="card new" onClick={() => { const f = t.build(); setSystems([f, ...systems]); props.setOpenId(f.id); }}>
            <div className="card-title">+ {t.title}</div>
            <div className="muted small">{t.desc}</div>
          </button>
        ))}
      </div>
      <div className="row gap between">
        <h2>Sistemlerim ({systems.length})</h2>
        <button className="btn ghost sm" onClick={() => pickJSON<Fis>().then((f) => {
          if (f && Array.isArray(f.inputs)) setSystems([{ ...f, id: uid() }, ...systems]);
        }).catch(() => {})}>Dosyadan yükle</button>
      </div>
      {systems.length === 0 && <Callout>Henüz sistem yok. Yukarıdaki örneklerden biriyle başlayın; "Bahşiş problemi" bulanık mantık derslerinin klasik ilk örneğidir.</Callout>}
      <div className="cards">
        {systems.map((f) => (
          <div key={f.id} className="card">
            <button className="card-main" onClick={() => props.setOpenId(f.id)}>
              <div className="card-title">{f.name}</div>
              <div className="muted small">{f.type === 'mamdani' ? 'Mamdani' : 'Sugeno'} · {f.inputs.length} giriş · {f.outputs.length} çıkış · {f.rules.length} kural</div>
              {f.description && <div className="muted small clamp">{f.description}</div>}
            </button>
            <div className="card-actions">
              <button className="btn ghost sm" onClick={() => downloadJSON(`${f.name}.json`, f)}>Dosyaya</button>
              <button className="btn ghost sm" onClick={() => setSystems([{ ...structuredClone(f), id: uid(), name: f.name + ' (kopya)' }, ...systems])}>Kopyala</button>
              <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${f.name}" silinsin mi?`)) setSystems(systems.filter((x) => x.id !== f.id)); }}>Sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FisEditor({ fis, onChange, onBack, onSave }: { fis: Fis; onChange: (f: Fis) => void; onBack: () => void; onSave: SaveFn }) {
  const [tab, setTab] = useState<Tab>('degiskenler');
  const [inputs, setInputs] = useState<number[]>(() => fis.inputs.map((v) => (v.range[0] + v.range[1]) / 2));
  const errors = useMemo(() => validateFis(fis), [fis]);
  const vals = fis.inputs.map((v, i) => inputs[i] ?? (v.range[0] + v.range[1]) / 2);
  const result = useMemo(() => (errors.length ? null : evaluateFis(fis, vals)), [fis, vals.join(','), errors.length]);

  return (
    <div className="page fis-editor">
      <div className="editor-head">
        <button className="btn ghost sm no-print" onClick={onBack}>← Sistemler</button>
        <input className="title-input" value={fis.name} onChange={(e) => onChange({ ...fis, name: e.target.value })} aria-label="Sistem adı" />
        <span className="kind-chip kind-process">{fis.type === 'mamdani' ? 'Mamdani' : 'Sugeno'}</span>
        <span className="spacer" />
        <div className="row gap no-print">
          {tab === 'cikarim' && result && <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>}
          <button className="btn ghost" onClick={() => downloadJSON(`${fis.name}.json`, fis)}>Dosyaya</button>
          <button className="btn" onClick={() => onSave('bulanik', fis.name,
            result ? `${fis.outputs.map((o, k) => `${o.name} = ${fmtNum(result.outputs[k].crisp, 3)}`).join(', ')}` : `${fis.rules.length} kural`, fis)}>
            Arşive kaydet
          </button>
        </div>
      </div>
      <div className="seg tabs no-print">
        {([['degiskenler', 'Değişkenler ve üyelik fonksiyonları'], ['kurallar', `Kural tabanı (${fis.rules.length})`], ['cikarim', 'Çıkarım ve sonuç'],
          ['yuzey', fis.inputs.length >= 2 ? 'Kontrol yüzeyi' : 'Giriş–çıkış eğrisi'], ['ayarlar', 'Yöntem ayarları']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {errors.length > 0 && <Callout tone="warn" title="Sistem tamamlanmadı">{errors.join(' · ')}</Callout>}

      {tab === 'degiskenler' && (
        <>
          {fis.description && <p className="muted">{fis.description}</p>}
          <h2>Girişler</h2>
          {fis.inputs.map((v, i) => (
            <VarEditor key={v.id} v={v} fis={fis} kind="input" value={vals[i]}
              onChange={(nv) => onChange({ ...fis, inputs: fis.inputs.map((x) => (x.id === v.id ? nv : x)) })}
              onDelete={fis.inputs.length > 1 ? () => {
                setInputs(vals.filter((_, j) => j !== i));
                onChange({ ...fis, inputs: fis.inputs.filter((x) => x.id !== v.id), rules: fis.rules.map((r) => ({ ...r, antecedents: r.antecedents.filter((c) => c.varId !== v.id) })) });
              } : undefined} />
          ))}
          <button className="btn ghost sm" onClick={() => {
            const nv: FuzzyVar = { id: uid(), name: `giriş ${fis.inputs.length + 1}`, range: [0, 10], terms: [
              { id: uid(), name: 'düşük', mf: { type: 'trimf', params: [0, 0, 5] } },
              { id: uid(), name: 'yüksek', mf: { type: 'trimf', params: [5, 10, 10] } },
            ] };
            setInputs([...vals, 5]);
            onChange({ ...fis, inputs: [...fis.inputs, nv], rules: fis.rules.map((r) => ({ ...r, antecedents: [...r.antecedents, { varId: nv.id, termId: null, not: false }] })) });
          }}>+ Giriş değişkeni ekle</button>
          <h2>Çıkışlar</h2>
          {fis.outputs.map((v) => (
            <VarEditor key={v.id} v={v} fis={fis} kind="output"
              onChange={(nv) => onChange({ ...fis, outputs: fis.outputs.map((x) => (x.id === v.id ? nv : x)) })}
              onDelete={fis.outputs.length > 1 ? () => onChange({ ...fis, outputs: fis.outputs.filter((x) => x.id !== v.id), rules: fis.rules.map((r) => ({ ...r, consequents: r.consequents.filter((c) => c.varId !== v.id) })) }) : undefined} />
          ))}
          <Field label="Açıklama" wide><textarea rows={2} value={fis.description} onChange={(e) => onChange({ ...fis, description: e.target.value })} /></Field>
        </>
      )}

      {tab === 'kurallar' && <RuleEditor fis={fis} onChange={onChange} />}

      {tab === 'cikarim' && (
        <InferenceView fis={fis} vals={vals} setVal={(i, x) => setInputs(vals.map((v, j) => (j === i ? x : v)))} result={result} />
      )}

      {tab === 'yuzey' && !errors.length && <SurfaceView fis={fis} vals={vals} />}

      {tab === 'ayarlar' && (
        <section className="panel">
          <h2>Çıkarım yöntemi</h2>
          <div className="grid">
            <Field label="Sistem tipi" help="Mamdani: çıkış bulanık küme, durulaştırma gerekir. Sugeno: çıkış sabit/doğrusal fonksiyon, ağırlıklı ortalama.">
              <Select value={fis.type} onChange={(t) => onChange(convertType(fis, t))}
                options={[{ value: 'mamdani', label: 'Mamdani' }, { value: 'sugeno', label: 'Sugeno (Takagi–Sugeno–Kang)' }]} />
            </Field>
            <Field label="VE yöntemi (t-norm)">
              <Select value={fis.andMethod} onChange={(v) => onChange({ ...fis, andMethod: v })} options={[{ value: 'min', label: 'min' }, { value: 'prod', label: 'çarpım (prod)' }]} />
            </Field>
            <Field label="VEYA yöntemi (s-norm)">
              <Select value={fis.orMethod} onChange={(v) => onChange({ ...fis, orMethod: v })} options={[{ value: 'max', label: 'max' }, { value: 'probor', label: 'olasılıksal toplam (probor)' }]} />
            </Field>
            {fis.type === 'mamdani' && (
              <>
                <Field label="Çıkarım (implication)" help="min: sonuç kümesini keser · prod: ölçekler">
                  <Select value={fis.implication} onChange={(v) => onChange({ ...fis, implication: v })} options={[{ value: 'min', label: 'min (kesme)' }, { value: 'prod', label: 'çarpım (ölçekleme)' }]} />
                </Field>
                <Field label="Birleştirme (aggregation)">
                  <Select value={fis.aggregation} onChange={(v) => onChange({ ...fis, aggregation: v })} options={[{ value: 'max', label: 'max' }, { value: 'sum', label: 'toplam (sum)' }, { value: 'probor', label: 'probor' }]} />
                </Field>
                <Field label="Örnek nokta sayısı" help="Çıkış evreninin çözünürlüğü (MATLAB varsayılanı 101).">
                  <NumInput value={fis.points} min={11} max={10001} onChange={(v) => onChange({ ...fis, points: Math.round(v) })} />
                </Field>
              </>
            )}
            <Field label="Durulaştırma">
              <Select value={fis.defuzz} onChange={(v) => onChange({ ...fis, defuzz: v })}
                options={(fis.type === 'mamdani' ? ['centroid', 'bisector', 'mom', 'som', 'lom'] : ['wtaver', 'wtsum']).map((d) => ({ value: d as Defuzz, label: DEFUZZ_LABEL[d as Defuzz] }))} />
            </Field>
          </div>
          <Callout title="Hangi ayar ne işe yarar?">
            <ul>
              <li><b>min / max</b> klasik Mamdani tercihidir; <b>prod / probor</b> daha yumuşak (sürekli türevlenebilir) çıkış verir.</li>
              <li><b>Ağırlık merkezi</b> en yaygın durulaştırmadır; <b>MOM/SOM/LOM</b> en yüksek üyelikli bölgeyi seçer, karar problemlerinde kullanılır.</li>
              <li>Sugeno'da çıkış terimleri birer sayı (sabit) veya girişlerin doğrusal fonksiyonudur; hesaplaması hızlıdır ve kontrol uygulamalarında yaygındır.</li>
            </ul>
          </Callout>
        </section>
      )}
    </div>
  );
}

/** Mamdani ↔ Sugeno dönüşümü: çıkış terimleri uygun tipe çevrilir */
function convertType(fis: Fis, type: Fis['type']): Fis {
  if (type === fis.type) return fis;
  const outputs = fis.outputs.map((v) => ({
    ...v,
    terms: v.terms.map((t) => {
      if (type === 'sugeno') {
        const xs = linspace(v.range[0], v.range[1], 201);
        const mu = xs.map((x) => evalMf(t.mf, x));
        const sum = mu.reduce((a, b) => a + b, 0);
        const c = sum > 0 ? xs.reduce((a, x, k) => a + x * mu[k], 0) / sum : (v.range[0] + v.range[1]) / 2;
        return { ...t, mf: { type: 'sabit' as MfType, params: [Number(c.toFixed(4))] } };
      }
      const c = t.mf.type === 'sabit' ? t.mf.params[0] : (v.range[0] + v.range[1]) / 2;
      const w = (v.range[1] - v.range[0]) / Math.max(2, v.terms.length);
      return { ...t, mf: { type: 'trimf' as MfType, params: [c - w, c, c + w] } };
    }),
  }));
  return {
    ...fis, type, outputs,
    defuzz: type === 'sugeno' ? 'wtaver' : 'centroid',
  };
}

function VarEditor({ v, fis, kind, value, onChange, onDelete }: {
  v: FuzzyVar; fis: Fis; kind: 'input' | 'output'; value?: number; onChange: (v: FuzzyVar) => void; onDelete?: () => void;
}) {
  const [hl, setHl] = useState<string | null>(null);
  const sugenoOut = kind === 'output' && fis.type === 'sugeno';
  const types: MfType[] = sugenoOut ? ['sabit', 'dogrusal'] : CONTINUOUS;
  const setTerm = (id: string, patch: Partial<FuzzyVar['terms'][number]>) => onChange({ ...v, terms: v.terms.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  return (
    <section className="panel var-editor">
      <div className="var-head">
        <span className={'kind-chip ' + (kind === 'input' ? 'kind-create' : 'kind-dispose')}>{kind === 'input' ? 'Giriş' : 'Çıkış'}</span>
        <input className="var-name" value={v.name} onChange={(e) => onChange({ ...v, name: e.target.value })} aria-label="Değişken adı" />
        <span className="muted small">Aralık</span>
        <NumInput value={v.range[0]} digits={2} width={100} onChange={(x) => onChange({ ...v, range: [x, v.range[1]] })} />
        <span className="muted">–</span>
        <NumInput value={v.range[1]} digits={2} width={100} onChange={(x) => onChange({ ...v, range: [v.range[0], x] })} />
        <span className="spacer" />
        {onDelete && <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${v.name}" ve kurallardaki kullanımları silinsin mi?`)) onDelete(); }}>Değişkeni sil</button>}
      </div>
      <div className="var-body">
        <div className="terms">
          {v.terms.map((t) => {
            const err = checkMf(t.mf, fis.inputs.length);
            const pnames = t.mf.type === 'dogrusal' ? [...fis.inputs.map((x) => `p · ${x.name}`), 'r (sabit)'] : MF_INFO[t.mf.type].params;
            return (
              <div key={t.id} className={'term' + (hl === t.id ? ' hl' : '')} onMouseEnter={() => setHl(t.id)} onMouseLeave={() => setHl(null)}>
                <div className="term-top">
                  <input className="term-name" value={t.name} onChange={(e) => setTerm(t.id, { name: e.target.value })} aria-label="Terim adı" />
                  <select value={t.mf.type} onChange={(e) => setTerm(t.id, { mf: { type: e.target.value as MfType, params: defaultParams(e.target.value as MfType, v.range, fis.inputs.length) } })}>
                    {types.map((ty) => <option key={ty} value={ty}>{MF_INFO[ty].label}</option>)}
                  </select>
                  <button className="btn icon" title="Terimi sil" disabled={v.terms.length <= 1} onClick={() => onChange({ ...v, terms: v.terms.filter((x) => x.id !== t.id) })}>✕</button>
                </div>
                <div className="term-params">
                  {pnames.map((pn, k) => (
                    <label key={k} className="param">
                      <span>{pn}</span>
                      <NumInput value={t.mf.params[k] ?? 0} digits={3} onChange={(x) => setTerm(t.id, { mf: { ...t.mf, params: t.mf.params.map((p, j) => (j === k ? x : p)) } })} />
                    </label>
                  ))}
                </div>
                {err && <span className="expr-err">{err}</span>}
                {value !== undefined && !sugenoOut && <span className="muted small">μ({fmtNum(value, 2)}) = <b>{fmtNum(evalMf(t.mf, value), 3)}</b></span>}
              </div>
            );
          })}
          <button className="btn ghost sm" onClick={() => {
            const type: MfType = sugenoOut ? 'sabit' : 'trimf';
            onChange({ ...v, terms: [...v.terms, { id: uid(), name: `terim ${v.terms.length + 1}`, mf: { type, params: defaultParams(type, v.range, fis.inputs.length) } }] });
          }}>+ Terim ekle</button>
        </div>
        <div className="var-plot">
          {!sugenoOut ? <VarPlot v={v} value={value} highlight={hl} /> : (
            <Callout>Sugeno çıkış terimleri üyelik fonksiyonu değil, değer üretir: sabit c veya z = p₁x₁ + … + r.</Callout>
          )}
        </div>
      </div>
    </section>
  );
}

function RuleEditor({ fis, onChange }: { fis: Fis; onChange: (f: Fis) => void }) {
  const setRule = (id: string, patch: Partial<FuzzyRule>) => onChange({ ...fis, rules: fis.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const setClause = (r: FuzzyRule, side: 'antecedents' | 'consequents', varId: string, patch: Partial<Clause>) => {
    const list = r[side].some((c) => c.varId === varId) ? r[side] : [...r[side], { varId, termId: null, not: false }];
    setRule(r.id, { [side]: list.map((c) => (c.varId === varId ? { ...c, ...patch } : c)) });
  };
  const clauseOf = (r: FuzzyRule, side: 'antecedents' | 'consequents', varId: string) => r[side].find((c) => c.varId === varId) ?? { varId, termId: null, not: false };
  // Düz fonksiyon (alt bileşen değil): her güncellemede yeniden oluşup odağı kaybettirmesin
  const clauseCell = (r: FuzzyRule, side: 'antecedents' | 'consequents', v: FuzzyVar) => {
    const c = clauseOf(r, side, v.id);
    return (
      <td key={v.id}>
        <div className="clause">
          <select value={c.termId ?? ''} onChange={(e) => setClause(r, side, v.id, { termId: e.target.value || null })}>
            <option value="">— (önemsiz)</option>
            {v.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <label className="not" title="DEĞİL (tümleyen)"><input type="checkbox" checked={c.not} onChange={(e) => setClause(r, side, v.id, { not: e.target.checked })} />değil</label>
        </div>
      </td>
    );
  };
  return (
    <section className="panel">
      <h2>Kural tabanı</h2>
      <p className="muted small">Her satır bir kuraldır: EĞER (girişler) İSE (çıkışlar). "— (önemsiz)" seçilen değişken o kurala katılmaz.</p>
      <div className="table-wrap">
        <table className="data rules">
          <thead>
            <tr>
              <th>#</th>
              {fis.inputs.map((v) => <th key={v.id}>EĞER {v.name}</th>)}
              <th>Bağlaç</th>
              {fis.outputs.map((v) => <th key={v.id}>İSE {v.name}</th>)}
              <th>Ağırlık</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fis.rules.map((r, k) => (
              <tr key={r.id}>
                <td>{k + 1}</td>
                {fis.inputs.map((v) => clauseCell(r, 'antecedents', v))}
                <td>
                  <select value={r.connective} onChange={(e) => setRule(r.id, { connective: e.target.value as 'and' | 'or' })}>
                    <option value="and">VE</option>
                    <option value="or">VEYA</option>
                  </select>
                </td>
                {fis.outputs.map((v) => clauseCell(r, 'consequents', v))}
                <td><NumInput value={r.weight} digits={2} min={0} max={1} width={80} onChange={(x) => setRule(r.id, { weight: x })} /></td>
                <td><button className="btn icon" title="Kuralı sil" onClick={() => onChange({ ...fis, rules: fis.rules.filter((x) => x.id !== r.id) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row gap wrap">
        <button className="btn ghost sm" onClick={() => onChange({
          ...fis, rules: [...fis.rules, {
            id: uid(), connective: 'and', weight: 1,
            antecedents: fis.inputs.map((v) => ({ varId: v.id, termId: null, not: false })),
            consequents: fis.outputs.map((v) => ({ varId: v.id, termId: null, not: false })),
          }],
        })}>+ Kural ekle</button>
        {fis.inputs.length <= 3 && (
          <button className="btn ghost sm" title="Girişlerin tüm terim kombinasyonları için boş kural satırları ekler" onClick={() => {
            const combos: string[][] = fis.inputs.reduce<string[][]>((acc, v) => acc.flatMap((c) => v.terms.map((t) => [...c, t.id])), [[]]);
            const existing = new Set(fis.rules.map((r) => fis.inputs.map((v) => r.antecedents.find((c) => c.varId === v.id)?.termId ?? '').join('|')));
            const add = combos.filter((c) => !existing.has(c.join('|'))).map((c) => ({
              id: uid(), connective: 'and' as const, weight: 1,
              antecedents: fis.inputs.map((v, i) => ({ varId: v.id, termId: c[i], not: false })),
              consequents: fis.outputs.map((v) => ({ varId: v.id, termId: null, not: false })),
            }));
            onChange({ ...fis, rules: [...fis.rules, ...add] });
          }}>Tüm kombinasyonları ekle</button>
        )}
      </div>
      <h3>Kurallar (sözel)</h3>
      <ol className="rule-text">{fis.rules.map((r) => <li key={r.id}>{ruleText(fis, r)}</li>)}</ol>
    </section>
  );
}

function InferenceView({ fis, vals, setVal, result }: { fis: Fis; vals: number[]; setVal: (i: number, x: number) => void; result: ReturnType<typeof evaluateFis> | null }) {
  if (!result) return <Callout tone="warn">Sistem tamamlanınca çıkarım burada çalışır.</Callout>;
  const xsIn = fis.inputs.map((v) => linspace(v.range[0], v.range[1], 81));
  return (
    <>
      <section className="panel">
        <h2>Girişler</h2>
        <div className="sliders">
          {fis.inputs.map((v, i) => (
            <div key={v.id} className="slider-row">
              <span className="slider-name">{v.name}</span>
              <input type="range" min={v.range[0]} max={v.range[1]} step={(v.range[1] - v.range[0]) / 200} value={vals[i]} onChange={(e) => setVal(i, Number(e.target.value))} aria-label={v.name} />
              <NumInput value={vals[i]} digits={2} width={110} onChange={(x) => setVal(i, x)} />
              <span className="muted small">{v.terms.map((t, k) => `${t.name} ${fmtNum(result.fuzzified[i][k], 2)}`).join(' · ')}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="tiles">
        {fis.outputs.map((o, k) => (
          <Tile key={o.id} label={o.name} value={fmtNum(result.outputs[k].crisp, 3)}
            sub={result.outputs[k].noFiring ? 'Hiçbir kural ateşlenmedi: evrenin ortası verildi' : `${DEFUZZ_LABEL[fis.defuzz]}`}
            tone={result.outputs[k].noFiring ? 'bad' : 'good'} />
        ))}
        <Tile label="Ateşlenen kural" value={`${result.firing.filter((f) => f.strength > 1e-6).length} / ${fis.rules.length}`} sub="gücü 0,000001'den büyük olanlar" />
      </div>

      {fis.type === 'mamdani' && fis.outputs.map((o, k) => (
        <div key={o.id}>
          <h3>Birleştirilmiş çıkış kümesi — {o.name}</h3>
          <div className="chart"><AggregatePlot xs={result.outputs[k].xs!} mu={result.outputs[k].aggregated!} crisp={result.outputs[k].crisp} name={o.name} /></div>
        </div>
      ))}

      <h2>Kural görüntüleyici</h2>
      <p className="muted small">Her satırda öncüllerin üyelik dereceleri, kuralın ateşleme gücü ve {fis.type === 'mamdani' ? 'kesilmiş sonuç kümesi' : 'kural çıkışı zᵢ'} (MATLAB Rule Viewer karşılığı).</p>
      <div className="table-wrap">
        <table className="data rule-view">
          <thead>
            <tr>
              <th>#</th>
              {fis.inputs.map((v) => <th key={v.id}>{v.name}</th>)}
              <th>Ateşleme</th>
              {fis.outputs.map((v) => <th key={v.id}>{v.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {fis.rules.map((r, ri) => {
              const f = result.firing[ri];
              return (
                <tr key={r.id} className={f.strength > 1e-6 ? '' : 'dim'}>
                  <td title={ruleText(fis, r)}>{ri + 1}</td>
                  {fis.inputs.map((v, i) => {
                    const c = r.antecedents.find((a) => a.varId === v.id);
                    const t = c?.termId ? v.terms.find((x) => x.id === c.termId) : undefined;
                    if (!t) return <td key={v.id} className="muted small">—</td>;
                    const full = xsIn[i].map((x) => { const m = evalMf(t.mf, x); return c!.not ? 1 - m : m; });
                    const d = f.degrees[i] ?? 0;
                    return (
                      <td key={v.id}>
                        <MiniSet xs={xsIn[i]} mu={full.map((m) => Math.min(m, d))} full={full} marker={vals[i]} />
                        <div className="small">{c!.not ? 'değil ' : ''}{t.name}: <b>{fmtNum(d, 3)}</b></div>
                      </td>
                    );
                  })}
                  <td>
                    <div className="strength"><div style={{ width: `${f.strength * 100}%` }} /></div>
                    <b>{fmtNum(f.strength, 3)}</b> <span className="muted small">{r.connective === 'and' ? fis.andMethod : fis.orMethod}</span>
                  </td>
                  {fis.outputs.map((o, k) => {
                    const c = r.consequents.find((a) => a.varId === o.id);
                    const t = c?.termId ? o.terms.find((x) => x.id === c.termId) : undefined;
                    if (!t) return <td key={o.id} className="muted small">—</td>;
                    if (fis.type === 'sugeno') return <td key={o.id}>{t.name}: z = <b>{fmtNum(result.outputs[k].ruleValues?.[ri] ?? NaN, 3)}</b></td>;
                    const xs = result.outputs[k].xs!;
                    const full = xs.map((y) => evalMf(t.mf, y));
                    return (
                      <td key={o.id}>
                        <MiniSet xs={xs} mu={result.outputs[k].ruleSets![ri]} full={full} />
                        <div className="small">{t.name}</div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row gap no-print">
        <button className="btn ghost sm" onClick={() => exportTablesExcel(`${fis.name} - çıkarım.xlsx`, [
          { name: 'Girişler', columns: ['Değişken', 'Değer'], rows: fis.inputs.map((v, i) => [v.name, vals[i]]) },
          {
            name: 'Kurallar', columns: ['#', 'Kural', 'Ateşleme gücü'],
            rows: fis.rules.map((r, k) => [k + 1, ruleText(fis, r), result.firing[k].strength]),
          },
          { name: 'Çıkışlar', columns: ['Çıkış', 'Durulaştırılmış değer', 'Yöntem'], rows: fis.outputs.map((o, k) => [o.name, result.outputs[k].crisp, DEFUZZ_LABEL[fis.defuzz]]) },
        ])}>Excel</button>
      </div>
    </>
  );
}

function SurfaceView({ fis, vals }: { fis: Fis; vals: number[] }) {
  const [ix, setIx] = useState(0);
  const [iy, setIy] = useState(Math.min(1, fis.inputs.length - 1));
  const [io, setIo] = useState(0);
  const [n, setN] = useState(25);
  const two = fis.inputs.length >= 2 && ix !== iy;
  const surf = useMemo(() => (two ? controlSurface(fis, ix, iy, io, vals, n) : null), [fis, ix, iy, io, n, vals.join(','), two]);
  const curve = useMemo(() => (!two ? responseCurve(fis, ix, io, vals) : null), [fis, ix, io, vals.join(','), two]);
  const out = fis.outputs[io];
  const vOpts = fis.inputs.map((v, k) => ({ value: k, label: v.name }));
  return (
    <section className="panel">
      <h2>{two ? 'Kontrol yüzeyi' : 'Giriş–çıkış eğrisi'}</h2>
      <p className="muted small">Seçilmeyen girişler "Çıkarım" sekmesindeki değerlerinde sabit tutulur. Yüzeydeki ani sıçramalar eksik veya çelişkili kuralları gösterir.</p>
      <div className="row gap wrap panel-gap">
        <Field label="Yatay eksen"><Select value={ix} onChange={setIx} options={vOpts} /></Field>
        {fis.inputs.length >= 2 && <Field label="Dikey eksen"><Select value={iy} onChange={setIy} options={vOpts} /></Field>}
        <Field label="Çıkış"><Select value={io} onChange={setIo} options={fis.outputs.map((v, k) => ({ value: k, label: v.name }))} /></Field>
        {two && <Field label="Çözünürlük"><Select value={n} onChange={setN} options={[15, 25, 41].map((v) => ({ value: v, label: `${v} × ${v}` }))} /></Field>}
      </div>
      {surf && <div className="chart heat-wrap"><Heatmap xs={surf.xs} ys={surf.ys} z={surf.z} xName={fis.inputs[ix].name} yName={fis.inputs[iy].name} zName={out.name} range={out.range} /></div>}
      {curve && (
        <div className="chart">
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={curve} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="x" type="number" domain={fis.inputs[ix].range} tickFormatter={(v) => fmtNum(v, 1)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
              <YAxis domain={out.range} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={50} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `${fis.inputs[ix].name} = ${fmtNum(Number(v), 3)}`} formatter={(v: number) => [fmtNum(v, 3), out.name]} />
              <Line isAnimationActive={false} dataKey="y" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {surf && (
        <p className="muted small">
          Çıkış aralığı: en düşük {fmtNum(Math.min(...surf.z.flat()), 3)}, en yüksek {fmtNum(Math.max(...surf.z.flat()), 3)}.
          Hücrelerin üzerine gelerek değerleri görebilirsiniz.
        </p>
      )}
    </section>
  );
}

/* ───────── Küme işlemleri (öğrenme sayfası) ───────── */

export function FuzzySetsPage() {
  const [range, setRange] = useState<[number, number]>([0, 10]);
  const [a, setA] = useState({ type: 'trimf' as MfType, params: [1, 4, 7] });
  const [b, setB] = useState({ type: 'gaussmf' as MfType, params: [1.5, 6] });
  const [alpha, setAlpha] = useState(0.5);
  const xs = useMemo(() => linspace(range[0], range[1], 201), [range]);
  const data = useMemo(() => xs.map((x) => {
    const ma = evalMf(a, x);
    const mb = evalMf(b, x);
    return { x, A: ma, B: mb, kesisim: Math.min(ma, mb), birlesim: Math.max(ma, mb), tumleyenA: 1 - ma, carpim: ma * mb, probor: ma + mb - ma * mb };
  }), [xs, a, b]);
  const [show, setShow] = useState<'kesisim' | 'birlesim' | 'tumleyenA' | 'carpim' | 'probor'>('kesisim');
  const props = useMemo(() => {
    const p = (key: 'A' | 'B') => {
      const mu = data.map((d) => d[key]);
      let area = 0;
      for (let k = 1; k < xs.length; k++) area += ((mu[k] + mu[k - 1]) / 2) * (xs[k] - xs[k - 1]);
      const cut = xs.filter((_, k) => mu[k] >= alpha - 1e-12);
      return { height: Math.max(...mu), area, cut: cut.length ? [cut[0], cut[cut.length - 1]] : null };
    };
    return { A: p('A'), B: p('B') };
  }, [data, xs, alpha]);
  const errA = checkMf(a);
  const errB = checkMf(b);
  const OP_LABEL = { kesisim: 'A ∩ B (min)', birlesim: 'A ∪ B (max)', tumleyenA: 'Aᶜ = 1 − μA', carpim: 'A · B (çarpım t-norm)', probor: 'A + B − A·B (probor)' };
  const mfEdit = (mf: { type: MfType; params: number[] }, set: (m: { type: MfType; params: number[] }) => void, label: string, err: string | null) => (
    <div className="term" key={label}>
      <div className="term-top">
        <b>{label}</b>
        <select value={mf.type} onChange={(e) => set({ type: e.target.value as MfType, params: defaultParams(e.target.value as MfType, range, 0) })}>
          {CONTINUOUS.map((t) => <option key={t} value={t}>{MF_INFO[t].label}</option>)}
        </select>
      </div>
      <div className="term-params">
        {MF_INFO[mf.type].params.map((pn, k) => (
          <label key={k} className="param"><span>{pn}</span><NumInput value={mf.params[k] ?? 0} digits={3} onChange={(x) => set({ ...mf, params: mf.params.map((p, j) => (j === k ? x : p)) })} /></label>
        ))}
      </div>
      {err && <span className="expr-err">{err}</span>}
    </div>
  );
  return (
    <div className="page">
      <PageHead title="Bulanık küme işlemleri" sub="İki bulanık küme tanımlayın; kesişim, birleşim, tümleyen, α-kesim ve diğer temel kavramları grafik üzerinde inceleyin." />
      <div className="two-col">
        <section className="panel">
          <div className="row gap">
            <span className="muted small">Evren</span>
            <NumInput value={range[0]} digits={1} width={90} onChange={(x) => setRange([x, range[1]])} />
            <span>–</span>
            <NumInput value={range[1]} digits={1} width={90} onChange={(x) => setRange([range[0], x])} />
          </div>
          {mfEdit(a, setA, 'A', errA)}
          {mfEdit(b, setB, 'B', errB)}
          <Field label={`α-kesim düzeyi (α = ${fmtNum(alpha, 2)})`}>
            <input type="range" min={0.01} max={1} step={0.01} value={alpha} onChange={(e) => setAlpha(Number(e.target.value))} />
          </Field>
        </section>
        <section className="panel">
          <h3>Özellikler</h3>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Küme</th><th>Yükseklik</th><th>Normal mi?</th><th>Alan (kardinalite)</th><th>α-kesim [{fmtNum(alpha, 2)}]</th></tr></thead>
              <tbody>
                {(['A', 'B'] as const).map((k) => (
                  <tr key={k}>
                    <td><b>{k}</b></td>
                    <td>{fmtNum(props[k].height, 3)}</td>
                    <td>{props[k].height >= 0.999 ? 'Evet' : 'Hayır'}</td>
                    <td>{fmtNum(props[k].area, 3)}</td>
                    <td>{props[k].cut ? `[${fmtNum(props[k].cut![0], 2)} ; ${fmtNum(props[k].cut![1], 2)}]` : 'boş'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Callout>
            <ul>
              <li><b>Yükseklik:</b> en büyük üyelik derecesi; 1 ise küme <b>normal</b>dir.</li>
              <li><b>α-kesim:</b> üyeliği en az α olan elemanların kesin (klasik) kümesi.</li>
              <li><b>Kesişim/birleşim:</b> klasik tanım min/max; çarpım ve olasılıksal toplam alternatif t-norm ve s-normlardır.</li>
            </ul>
          </Callout>
        </section>
      </div>
      <div className="seg">
        {(Object.keys(OP_LABEL) as (keyof typeof OP_LABEL)[]).map((k) => (
          <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{OP_LABEL[k]}</button>
        ))}
      </div>
      <div className="chart" style={{ marginTop: 10 }}>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" />
            <XAxis dataKey="x" type="number" domain={range} tickFormatter={(v) => fmtNum(v, 1)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
            <YAxis domain={[0, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={34} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `x = ${fmtNum(Number(v), 2)}`} formatter={(v: number, n: string) => [fmtNum(v, 3), n]} />
            <Line isAnimationActive={false} dataKey="A" stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
            <Line isAnimationActive={false} dataKey="B" stroke="var(--accent-2)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
            <Line isAnimationActive={false} dataKey={show} name={OP_LABEL[show]} stroke="var(--good)" strokeWidth={3.5} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <h3>Örnek noktalarda değerler</h3>
      <div className="chart">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={data.filter((_, k) => k % 20 === 0)} margin={{ top: 6, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="x" tickFormatter={(v) => fmtNum(v, 1)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
            <YAxis domain={[0, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={34} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [fmtNum(v, 3), n]} />
            <Bar isAnimationActive={false} dataKey="A" fill="var(--accent)" />
            <Bar isAnimationActive={false} dataKey="B" fill="var(--accent-2)" />
            <Bar isAnimationActive={false} dataKey={show} name={OP_LABEL[show]} fill="var(--good)" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
