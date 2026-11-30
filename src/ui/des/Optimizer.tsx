import { useMemo, useRef, useState } from 'react';
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import {
  applyVars, defaultGoal, gridValues, optimize, OptEval, OptProgress, OptResult, OptSpec, OptVar, pairedT, runSimulation, SimModel, StatRow,
} from '../../engine/des';
import type { SaveFn } from '../archive';
import { Callout, Field, NumInput, PageHead, Select } from '../components';
import { fmtNum, uid } from '../format';
import { exportTablesExcel } from '../report';
import { fmtStat, unitLabel } from './DesReport';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

type VarRow = OptVar & { on: boolean };

export interface OptimizerState {
  model: SimModel | null;
  vars: VarRow[];
  objective: OptSpec['objective'];
  constraints: OptSpec['constraints'];
  maxEvals: number;
  replications: number;
}

const keyOf = (r: { stat: string; item: string }) => `${r.stat}|${r.item}`;

function fromModel(m: SimModel): OptimizerState {
  const vars: VarRow[] = [
    // Çizelgeli kaynakların kapasitesi çizelgeden gelir; karar değişkeni olamaz
    ...m.resources.filter((r) => !r.schedule).map((r, k) => ({
      on: k === 0, kind: 'kapasite' as const, name: r.name, lo: 1, hi: Math.max(r.capacity + 3, 4), step: 1, cost: 0,
    })),
    ...m.variables.map((v) => ({ on: false, kind: 'degisken' as const, name: v.name, lo: v.initial, hi: v.initial + 5, step: 1, cost: 0 })),
  ];
  const q = m.modules.find((x) => x.kind === 'process' && x.action !== 'delay');
  return {
    model: m,
    vars,
    objective: { stat: 'Ortalama sistemde kalma süresi', item: 'Sistem', goal: 'min', weight: 1 },
    constraints: q ? [{ stat: 'Bekleme süresi', item: `${q.name}.Queue`, op: '<=', value: 5 }] : [],
    maxEvals: 60,
    replications: Math.min(m.run.replications, 10),
  };
}

export function OptimizerPage(props: { models: SimModel[]; setModels: (m: SimModel[]) => void; initial?: OptimizerState; onSave: SaveFn; onOpenModel: (id: string) => void }) {
  const [st, setSt] = useState<OptimizerState>(() => props.initial ?? (props.models[0] ? fromModel(props.models[0]) : {
    model: null, vars: [], objective: { stat: '', item: '', goal: 'min', weight: 1 }, constraints: [], maxEvals: 60, replications: 5,
  }));
  const [res, setRes] = useState<OptResult | null>(null);
  const [prog, setProg] = useState<OptProgress | null>(null);
  const [err, setErr] = useState('');
  const stop = useRef(false);
  const m = st.model;
  const tu = m ? unitLabel[m.run.timeUnit] : '';

  const available = useMemo((): StatRow[] => {
    if (!m) return [];
    try {
      return runSimulation({ ...m, run: { ...m.run, replications: 1, length: m.run.length > 0 ? Math.min(m.run.length, m.run.warmup + 50) : 0 } }).rows;
    } catch {
      return [];
    }
  }, [m]);
  const respOptions = available.map((r) => ({ value: keyOf(r), label: `${r.stat} · ${r.item}` }));
  const rowFor = (r: { stat: string; item: string }) => available.find((x) => keyOf(x) === keyOf(r)) ?? ({ unit: 'adet' } as StatRow);
  const pickResp = (k: string) => { const [stat, item] = k.split('|'); return { stat, item }; };

  const active = st.vars.filter((v) => v.on);
  const gridSize = active.reduce((a, v) => a * gridValues(v).length, 1);
  const spec: OptSpec = { vars: active, objective: st.objective, constraints: st.constraints, maxEvals: st.maxEvals, replications: st.replications };
  const setVar = (k: number, patch: Partial<VarRow>) => setSt({ ...st, vars: st.vars.map((v, j) => (j === k ? { ...v, ...patch } : v)) });

  const problems = [
    !active.length && 'En az bir karar değişkeni seçin.',
    active.some((v) => v.hi < v.lo) && 'Üst sınır alt sınırdan küçük olamaz.',
    active.some((v) => v.kind === 'kapasite' && v.lo < 1) && 'Kapasite alt sınırı en az 1 olmalı.',
    !st.objective.stat && 'Amaç yanıtı seçin.',
  ].filter(Boolean) as string[];

  const run = () => {
    if (!m || problems.length) return;
    setErr('');
    setRes(null);
    stop.current = false;
    const start = active.map((v) => (v.kind === 'kapasite' ? m.resources.find((r) => r.name === v.name)!.capacity : m.variables.find((x) => x.name === v.name)!.initial));
    let it: ReturnType<typeof optimize>;
    try {
      it = optimize(m, spec, start);
    } catch (e) {
      setErr((e as Error).message);
      return;
    }
    setProg({ done: 0, total: Math.min(gridSize, st.maxEvals), best: null, evals: [], gridSize });
    // Arayüz donmasın: her adımda bir nokta, aralarda tarayıcıya nefes
    const step = () => {
      const t0 = performance.now();
      for (;;) {
        const r = it.next();
        if (r.done) { setRes(r.value); setProg(null); return; }
        setProg(r.value);
        if (stop.current) {
          // Durduruldu: o ana kadar denenen çözümlerle sonuç gösterilir
          setRes({ evals: [...r.value.evals], best: r.value.best, method: 'komsuluk', gridSize: r.value.gridSize });
          setProg(null);
          setErr(`Durduruldu: ${r.value.done} çözüm denendi; sonuçlar bunlara göre.`);
          return;
        }
        if (performance.now() - t0 > 60) break;
      }
      setTimeout(step, 0);
    };
    setTimeout(step, 30);
  };

  if (!m) {
    return (
      <div className="page">
        <PageHead title="Optimizasyon (OptQuest benzeri)" />
        <Callout tone="warn">Önce "Model (Arena tarzı)" sekmesinden bir benzetim modeli oluşturun.</Callout>
      </div>
    );
  }

  const sorted = res ? [...res.evals].sort((a, b) => (a.error ? 1 : b.error ? -1 : a.feasible !== b.feasible ? (a.feasible ? -1 : 1)
    : !a.feasible ? a.violation - b.violation : st.objective.goal === 'min' ? a.objective - b.objective : b.objective - a.objective)) : [];
  const best = res?.best ?? null;
  let bestSoFar = NaN;
  const conv = res ? res.evals.map((e) => {
    if (e.feasible && isFinite(e.objective) && (!isFinite(bestSoFar) || (st.objective.goal === 'min' ? e.objective < bestSoFar : e.objective > bestSoFar))) bestSoFar = e.objective;
    return { i: e.index, v: e.feasible ? e.objective : null, u: !e.feasible && isFinite(e.objective) ? e.objective : null, b: isFinite(bestSoFar) ? bestSoFar : null };
  }) : [];
  const fmtX = (e: OptEval) => e.x.map((x, k) => `${active[k]?.name ?? '?'} = ${fmtNum(x, 2)}`).join(', ');

  const applyBest = () => {
    if (!best) return;
    const copy = { ...applyVars(m, active, best.x), id: uid(), name: `${m.name} (en iyi çözüm)`, run: m.run, updatedAt: new Date().toISOString() };
    props.setModels([copy, ...props.models]);
    props.onOpenModel(copy.id);
  };

  const exportExcel = () => res && exportTablesExcel(`${m.name} - optimizasyon.xlsx`, [{
    name: 'Değerlendirmeler',
    columns: ['#', ...active.map((v) => v.name), 'Amaç', 'Yanıt ort.', 'Yanıt ±', ...st.constraints.map((c) => `${c.stat} · ${c.item}`), 'Uygun'],
    rows: res.evals.map((e) => [e.index, ...e.x, e.objective, e.responseMean, e.responseHW, ...e.constraintMeans, e.feasible ? 'Evet' : 'Hayır']),
  }]);

  return (
    <div className="page">
      <PageHead
        title="Optimizasyon (OptQuest benzeri)"
        sub="Kaynak sayıları ve model değişkenleri için aralık verin; program olası çözümleri benzetimle deneyip kısıtları sağlayan en iyi çözümü bulur. Örnek: “Ortalama bekleme 5 dakikayı geçmesin, personel maliyeti en az olsun.”"
        actions={
          <>
            {res && <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>}
            {res && <button className="btn ghost" onClick={exportExcel}>Excel</button>}
            <button className="btn" onClick={() => props.onSave('optimizasyon', `Optimizasyon · ${m.name}`, best ? `En iyi: ${fmtX(best)}` : `${active.length} karar değişkeni`, st)}>Arşive kaydet</button>
            {prog
              ? <button className="btn danger" onClick={() => (stop.current = true)}>■ Durdur ({prog.done}/{prog.total})</button>
              : <button className="btn primary" disabled={problems.length > 0} onClick={run}>▶ Optimizasyonu başlat</button>}
          </>
        }
      />
      <div className="row gap wrap panel-gap">
        <Field label="Model">
          <Select value={m.id} onChange={(id) => { const x = props.models.find((y) => y.id === id); if (x) { setSt(fromModel(x)); setRes(null); } }}
            options={[...(props.models.some((x) => x.id === m.id) ? [] : [{ value: m.id, label: `${m.name} (arşiv)` }]), ...props.models.map((x) => ({ value: x.id, label: x.name }))]} />
        </Field>
        <Field label="Çözüm başına tekrar"><NumInput value={st.replications} min={2} max={100} onChange={(v) => setSt({ ...st, replications: Math.max(2, Math.round(v)) })} /></Field>
        <Field label="En fazla değerlendirme" help={`Izgarada ${gridSize.toLocaleString('tr-TR')} kombinasyon · ${gridSize <= st.maxEvals ? 'hepsi denenecek (kesin en iyi)' : 'sezgisel arama'}`}>
          <NumInput value={st.maxEvals} min={1} max={5000} onChange={(v) => setSt({ ...st, maxEvals: Math.max(1, Math.round(v)) })} />
        </Field>
      </div>

      <section className="panel">
        <h2>1. Karar değişkenleri (Controls)</h2>
        <div className="table-wrap">
          <table className="data edit">
            <thead><tr><th /><th>Kontrol</th><th>Alt sınır</th><th>Üst sınır</th><th>Adım</th><th>Birim maliyet</th><th>Değer sayısı</th></tr></thead>
            <tbody>
              {st.vars.map((v, k) => (
                <tr key={v.kind + v.name} className={v.on ? '' : 'muted'}>
                  <td><input type="checkbox" checked={v.on} onChange={(e) => setVar(k, { on: e.target.checked })} /></td>
                  <td>{v.kind === 'kapasite' ? 'Kapasite' : 'Değişken'}: <b>{v.name}</b></td>
                  <td><NumInput value={v.lo} digits={v.kind === 'kapasite' ? 0 : 2} width={90} onChange={(x) => setVar(k, { lo: v.kind === 'kapasite' ? Math.max(1, Math.round(x)) : x })} /></td>
                  <td><NumInput value={v.hi} digits={v.kind === 'kapasite' ? 0 : 2} width={90} onChange={(x) => setVar(k, { hi: v.kind === 'kapasite' ? Math.round(x) : x })} /></td>
                  <td><NumInput value={v.step} digits={v.kind === 'kapasite' ? 0 : 2} min={v.kind === 'kapasite' ? 1 : 0.01} width={80} onChange={(x) => setVar(k, { step: v.kind === 'kapasite' ? Math.max(1, Math.round(x)) : Math.max(0.01, x) })} /></td>
                  <td><NumInput value={v.cost} digits={2} width={100} onChange={(x) => setVar(k, { cost: x })} /></td>
                  <td>{v.on ? gridValues(v).length : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {m.resources.some((r) => r.schedule) && <p className="muted small">Çizelgeli kaynaklar (vardiya) listede yok; kapasiteleri çizelgeden gelir.</p>}
      </section>

      <section className="panel">
        <h2>2. Amaç (Objective)</h2>
        <div className="row gap wrap">
          <Field label="Hedef">
            <Select value={st.objective.goal} onChange={(v) => setSt({ ...st, objective: { ...st.objective, goal: v } })}
              options={[{ value: 'min', label: 'En küçükle (Minimize)' }, { value: 'max', label: 'En büyükle (Maximize)' }]} />
          </Field>
          <Field label="Yanıt">
            <Select value={keyOf(st.objective)} onChange={(v) => { const r = pickResp(v); setSt({ ...st, objective: { ...st.objective, ...r, goal: defaultGoal(r.stat) === 'max' ? 'max' : 'min' } }); }}
              options={[...(respOptions.some((o) => o.value === keyOf(st.objective)) ? [] : [{ value: keyOf(st.objective), label: `${st.objective.stat} · ${st.objective.item}` }]), ...respOptions]} />
          </Field>
          <Field label="Yanıtın ağırlığı" help="Ör. bekleme maliyeti TL/dk. 0: yalnız karar maliyetleri.">
            <NumInput value={st.objective.weight} digits={2} width={110} onChange={(v) => setSt({ ...st, objective: { ...st.objective, weight: v } })} />
          </Field>
        </div>
        <p className="formula">
          J = {fmtNum(st.objective.weight, 2)} × E[{st.objective.stat || 'yanıt'}]
          {active.filter((v) => v.cost).map((v) => ` ${st.objective.goal === 'min' ? '+' : '−'} ${fmtNum(v.cost, 2)} × ${v.name}`).join('')}
          {' '}→ {st.objective.goal === 'min' ? 'en küçük' : 'en büyük'}
        </p>
      </section>

      <section className="panel">
        <h2>3. Kısıtlar (Constraints)</h2>
        {st.constraints.map((c, k) => (
          <div key={k} className="row gap wrap constraint-row">
            <Select value={keyOf(c)} onChange={(v) => setSt({ ...st, constraints: st.constraints.map((x, j) => (j === k ? { ...x, ...pickResp(v) } : x)) })}
              options={[...(respOptions.some((o) => o.value === keyOf(c)) ? [] : [{ value: keyOf(c), label: `${c.stat} · ${c.item}` }]), ...respOptions]} />
            <Select value={c.op} onChange={(v) => setSt({ ...st, constraints: st.constraints.map((x, j) => (j === k ? { ...x, op: v } : x)) })}
              options={[{ value: '<=', label: '≤' }, { value: '>=', label: '≥' }]} />
            <NumInput value={c.value} digits={rowFor(c).unit === 'oran' ? 3 : 2} width={110} onChange={(v) => setSt({ ...st, constraints: st.constraints.map((x, j) => (j === k ? { ...x, value: v } : x)) })} />
            <span className="muted small">{rowFor(c).unit === 'zaman' ? tu : rowFor(c).unit === 'oran' ? '(0–1)' : ''}</span>
            <button className="btn icon" onClick={() => setSt({ ...st, constraints: st.constraints.filter((_, j) => j !== k) })}>✕</button>
          </div>
        ))}
        <button className="btn ghost sm" disabled={!available.length} onClick={() => setSt({ ...st, constraints: [...st.constraints, { stat: available[0].stat, item: available[0].item, op: '<=', value: 1 }] })}>+ Kısıt ekle</button>
        <p className="muted small">Kısıtlar tekrar ortalamalarıyla denetlenir. Kısıtları sağlayan çözüm her zaman sağlamayandan iyi sayılır.</p>
      </section>

      {problems.length > 0 && <Callout tone="warn">{problems.join(' ')}</Callout>}
      {err && <Callout tone="bad">{err}</Callout>}
      {prog && (
        <div className="opt-progress">
          <div className="bar"><div style={{ width: `${(100 * prog.done) / Math.max(1, prog.total)}%` }} /></div>
          <span className="small">{prog.done} / {prog.total} çözüm denendi{prog.best ? ` · şu ana kadar en iyi: ${fmtX(prog.best)}${prog.best.feasible ? '' : ' (uygun değil)'}` : ''}</span>
        </div>
      )}

      {res && (
        <>
          <h2>Sonuç</h2>
          {best && best.feasible ? (
            <Callout tone="good" title={`En iyi çözüm: ${fmtX(best)}`}>
              Amaç J = <b>{fmtNum(best.objective, 3)}</b> · {st.objective.stat}: {fmtStat(rowFor(st.objective), best.responseMean, tu)}
              {best.responseHW !== null && ` ± ${fmtStat(rowFor(st.objective), best.responseHW, tu)}`}.{' '}
              {res.method === 'tam-sayim'
                ? `Izgaradaki ${res.gridSize} çözümün tamamı denendi; bu, ızgaradaki kesin en iyidir.`
                : `${res.evals.length} / ${res.gridSize.toLocaleString('tr-TR')} çözüm sezgisel aramayla denendi; daha kesin sonuç için aralığı daraltın veya değerlendirme sayısını artırın.`}
              <div className="row gap" style={{ marginTop: 8 }}>
                <button className="btn sm primary" onClick={applyBest}>En iyi çözümle yeni model oluştur</button>
              </div>
            </Callout>
          ) : (
            <Callout tone="bad" title="Kısıtların hepsini sağlayan çözüm bulunamadı">
              Aralıkları genişletin (ör. kapasite üst sınırını artırın) veya kısıtları gevşetin.{best && ` İhlali en küçük çözüm: ${fmtX(best)}.`}
            </Callout>
          )}

          <h3>Arama süreci</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={conv} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" />
                <XAxis dataKey="i" tick={{ fill: 'var(--muted)', fontSize: 11 }} label={{ value: 'değerlendirme', position: 'insideBottomRight', offset: -2, fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={60} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [fmtNum(v, 3), n]} />
                <Scatter dataKey="v" name="Uygun çözüm" fill="var(--accent)" isAnimationActive={false} />
                <Scatter dataKey="u" name="Uygun olmayan" fill="var(--bad)" isAnimationActive={false} />
                <Line dataKey="b" name="En iyi (uygun)" stroke="var(--good)" dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <h3>En iyi çözümler</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Sıra</th>{active.map((v) => <th key={v.name}>{v.name}</th>)}<th>Amaç J</th><th>{st.objective.stat}</th>
                  {st.constraints.map((c, k) => <th key={k}>{c.stat} · {c.item} {c.op === '<=' ? '≤' : '≥'} {fmtNum(c.value, 2)}</th>)}
                  <th>En iyiden farkı</th>
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, 15).map((e, k) => {
                  const t = best && e !== best && e.values.length && best.values.length ? pairedT(e.values, best.values) : null;
                  return (
                    <tr key={e.index} className={e === best ? 'best-row' : e.feasible ? '' : 'infeasible'}>
                      <td>{k + 1}</td>
                      {e.x.map((x, j) => <td key={j}><b>{fmtNum(x, 2)}</b></td>)}
                      <td>{e.error ? <span className="neg" title={e.error}>hata</span> : fmtNum(e.objective, 3)}</td>
                      <td>{fmtStat(rowFor(st.objective), e.responseMean, tu)}{e.responseHW !== null && <span className="muted small"> ± {fmtStat(rowFor(st.objective), e.responseHW, tu)}</span>}</td>
                      {st.constraints.map((c, j) => {
                        const v = e.constraintMeans[j];
                        const ok = c.op === '<=' ? v <= c.value : v >= c.value;
                        return <td key={j} className={ok ? 'pos' : 'neg'}>{fmtStat(rowFor(c), v, tu)}</td>;
                      })}
                      <td className="small">{e === best ? 'en iyi' : !t || t.lo === null ? '—' : t.significant ? 'yanıtta anlamlı fark' : 'yanıtta fark anlamlı değil'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Callout>
            <b>Nasıl okunur?</b> Yeşil satır en iyi çözümdür; kırmızı değerler kısıtı ihlal eder. Son sütun, amaç yanıtının en iyi çözümle
            eşleştirilmiş t testine göre farkını gösterir: "fark anlamlı değil" ise iki çözüm benzetim gürültüsü içinde ayırt edilemiyor demektir;
            bu durumda daha ucuz/basit olanı seçmek veya tekrar sayısını artırıp yeniden çalıştırmak uygundur.
          </Callout>
        </>
      )}
    </div>
  );
}
