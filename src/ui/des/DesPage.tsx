import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  assign, checkExpr, batch, clearLinks, create, decide, dispose, FlowModule, hold, KIND_LABEL, linkFirstEmpty, match, process, record, route,
  separate, signal, SIM_TEMPLATES, SimModel, SimRunResult, station, Trace, validateModel,
  request, transport, freeT, access, convey, exitC, search, remove, pickStation, queueName, type TransporterDef, type DistanceDef, type ConveyorDef,
  STATISTIC_LABEL, CAP_RULE_LABEL, type CapRule, type StatisticDef, type StatisticType, type FrequencyCategory,
} from '../../engine/des';
import { runAnimationAsync, runSimulationAsync, SimCancelled } from './simClient';
import { defaultSpeed, overlayAt, SPEEDS } from './anim';
import { FlowCanvas, placeNear } from './FlowCanvas';
import type { SaveFn } from '../archive';
import { Callout, Field, NumInput, PageHead, Select } from '../components';
import { fmtNum, uid } from '../format';
import { exportTablesExcel } from '../report';
import { downloadJSON, pickJSON, usePersistent } from '../store';
import { DesReport, fmtStat, unitLabel } from './DesReport';
import { ExprInput, ModuleForm } from './ModuleForms';
import { SequenceEditor } from './SequenceEditor';

/** Kapasite çizelgeleri (Arena Schedule): dilimler sırayla uygulanır ve döngü halinde tekrar eder */
export function ScheduleEditor({ model, onChange, tu }: { model: SimModel; onChange: (m: SimModel) => void; tu: string }) {
  const list = model.schedules ?? [];
  const setList = (schedules: NonNullable<SimModel['schedules']>) => onChange({ ...model, schedules });
  return (
    <section className="panel" style={{ marginTop: 14 }}>
      <h2>Çizelgeler (Schedule)</h2>
      <p className="muted small">
        <b>Kapasite</b> çizelgesi vardiya ve mola içindir (ör. 240 {tu} 1 kişi, 60 {tu} mola: 0, 180 {tu} 1 kişi); kaynaklar tablosunda kaynağa atanır.
        <b>Varış</b> çizelgesi gün içinde değişen müşteri yoğunluğu içindir: her dilime <b>saatte ortalama varış sayısı</b> girilir, Create modülünde seçilir.
        Dilimler sırayla uygulanır, sonuncudan sonra başa döner.
      </p>
      {list.map((s, k) => {
        const total = s.segments.reduce((a, g) => a + g.duration, 0);
        const setS = (patch: Partial<typeof s>) => setList(list.map((x, j) => (j === k ? { ...x, ...patch } : x)));
        const arr = s.type === 'varis';
        const used = [...model.resources.filter((r) => r.schedule === s.name).map((r) => r.name),
          ...model.modules.filter((m) => m.kind === 'create' && m.arrivalType === 'cizelge' && m.schedule === s.name).map((m) => m.name)];
        return (
          <div key={s.id} className="schedule">
            <div className="row gap wrap">
              <input className="sched-name" value={s.name} onChange={(e) => {
                const old = s.name;
                const name = e.target.value;
                onChange({
                  ...model,
                  schedules: list.map((x, j) => (j === k ? { ...x, name } : x)),
                  resources: model.resources.map((r) => (r.schedule === old ? { ...r, schedule: name } : r)),
                  modules: model.modules.map((m) => (m.kind === 'create' && m.schedule === old ? { ...m, schedule: name } : m)),
                });
              }} />
              <select value={s.type ?? 'kapasite'} disabled={used.length > 0} title={used.length ? 'Kullanımdayken tip değiştirilemez' : ''}
                onChange={(e) => setS({ type: e.target.value as 'kapasite' | 'varis' })}>
                <option value="kapasite">Kapasite</option>
                <option value="varis">Varış (saatlik hız)</option>
              </select>
              <span className="muted small">Döngü {fmtNum(total, 1)} {tu} · ortalama {arr ? 'varış hızı' : 'kapasite'} {fmtNum(total > 0 ? s.segments.reduce((a, g) => a + g.capacity * g.duration, 0) / total : 0, 2)}{used.length ? ` · kullanan: ${used.join(', ')}` : ''}</span>
              <span className="spacer" />
              <button className="btn ghost sm danger" disabled={used.length > 0} title={used.length ? 'Önce kaynaklardan kaldırın' : 'Sil'} onClick={() => setList(list.filter((_, j) => j !== k))}>Çizelgeyi sil</button>
            </div>
            <div className="sched-bar">
              {s.segments.map((g, j) => (
                <div key={j} className={'sched-seg' + (g.capacity === 0 ? ' off' : '')} style={{ flex: Math.max(0.001, g.duration) }} title={`${g.duration} ${tu}: ${arr ? 'saatte ' + g.capacity + ' varış' : 'kapasite ' + g.capacity}`}>
                  {g.capacity}
                </div>
              ))}
            </div>
            <div className="table-wrap">
              <table className="data edit">
                <thead><tr><th>#</th><th>{arr ? 'Varış hızı (adet/saat)' : 'Kapasite'}</th><th>Süre ({tu})</th><th /></tr></thead>
                <tbody>
                  {s.segments.map((g, j) => (
                    <tr key={j}>
                      <td>{j + 1}</td>
                      <td><NumInput value={g.capacity} min={0} digits={arr ? 2 : 0} width={100} onChange={(v) => setS({ segments: s.segments.map((x, i) => (i === j ? { ...x, capacity: arr ? Math.max(0, v) : Math.max(0, Math.round(v)) } : x)) })} /></td>
                      <td><NumInput value={g.duration} min={0.001} digits={2} width={120} onChange={(v) => setS({ segments: s.segments.map((x, i) => (i === j ? { ...x, duration: Math.max(0.001, v) } : x)) })} /></td>
                      <td><button className="btn icon" disabled={s.segments.length <= 1} onClick={() => setS({ segments: s.segments.filter((_, i) => i !== j) })}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn ghost sm" onClick={() => setS({ segments: [...s.segments, { capacity: 1, duration: 60 }] })}>+ Dilim ekle</button>
          </div>
        );
      })}
      <button className="btn ghost sm" onClick={() => setList([...list, { id: uid(), name: `Çizelge ${list.length + 1}`, segments: [{ capacity: 1, duration: 480 }, { capacity: 0, duration: 960 }] }])}>
        + Kapasite çizelgesi
      </button>
      <button className="btn ghost sm" onClick={() => setList([...list, { id: uid(), name: `Varış çizelgesi ${list.length + 1}`, type: 'varis', segments: [{ capacity: 10, duration: 60 }, { capacity: 30, duration: 60 }, { capacity: 15, duration: 60 }] }])}>
        + Varış çizelgesi
      </button>
    </section>
  );
}

export function AnimLegend() {
  return (
    <div className="anim-legend">
      <h3>Animasyon</h3>
      <p className="muted small">1. tekrar, gerçek olay kayıtlarından oynatılıyor. Animasyon sırasında model düzenlenemez.</p>
      <ul>
        <li><span className="ent-sample q" /><span>Process üstündeki noktalar: <b>kuyrukta bekleyen</b> varlıklar</span></li>
        <li><span className="ent-sample s" /><span>Process içindeki noktalar: <b>işlemde</b> olan varlıklar</span></li>
        <li><span className="res-sample" /><span>Alttaki çubuk: <b>kaynak</b> meşgul/kapasite; doluysa kırmızı</span></li>
        <li><span className="cnt-sample" /><span>Rozetler: o ana kadar modülden <b>geçen</b> varlık sayısı (Create: üretilen, Dispose: çıkan)</span></li>
      </ul>
      <p className="muted small">Kaydırıcıyla herhangi bir ana atlayabilir, hızı değiştirebilirsiniz. Darboğaz, kuyruğu sürekli büyüyen modüldür.</p>
    </div>
  );
}

export function ResourcesPanel({ model, onChange, tu }: { model: SimModel; onChange: (m: SimModel) => void; tu: string }) {
  return (
        <section className="panel">
          <h2>Kaynaklar (Resource)</h2>
          <p className="muted small">Makine, operatör, veznedar gibi varlıkların sırayla kullandığı, kapasitesi sınırlı öğeler. Maliyetler {tu} başına TL'dir (isteğe bağlı).</p>
          <div className="table-wrap">
            <table className="data edit">
              <thead><tr><th>Ad</th><th>Kapasite</th><th>Çizelge (vardiya)</th><th>Meşgul maliyeti / {tu}</th><th>Boş maliyeti / {tu}</th><th>Kullanan modüller</th><th /></tr></thead>
              <tbody>
                {model.resources.map((r, k) => {
                  const inSets = (model.sets ?? []).filter((st) => st.members.includes(r.name)).map((st) => st.name);
                  const users = [
                    ...model.modules.filter((m) => m.kind === 'process' && m.resources.some((u) => u.type !== 'kume' && u.resource === r.name)).map((m) => m.name),
                    ...inSets.map((n) => `{${n}}`),
                  ];
                  const setR = (patch: Partial<typeof r>) => onChange({ ...model, resources: model.resources.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                  return (
                    <Fragment key={r.id}>
                    <tr>
                      <td><input value={r.name} onChange={(e) => {
                        const old = r.name;
                        const name = e.target.value;
                        onChange({
                          ...model,
                          resources: model.resources.map((x, j) => (j === k ? { ...x, name } : x)),
                          modules: model.modules.map((m) => (m.kind === 'process' ? { ...m, resources: m.resources.map((u) => (u.type !== 'kume' && u.resource === old ? { ...u, resource: name } : u)) } : m)),
                          sets: model.sets?.map((st) => ({ ...st, members: st.members.map((n) => (n === old ? name : n)) })),
                        });
                      }} /></td>
                      <td>
                        {r.schedule
                          ? <span className="muted small">çizelgeye göre</span>
                          : <NumInput value={r.capacity} min={1} width={90} onChange={(v) => setR({ capacity: Math.max(1, Math.round(v)) })} />}
                      </td>
                      <td>
                        <select value={r.schedule ?? ''} onChange={(e) => setR({ schedule: e.target.value || null })}>
                          <option value="">— sabit kapasite —</option>
                          {(model.schedules ?? []).filter((s) => s.type !== 'varis').map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                        </select>
                        {r.schedule && (
                          <select title="Kapasite düşerken işteki varlığa ne olacağı (Schedule Rule)" style={{ marginTop: 4 }}
                            value={r.scheduleRule ?? 'ignore'} onChange={(e) => setR({ scheduleRule: e.target.value as CapRule })}>
                            {(Object.keys(CAP_RULE_LABEL) as CapRule[]).map((k) => <option key={k} value={k}>Kural: {CAP_RULE_LABEL[k]}</option>)}
                          </select>
                        )}
                      </td>
                      <td><NumInput value={r.busyCost} min={0} digits={2} width={110} onChange={(v) => setR({ busyCost: v })} /></td>
                      <td><NumInput value={r.idleCost} min={0} digits={2} width={110} onChange={(v) => setR({ idleCost: v })} /></td>
                      <td className="muted small">{users.join(', ') || '—'}</td>
                      <td><button className="btn icon" disabled={users.length > 0} title={users.length ? 'Önce Process modüllerinden çıkarın' : 'Sil'}
                        onClick={() => onChange({ ...model, resources: model.resources.filter((_, j) => j !== k) })}>✕</button></td>
                    </tr>
                    <tr className="sub-row">
                      <td colSpan={7}>
                        <div className="failure-row">
                          <label className="toggle">
                            <input type="checkbox" checked={!!r.failure?.enabled}
                              onChange={(e) => setR({ failure: { upTime: 'EXPO(480)', downTime: 'TRIA(10,20,40)', ...r.failure, enabled: e.target.checked } })} />
                            <span>Arıza (Failure)</span>
                          </label>
                          {r.failure?.enabled && (
                            <>
                              <Field label={`Arızalar arası çalışma süresi (${tu})`}><ExprInput value={r.failure.upTime} onChange={(v) => setR({ failure: { ...r.failure!, upTime: v } })} /></Field>
                              <Field label={`Tamir süresi (${tu})`}><ExprInput value={r.failure.downTime} onChange={(v) => setR({ failure: { ...r.failure!, downTime: v } })} /></Field>
                              <Field label="Arıza kuralı (Failure Rule)" help="Yok say: işteki varlık işini bitirir. Bekle: arıza iş bitince başlar, tamir süresi tam uygulanır. Kes: iş durur, tamirden sonra kalan süreyle devam eder.">
                                <select value={r.failure.rule ?? 'ignore'} onChange={(e) => setR({ failure: { ...r.failure!, rule: e.target.value as CapRule } })}>
                                  {(Object.keys(CAP_RULE_LABEL) as CapRule[]).map((k) => <option key={k} value={k}>{CAP_RULE_LABEL[k]}</option>)}
                                </select>
                              </Field>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button className="btn ghost sm" onClick={() => onChange({ ...model, resources: [...model.resources, { id: uid(), name: `Kaynak ${model.resources.length + 1}`, capacity: 1, busyCost: 0, idleCost: 0 }] })}>+ Kaynak ekle</button>
          <Callout>
            <b>Ignore kuralı</b> (Arena varsayılanı): çizelgede kapasite düştüğünde veya arıza başladığında işlemdeki varlık işini bitirir;
            yeni varlık ancak kapasite geri gelince alınır. Arıza süresi takvim zamanına göre işler.
          </Callout>
        </section>
  );
}

/** Kaynak kümeleri (Arena Set): üye sırası tercih sırasıdır */
export function SetsPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const sets = model.sets ?? [];
  const setSets = (list: NonNullable<SimModel['sets']>) => onChange({ ...model, sets: list });
  return (
    <section className="panel">
      <h2>Kaynak kümeleri (Set)</h2>
      <p className="muted small">
        Aynı işi yapabilen kaynakları bir kümede toplayın (ör. üç veznedar). Process'te kaynak yerine kümeyi seçin; varlık, seçim kuralına göre
        boştaki üyelerden birini alır. Üyelerin sırası "Tercih sırası" kuralında kullanılır (en üstteki önce seçilir).
      </p>
      {sets.map((st, k) => {
        const setSt = (patch: Partial<typeof st>) => setSets(sets.map((x, j) => (j === k ? { ...x, ...patch } : x)));
        const users = model.modules.filter((m) => m.kind === 'process' && m.resources.some((u) => u.type === 'kume' && u.resource === st.name)).map((m) => m.name);
        const others = model.resources.filter((r) => !st.members.includes(r.name));
        return (
          <div key={st.id} className="set-card">
            <div className="row gap">
              <input value={st.name} onChange={(e) => {
                const old = st.name;
                const name = e.target.value;
                onChange({
                  ...model,
                  sets: sets.map((x, j) => (j === k ? { ...x, name } : x)),
                  modules: model.modules.map((m) => (m.kind === 'process' ? { ...m, resources: m.resources.map((u) => (u.type === 'kume' && u.resource === old ? { ...u, resource: name } : u)) } : m)),
                });
              }} />
              <span className="muted small">Kullanan: {users.join(', ') || '—'}</span>
              <span className="spacer" />
              <button className="btn icon" disabled={users.length > 0} title={users.length ? 'Önce Process modüllerinden çıkarın' : 'Kümeyi sil'}
                onClick={() => setSets(sets.filter((_, j) => j !== k))}>✕</button>
            </div>
            <ol className="set-members">
              {st.members.map((n, i) => (
                <li key={n + i}>
                  <span>{n}{!model.resources.some((r) => r.name === n) && <span className="v-err small"> (tanımsız)</span>}</span>
                  <button className="btn icon" disabled={i === 0} title="Yukarı" onClick={() => { const a = [...st.members]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setSt({ members: a }); }}>↑</button>
                  <button className="btn icon" disabled={i === st.members.length - 1} title="Aşağı" onClick={() => { const a = [...st.members]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; setSt({ members: a }); }}>↓</button>
                  <button className="btn icon" title="Kümeden çıkar" onClick={() => setSt({ members: st.members.filter((_, j) => j !== i) })}>✕</button>
                </li>
              ))}
            </ol>
            {others.length > 0 && (
              <select value="" onChange={(e) => e.target.value && setSt({ members: [...st.members, e.target.value] })}>
                <option value="">+ Üye ekle…</option>
                {others.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
              </select>
            )}
            {model.resources.length === 0 && <span className="expr-err">Önce kaynak tanımlayın.</span>}
          </div>
        );
      })}
      <button className="btn ghost sm" onClick={() => setSets([...sets, { id: uid(), name: `Küme ${sets.length + 1}`, members: [] }])}>+ Küme ekle</button>
    </section>
  );
}

/** "2; 4; 6" → [2, 4, 6] (virgül ondalık ayıracı olarak kabul edilir) */
const parseList = (t: string) => t.split(/[;\s]+/).filter(Boolean).map((x) => Number(x.replace(',', '.'))).filter((x) => isFinite(x));
const fmtList = (v?: number[]) => (v ?? []).map((x) => String(x).replace('.', ',')).join('; ');

export function VariablesPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const setV = (k: number, p: Partial<SimModel['variables'][number]>) =>
    onChange({ ...model, variables: model.variables.map((x, j) => (j === k ? { ...x, ...p } : x)) });
  return (
        <section className="panel">
          <h2>Değişkenler (Variable)</h2>
          <p className="muted small">
            Tüm model için ortak sayısal değerler. Satır sayısı girilirse değişken bir <b>dizi</b> olur ve <span className="mono">Ad(i)</span> ya da
            iki boyutluysa <span className="mono">Ad(i, j)</span> ile kullanılır (indeks 1'den başlar). Assign'da hedef olarak da yazılabilir: <span className="mono">Gelen(Tip)</span>.
          </p>
          <div className="table-wrap">
            <table className="data edit">
              <thead><tr><th>Ad</th><th>Satır</th><th>Sütun</th><th>Başlangıç değeri</th><th>Eleman değerleri (dizi, ; ile)</th><th /></tr></thead>
              <tbody>
                {model.variables.map((v, k) => (
                  <tr key={v.id}>
                    <td><input value={v.name} onChange={(e) => setV(k, { name: e.target.value })} /></td>
                    <td><input className="mono" style={{ width: 64 }} value={v.rows ?? ''} placeholder="—"
                      onChange={(e) => { const n = parseInt(e.target.value, 10); setV(k, { rows: n >= 1 ? n : undefined, ...(n >= 1 ? {} : { cols: undefined }) }); }} /></td>
                    <td><input className="mono" style={{ width: 64 }} value={v.cols ?? ''} placeholder="—" disabled={!v.rows}
                      onChange={(e) => { const n = parseInt(e.target.value, 10); setV(k, { cols: n >= 1 ? n : undefined }); }} /></td>
                    <td><NumInput value={v.initial} digits={2} width={120} onChange={(n) => setV(k, { initial: n })} /></td>
                    <td><input className="mono" defaultValue={fmtList(v.values)} disabled={!v.rows} placeholder={v.rows ? 'ör. 2; 4; 6' : 'tekil değişken'}
                      key={v.id + (v.rows ?? 0)} onBlur={(e) => setV(k, { values: e.target.value.trim() ? parseList(e.target.value) : undefined })} /></td>
                    <td><button className="btn icon" onClick={() => onChange({ ...model, variables: model.variables.filter((_, j) => j !== k) })}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn ghost sm" onClick={() => onChange({ ...model, variables: [...model.variables, { id: uid(), name: `Degisken${model.variables.length + 1}`, initial: 0 }] })}>+ Değişken ekle</button>
        </section>
  );
}

/* ── Taşıyıcı, mesafe ve konveyör veri sayfaları (Arena Advanced Transfer) ── */

/** Modeldeki Station adları (taşıyıcı/konveyör konumları istasyon adıyla verilir) */
const stationNames = (m: SimModel) => m.modules.filter((x) => x.kind === 'station').map((x) => x.name);

function StationSelect({ model, value, onChange }: { model: SimModel; value: string; onChange: (v: string) => void }) {
  const names = stationNames(model);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {!names.includes(value) && <option value={value}>{value ? `${value} (yok)` : '— istasyon seçin —'}</option>}
      {names.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );
}

export function TransportersPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const list = model.transporters ?? [];
  const put = (l: TransporterDef[]) => onChange({ ...model, transporters: l });
  const setT = (k: number, p: Partial<TransporterDef>) => put(list.map((x, j) => (j === k ? { ...x, ...p } : x)));
  return (
    <section className="panel">
      <h2>Taşıyıcılar (Transporter)</h2>
      <p className="muted small">
        Forklift, AGV, taşıma arabası gibi serbest yollu taşıyıcılar. Varlık bir istasyonda <b>Request</b> ile birimi çağırır (boş birim mesafe/hız sürede gelir),
        <b> Transport</b> ile hedef istasyona taşınır ve <b>Free</b> ile bırakır. Süreler <b>Mesafe</b> sayfasındaki uzaklıklardan hesaplanır.
      </p>
      <div className="table-wrap">
        <table className="data edit">
          <thead><tr><th>Ad</th><th>Birim sayısı</th><th>Hız (mesafe / {model.run.timeUnit})</th><th>Başlangıç istasyonu</th><th /></tr></thead>
          <tbody>
            {list.map((t, k) => (
              <tr key={t.id}>
                <td><input value={t.name} onChange={(e) => setT(k, { name: e.target.value })} /></td>
                <td><NumInput value={t.units} min={1} width={90} onChange={(v) => setT(k, { units: Math.max(1, Math.round(v)) })} /></td>
                <td><NumInput value={t.velocity} min={0} digits={2} width={120} onChange={(v) => setT(k, { velocity: v })} /></td>
                <td><StationSelect model={model} value={t.home} onChange={(v) => setT(k, { home: v })} /></td>
                <td><button className="btn icon" onClick={() => put(list.filter((_, j) => j !== k))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn ghost sm" onClick={() => put([...list, { id: uid(), name: `Taşıyıcı ${list.length + 1}`, units: 1, velocity: 50, home: stationNames(model)[0] ?? '' }])}>+ Taşıyıcı ekle</button>
    </section>
  );
}

export function DistancesPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const list = model.distances ?? [];
  const put = (l: DistanceDef[]) => onChange({ ...model, distances: l });
  const setD = (k: number, p: Partial<DistanceDef>) => put(list.map((x, j) => (j === k ? { ...x, ...p } : x)));
  const st = stationNames(model);
  return (
    <section className="panel">
      <h2>Mesafeler (Distance)</h2>
      <p className="muted small">İstasyon çiftleri arasındaki uzaklık (taşıyıcıların hızıyla aynı birimde). Ters yön ayrıca girilmezse aynı mesafe kullanılır.</p>
      <div className="table-wrap">
        <table className="data edit">
          <thead><tr><th>Başlangıç istasyonu</th><th>Bitiş istasyonu</th><th>Mesafe</th><th /></tr></thead>
          <tbody>
            {list.map((d, k) => (
              <tr key={d.id}>
                <td><StationSelect model={model} value={d.from} onChange={(v) => setD(k, { from: v })} /></td>
                <td><StationSelect model={model} value={d.to} onChange={(v) => setD(k, { to: v })} /></td>
                <td><NumInput value={d.distance} min={0} digits={2} width={120} onChange={(v) => setD(k, { distance: v })} /></td>
                <td><button className="btn icon" onClick={() => put(list.filter((_, j) => j !== k))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn ghost sm" onClick={() => put([...list, { id: uid(), from: st[0] ?? '', to: st[1] ?? st[0] ?? '', distance: 100 }])}>+ Mesafe ekle</button>
    </section>
  );
}

export function ConveyorsPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const list = model.conveyors ?? [];
  const put = (l: ConveyorDef[]) => onChange({ ...model, conveyors: l });
  const setC = (k: number, p: Partial<ConveyorDef>) => put(list.map((x, j) => (j === k ? { ...x, ...p } : x)));
  const st = stationNames(model);
  return (
    <section className="panel">
      <h2>Konveyörler (Conveyor)</h2>
      <p className="muted small">
        Sabit yollu, sürekli hareket eden bant. Varlık <b>Access</b> ile bulunduğu istasyonda biner (yeterli hücre boşsa), <b>Convey</b> ile ileri yönde hedef
        istasyona gider, <b>Exit</b> ile iner. Bölümler ardışık olmalı; son bölüm ilk istasyona dönerse bant döngüseldir.
      </p>
      {list.map((c, k) => (
        <div className="set-card" key={c.id}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <Field label="Ad"><input value={c.name} onChange={(e) => setC(k, { name: e.target.value })} /></Field>
            <Field label={`Hız (mesafe / ${model.run.timeUnit})`}><NumInput value={c.velocity} min={0} digits={2} width={110} onChange={(v) => setC(k, { velocity: v })} /></Field>
            <Field label="Hücre boyu"><NumInput value={c.cellSize} min={0} digits={2} width={100} onChange={(v) => setC(k, { cellSize: v })} /></Field>
            <Field label="Tip">
              <Select value={c.type} onChange={(v) => setC(k, { type: v })}
                options={[{ value: 'birikimli', label: 'Birikimli (Accumulating)' }, { value: 'birikimsiz', label: 'Birikimsiz (Non-accumulating)' }]} />
            </Field>
            <button className="btn icon" title="Konveyörü sil" onClick={() => put(list.filter((_, j) => j !== k))}>✕</button>
          </div>
          <table className="data edit">
            <thead><tr><th>Bölüm başı</th><th>Bölüm sonu</th><th>Uzunluk</th><th /></tr></thead>
            <tbody>
              {c.segments.map((sg, j) => {
                const setS = (p: Partial<ConveyorDef['segments'][number]>) => setC(k, { segments: c.segments.map((x, i) => (i === j ? { ...x, ...p } : x)) });
                return (
                  <tr key={j}>
                    <td><StationSelect model={model} value={sg.from} onChange={(v) => setS({ from: v })} /></td>
                    <td><StationSelect model={model} value={sg.to} onChange={(v) => setS({ to: v })} /></td>
                    <td><NumInput value={sg.length} min={0} digits={2} width={110} onChange={(v) => setS({ length: v })} /></td>
                    <td><button className="btn icon" onClick={() => setC(k, { segments: c.segments.filter((_, i) => i !== j) })}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button className="btn ghost sm" onClick={() => {
            const last = c.segments[c.segments.length - 1];
            const from = last?.to ?? st[0] ?? '';
            setC(k, { segments: [...c.segments, { from, to: st.find((n) => n !== from) ?? from, length: 20 }] });
          }}>+ Bölüm ekle</button>
          <div className="muted small" style={{ marginTop: 4 }}>
            Toplam uzunluk {fmtNum(c.segments.reduce((a, b) => a + b.length, 0), 1)} · {Math.floor(c.segments.reduce((a, b) => a + b.length, 0) / Math.max(1e-9, c.cellSize))} hücre
          </div>
        </div>
      ))}
      <button className="btn ghost sm" onClick={() => put([...list, { id: uid(), name: `Konveyör ${list.length + 1}`, velocity: 20, cellSize: 1, type: 'birikimli', segments: [] }])}>+ Konveyör ekle</button>
    </section>
  );
}

export function StatisticsPanel({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const list = model.statistics ?? [];
  const put = (l: StatisticDef[]) => onChange({ ...model, statistics: l });
  const setS = (k: number, p: Partial<StatisticDef>) => put(list.map((x, j) => (j === k ? { ...x, ...p } : x)));
  const HELP: Record<StatisticType, string> = {
    zaman: 'İfadenin zamana göre ağırlıklı ortalaması, en küçüğü ve en büyüğü. Ör. NQ(Hücre.Queue) + NQ(Test.Queue), NR(Kasiyer).',
    cikti: 'Her tekrarın sonunda bir kez hesaplanır; tekrarlar arası ortalama ve güven aralığı verilir. Ör. NC(Reddedilen) / NC(Gelen).',
    frekans: 'Zamanın yüzde kaçında ifadenin hangi değerde olduğunu verir. Ör. STATE(Kasiyer) → boş / meşgul / arızalı. Kategori girilmezse görülen her değer ayrı sayılır.',
  };
  return (
    <section className="panel">
      <h2>İstatistikler (Statistic)</h2>
      <p className="muted small">
        Raporda ek istatistikler. İfadelerde <span className="mono">NQ, NR, MR, NC, STATE, TAVG, TNUM, DAVG</span>, değişkenler ve diziler kullanılabilir.
        Sonuçlar raporda <b>Kullanıcı tanımlı</b> bölümünde çıkar.
      </p>
      {list.map((st, k) => (
        <div className="set-card" key={st.id}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <Field label="Ad"><input value={st.name} onChange={(e) => setS(k, { name: e.target.value })} /></Field>
            <Field label="Tür">
              <Select value={st.type} onChange={(v) => setS(k, { type: v })}
                options={(Object.keys(STATISTIC_LABEL) as StatisticType[]).map((t) => ({ value: t, label: STATISTIC_LABEL[t] }))} />
            </Field>
            <button className="btn icon" title="İstatistiği sil" onClick={() => put(list.filter((_, j) => j !== k))}>✕</button>
          </div>
          <Field label="İfade" help={HELP[st.type]} wide>
            <ExprInput value={st.expression} onChange={(v) => setS(k, { expression: v })} />
          </Field>
          {st.type === 'frekans' && (
            <div>
              <div className="muted small" style={{ margin: '6px 0' }}>Kategoriler — tek değer için alt = üst; aralık için alt ≤ x &lt; üst. Hiçbirine uymayan "Diğer" sayılır.</div>
              <table className="data edit">
                <thead><tr><th>Etiket</th><th>Alt</th><th>Üst</th><th /></tr></thead>
                <tbody>
                  {(st.categories ?? []).map((c, j) => {
                    const setC = (p: Partial<FrequencyCategory>) => setS(k, { categories: st.categories!.map((x, i) => (i === j ? { ...x, ...p } : x)) });
                    return (
                      <tr key={j}>
                        <td><input value={c.label} onChange={(e) => setC({ label: e.target.value })} /></td>
                        <td><NumInput value={c.lo} digits={2} width={100} onChange={(n) => setC({ lo: n })} /></td>
                        <td><NumInput value={c.hi} digits={2} width={100} onChange={(n) => setC({ hi: n })} /></td>
                        <td><button className="btn icon" onClick={() => setS(k, { categories: st.categories!.filter((_, i) => i !== j) })}>✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button className="btn ghost sm" onClick={() => setS(k, { categories: [...(st.categories ?? []), { label: `Kategori ${(st.categories?.length ?? 0) + 1}`, lo: 0, hi: 0 }] })}>+ Kategori ekle</button>
            </div>
          )}
        </div>
      ))}
      <button className="btn ghost sm" onClick={() => put([...list, { id: uid(), name: `İstatistik ${list.length + 1}`, type: 'zaman', expression: '0' }])}>+ İstatistik ekle</button>
    </section>
  );
}

export function RunSetupPanel({ model, onChange, tu }: { model: SimModel; onChange: (m: SimModel) => void; tu: string }) {
  return (
        <section className="panel">
          <h2>Çalıştırma ayarları (Run Setup)</h2>
          <div className="grid">
            <Field label="Temel zaman birimi">
              <Select value={model.run.timeUnit} onChange={(v) => onChange({ ...model, run: { ...model.run, timeUnit: v } })}
                options={[{ value: 'saniye', label: 'Saniye' }, { value: 'dakika', label: 'Dakika' }, { value: 'saat', label: 'Saat' }, { value: 'gün', label: 'Gün' }]} />
            </Field>
            <Field label="Tekrar sayısı (Replications)" help="Her tekrar farklı rastgele sayılarla çalışır. Güven aralığı için en az 2; genelde 10+.">
              <NumInput value={model.run.replications} min={1} max={1000} onChange={(v) => onChange({ ...model, run: { ...model.run, replications: Math.max(1, Math.round(v)) } })} />
            </Field>
            <Field label={`Tekrar uzunluğu (${tu})`} help="0 = tüm varışlar bitene kadar (Create'lerde en fazla varış sınırı olmalı).">
              <NumInput value={model.run.length} min={0} onChange={(v) => onChange({ ...model, run: { ...model.run, length: Math.max(0, v) } })} />
            </Field>
            <Field label={`Isınma süresi (${tu})`} help="Bu süreye kadar toplanan istatistikler silinir; boş başlangıcın etkisini giderir.">
              <NumInput value={model.run.warmup} min={0} onChange={(v) => onChange({ ...model, run: { ...model.run, warmup: Math.max(0, v) } })} />
            </Field>
            <Field label="Rastgele sayı tohumu" help="Aynı tohum, aynı sonuçları üretir (tekrarlanabilirlik).">
              <NumInput value={model.run.seed} min={0} onChange={(v) => onChange({ ...model, run: { ...model.run, seed: Math.round(Math.abs(v)) } })} />
            </Field>
          </div>
          <Field label="Durdurma koşulu (Terminating Condition) — isteğe bağlı" wide
            help={'Her olaydan sonra denetlenir; doğru olunca tekrar biter. Ör. "TNOW >= 600 && ToplamWIP == 0": 600. dakikadan sonra sistem boşalınca dur. Kullanılırsa tekrar uzunluğu 0 bırakılabilir.'}>
            <input className="mono" value={model.run.terminate ?? ''} placeholder="boş: yalnız tekrar uzunluğu"
              onChange={(e) => onChange({ ...model, run: { ...model.run, terminate: e.target.value } })} />
            {model.run.terminate?.trim() && checkExpr(model.run.terminate) && <div className="v-err small">✕ {checkExpr(model.run.terminate)}</div>}
          </Field>
          <Callout title="Sonlu ve sonsuz ufuklu benzetim">
            <ul>
              <li><b>Sonlu ufuk</b> (ör. 8 saatlik vardiya, sabah boş açılan banka): ısınma 0, tekrar uzunluğu = gerçek süre.</li>
              <li><b>Kararlı durum</b> (sürekli çalışan fabrika): uzun tekrar + ısınma süresi kullanın; sonuçlar kuyruk teorisiyle karşılaştırılabilir.</li>
            </ul>
          </Callout>
        </section>
  );
}

/** Benzetim raporunu Excel'e aktarır (kategori özeti, tekrarlar, model) */
export function exportSimExcel(model: SimModel, r: SimRunResult) {
  exportTablesExcel(`${model.name} - benzetim raporu.xlsx`, [
    {
      name: 'Kategori özeti',
      columns: ['Grup', 'Bölüm', 'İstatistik', 'Öğe', 'Ortalama', 'Yarı genişlik (%95)', 'En küçük ort.', 'En büyük ort.'],
      rows: r.rows.map((x) => [x.group, x.section, x.stat, x.item, x.mean, x.halfWidth, x.min, x.max]),
      formats: [undefined, undefined, undefined, undefined, '0.0000', '0.0000', '0.0000', '0.0000'],
    },
    {
      name: 'Tekrarlar',
      columns: ['İstatistik', 'Öğe', ...r.reps.map((_, k) => `Tekrar ${k + 1}`)],
      rows: r.rows.map((x) => [x.stat, x.item, ...x.values]),
    },
    {
      name: 'Model',
      columns: ['Modül', 'Tür', 'Ayrıntı'],
      rows: model.modules.map((m) => [m.name, KIND_LABEL[m.kind], JSON.stringify({ ...m, id: undefined })]),
    },
  ]);
}

export function useSimModels() {
  return usePersistent<SimModel[]>('me.benzetim.v1', []);
}

type Tab = 'akis' | 'kaynaklar' | 'degiskenler' | 'calistir' | 'rapor';

const ADD_KINDS: FlowModule['kind'][] = ['create', 'process', 'decide', 'assign', 'record', 'batch', 'separate', 'dispose'];
/** Arena Advanced Process / Advanced Transfer panellerindeki modüller */
const ADD_KINDS_ADV: FlowModule['kind'][] = ['hold', 'signal', 'match', 'search', 'remove', 'station', 'route', 'pickstation', 'request', 'transport', 'free', 'access', 'convey', 'exit'];

/** Search / Remove için seçilebilecek kuyruk adları */
export const queueNames = (m: SimModel) => m.modules.flatMap((x) =>
  (x.kind === 'process' && x.action !== 'delay' && x.action !== 'delay-release') || x.kind === 'hold' || x.kind === 'request' || x.kind === 'access' ? [queueName(x)] : []);

export function newModule(kind: FlowModule['kind'], model: SimModel): FlowModule {
  const count = model.modules.filter((m) => m.kind === kind).length + 1;
  const name = `${KIND_LABEL[kind]} ${count}`;
  switch (kind) {
    case 'create': return create({ name, entityType: 'Varlık' });
    case 'process': return process({ name, resources: model.resources.slice(0, 1).map((r) => ({ resource: r.name, quantity: 1 })), action: model.resources.length ? 'seize-delay-release' : 'delay' });
    case 'decide': return decide({ name });
    case 'assign': return assign({ name, assignments: [{ type: 'oznitelik', name: 'VarisZamani', value: 'TNOW' }] });
    case 'record': return record({ name, tallyName: name });
    case 'dispose': return dispose(name);
    case 'batch': return batch({ name, size: '2' });
    case 'separate': return separate({ name });
    case 'hold': return hold({ name, condition: 'Degisken1 > 0' });
    case 'signal': return signal({ name });
    case 'match': {
      const types = [...new Set(model.modules.flatMap((x) => (x.kind === 'create' ? [x.entityType] : [])))];
      return match({ name, inputs: [0, 1].map((k) => ({ entityType: types[k] ?? `Tip ${k + 1}`, next: null })) });
    }
    case 'station': return station({ name });
    case 'route': return route({ name });
    case 'request': return request({ name, transporter: model.transporters?.[0]?.name ?? '' });
    case 'transport': return transport({ name, transporter: model.transporters?.[0]?.name ?? '' });
    case 'free': return freeT({ name, transporter: model.transporters?.[0]?.name ?? '' });
    case 'access': return access({ name, conveyor: model.conveyors?.[0]?.name ?? '' });
    case 'convey': return convey({ name, conveyor: model.conveyors?.[0]?.name ?? '' });
    case 'exit': return exitC({ name, conveyor: model.conveyors?.[0]?.name ?? '' });
    case 'search': return search({ name, queue: queueNames(model)[0] ?? '' });
    case 'remove': return remove({ name, queue: queueNames(model)[0] ?? '' });
    case 'pickstation': return pickStation({ name });
  }
}

export function DesPage(props: {
  models: SimModel[];
  setModels: (m: SimModel[]) => void;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onSave: SaveFn;
}) {
  const { models, setModels } = props;
  const open = models.find((m) => m.id === props.openId);
  if (open) {
    return (
      <DesEditor
        key={open.id}
        model={open}
        onChange={(m) => setModels(models.map((x) => (x.id === m.id ? { ...m, updatedAt: new Date().toISOString() } : x)))}
        onBack={() => props.setOpenId(null)}
        onSave={props.onSave}
      />
    );
  }
  return (
    <div className="page">
      <PageHead
        title="Kesikli olay benzetimi"
        sub={<>
          Arena mantığıyla model kurun: varlıklar <b>Create</b> ile sisteme girer, <b>Process</b>'te kaynak bekleyip işlenir,
          <b> Decide</b> ile yön değiştirir, <b>Dispose</b> ile çıkar. Program tekrarlı çalıştırıp güven aralıklarıyla rapor üretir.
        </>}
      />
      <h2>Yeni model</h2>
      <div className="cards">
        {SIM_TEMPLATES.map((t) => (
          <button key={t.key} className="card new" onClick={() => {
            const m = t.build();
            setModels([m, ...models]);
            props.setOpenId(m.id);
          }}>
            <div className="card-title">+ {t.title}</div>
            <div className="muted small">{t.desc}</div>
          </button>
        ))}
      </div>
      <div className="row gap between">
        <h2>Modellerim ({models.length})</h2>
        <button className="btn ghost sm" onClick={() => pickJSON<SimModel>().then((m) => {
          if (m && Array.isArray(m.modules)) setModels([{ ...m, id: uid() }, ...models]);
        }).catch(() => {})}>Dosyadan yükle</button>
      </div>
      {models.length === 0 && <Callout>Henüz model yok. Yukarıdaki örneklerden biriyle başlayın; derste öğrendiğiniz modelleri buradan kurabilirsiniz.</Callout>}
      <div className="cards">
        {models.map((m) => (
          <div key={m.id} className="card">
            <button className="card-main" onClick={() => props.setOpenId(m.id)}>
              <div className="card-title">{m.name}</div>
              <div className="muted small">
                {m.modules.length} modül · {m.resources.length} kaynak · {m.run.replications} tekrar × {fmtNum(m.run.length, 0)} {unitLabel[m.run.timeUnit]}
              </div>
              {m.description && <div className="muted small clamp">{m.description}</div>}
            </button>
            <div className="card-actions">
              <button className="btn ghost sm" onClick={() => downloadJSON(`${m.name}.json`, m)}>Dosyaya</button>
              <button className="btn ghost sm" onClick={() => setModels([{ ...structuredClone(m), id: uid(), name: m.name + ' (kopya)' }, ...models])}>Kopyala</button>
              <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${m.name}" silinsin mi?`)) setModels(models.filter((x) => x.id !== m.id)); }}>Sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DesEditor({ model, onChange, onBack, onSave }: { model: SimModel; onChange: (m: SimModel) => void; onBack: () => void; onSave: SaveFn }) {
  const [tab, setTab] = useState<Tab>('akis');
  const [sel, setSel] = useState<string | null>(model.modules[0]?.id ?? null);
  const [res, setRes] = useState<{ result: SimRunResult; snapshot: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Arka plandaki benzetimin ilerlemesi ve iptali
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);
  const validation = useMemo(() => validateModel(model), [model]);
  const selected = model.modules.find((m) => m.id === sel) ?? null;
  // Konum değişiklikleri sonuçları geçersiz kılmaz
  const snapshot = (m: SimModel) => JSON.stringify({ ...m, updatedAt: '', layout: undefined });
  const stale = res && res.snapshot !== snapshot(model);
  const tu = unitLabel[model.run.timeUnit];

  /* ── Animasyon ── */
  const [anim, setAnim] = useState<{ trace: Trace; end: number; t: number; playing: boolean; speed: number; snap: string } | null>(null);
  const lastFrame = useRef<number | null>(null);
  // Oynatma: ~30 kare/sn zamanlayıcı (gerçek geçen süreyle ölçeklenir; arka planda da ilerler)
  useEffect(() => {
    if (!anim?.playing) { lastFrame.current = null; return; }
    lastFrame.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - (lastFrame.current ?? now)) / 1000;
      lastFrame.current = now;
      setAnim((a) => {
        if (!a || !a.playing) return a;
        const t = Math.min(a.end, a.t + dt * a.speed);
        return { ...a, t, playing: t < a.end };
      });
    }, 33);
    return () => clearInterval(id);
  }, [anim?.playing]);
  // Model değişirse animasyon geçersiz olur
  useEffect(() => {
    if (anim && anim.snap !== snapshot(model)) setAnim(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);
  const startAnim = () => {
    setErr('');
    if (validation.errors.length) {
      setErr('Animasyon başlatılamadı:\n' + validation.errors.join('\n'));
      return;
    }
    const snap = snapshot(model);
    const job = runAnimationAsync(model);
    cancelRef.current = job.cancel;
    setBusy(true);
    job.promise
      .then(({ trace, end }) => setAnim({ trace, end, t: 0, playing: true, speed: defaultSpeed(end), snap }))
      .catch((e) => { if (!(e instanceof SimCancelled)) setErr((e as Error).message); })
      .finally(() => { setBusy(false); cancelRef.current = null; });
  };
  const overlay = anim
    ? overlayAt(anim.trace, anim.t, `t = ${fmtNum(anim.t, 1)} ${tu}${anim.trace.truncatedAt !== null && anim.t > anim.trace.truncatedAt ? ' (kayıt sınırı aşıldı)' : ''}`)
    : null;

  const setModule = (m: FlowModule) => onChange({ ...model, modules: model.modules.map((x) => (x.id === m.id ? m : x)) });
  const addModule = (kind: FlowModule['kind']) => {
    const m = newModule(kind, model);
    let modules = [...model.modules, m];
    // Seçili modülün boş çıkışına otomatik bağla
    if (selected && kind !== 'create') {
      modules = modules.map((x) => (x.id === selected.id ? linkFirstEmpty(x, m) : x));
    }
    // Elle yerleştirilmiş şemada yeni modül seçili modülün yanına konur
    const layout = model.layout ? { ...model.layout, [m.id]: placeNear(model, selected?.id ?? null) } : undefined;
    onChange({ ...model, modules, layout });
    setSel(m.id);
  };
  const deleteModule = (id: string) => {
    const modules = model.modules.filter((x) => x.id !== id).map((x) => clearLinks(x, id));
    onChange({ ...model, modules });
    setSel(modules[0]?.id ?? null);
  };

  const run = () => {
    setErr('');
    if (validation.errors.length) {
      setErr('Model çalıştırılamadı:\n' + validation.errors.join('\n'));
      setTab('akis');
      return;
    }
    const snap = snapshot(model);
    setBusy(true);
    setProgress({ done: 0, total: model.run.replications });
    const job = runSimulationAsync(model, (done, total) => setProgress({ done, total }));
    cancelRef.current = job.cancel;
    job.promise
      .then((result) => {
        setRes({ result, snapshot: snap });
        setTab('rapor');
      })
      .catch((e) => { if (!(e instanceof SimCancelled)) setErr((e as Error).message); })
      .finally(() => {
        setBusy(false);
        setProgress(null);
        cancelRef.current = null;
      });
  };
  const cancelRun = () => cancelRef.current?.();

  const exportExcel = () => {
    if (res) exportSimExcel(model, res.result);
  };

  const sysW = res?.result.rows.find((x) => x.stat === 'Ortalama sistemde kalma süresi');

  return (
    <div className="page des-editor">
      <div className="editor-head">
        <button className="btn ghost sm no-print" onClick={onBack}>← Modeller</button>
        <input className="title-input" value={model.name} onChange={(e) => onChange({ ...model, name: e.target.value })} aria-label="Model adı" />
        <span className="spacer" />
        <div className="row gap no-print">
          {res && tab === 'rapor' && (
            <>
              <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
              <button className="btn ghost" onClick={exportExcel}>Excel</button>
            </>
          )}
          <button className="btn" onClick={() => onSave('benzetim', model.name,
            sysW ? `W = ${fmtStat(sysW, sysW.mean, tu)} · ${model.run.replications} tekrar` : `${model.modules.length} modül`, model)}>
            Arşive kaydet
          </button>
          {busy && <button className="btn ghost" onClick={cancelRun}>■ İptal</button>}
          <button className="btn primary" onClick={run} disabled={busy}>
            {busy ? (progress ? `Çalışıyor… ${progress.done}/${progress.total}` : 'Çalışıyor…') : '▶ Çalıştır'}
          </button>
        </div>
      </div>

      <div className="seg tabs no-print">
        {([['akis', 'Akış şeması'], ['kaynaklar', `Kaynaklar ve çizelgeler (${model.resources.length})`], ['degiskenler', `Değişkenler ve iş sıraları (${model.variables.length + (model.sequences?.length ?? 0)})`],
          ['calistir', 'Çalıştırma ayarları'], ['rapor', 'Rapor']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} disabled={k === 'rapor' && !res}>{l}</button>
        ))}
      </div>

      {err && <Callout tone="bad" title="Hata"><pre className="err-pre">{err}</pre></Callout>}

      {tab === 'akis' && (
        <>
          {model.description && <p className="muted">{model.description}</p>}
          {!anim ? (
            <div className="add-bar">
              <span className="muted small">Modül ekle:</span>
              {ADD_KINDS.map((k) => <button key={k} className={`btn sm kind-btn kind-${k}`} onClick={() => addModule(k)}>+ {KIND_LABEL[k]}</button>)}
              <span className="add-sep" title="Advanced Process / Advanced Transfer">|</span>
              {ADD_KINDS_ADV.map((k) => <button key={k} className={`btn sm kind-btn kind-${k}`} onClick={() => addModule(k)}>+ {KIND_LABEL[k]}</button>)}
              <span className="spacer" />
              <button className="btn sm anim-btn" onClick={startAnim} title="1. tekrarı şema üzerinde canlandır">▶ Animasyon</button>
            </div>
          ) : (
            <div className="anim-bar">
              <button className="btn sm" onClick={() => setAnim({ ...anim, playing: !anim.playing, t: anim.t >= anim.end ? 0 : anim.t })}>
                {anim.playing ? '⏸ Duraklat' : anim.t >= anim.end ? '↺ Baştan' : '▶ Oynat'}
              </button>
              <button className="btn sm" onClick={() => setAnim({ ...anim, t: 0 })} title="Başa sar">⏮</button>
              <input type="range" min={0} max={anim.end} step={anim.end / 1000} value={anim.t}
                onChange={(e) => setAnim({ ...anim, t: Number(e.target.value), playing: false })} aria-label="Benzetim zamanı" />
              <span className="anim-time">{fmtNum(anim.t, 1)} / {fmtNum(anim.end, 0)} {tu}</span>
              <label className="small">Hız
                <select value={anim.speed} onChange={(e) => setAnim({ ...anim, speed: Number(e.target.value) })}>
                  {SPEEDS.map((s) => <option key={s} value={s}>{s.toLocaleString('tr-TR')} {tu}/sn</option>)}
                </select>
              </label>
              <button className="btn sm danger" onClick={() => setAnim(null)}>■ Animasyonu kapat</button>
            </div>
          )}
          <div className={'des-layout' + (anim ? ' animating' : '')}>
            <FlowCanvas model={model} selected={sel} onSelect={setSel} onChange={onChange} onDeleteModule={deleteModule} anim={overlay} height={540} />
            <aside className="panel props">
              {anim ? (
                <AnimLegend />
              ) : selected
                ? <ModuleForm model={model} m={selected} onChange={setModule} onDelete={() => deleteModule(selected.id)} />
                : <p className="muted">Düzenlemek için şemadan bir modül seçin. Yeni modül, seçili modülün boş çıkışına otomatik bağlanır.</p>}
            </aside>
          </div>
          {(validation.errors.length > 0 || validation.warnings.length > 0) && (
            <div className="validation">
              {validation.errors.map((e) => <div key={e} className="v-err">✕ {e}</div>)}
              {validation.warnings.map((e) => <div key={e} className="v-warn">⚠ {e}</div>)}
            </div>
          )}
          {validation.errors.length === 0 && <p className="v-ok">✓ Model geçerli, çalıştırılabilir.</p>}
          <Field label="Model açıklaması" wide>
            <textarea rows={2} value={model.description} onChange={(e) => onChange({ ...model, description: e.target.value })} />
          </Field>
        </>
      )}

      {tab === 'kaynaklar' && <ResourcesPanel model={model} onChange={onChange} tu={tu} />}

      {tab === 'kaynaklar' && <ScheduleEditor model={model} onChange={onChange} tu={tu} />}

      {tab === 'degiskenler' && <VariablesPanel model={model} onChange={onChange} />}

      {tab === 'degiskenler' && <SequenceEditor model={model} onChange={onChange} />}

      {tab === 'calistir' && <RunSetupPanel model={model} onChange={onChange} tu={tu} />}

      {tab === 'rapor' && res && (
        <>
          {stale && <Callout tone="warn">Model son çalıştırmadan sonra değişti; güncel sonuçlar için yeniden çalıştırın.</Callout>}
          <DesReport model={model} res={res.result} />
        </>
      )}
    </div>
  );
}
