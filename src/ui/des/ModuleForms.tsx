import { useState } from 'react';
import {
  ACTION_LABEL, Allocation, AssignModule, BatchModule, checkExpr, CreateModule, DecideModule, FlowModule, HoldModule, KIND_LABEL, MatchModule,
  ProcessModule, RecordModule, RouteModule, SeparateModule, SET_RULE_LABEL, SetRule, SignalModule, SimModel, StationModule,
  AccessModule, ConveyModule, ExitModule, FreeModule, RequestModule, TransportModule, TRANSPORTER_RULE_LABEL, TransporterRule,
  PickStationModule, queueName, RemoveModule, SearchModule,
} from '../../engine/des';
import { Field, Modal, NumInput, Select } from '../components';
import { InputAnalyzerPanel } from './InputAnalyzer';

const DIST_HELP: { code: string; label: string }[] = [
  { code: 'EXPO(5)', label: 'EXPO(ortalama) — üstel' },
  { code: 'TRIA(1,3,6)', label: 'TRIA(min, en olası, maks) — üçgen' },
  { code: 'UNIF(2,8)', label: 'UNIF(min, maks) — düzgün' },
  { code: 'NORM(10,2)', label: 'NORM(ortalama, std) — normal' },
  { code: 'ERLA(2,3)', label: 'ERLA(üstel ort., k) — Erlang' },
  { code: 'GAMM(2,3)', label: 'GAMM(ölçek β, şekil α) — gamma' },
  { code: 'LOGN(10,3)', label: 'LOGN(ortalama, std) — lognormal' },
  { code: 'WEIB(2.5,5.3)', label: 'WEIB(ölçek β, şekil α) — Weibull' },
  { code: 'BETA(2,3)', label: 'BETA(α1, α2) — beta (0–1)' },
  { code: 'POIS(4)', label: 'POIS(ortalama) — Poisson' },
  { code: 'DISC(0.3,1, 1.0,2)', label: 'DISC(kümülatif olas., değer, …) — kesikli' },
  { code: '5', label: 'Sabit değer' },
];

/** Arena ifade girişi: anlık sözdizimi denetimi ve dağılım yardımcısı */
export function ExprInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; fit?: boolean }) {
  const err = props.value.trim() ? checkExpr(props.value) : 'İfade boş';
  const [open, setOpen] = useState(false);
  const [fitOpen, setFitOpen] = useState(false);
  return (
    <div className="expr">
      <div className="expr-row">
        <input className={'mono' + (err ? ' invalid' : '')} value={props.value} placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)} spellCheck={false} />
        <button type="button" className="btn ghost sm" title="Dağılım ekle" onClick={() => setOpen(!open)}>ƒx</button>
        {props.fit !== false && (
          <button type="button" className="btn ghost sm" title="Veriden dağılım uydur (Girdi analizi)" onClick={() => setFitOpen(true)}>📊</button>
        )}
      </div>
      {fitOpen && (
        <Modal title="Veriden dağılım uydur" wide onClose={() => setFitOpen(false)}>
          <InputAnalyzerPanel onUse={(expr) => { props.onChange(expr); setFitOpen(false); }} />
        </Modal>
      )}
      {open && (
        <div className="expr-menu">
          {DIST_HELP.map((d) => (
            <button type="button" key={d.code} onClick={() => { props.onChange(d.code); setOpen(false); }}>
              <code>{d.code}</code> <span className="muted small">{d.label}</span>
            </button>
          ))}
        </div>
      )}
      {err && <span className="expr-err">{err}</span>}
    </div>
  );
}

function NextSelect({ model, self, value, onChange, label = 'Sonraki modül' }: {
  model: SimModel; self: string; value: string | null; onChange: (v: string | null) => void; label?: string;
}) {
  return (
    <Field label={label}>
      <Select
        value={value ?? ''}
        onChange={(v) => onChange(v === '' ? null : v)}
        options={[
          { value: '', label: '— bağlı değil —' },
          ...model.modules.filter((m) => m.id !== self && m.kind !== 'create').map((m) => ({ value: m.id, label: `${m.name} (${KIND_LABEL[m.kind]})` })),
        ]}
      />
    </Field>
  );
}

const ALLOC_OPTS: { value: Allocation; label: string }[] = [
  { value: 'VA', label: 'Katma değerli (VA)' },
  { value: 'NVA', label: 'Katma değersiz (NVA)' },
  { value: 'Transfer', label: 'Taşıma' },
  { value: 'Wait', label: 'Bekleme' },
  { value: 'Other', label: 'Diğer' },
];

export function ModuleForm({ model, m, onChange, onDelete }: {
  model: SimModel; m: FlowModule; onChange: (m: FlowModule) => void; onDelete: () => void;
}) {
  const set = <T extends FlowModule>(patch: Partial<T>) => onChange({ ...m, ...patch } as FlowModule);
  const entityTypes = [...new Set(model.modules.flatMap((x) => (x.kind === 'create' ? [x.entityType] : [])))];

  return (
    <div className="module-form">
      <div className="mf-head">
        <span className={`kind-chip kind-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
        <button className="btn ghost sm danger" onClick={onDelete}>Modülü sil</button>
      </div>
      <Field label="Ad"><input value={m.name} onChange={(e) => set({ name: e.target.value })} /></Field>

      {m.kind === 'create' && (() => {
        const c = m as CreateModule;
        return (
          <>
            <Field label="Varlık tipi" help="Örn. Müşteri, Parça. Raporlar varlık tipine göre ayrılır.">
              <input list="entity-types" value={c.entityType} onChange={(e) => set<CreateModule>({ entityType: e.target.value })} />
              <datalist id="entity-types">{entityTypes.map((t) => <option key={t} value={t} />)}</datalist>
            </Field>
            <Field label="Varış tipi (Type)">
              <Select value={c.arrivalType ?? 'aralik'} onChange={(v) => set<CreateModule>({ arrivalType: v })}
                options={[{ value: 'aralik', label: 'Varışlar arası süre (Expression / Random)' }, { value: 'cizelge', label: 'Zamana bağlı varış hızı (Schedule)' }]} />
            </Field>
            {(c.arrivalType ?? 'aralik') === 'aralik' ? (
              <Field label="Varışlar arası süre" help="Arena: Time Between Arrivals. Örn. EXPO(5) = ortalama 5 zaman biriminde bir.">
                <ExprInput value={c.interarrival} onChange={(v) => set<CreateModule>({ interarrival: v })} />
              </Field>
            ) : (
              <Field label="Varış çizelgesi" help="Saatlik varış hızları 'Kaynaklar ve çizelgeler' sekmesinde tanımlanır (tip: Varış). Varışlar Poisson sürecidir; hız zamana göre değişir.">
                <Select value={c.schedule ?? ''} onChange={(v) => set<CreateModule>({ schedule: v })}
                  options={[{ value: '', label: '— seçin —' }, ...(model.schedules ?? []).filter((s) => s.type === 'varis').map((s) => ({ value: s.name, label: s.name }))]} />
                {!(model.schedules ?? []).some((s) => s.type === 'varis') && <span className="expr-err">Önce bir varış çizelgesi tanımlayın.</span>}
              </Field>
            )}
            <div className="grid tight">
              <Field label="Varış başına varlık"><ExprInput value={c.batchSize} onChange={(v) => set<CreateModule>({ batchSize: v })} /></Field>
              <Field label="En fazla varış" help="0 = sınırsız"><NumInput value={c.maxArrivals} onChange={(v) => set<CreateModule>({ maxArrivals: Math.max(0, Math.round(v)) })} min={0} /></Field>
              <Field label="İlk varış zamanı"><ExprInput value={c.firstCreation} onChange={(v) => set<CreateModule>({ firstCreation: v })} /></Field>
            </div>
            <NextSelect model={model} self={m.id} value={c.next} onChange={(v) => set<CreateModule>({ next: v })} />
          </>
        );
      })()}

      {m.kind === 'process' && (() => {
        const p = m as ProcessModule;
        const seizes = p.action !== 'delay';
        return (
          <>
            <Field label="Eylem (Action)">
              <Select value={p.action} onChange={(v) => set<ProcessModule>({ action: v, resources: v === 'delay' ? [] : p.resources.length ? p.resources : model.resources.slice(0, 1).map((r) => ({ resource: r.name, quantity: 1 })) })}
                options={(Object.keys(ACTION_LABEL) as ProcessModule['action'][]).map((a) => ({ value: a, label: ACTION_LABEL[a] }))} />
            </Field>
            {seizes && (
              <Field label="Kaynaklar">
                <div className="res-list">
                  {p.resources.map((u, k) => {
                    const setU = (patch: Partial<typeof u>) => set<ProcessModule>({ resources: p.resources.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                    const isSet = u.type === 'kume';
                    const sets = model.sets ?? [];
                    const names = isSet ? sets.map((s) => s.name) : model.resources.map((r) => r.name);
                    return (
                      <div key={k} className="res-use">
                        <div className="row gap">
                          <Select value={isSet ? 'kume' : 'kaynak'} onChange={(v) => setU(v === 'kume'
                            ? { type: 'kume', resource: sets[0]?.name ?? '', rule: u.rule ?? 'tercih' }
                            : { type: 'kaynak', resource: model.resources[0]?.name ?? '', rule: undefined, saveAttr: undefined })}
                            options={[{ value: 'kaynak', label: 'Kaynak' }, { value: 'kume', label: 'Küme (Set)' }]} />
                          <Select value={u.resource} onChange={(v) => setU({ resource: v })}
                            options={[...names.map((n) => ({ value: n, label: n })), ...(names.includes(u.resource) ? [] : [{ value: u.resource, label: `${u.resource || '—'} (tanımsız)` }])]} />
                          <NumInput value={u.quantity} width={104} min={1} onChange={(v) => setU({ quantity: Math.max(1, Math.round(v)) })} suffix="adet" />
                          <button className="btn icon" onClick={() => set<ProcessModule>({ resources: p.resources.filter((_, j) => j !== k) })}>✕</button>
                        </div>
                        {isSet && p.action !== 'delay-release' && (
                          <div className="row gap res-set-opts">
                            <label className="small">Seçim kuralı{' '}
                              <select value={u.rule ?? 'tercih'} onChange={(e) => setU({ rule: e.target.value as SetRule })}>
                                {(Object.keys(SET_RULE_LABEL) as SetRule[]).map((r) => <option key={r} value={r}>{SET_RULE_LABEL[r]}</option>)}
                              </select>
                            </label>
                            <label className="small">Seçileni kaydet (öznitelik){' '}
                              <input value={u.saveAttr ?? ''} placeholder="isteğe bağlı" onChange={(e) => setU({ saveAttr: e.target.value })} style={{ width: 130 }} />
                            </label>
                          </div>
                        )}
                        {isSet && p.action === 'delay-release' && <span className="muted small">Bu varlığın kümeden aldığı üye bırakılır.</span>}
                        {isSet && sets.length === 0 && <span className="expr-err">Önce "Küme" tablosundan bir kaynak kümesi tanımlayın.</span>}
                      </div>
                    );
                  })}
                  {model.resources.length > 0 && (
                    <button className="btn ghost sm" onClick={() => set<ProcessModule>({ resources: [...p.resources, { resource: model.resources[0].name, quantity: 1 }] })}>+ Kaynak ekle</button>
                  )}
                  {model.resources.length === 0 && <span className="expr-err">Önce "Kaynaklar" sekmesinden kaynak tanımlayın.</span>}
                </div>
              </Field>
            )}
            <Field label="Süre (Delay)" help="İşlem süresi ifadesi; öznitelik adı da yazılabilir.">
              <ExprInput value={p.delay} onChange={(v) => set<ProcessModule>({ delay: v })} />
            </Field>
            <div className="grid tight">
              <Field label="Süre tipi (Allocation)"><Select value={p.allocation} onChange={(v) => set<ProcessModule>({ allocation: v })} options={ALLOC_OPTS} /></Field>
              {seizes && (
                <Field label="Öncelik">
                  <Select value={p.priority} onChange={(v) => set<ProcessModule>({ priority: v })}
                    options={[{ value: 1, label: 'Yüksek (1)' }, { value: 2, label: 'Orta (2)' }, { value: 3, label: 'Düşük (3)' }]} />
                </Field>
              )}
              {seizes && p.action !== 'delay-release' && (
                <Field label="Kuyruk kuralı">
                  <Select value={p.queueRule} onChange={(v) => set<ProcessModule>({ queueRule: v })}
                    options={[{ value: 'FIFO', label: 'İlk gelen ilk (FIFO)' }, { value: 'LIFO', label: 'Son gelen ilk (LIFO)' },
                      { value: 'LVF', label: 'Düşük değer önce' }, { value: 'HVF', label: 'Yüksek değer önce' }]} />
                </Field>
              )}
              {(p.queueRule === 'LVF' || p.queueRule === 'HVF') && seizes && (
                <Field label="Sıralama özniteliği"><input value={p.rankAttribute} onChange={(e) => set<ProcessModule>({ rankAttribute: e.target.value })} /></Field>
              )}
            </div>
            <NextSelect model={model} self={m.id} value={p.next} onChange={(v) => set<ProcessModule>({ next: v })} />
          </>
        );
      })()}

      {m.kind === 'decide' && (() => {
        const d = m as DecideModule;
        const two = d.branches.length === 1;
        return (
          <>
            <Field label="Karar tipi">
              <Select value={d.type} onChange={(v) => set<DecideModule>({ type: v, branches: d.branches.map((b) => ({ ...b, value: v === 'olasilik' ? '50' : 'Oznitelik == 1' })) })}
                options={[{ value: 'olasilik', label: 'Olasılığa göre (by Chance)' }, { value: 'kosul', label: 'Koşula göre (by Condition)' }]} />
            </Field>
            {d.branches.map((b, k) => (
              <div key={k} className="branch">
                <Field label={two ? (d.type === 'olasilik' ? 'Doğru yüzdesi (%)' : 'Koşul (doğruysa)') : `${k + 1}. dal ${d.type === 'olasilik' ? '(%)' : 'koşulu'}`}>
                  {d.type === 'olasilik'
                    ? <NumInput value={Number(b.value) || 0} digits={1} min={0} max={100} suffix="%" onChange={(v) => set<DecideModule>({ branches: d.branches.map((x, j) => (j === k ? { ...x, value: String(v) } : x)) })} />
                    : <ExprInput value={b.value} onChange={(v) => set<DecideModule>({ branches: d.branches.map((x, j) => (j === k ? { ...x, value: v } : x)) })} />}
                </Field>
                <NextSelect model={model} self={m.id} value={b.next} label={two ? 'Doğru ise →' : `${k + 1}. dal →`}
                  onChange={(v) => set<DecideModule>({ branches: d.branches.map((x, j) => (j === k ? { ...x, next: v } : x)) })} />
                {!two && <button className="btn icon" onClick={() => set<DecideModule>({ branches: d.branches.filter((_, j) => j !== k) })}>✕</button>}
              </div>
            ))}
            <button className="btn ghost sm" onClick={() => set<DecideModule>({ branches: [...d.branches, { value: d.type === 'olasilik' ? '0' : 'Oznitelik == 2', next: null }] })}>
              + Dal ekle (n yollu karar)
            </button>
            <NextSelect model={model} self={m.id} value={d.elseNext} label={two ? 'Yanlış ise →' : 'Diğer (else) →'} onChange={(v) => set<DecideModule>({ elseNext: v })} />
            {d.type === 'olasilik' && <p className="muted small">"Yanlış/Diğer" dalı kalan olasılığı (%{Math.max(0, 100 - d.branches.reduce((a, b) => a + (Number(b.value) || 0), 0))}) alır.</p>}
          </>
        );
      })()}

      {m.kind === 'assign' && (() => {
        const a = m as AssignModule;
        return (
          <>
            <Field label="Atamalar" help="Öznitelik: her varlığa özel (ör. VarisZamani = TNOW). Değişken: tüm modelde ortak.">
              <div className="assign-list">
                {a.assignments.map((x, k) => (
                  <div key={k} className="assign-row">
                    <Select value={x.type} onChange={(v) => set<AssignModule>({ assignments: a.assignments.map((y, j) => (j === k ? { ...y, type: v } : y)) })}
                      options={[{ value: 'oznitelik', label: 'Öznitelik' }, { value: 'degisken', label: 'Değişken' }, { value: 'varlik-tipi', label: 'Varlık tipi' }, { value: 'is-sirasi', label: 'İş sırası' }]} />
                    {x.type === 'is-sirasi' && (
                      <select value={x.value} onChange={(e) => set<AssignModule>({ assignments: a.assignments.map((y, j) => (j === k ? { ...y, value: e.target.value, name: 'Entity.Sequence' } : y)) })}>
                        {!(model.sequences ?? []).some((s) => s.name === x.value) && <option value={x.value}>— iş sırası seçin —</option>}
                        {(model.sequences ?? []).map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                      </select>
                    )}
                    {x.type !== 'varlik-tipi' && x.type !== 'is-sirasi' && <input placeholder="ad" value={x.name} onChange={(e) => set<AssignModule>({ assignments: a.assignments.map((y, j) => (j === k ? { ...y, name: e.target.value } : y)) })} />}
                    {x.type === 'is-sirasi' ? null : x.type === 'varlik-tipi'
                      ? <input placeholder="yeni tip" value={x.value} onChange={(e) => set<AssignModule>({ assignments: a.assignments.map((y, j) => (j === k ? { ...y, value: e.target.value, name: 'Entity.Type' } : y)) })} />
                      : <ExprInput value={x.value} onChange={(v) => set<AssignModule>({ assignments: a.assignments.map((y, j) => (j === k ? { ...y, value: v } : y)) })} />}
                    <button className="btn icon" onClick={() => set<AssignModule>({ assignments: a.assignments.filter((_, j) => j !== k) })}>✕</button>
                  </div>
                ))}
                <button className="btn ghost sm" onClick={() => set<AssignModule>({ assignments: [...a.assignments, { type: 'oznitelik', name: 'Oznitelik', value: 'TNOW' }] })}>+ Atama ekle</button>
              </div>
            </Field>
            <NextSelect model={model} self={m.id} value={a.next} onChange={(v) => set<AssignModule>({ next: v })} />
          </>
        );
      })()}

      {m.kind === 'record' && (() => {
        const r = m as RecordModule;
        return (
          <>
            <Field label="Kayıt tipi">
              <Select value={r.type} onChange={(v) => set<RecordModule>({ type: v, value: v === 'sayac' ? '1' : v === 'zaman-araligi' ? 'VarisZamani' : 'TNOW' })}
                options={[{ value: 'sayac', label: 'Sayaç (Count)' }, { value: 'zaman-araligi', label: 'Zaman aralığı (Time Interval)' }, { value: 'ifade', label: 'İfade (Expression)' }]} />
            </Field>
            {r.type === 'zaman-araligi'
              ? <Field label="Başlangıç zamanını tutan öznitelik" help="Daha önce bir Assign'da TNOW atanmış öznitelik."><input value={r.value} onChange={(e) => set<RecordModule>({ value: e.target.value })} /></Field>
              : <Field label={r.type === 'sayac' ? 'Artış miktarı' : 'Kaydedilecek ifade'}><ExprInput value={r.value} onChange={(v) => set<RecordModule>({ value: v })} /></Field>}
            <Field label="İstatistik adı (raporda görünür)"><input value={r.tallyName} onChange={(e) => set<RecordModule>({ tallyName: e.target.value })} /></Field>
            <Field label="Küme indeksi (Counter / Tally Set) — isteğe bağlı"
              help={`Doluysa her indeks ayrı istatistik olur: "${r.tallyName || 'Ad'}(1)", "${r.tallyName || 'Ad'}(2)"… Ör. öznitelik Tip.`}>
              <input className={'mono' + (r.index?.trim() && checkExpr(r.index) ? ' invalid' : '')} value={r.index ?? ''} placeholder="boş: tek istatistik"
                onChange={(e) => set<RecordModule>({ index: e.target.value.trim() ? e.target.value : undefined })} spellCheck={false} />
            </Field>
            <NextSelect model={model} self={m.id} value={r.next} onChange={(v) => set<RecordModule>({ next: v })} />
          </>
        );
      })()}

      {m.kind === 'batch' && (() => {
        const b = m as BatchModule;
        return (
          <>
            <Field label="Grup tipi" help="Geçici: Separate ile yeniden ayrılır (ör. koli, palet). Kalıcı: üyeler birleşip tek varlık olur (ör. montaj).">
              <Select value={b.type} onChange={(v) => set<BatchModule>({ type: v })}
                options={[{ value: 'gecici', label: 'Geçici (Temporary)' }, { value: 'kalici', label: 'Kalıcı (Permanent)' }]} />
            </Field>
            <Field label="Grup büyüklüğü (Batch Size)"><ExprInput value={b.size} onChange={(v) => set<BatchModule>({ size: v })} fit={false} /></Field>
            <Field label="Gruplama kuralı">
              <Select value={b.rule} onChange={(v) => set<BatchModule>({ rule: v })}
                options={[{ value: 'herhangi', label: 'Geliş sırasıyla (Any Entity)' }, { value: 'oznitelik', label: 'Aynı öznitelik değeri (By Attribute)' }]} />
            </Field>
            {b.rule === 'oznitelik' && <Field label="Öznitelik adı"><input value={b.attribute} onChange={(e) => set<BatchModule>({ attribute: e.target.value })} /></Field>}
            <NextSelect model={model} self={m.id} value={b.next} onChange={(v) => set<BatchModule>({ next: v })} />
            <p className="muted small">Grup tamamlanana kadar varlıklar "{b.name}.Queue" kuyruğunda bekler. Grubu temsil eden varlık, son gelen üyenin özniteliklerini taşır.</p>
          </>
        );
      })()}

      {m.kind === 'separate' && (() => {
        const s = m as SeparateModule;
        return (
          <>
            <Field label="Ayırma tipi">
              <Select value={s.type} onChange={(v) => set<SeparateModule>({ type: v })}
                options={[{ value: 'grubu-ayir', label: 'Grubu ayır (Split Existing Batch)' }, { value: 'kopyala', label: 'Kopyala (Duplicate Original)' }]} />
            </Field>
            {s.type === 'kopyala' && <Field label="Kopya sayısı"><ExprInput value={s.copies} onChange={(v) => set<SeparateModule>({ copies: v })} fit={false} /></Field>}
            <NextSelect model={model} self={m.id} value={s.next} label={s.type === 'kopyala' ? 'Asıl varlık →' : 'Ayrılan üyeler →'} onChange={(v) => set<SeparateModule>({ next: v })} />
            {s.type === 'kopyala' && <NextSelect model={model} self={m.id} value={s.duplicateNext} label="Kopyalar →" onChange={(v) => set<SeparateModule>({ duplicateNext: v })} />}
            <p className="muted small">{s.type === 'kopyala'
              ? 'Kopyalar asıl varlığın özniteliklerini taşır; kaynak tutmazlar.'
              : 'Geçici Batch ile oluşturulmuş grubu üyelerine ayırır; grup değilse varlık olduğu gibi geçer.'}</p>
          </>
        );
      })()}

      {m.kind === 'hold' && (() => {
        const h = m as HoldModule;
        return (
          <>
            <Field label="Bekleme tipi">
              <Select value={h.type} onChange={(v) => set<HoldModule>({ type: v })}
                options={[{ value: 'sinyal', label: 'Sinyal bekle (Wait for Signal)' }, { value: 'kosul', label: 'Koşul bekle (Scan for Condition)' }]} />
            </Field>
            {h.type === 'sinyal' ? (
              <>
                <Field label="Bekleme değeri (sinyal kodu)" help="Signal modülü aynı değeri gönderdiğinde varlık serbest kalır. Öznitelik de yazılabilir (ör. ParcaNo).">
                  <ExprInput value={h.signal} onChange={(v) => set<HoldModule>({ signal: v })} fit={false} />
                </Field>
                <Field label="Sinyal başına en fazla çıkan" help="Boş: o değeri bekleyenlerin hepsi">
                  <input className="mono" value={h.limit} placeholder="hepsi" onChange={(e) => set<HoldModule>({ limit: e.target.value })} />
                </Field>
              </>
            ) : (
              <Field label="Koşul" help="Her olaydan sonra denetlenir; doğru oldukça kuyruğun başındaki varlık çıkar. Ör. NQ(Montaj.Queue) < 3, NR(Operatör) == 0">
                <ExprInput value={h.condition} onChange={(v) => set<HoldModule>({ condition: v })} fit={false} />
              </Field>
            )}
            <NextSelect model={model} self={m.id} value={h.next} onChange={(v) => set<HoldModule>({ next: v })} />
            <p className="muted small">Bekleyenler "{h.name}.Queue" kuyruğunda durur; bekleme süreleri raporda kuyruk istatistiği olarak görünür.</p>
          </>
        );
      })()}

      {m.kind === 'signal' && (() => {
        const s = m as SignalModule;
        return (
          <>
            <Field label="Sinyal değeri" help="Bu değeri bekleyen tüm Hold modüllerindeki varlıklar serbest kalır.">
              <ExprInput value={s.value} onChange={(v) => set<SignalModule>({ value: v })} fit={false} />
            </Field>
            <Field label="Toplam en fazla serbest bırakılan" help="Boş: sınırsız">
              <input className="mono" value={s.limit} placeholder="sınırsız" onChange={(e) => set<SignalModule>({ limit: e.target.value })} />
            </Field>
            <NextSelect model={model} self={m.id} value={s.next} onChange={(v) => set<SignalModule>({ next: v })} />
            <p className="muted small">Sinyali gönderen varlık hemen devam eder; serbest kalanlar aynı anda, ondan sonra ilerler. O anda bekleyen yoksa sinyal kaybolur (Arena ile aynı).</p>
          </>
        );
      })()}

      {m.kind === 'match' && (() => {
        const mt = m as MatchModule;
        return (
          <>
            <p className="muted small">Her giriş bir varlık tipi için ayrı kuyruktur. Her kuyrukta en az bir varlık olunca birer varlık aynı anda kendi çıkışından devam eder.</p>
            {mt.inputs.map((i, k) => (
              <div key={k} className="branch">
                <Field label={`${k + 1}. giriş: varlık tipi`}>
                  <input list="entity-types" value={i.entityType} onChange={(e) => set<MatchModule>({ inputs: mt.inputs.map((x, j) => (j === k ? { ...x, entityType: e.target.value } : x)) })} />
                  <datalist id="entity-types">{entityTypes.map((t) => <option key={t} value={t} />)}</datalist>
                </Field>
                <NextSelect model={model} self={m.id} value={i.next} label={`${k + 1}. çıkış →`}
                  onChange={(v) => set<MatchModule>({ inputs: mt.inputs.map((x, j) => (j === k ? { ...x, next: v } : x)) })} />
                {mt.inputs.length > 2 && <button className="btn icon" onClick={() => set<MatchModule>({ inputs: mt.inputs.filter((_, j) => j !== k) })}>✕</button>}
              </div>
            ))}
            {mt.inputs.length < 5 && <button className="btn ghost sm" onClick={() => set<MatchModule>({ inputs: [...mt.inputs, { entityType: `Tip ${mt.inputs.length + 1}`, next: null }] })}>+ Giriş ekle</button>}
            <Field label="Eşleştirme kuralı">
              <Select value={mt.rule} onChange={(v) => set<MatchModule>({ rule: v })}
                options={[{ value: 'herhangi', label: 'Herhangi (Any Entities)' }, { value: 'oznitelik', label: 'Aynı öznitelik değeri (Based on Attribute)' }]} />
            </Field>
            {mt.rule === 'oznitelik' && <Field label="Öznitelik adı" help="Ör. SiparisNo: aynı siparişin parçaları eşleşir."><input value={mt.attribute} onChange={(e) => set<MatchModule>({ attribute: e.target.value })} /></Field>}
            <p className="muted small">Birleştirmek için çıkışları bir Batch'e (kalıcı) bağlayın.</p>
          </>
        );
      })()}

      {m.kind === 'station' && (
        <>
          <NextSelect model={model} self={m.id} value={(m as StationModule).next} onChange={(v) => set<StationModule>({ next: v })} />
          <p className="muted small">Route ile gelinen yer. Varlık istasyona ulaşınca sıfır sürede bağlı modüle geçer. İş sıralarında (Değişkenler ve iş sıraları sekmesi) bu istasyon seçilebilir.</p>
        </>
      )}

      {m.kind === 'route' && (() => {
        const r = m as RouteModule;
        const stations = model.modules.filter((x) => x.kind === 'station');
        return (
          <>
            <Field label="Taşıma süresi (Route Time)" help="Raporda 'Taşıma süresi' olarak varlık süresine eklenir.">
              <ExprInput value={r.duration} onChange={(v) => set<RouteModule>({ duration: v })} />
            </Field>
            <Field label="Hedef tipi">
              <Select value={r.type} onChange={(v) => set<RouteModule>({ type: v })}
                options={[{ value: 'istasyon', label: 'İstasyon (Station)' }, { value: 'sira', label: 'İş sırasına göre (By Sequence)' }]} />
            </Field>
            {r.type === 'istasyon' ? (
              <Field label="Hedef istasyon">
                <Select value={r.destination ?? ''} onChange={(v) => set<RouteModule>({ destination: v || null })}
                  options={[{ value: '', label: '— seçin —' }, ...stations.map((x) => ({ value: x.id, label: x.name }))]} />
              </Field>
            ) : (
              <p className="muted small">Varlık, Assign ile atanmış iş sırasının bir sonraki istasyonuna gider. İş sıralarını "Değişkenler ve iş sıraları" sekmesinde tanımlayın.</p>
            )}
            {stations.length === 0 && <span className="expr-err">Önce bir Station modülü ekleyin.</span>}
          </>
        );
      })()}

      {(m.kind === 'request' || m.kind === 'transport' || m.kind === 'free') && (() => {
        const t = m as RequestModule | TransportModule | FreeModule;
        const names = (model.transporters ?? []).map((x) => x.name);
        return (
          <>
            <Field label="Taşıyıcı (Transporter)">
              <Select value={t.transporter} onChange={(v) => set<RequestModule>({ transporter: v })}
                options={[...(names.includes(t.transporter) ? [] : [{ value: t.transporter, label: t.transporter ? `${t.transporter} (tanımsız)` : '— seçin —' }]), ...names.map((n) => ({ value: n, label: n }))]} />
            </Field>
            {names.length === 0 && <span className="expr-err">Önce İleri Taşıma → Taşıyıcı sayfasında bir taşıyıcı tanımlayın.</span>}
            {m.kind === 'request' && (() => {
              const r = m as RequestModule;
              return (
                <>
                  <Field label="Birim seçimi (Selection Rule)">
                    <Select value={r.rule} onChange={(v) => set<RequestModule>({ rule: v })}
                      options={(Object.keys(TRANSPORTER_RULE_LABEL) as TransporterRule[]).map((k) => ({ value: k, label: TRANSPORTER_RULE_LABEL[k] }))} />
                  </Field>
                  <Field label="Seçilen birimi kaydet (öznitelik) — isteğe bağlı"><input value={r.saveAttr} onChange={(e) => set<RequestModule>({ saveAttr: e.target.value })} /></Field>
                  <p className="muted small">Boş birim yoksa varlık kuyrukta bekler. Birim, bulunduğu istasyondan varlığın istasyonuna mesafe / hız sürede boş gelir.</p>
                  <NextSelect model={model} self={m.id} value={r.next} onChange={(v) => set<RequestModule>({ next: v })} />
                </>
              );
            })()}
            {m.kind === 'free' && <NextSelect model={model} self={m.id} value={(m as FreeModule).next} onChange={(v) => set<FreeModule>({ next: v })} />}
          </>
        );
      })()}

      {(m.kind === 'access' || m.kind === 'convey' || m.kind === 'exit') && (() => {
        const c = m as AccessModule | ConveyModule | ExitModule;
        const names = (model.conveyors ?? []).map((x) => x.name);
        return (
          <>
            <Field label="Konveyör (Conveyor)">
              <Select value={c.conveyor} onChange={(v) => set<AccessModule>({ conveyor: v })}
                options={[...(names.includes(c.conveyor) ? [] : [{ value: c.conveyor, label: c.conveyor ? `${c.conveyor} (tanımsız)` : '— seçin —' }]), ...names.map((n) => ({ value: n, label: n }))]} />
            </Field>
            {names.length === 0 && <span className="expr-err">Önce İleri Taşıma → Konveyör sayfasında bir konveyör tanımlayın.</span>}
            {m.kind === 'access' && (
              <>
                <Field label="Kapladığı hücre sayısı"><ExprInput value={(m as AccessModule).cells} onChange={(v) => set<AccessModule>({ cells: v })} fit={false} /></Field>
                <NextSelect model={model} self={m.id} value={(m as AccessModule).next} onChange={(v) => set<AccessModule>({ next: v })} />
              </>
            )}
            {m.kind === 'exit' && <NextSelect model={model} self={m.id} value={(m as ExitModule).next} onChange={(v) => set<ExitModule>({ next: v })} />}
          </>
        );
      })()}

      {(m.kind === 'transport' || m.kind === 'convey') && (() => {
        const r = m as TransportModule | ConveyModule;
        const stations = model.modules.filter((x) => x.kind === 'station');
        return (
          <>
            <Field label="Hedef tipi">
              <Select value={r.type} onChange={(v) => set<TransportModule>({ type: v })}
                options={[{ value: 'istasyon', label: 'İstasyon (Station)' }, { value: 'sira', label: 'İş sırasına göre (By Sequence)' }]} />
            </Field>
            {r.type === 'istasyon' && (
              <Field label="Hedef istasyon">
                <Select value={r.destination ?? ''} onChange={(v) => set<TransportModule>({ destination: v || null })}
                  options={[{ value: '', label: '— seçin —' }, ...stations.map((x) => ({ value: x.id, label: x.name }))]} />
              </Field>
            )}
            <p className="muted small">Süre: {m.kind === 'transport' ? 'iki istasyon arası mesafe / taşıyıcı hızı' : 'konveyör üzerindeki yol / bant hızı'} (raporda "Taşıma süresi").</p>
          </>
        );
      })()}

      {(m.kind === 'search' || m.kind === 'remove') && (() => {
        const qs = model.modules.flatMap((x) =>
          (x.kind === 'process' && x.action !== 'delay' && x.action !== 'delay-release') || x.kind === 'hold' || x.kind === 'request' || x.kind === 'access' ? [queueName(x)] : []);
        const q = (m as SearchModule | RemoveModule).queue;
        return (
          <>
            <Field label="Kuyruk">
              <Select value={q} onChange={(v) => set<SearchModule>({ queue: v })}
                options={[...(qs.includes(q) ? [] : [{ value: q, label: q ? `${q} (yok)` : '— seçin —' }]), ...qs.map((n) => ({ value: n, label: n }))]} />
            </Field>
            {m.kind === 'search' && (() => {
              const r = m as SearchModule;
              return (
                <>
                  <Field label="Arama koşulu" help="Kuyruktaki her varlık için, o varlığın öznitelikleriyle değerlendirilir; baştan sona ilk sağlayan bulunur. Ör. Tip == 2">
                    <ExprInput value={r.condition} onChange={(v) => set<SearchModule>({ condition: v })} fit={false} />
                  </Field>
                  <Field label="Bulunan sırayı yaz (değişken)" help="Bulunan varlığın kuyruktaki sırası (1'den); bulunamazsa 0. Remove'da sıra olarak kullanılır.">
                    <input value={r.saveVar} onChange={(e) => set<SearchModule>({ saveVar: e.target.value })} />
                  </Field>
                  <NextSelect model={model} self={m.id} value={r.next} onChange={(v) => set<SearchModule>({ next: v })} label="Bulunduysa" />
                  <NextSelect model={model} self={m.id} value={r.elseNext} onChange={(v) => set<SearchModule>({ elseNext: v })} label="Bulunamadıysa" />
                </>
              );
            })()}
            {m.kind === 'remove' && (() => {
              const r = m as RemoveModule;
              return (
                <>
                  <Field label="Çıkarılacak varlığın sırası" help="Kuyruktaki sıra (1 = baştaki). Genelde Search'ün yazdığı değişken (J).">
                    <ExprInput value={r.rank} onChange={(v) => set<RemoveModule>({ rank: v })} fit={false} />
                  </Field>
                  <NextSelect model={model} self={m.id} value={r.next} onChange={(v) => set<RemoveModule>({ next: v })} label="Remove'a gelen varlık" />
                  <NextSelect model={model} self={m.id} value={r.removedNext} onChange={(v) => set<RemoveModule>({ removedNext: v })} label="Kuyruktan çıkarılan varlık" />
                </>
              );
            })()}
          </>
        );
      })()}

      {m.kind === 'pickstation' && (() => {
        const r = m as PickStationModule;
        const stations = model.modules.filter((x) => x.kind === 'station');
        const setC = (k: number, p: Partial<PickStationModule['candidates'][number]>) => set<PickStationModule>({ candidates: r.candidates.map((x, j) => (j === k ? { ...x, ...p } : x)) });
        return (
          <>
            <Field label="Seçim">
              <Select value={r.rule} onChange={(v) => set<PickStationModule>({ rule: v })}
                options={[{ value: 'min', label: 'İfadesi en küçük olan (Minimum)' }, { value: 'max', label: 'İfadesi en büyük olan (Maximum)' }]} />
            </Field>
            <table className="data edit">
              <thead><tr><th>#</th><th>Aday istasyon</th><th>Karşılaştırma ifadesi</th><th /></tr></thead>
              <tbody>
                {r.candidates.map((c, k) => (
                  <tr key={k}>
                    <td>{k + 1}</td>
                    <td>
                      <select value={c.station ?? ''} onChange={(e) => setC(k, { station: e.target.value || null })}>
                        <option value="">— seçin —</option>
                        {stations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    </td>
                    <td><input className={'mono' + (checkExpr(c.expr) ? ' invalid' : '')} value={c.expr} onChange={(e) => setC(k, { expr: e.target.value })} /></td>
                    <td><button className="btn icon" disabled={r.candidates.length <= 2} onClick={() => set<PickStationModule>({ candidates: r.candidates.filter((_, j) => j !== k) })}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn ghost sm" onClick={() => set<PickStationModule>({ candidates: [...r.candidates, { station: null, expr: '0' }] })}>+ Aday ekle</button>
            <p className="muted small">Ör. NQ(Hücre A.Queue) + NR(Makine A): en az yüklü hücre seçilir. Eşitlikte listede önce gelen seçilir.</p>
            <Field label="Gidiş">
              <Select value={r.transfer} onChange={(v) => set<PickStationModule>({ transfer: v })}
                options={[{ value: 'baglanti', label: 'Doğrudan (Connect)' }, { value: 'route', label: 'Taşıma süresiyle (Route)' }]} />
            </Field>
            {r.transfer === 'route' && <Field label="Taşıma süresi"><ExprInput value={r.duration} onChange={(v) => set<PickStationModule>({ duration: v })} /></Field>}
          </>
        );
      })()}

      {m.kind === 'dispose' && <p className="muted small">Varlık sistemden çıkar; sistemde kalma süresi ve çıkış sayısı burada kaydedilir.</p>}
    </div>
  );
}
