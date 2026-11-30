/**
 * Benzetim optimizasyonu (Arena OptQuest karşılığı, sade sürüm).
 *
 *  Karar değişkenleri: kaynak kapasiteleri ve model değişkenleri (alt sınır, üst sınır, adım; tamsayı ızgara).
 *  Amaç:  J = a · E[yanıt] ± Σ cᵢ · xᵢ   (en küçükle: +, en büyükle: −; cᵢ karar değişkeninin birim maliyeti)
 *  Kısıtlar: E[yanıtₖ] ≤ veya ≥ sınır (tekrar ortalamalarıyla).
 *
 *  Arama:
 *   - Izgaradaki tüm kombinasyonlar değerlendirme sınırına sığıyorsa hepsi denenir (tam sayım → kesin en iyi).
 *   - Sığmıyorsa: başlangıç noktasından komşuluk araması (her değişken ± bir adım, en iyi komşuya geç);
 *     yerel en iyide rastgele bir noktadan yeniden başlanır. Aynı nokta iki kez çalıştırılmaz.
 *  Her nokta aynı tohum ve tekrar sayısıyla çalışır (ortak rastgele sayılar) → noktalar adil karşılaştırılır.
 *  Uygun (tüm kısıtları sağlayan) çözüm her zaman uygun olmayandan iyidir; uygun olmayanlar ihlal miktarına göre sıralanır.
 */
import type { SimModel } from './model';
import { runSimulation, StatRow } from './sim';
import { summarize } from './stats';

export interface OptVar {
  kind: 'kapasite' | 'degisken';
  name: string;
  lo: number;
  hi: number;
  step: number;
  /** Birim maliyet (amaç fonksiyonuna eklenir) */
  cost: number;
}

export interface OptResponse { stat: string; item: string }

export interface OptConstraint extends OptResponse {
  op: '<=' | '>=';
  value: number;
}

export interface OptSpec {
  vars: OptVar[];
  objective: OptResponse & { goal: 'min' | 'max'; weight: number };
  constraints: OptConstraint[];
  /** En fazla değerlendirilecek nokta sayısı */
  maxEvals: number;
  /** Nokta başına tekrar sayısı (boşsa modelinki) */
  replications?: number;
}

export interface OptEval {
  index: number;
  x: number[];
  objective: number;
  responseMean: number;
  responseHW: number | null;
  constraintMeans: number[];
  feasible: boolean;
  violation: number;
  /** Amaç yanıtının tekrar değerleri (en iyiyle eşleştirilmiş karşılaştırma için) */
  values: number[];
  error?: string;
}

export interface OptProgress { done: number; total: number; best: OptEval | null; evals: OptEval[]; gridSize: number }

export interface OptResult {
  evals: OptEval[];
  best: OptEval | null;
  method: 'tam-sayim' | 'komsuluk';
  gridSize: number;
}

export function gridValues(v: OptVar): number[] {
  const out: number[] = [];
  const step = v.step > 0 ? v.step : 1;
  for (let x = v.lo; x <= v.hi + 1e-9; x += step) out.push(Math.round(x * 1e9) / 1e9);
  return out;
}

export function applyVars(m: SimModel, vars: OptVar[], x: number[], replications?: number): SimModel {
  const cap = new Map<string, number>();
  const val = new Map<string, number>();
  vars.forEach((v, k) => (v.kind === 'kapasite' ? cap : val).set(v.name, x[k]));
  return {
    ...m,
    resources: m.resources.map((r) => (cap.has(r.name) ? { ...r, capacity: Math.max(1, Math.round(cap.get(r.name)!)) } : r)),
    variables: m.variables.map((v) => (val.has(v.name) ? { ...v, initial: val.get(v.name)! } : v)),
    run: { ...m.run, replications: replications ?? m.run.replications },
  };
}

const find = (rows: StatRow[], r: OptResponse) => rows.find((x) => x.stat === r.stat && x.item === r.item);

/** Sıralama: uygun olan önce; sonra ihlal küçük olan; sonra amaç */
export function better(a: OptEval, b: OptEval | null, goal: 'min' | 'max'): boolean {
  if (!b) return true;
  if (a.error) return false;
  if (b.error) return true;
  if (a.feasible !== b.feasible) return a.feasible;
  if (!a.feasible && Math.abs(a.violation - b.violation) > 1e-12) return a.violation < b.violation;
  return goal === 'min' ? a.objective < b.objective - 1e-12 : a.objective > b.objective + 1e-12;
}

export function evaluate(model: SimModel, spec: OptSpec, x: number[], index: number): OptEval {
  const decisionCost = spec.vars.reduce((s, v, k) => s + v.cost * x[k], 0);
  try {
    const rows = runSimulation(applyVars(model, spec.vars, x, spec.replications)).rows;
    const r = find(rows, spec.objective);
    if (!r) throw new Error(`"${spec.objective.stat} · ${spec.objective.item}" yanıtı bu çözümde üretilmedi.`);
    const s = summarize(r.values);
    const objective = spec.objective.weight * s.mean + (spec.objective.goal === 'min' ? decisionCost : -decisionCost);
    let violation = 0;
    const constraintMeans = spec.constraints.map((c) => {
      const cr = find(rows, c);
      const mean = cr ? cr.mean : NaN;
      const scale = Math.max(1e-9, Math.abs(c.value));
      const viol = !isFinite(mean) ? 1 : c.op === '<=' ? Math.max(0, mean - c.value) / scale : Math.max(0, c.value - mean) / scale;
      violation += viol;
      return mean;
    });
    return { index, x, objective, responseMean: s.mean, responseHW: s.halfWidth, constraintMeans, feasible: violation <= 1e-12, violation, values: r.values };
  } catch (e) {
    return {
      index, x, objective: NaN, responseMean: NaN, responseHW: null, constraintMeans: spec.constraints.map(() => NaN),
      feasible: false, violation: Infinity, values: [], error: (e as Error).message,
    };
  }
}

/**
 * Adım adım çalışan optimizasyon (arayüz donmasın diye üreteç): her `next()` bir noktayı değerlendirir.
 * `start`: başlangıç noktası (ör. modelin mevcut değerleri); ızgaraya yuvarlanır.
 */
export function* optimize(model: SimModel, spec: OptSpec, start: number[], rand: () => number = Math.random): Generator<OptProgress, OptResult> {
  const grids = spec.vars.map(gridValues);
  if (grids.some((g) => g.length === 0)) throw new Error('Her karar değişkeninin en az bir değeri olmalı (alt ≤ üst).');
  const gridSize = grids.reduce((a, g) => a * g.length, 1);
  const total = Math.min(gridSize, Math.max(1, spec.maxEvals));
  const goal = spec.objective.goal;
  const evals: OptEval[] = [];
  const seen = new Map<string, OptEval>();
  let best: OptEval | null = null;
  const key = (idx: number[]) => idx.join(',');
  const run = (idx: number[]): OptEval => {
    const k = key(idx);
    const old = seen.get(k);
    if (old) return old;
    const e = evaluate(model, spec, idx.map((i, j) => grids[j][i]), evals.length + 1);
    seen.set(k, e);
    evals.push(e);
    if (better(e, best, goal)) best = e;
    return e;
  };

  if (gridSize <= spec.maxEvals) {
    // Tam sayım
    const idx = grids.map(() => 0);
    for (;;) {
      run(idx);
      yield { done: evals.length, total, best, evals, gridSize };
      let j = 0;
      while (j < idx.length && ++idx[j] >= grids[j].length) idx[j++] = 0;
      if (j === idx.length) break;
    }
    return { evals, best, method: 'tam-sayim', gridSize };
  }

  // Komşuluk araması + rastgele yeniden başlatma
  const nearest = (g: number[], v: number) => g.reduce((bi, x, i) => (Math.abs(x - v) < Math.abs(g[bi] - v) ? i : bi), 0);
  let cur = grids.map((g, j) => nearest(g, start[j] ?? g[0]));
  let curE = run(cur);
  yield { done: evals.length, total, best, evals, gridSize };
  while (evals.length < total) {
    let moved = false;
    let bestN: { idx: number[]; e: OptEval } | null = null;
    for (let j = 0; j < grids.length && evals.length < total; j++) {
      for (const d of [-1, 1]) {
        const n = [...cur];
        n[j] += d;
        if (n[j] < 0 || n[j] >= grids[j].length) continue;
        const fresh = !seen.has(key(n));
        const e = run(n);
        if (fresh) yield { done: evals.length, total, best, evals, gridSize };
        if (better(e, bestN?.e ?? curE, goal)) bestN = { idx: n, e };
        if (evals.length >= total) break;
      }
    }
    if (bestN && better(bestN.e, curE, goal)) {
      cur = bestN.idx;
      curE = bestN.e;
      moved = true;
    }
    if (!moved) {
      // Yerel en iyi: denenmemiş rastgele bir noktadan yeniden başla
      let tries = 0;
      do {
        cur = grids.map((g) => Math.floor(rand() * g.length));
      } while (seen.has(key(cur)) && ++tries < 200);
      if (seen.has(key(cur))) break; // ızgara fiilen tükendi
      curE = run(cur);
      yield { done: evals.length, total, best, evals, gridSize };
    }
  }
  return { evals, best, method: 'komsuluk', gridSize };
}

/** Senkron çalıştırma (testler ve küçük problemler için) */
export function optimizeAll(model: SimModel, spec: OptSpec, start: number[], rand?: () => number): OptResult {
  const it = optimize(model, spec, start, rand);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
