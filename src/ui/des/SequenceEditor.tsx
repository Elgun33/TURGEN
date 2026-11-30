import type { SequenceDef, SimModel } from '../../engine/des';
import { uid } from '../format';
import { ExprInput } from './ModuleForms';

/**
 * İş sıraları (Arena Sequence): varlığın sırayla gideceği istasyonlar ve her adımda atanan öznitelikler.
 * Varlığa Assign → "İş sırası" ile atanır; "iş sırasına göre" Route her seferinde bir sonraki adıma götürür.
 */
export function SequenceEditor({ model, onChange }: { model: SimModel; onChange: (m: SimModel) => void }) {
  const list = model.sequences ?? [];
  const stations = model.modules.filter((m) => m.kind === 'station');
  const setList = (sequences: SequenceDef[]) => onChange({ ...model, sequences });
  const setSeq = (k: number, patch: Partial<SequenceDef>) => setList(list.map((s, j) => (j === k ? { ...s, ...patch } : s)));

  return (
    <section className="panel" style={{ marginTop: 14 }}>
      <h2>İş sıraları (Sequence)</h2>
      <p className="muted small">
        Atölye tipi (job shop) modellerde her parça tipinin istasyonları farklı sırayla dolaşması için. Varlığa bir <b>Assign</b> modülünde
        "İş sırası" atayın; tipi "iş sırasına göre" olan <b>Route</b> modülü varlığı sıradaki istasyona götürür. Adımdaki öznitelikler
        (ör. işlem süresi) varlık o istasyona yönlendirilirken atanır.
      </p>
      {stations.length === 0 && <p className="expr-err">Önce akış şemasına Station (istasyon) modülleri ekleyin.</p>}
      {list.map((s, k) => {
        const users = model.modules.filter((m) => m.kind === 'assign' && m.assignments.some((a) => a.type === 'is-sirasi' && a.value.trim() === s.name)).map((m) => m.name);
        const setStep = (j: number, patch: Partial<SequenceDef['steps'][number]>) => setSeq(k, { steps: s.steps.map((x, i) => (i === j ? { ...x, ...patch } : x)) });
        return (
          <div key={s.id} className="schedule">
            <div className="row gap wrap">
              <input className="sched-name" value={s.name} onChange={(e) => {
                const old = s.name;
                const name = e.target.value;
                onChange({
                  ...model,
                  sequences: list.map((x, j) => (j === k ? { ...x, name } : x)),
                  modules: model.modules.map((m) => (m.kind === 'assign'
                    ? { ...m, assignments: m.assignments.map((a) => (a.type === 'is-sirasi' && a.value.trim() === old ? { ...a, value: name } : a)) }
                    : m)),
                });
              }} />
              <span className="muted small">{s.steps.length} adım{users.length ? ` · atayan: ${users.join(', ')}` : ''}</span>
              <span className="spacer" />
              <button className="btn ghost sm danger" disabled={users.length > 0} title={users.length ? 'Önce Assign modüllerinden kaldırın' : 'Sil'} onClick={() => setList(list.filter((_, j) => j !== k))}>İş sırasını sil</button>
            </div>
            <div className="seq-path">
              {s.steps.map((st, j) => (
                <span key={j}>{j > 0 && ' → '}<b>{stations.find((x) => x.id === st.station)?.name ?? '?'}</b></span>
              ))}
            </div>
            <div className="table-wrap">
              <table className="data edit">
                <thead><tr><th>#</th><th>İstasyon</th><th>Öznitelik atamaları (bu adımda)</th><th /></tr></thead>
                <tbody>
                  {s.steps.map((st, j) => (
                    <tr key={j}>
                      <td>{j + 1}</td>
                      <td>
                        <select value={st.station} onChange={(e) => setStep(j, { station: e.target.value })}>
                          {!stations.some((x) => x.id === st.station) && <option value={st.station}>— seçin —</option>}
                          {stations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      </td>
                      <td>
                        <div className="assign-list">
                          {st.assignments.map((a, i) => (
                            <div key={i} className="assign-row">
                              <input placeholder="öznitelik" value={a.name} onChange={(e) => setStep(j, { assignments: st.assignments.map((x, y) => (y === i ? { ...x, name: e.target.value } : x)) })} />
                              <ExprInput value={a.value} onChange={(v) => setStep(j, { assignments: st.assignments.map((x, y) => (y === i ? { ...x, value: v } : x)) })} />
                              <button className="btn icon" onClick={() => setStep(j, { assignments: st.assignments.filter((_, y) => y !== i) })}>✕</button>
                            </div>
                          ))}
                          <button className="btn ghost sm" onClick={() => setStep(j, { assignments: [...st.assignments, { name: 'IslemSuresi', value: 'TRIA(1,2,3)' }] })}>+ Atama</button>
                        </div>
                      </td>
                      <td>
                        <button className="btn icon" title="Yukarı" disabled={j === 0} onClick={() => { const a = [...s.steps]; [a[j - 1], a[j]] = [a[j], a[j - 1]]; setSeq(k, { steps: a }); }}>↑</button>
                        <button className="btn icon" title="Sil" onClick={() => setSeq(k, { steps: s.steps.filter((_, i) => i !== j) })}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn ghost sm" disabled={!stations.length} onClick={() => setSeq(k, { steps: [...s.steps, { station: stations[0].id, assignments: [] }] })}>+ Adım ekle</button>
          </div>
        );
      })}
      <button className="btn ghost sm" onClick={() => setList([...list, { id: uid(), name: `İş sırası ${list.length + 1}`, steps: stations.slice(0, 1).map((x) => ({ station: x.id, assignments: [] })) }])}>
        + İş sırası ekle
      </button>
    </section>
  );
}
