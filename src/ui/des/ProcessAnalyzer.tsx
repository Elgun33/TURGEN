import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  baseControls, checkExpr, Controls, defaultGoal, pairedT, ResponseDef, responseValues, runSimScenarios, runSimulation,
  ScenarioRun, SimModel, SimScenario, StatRow, summarize,
} from '../../engine/des';
import type { SaveFn } from '../archive';
import { Callout, Field, NumInput, PageHead, Select } from '../components';
import { fmtNum, fmtPct, uid } from '../format';
import { exportTablesExcel } from '../report';
import { fmtStat, unitLabel } from './DesReport';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

export interface ProcessAnalyzerState {
  model: SimModel | null;
  scenarios: SimScenario[];
  responses: ResponseDef[];
}

type ControlRow =
  | { kind: 'capacity'; key: string; label: string }
  | { kind: 'variables'; key: string; label: string }
  | { kind: 'interarrival'; key: string; label: string }
  | { kind: 'delay'; key: string; label: string };

function controlRows(m: SimModel): ControlRow[] {
  return [
    ...m.resources.map((r) => ({ kind: 'capacity' as const, key: r.name, label: `Kapasite: ${r.name}` })),
    ...m.variables.map((v) => ({ kind: 'variables' as const, key: v.name, label: `Değişken: ${v.name}` })),
    ...m.modules.flatMap((x) => (x.kind === 'create' ? [{ kind: 'interarrival' as const, key: x.id, label: `Varışlar arası: ${x.name}` }] : [])),
    ...m.modules.flatMap((x) => (x.kind === 'process' ? [{ kind: 'delay' as const, key: x.id, label: `Süre: ${x.name}` }] : [])),
  ];
}

const keyOf = (r: Pick<ResponseDef, 'stat' | 'item'>) => `${r.stat}|${r.item}`;

function initialState(models: SimModel[]): ProcessAnalyzerState {
  const m = models[0] ?? null;
  if (!m) return { model: null, scenarios: [], responses: [] };
  return fromModel(m);
}

function fromModel(m: SimModel): ProcessAnalyzerState {
  const c = baseControls(m);
  // Varsayılan: mevcut durum + ilk kaynağın kapasitesi bir fazla
  const first = m.resources[0];
  const alt: Controls = first ? { ...c, capacity: { ...c.capacity, [first.name]: first.capacity + 1 } } : c;
  return {
    model: m,
    scenarios: [
      { id: uid(), name: 'Mevcut durum', controls: c },
      { id: uid(), name: first ? `${first.name} +1` : 'Senaryo 2', controls: alt },
    ],
    responses: [],
  };
}

export function ProcessAnalyzerPage(props: { models: SimModel[]; initial?: ProcessAnalyzerState; onSave: SaveFn }) {
  const [st, setSt] = useState<ProcessAnalyzerState>(() => props.initial ?? initialState(props.models));
  const [runs, setRuns] = useState<ScenarioRun[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [cmp, setCmp] = useState<[number, number]>([0, 1]);
  const m = st.model;
  const tu = m ? unitLabel[m.run.timeUnit] : '';
  const rows = useMemo(() => (m ? controlRows(m) : []), [m]);

  // Seçilebilir yanıtlar: modeli kısa bir tekrarla çalıştırıp istatistik adlarını çıkar
  const available = useMemo((): StatRow[] => {
    if (!m) return [];
    try {
      return runSimulation({ ...m, run: { ...m.run, replications: 1, length: m.run.length > 0 ? Math.min(m.run.length, m.run.warmup + 50) : 0 } }).rows;
    } catch {
      return [];
    }
  }, [m]);
  const responses = st.responses.length
    ? st.responses
    : available
        .filter((r) => ['Bekleme süresi', 'Ortalama sistemde kalma süresi', 'Anlık kullanım oranı', 'Sistemden çıkan varlık'].includes(r.stat))
        .map((r) => ({ stat: r.stat, item: r.item, goal: defaultGoal(r.stat) }));

  const setScen = (k: number, patch: Partial<SimScenario>) => setSt({ ...st, scenarios: st.scenarios.map((s, j) => (j === k ? { ...s, ...patch } : s)) });
  const setCtrl = (k: number, row: ControlRow, v: string | number) => {
    const s = st.scenarios[k];
    setScen(k, { controls: { ...s.controls, [row.kind]: { ...s.controls[row.kind], [row.key]: v } } });
  };

  const exprErrors = st.scenarios.flatMap((s) =>
    rows.filter((r) => r.kind === 'interarrival' || r.kind === 'delay').flatMap((r) => {
      const v = String(s.controls[r.kind][r.key] ?? '');
      const e = checkExpr(v);
      return e ? [`${s.name} · ${r.label}: ${e}`] : [];
    }),
  );

  const run = () => {
    if (!m) return;
    setBusy('Başlıyor…');
    setRuns(null);
    setTimeout(() => {
      const out = runSimScenarios(m, st.scenarios, (k) => setBusy(`${k + 1}/${st.scenarios.length}`));
      setRuns(out);
      setBusy(null);
      if (!st.responses.length) setSt((s) => ({ ...s, responses }));
    }, 30);
  };

  const summaries = (r: ResponseDef) =>
    (runs ?? []).map((x) => {
      const vals = responseValues(x, r);
      return { s: summarize(vals), vals };
    });
  const bestIdx = (r: ResponseDef) => {
    if (!runs || r.goal === 'none') return -1;
    const means = summaries(r).map((x) => x.s.mean);
    const val = r.goal === 'min' ? Math.min(...means.filter(isFinite)) : Math.max(...means.filter(isFinite));
    return means.indexOf(val);
  };
  const statRowFor = (r: ResponseDef) => available.find((x) => x.stat === r.stat && x.item === r.item) ?? ({ unit: 'adet' } as StatRow);
  const focusResp = responses.find((r) => keyOf(r) === focus) ?? responses[0];

  const exportExcel = () => {
    if (!runs) return;
    exportTablesExcel(`${m!.name} - senaryo karşılaştırma.xlsx`, [
      {
        name: 'Kontroller', columns: ['Kontrol', ...st.scenarios.map((s) => s.name)],
        rows: rows.map((r) => [r.label, ...st.scenarios.map((s) => s.controls[r.kind][r.key] ?? '')]),
      },
      {
        name: 'Yanıtlar', columns: ['Yanıt', 'Öğe', ...st.scenarios.flatMap((s) => [`${s.name} ort.`, `${s.name} ±`])],
        rows: responses.map((r) => [r.stat, r.item, ...summaries(r).flatMap(({ s }) => [s.mean, s.halfWidth])]),
      },
      {
        name: 'Karşılaştırma', columns: ['Yanıt', 'Öğe', 'Fark (A − B)', 'Alt %95', 'Üst %95', 'p', 'Anlamlı'],
        rows: responses.map((r) => {
          const t = pairedT(responseValues(runs[cmp[0]], r), responseValues(runs[cmp[1]], r));
          return [r.stat, r.item, t.meanDiff, t.lo, t.hi, t.p, t.significant ? 'Evet' : 'Hayır'];
        }),
      },
    ]);
  };

  if (!m) {
    return (
      <div className="page">
        <PageHead title="Senaryo karşılaştırma (Process Analyzer)" />
        <Callout tone="warn">Önce "Benzetim modeli" sekmesinden bir model oluşturun.</Callout>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHead
        title="Senaryo karşılaştırma (Process Analyzer)"
        sub="Kapasite, süre veya varış hızını değiştirerek senaryolar kurun; hepsi aynı rastgele sayılarla çalıştırılır ve farkların istatistiksel olarak anlamlı olup olmadığı test edilir."
        actions={
          <>
            {runs && <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>}
            {runs && <button className="btn ghost" onClick={exportExcel}>Excel</button>}
            <button className="btn" onClick={() => props.onSave('surec-analizi', `Senaryolar · ${m.name}`, `${st.scenarios.length} senaryo`, { ...st, responses })}>Arşive kaydet</button>
            <button className="btn primary" onClick={run} disabled={!!busy || exprErrors.length > 0}>{busy ? `Çalışıyor ${busy}` : '▶ Tüm senaryoları çalıştır'}</button>
          </>
        }
      />
      <div className="row gap wrap panel-gap">
        <Field label="Model">
          <Select value={m.id} onChange={(id) => { const x = props.models.find((y) => y.id === id); if (x) { setSt(fromModel(x)); setRuns(null); } }}
            options={[...(props.models.some((x) => x.id === m.id) ? [] : [{ value: m.id, label: `${m.name} (arşiv)` }]), ...props.models.map((x) => ({ value: x.id, label: x.name }))]} />
        </Field>
        <span className="muted small">Her senaryo: {m.run.replications} tekrar × {fmtNum(m.run.length, 0)} {tu}{m.run.warmup > 0 ? `, ısınma ${fmtNum(m.run.warmup, 0)}` : ''} (modelin çalıştırma ayarları)</span>
      </div>

      <h2>Senaryolar ve kontroller</h2>
      <div className="table-wrap">
        <table className="data scen-grid">
          <thead>
            <tr>
              <th>Kontrol</th>
              {st.scenarios.map((s, k) => (
                <th key={s.id}>
                  <div className="row gap">
                    <input value={s.name} onChange={(e) => setScen(k, { name: e.target.value })} />
                    {st.scenarios.length > 1 && <button className="btn icon" title="Senaryoyu sil" onClick={() => setSt({ ...st, scenarios: st.scenarios.filter((_, j) => j !== k) })}>✕</button>}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kind + r.key}>
                <td>{r.label}</td>
                {st.scenarios.map((s, k) => {
                  const v = s.controls[r.kind][r.key];
                  const changed = v !== st.scenarios[0].controls[r.kind][r.key];
                  return (
                    <td key={s.id} className={changed ? 'changed' : ''}>
                      {r.kind === 'capacity' || r.kind === 'variables'
                        ? <NumInput value={Number(v)} min={r.kind === 'capacity' ? 1 : undefined} digits={r.kind === 'variables' ? 2 : 0}
                            onChange={(x) => setCtrl(k, r, r.kind === 'capacity' ? Math.max(1, Math.round(x)) : x)} />
                        : <input className={'mono' + (checkExpr(String(v)) ? ' invalid' : '')} value={String(v)} onChange={(e) => setCtrl(k, r, e.target.value)} />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row gap">
        <button className="btn ghost sm" onClick={() => {
          const last = st.scenarios[st.scenarios.length - 1];
          setSt({ ...st, scenarios: [...st.scenarios, { id: uid(), name: `Senaryo ${st.scenarios.length + 1}`, controls: structuredClone(last.controls) }] });
        }}>+ Senaryo ekle (sonuncuyu kopyala)</button>
        <span className="muted small">İlk senaryodan farklı değerler renkli gösterilir.</span>
      </div>
      {exprErrors.length > 0 && <Callout tone="bad">{exprErrors.join(' · ')}</Callout>}

      <h2>Yanıtlar</h2>
      <div className="resp-list">
        {available.map((r) => {
          const on = responses.some((x) => keyOf(x) === keyOf(r));
          const cur = responses.find((x) => keyOf(x) === keyOf(r));
          return (
            <label key={keyOf(r)} className={'resp' + (on ? ' on' : '')}>
              <input type="checkbox" checked={on} onChange={(e) => setSt({
                ...st,
                responses: e.target.checked ? [...responses, { stat: r.stat, item: r.item, goal: defaultGoal(r.stat) }] : responses.filter((x) => keyOf(x) !== keyOf(r)),
              })} />
              <span>{r.stat} · <b>{r.item}</b></span>
              {on && (
                <select value={cur!.goal} onClick={(e) => e.preventDefault()} onChange={(e) => setSt({
                  ...st, responses: responses.map((x) => (keyOf(x) === keyOf(r) ? { ...x, goal: e.target.value as ResponseDef['goal'] } : x)),
                })}>
                  <option value="min">küçük iyi</option>
                  <option value="max">büyük iyi</option>
                  <option value="none">hedef yok</option>
                </select>
              )}
            </label>
          );
        })}
      </div>

      {runs && (
        <>
          {runs.some((r) => r.error) && <Callout tone="bad">{runs.filter((r) => r.error).map((r) => `${r.scenario.name}: ${r.error}`).join(' · ')}</Callout>}
          <h2>Sonuçlar</h2>
          <p className="muted small">Ortalama ± %95 yarı genişlik. <span className="best-chip">yeşil</span> hücre, hedefe göre en iyi senaryodur.</p>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Yanıt</th>{st.scenarios.map((s) => <th key={s.id}>{s.name}</th>)}</tr></thead>
              <tbody>
                {responses.map((r) => {
                  const best = bestIdx(r);
                  const fmtRow = statRowFor(r);
                  return (
                    <tr key={keyOf(r)} className={'clickable' + (focusResp && keyOf(focusResp) === keyOf(r) ? ' focus' : '')} onClick={() => setFocus(keyOf(r))}>
                      <td>{r.stat} · <b>{r.item}</b></td>
                      {summaries(r).map(({ s }, k) => (
                        <td key={k} className={k === best ? 'best-cell' : ''}>
                          <b>{fmtStat(fmtRow, s.mean, tu)}</b>
                          {s.halfWidth !== null && <span className="muted small"> ± {fmtStat(fmtRow, s.halfWidth, tu)}</span>}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {focusResp && (
            <>
              <h3>{focusResp.stat} · {focusResp.item}</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={summaries(focusResp).map(({ s }, k) => ({ name: st.scenarios[k].name, v: s.mean, hw: s.halfWidth ?? 0 }))} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text)', fontSize: 12 }} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={60} tickFormatter={(v) => (statRowFor(focusResp).unit === 'oran' ? fmtPct(v, 0) : fmtNum(v, 1))} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [fmtStat(statRowFor(focusResp), v, tu), 'Ortalama']} />
                    <Bar isAnimationActive={false} dataKey="v" radius={[4, 4, 0, 0]}>
                      {st.scenarios.map((_, k) => <Cell key={k} fill={k === bestIdx(focusResp) ? 'var(--good)' : 'var(--accent)'} />)}
                      <ErrorBar dataKey="hw" width={8} stroke="var(--text)" />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="muted small">Bir yanıtın grafiğini görmek için tablodaki satırına tıklayın. Hata çizgileri %95 güven aralığıdır.</p>
            </>
          )}

          {st.scenarios.length >= 2 && (
            <>
              <h2>İki senaryoyu karşılaştır (Output Analyzer)</h2>
              <div className="row gap wrap">
                <Field label="A"><Select value={cmp[0]} onChange={(v) => setCmp([v, cmp[1]])} options={st.scenarios.map((s, k) => ({ value: k, label: s.name }))} /></Field>
                <span className="vs">−</span>
                <Field label="B"><Select value={cmp[1]} onChange={(v) => setCmp([cmp[0], v])} options={st.scenarios.map((s, k) => ({ value: k, label: s.name }))} /></Field>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Yanıt</th><th>Fark (A − B)</th><th>%95 güven aralığı</th><th>p-değeri</th><th>Sonuç</th></tr></thead>
                  <tbody>
                    {responses.map((r) => {
                      const t = pairedT(responseValues(runs[cmp[0]], r), responseValues(runs[cmp[1]], r));
                      const f = statRowFor(r);
                      return (
                        <tr key={keyOf(r)}>
                          <td>{r.stat} · <b>{r.item}</b></td>
                          <td><b>{fmtStat(f, t.meanDiff, tu)}</b></td>
                          <td>{t.lo === null ? '—' : `[${fmtStat(f, t.lo, tu)} ; ${fmtStat(f, t.hi, tu)}]`}</td>
                          <td>{t.p === null ? '—' : t.p < 0.001 ? '< 0,001' : fmtNum(t.p, 3)}</td>
                          <td>{cmp[0] === cmp[1] ? '—' : t.significant ? <span className="ok">Anlamlı fark</span> : <span className="muted">Fark anlamlı değil</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Callout>
                <b>Eşleştirilmiş t testi:</b> her tekrarda A − B farkı alınır; farkların %95 güven aralığı sıfırı içermiyorsa
                senaryolar arasındaki fark tesadüf değildir. Senaryolar aynı tohumla çalıştığından (ortak rastgele sayılar) bu test,
                bağımsız karşılaştırmadan daha az tekrarla sonuç verir. "Anlamlı değil" çıkarsa tekrar sayısını artırmayı deneyin.
              </Callout>
            </>
          )}
        </>
      )}
    </div>
  );
}
