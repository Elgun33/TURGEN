/**
 * Risk ve belirsizlik analizi: duyarlılık (tornado + başabaş), senaryo, Monte Carlo.
 *
 * Belirsiz değişkenler ve değişim (δ) yorumları:
 *   - kalem      : tutar × (1 + δ)            (δ göreli, 0.1 = %10 artış)
 *   - kategori   : kategorideki tüm kalemler × (1 + δ)
 *   - enflasyon  : her yılın enflasyonu + δ   (δ puan, 0.05 = +5 puan)
 *   - marr       : MARR + δ                   (δ puan)
 *   - kredi-faizi: kredi faizi × (1 + δ)      (δ göreli)
 */
import { ItemCategory, Project, quickEvaluate, EvalTarget } from './project';

export type VarKind = 'kalem' | 'kategori' | 'enflasyon' | 'marr' | 'kredi-faizi';

export interface UncertainVar {
  key: string;
  label: string;
  kind: VarKind;
  itemId?: string;
  category?: ItemCategory;
}

export function isRelative(v: UncertainVar) {
  return v.kind === 'kalem' || v.kind === 'kategori' || v.kind === 'kredi-faizi';
}

/** Projeye bir değişkenin δ değişimini uygular (girdi değiştirilmez). */
export function applyVar(p: Project, v: UncertainVar, delta: number): Project {
  switch (v.kind) {
    case 'kalem':
      return { ...p, items: p.items.map((it) => (it.id === v.itemId ? { ...it, amount: Math.max(0, it.amount * (1 + delta)) } : it)) };
    case 'kategori':
      return { ...p, items: p.items.map((it) => (it.category === v.category ? { ...it, amount: Math.max(0, it.amount * (1 + delta)) } : it)) };
    case 'enflasyon':
      return { ...p, economy: { ...p.economy, inflation: p.economy.inflation.map((f) => Math.max(-0.5, f + delta)) } };
    case 'marr':
      return { ...p, economy: { ...p.economy, marr: Math.max(-0.5, p.economy.marr + delta) } };
    case 'kredi-faizi':
      return {
        ...p,
        financing: { ...p.financing, loan: { ...p.financing.loan, rate: Math.max(0, p.financing.loan.rate * (1 + delta)) } },
      };
  }
}

export function applyAll(p: Project, deltas: { v: UncertainVar; delta: number }[]): Project {
  return deltas.reduce((acc, d) => applyVar(acc, d.v, d.delta), p);
}

/** Projedeki olası belirsiz değişkenlerin varsayılan listesi. */
export function defaultVars(p: Project): UncertainVar[] {
  const vars: UncertainVar[] = p.items
    .filter((it) => it.amount > 0)
    .map((it) => ({ key: 'kalem:' + it.id, label: it.name || it.category, kind: 'kalem' as const, itemId: it.id }));
  vars.push({ key: 'enflasyon', label: 'Enflasyon (tüm yıllar)', kind: 'enflasyon' });
  vars.push({ key: 'marr', label: 'MARR', kind: 'marr' });
  if (p.financing.enabled && p.financing.loan.principal > 0) {
    vars.push({ key: 'kredi-faizi', label: 'Kredi faizi', kind: 'kredi-faizi' });
  }
  return vars;
}

/* ───────── Duyarlılık ───────── */

export interface SensitivityRow {
  v: UncertainVar;
  lowDelta: number;
  highDelta: number;
  npvLow: number;
  npvHigh: number;
  swing: number;
  /** NPV'yi sıfırlayan δ (aralıkta yoksa null) */
  breakEvenDelta: number | null;
}

export interface SensitivityResult {
  baseNpv: number;
  rows: SensitivityRow[];
  /** Örümcek grafiği: göreli değişkenler için δ → NPV */
  spider: { delta: number; values: Record<string, number> }[];
}

function findZero(f: (d: number) => number, lo: number, hi: number): number | null {
  let flo = f(lo);
  const fhi = f(hi);
  if (flo === 0) return lo;
  if (Math.sign(flo) === Math.sign(fhi)) return null;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) {
      lo = mid;
      flo = fm;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Tek yönlü duyarlılık. relRange: göreli değişkenler için ±aralık (0.2 = ±%20),
 * ppRange: puan bazlı değişkenler için ±aralık (0.05 = ±5 puan).
 */
export function sensitivity(
  p: Project,
  vars: UncertainVar[],
  relRange = 0.2,
  ppRange = 0.05,
  target: EvalTarget = 'proje',
): SensitivityResult {
  const evalNpv = (q: Project) => quickEvaluate(q, target).npv;
  const baseNpv = evalNpv(p);
  const rows: SensitivityRow[] = vars.map((v) => {
    const r = isRelative(v) ? relRange : ppRange;
    const npvLow = evalNpv(applyVar(p, v, -r));
    const npvHigh = evalNpv(applyVar(p, v, r));
    const f = (d: number) => evalNpv(applyVar(p, v, d));
    // Başabaş: önce yakın, sonra geniş aralıkta aranır
    const breakEvenDelta = isRelative(v)
      ? findZero(f, 0, Math.sign(npvHigh - baseNpv) === Math.sign(-baseNpv) ? 10 : -0.99)
      : findZero(f, 0, Math.sign(npvHigh - baseNpv) === Math.sign(-baseNpv) ? 1 : -0.5);
    return { v, lowDelta: -r, highDelta: r, npvLow, npvHigh, swing: Math.abs(npvHigh - npvLow), breakEvenDelta };
  });
  rows.sort((a, b) => b.swing - a.swing);

  const steps = [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3];
  const relVars = vars.filter(isRelative);
  const spider = steps.map((delta) => ({
    delta,
    values: Object.fromEntries(relVars.map((v) => [v.key, evalNpv(applyVar(p, v, delta))])),
  }));
  return { baseNpv, rows, spider };
}

/* ───────── Senaryo ───────── */

export interface Scenario {
  id: string;
  name: string;
  probability: number;
  /** Kategori bazında göreli değişim */
  categoryChange: Record<ItemCategory, number>;
  /** Enflasyona eklenecek puan */
  inflationShift: number;
}

export interface ScenarioResult {
  rows: { scenario: Scenario; npv: number; irr: number | null }[];
  expectedNpv: number;
  stdNpv: number;
  probabilitySum: number;
  probNegative: number;
}

export function applyScenario(p: Project, s: Scenario): Project {
  return {
    ...p,
    items: p.items.map((it) => ({ ...it, amount: Math.max(0, it.amount * (1 + (s.categoryChange[it.category] ?? 0))) })),
    economy: { ...p.economy, inflation: p.economy.inflation.map((f) => Math.max(-0.5, f + s.inflationShift)) },
  };
}

export function runScenarios(p: Project, scenarios: Scenario[], target: EvalTarget = 'proje'): ScenarioResult {
  const rows = scenarios.map((s) => {
    const r = quickEvaluate(applyScenario(p, s), target, true);
    return { scenario: s, npv: r.npv, irr: r.irr };
  });
  const probabilitySum = scenarios.reduce((a, s) => a + s.probability, 0);
  const w = (s: Scenario) => (probabilitySum > 0 ? s.probability / probabilitySum : 0);
  const expectedNpv = rows.reduce((a, r) => a + w(r.scenario) * r.npv, 0);
  const variance = rows.reduce((a, r) => a + w(r.scenario) * (r.npv - expectedNpv) ** 2, 0);
  const probNegative = rows.reduce((a, r) => a + (r.npv < 0 ? w(r.scenario) : 0), 0);
  return { rows, expectedNpv, stdNpv: Math.sqrt(variance), probabilitySum, probNegative };
}

/* ───────── Monte Carlo ───────── */

export type Distribution =
  | { type: 'ucgen'; min: number; mode: number; max: number }
  | { type: 'normal'; mean: number; sd: number }
  | { type: 'duzgun'; min: number; max: number };

export interface McVar {
  v: UncertainVar;
  dist: Distribution;
}

/** Tekrarlanabilir sonuç için tohumlu rastgele sayı üreteci (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sample(d: Distribution, u: () => number): number {
  switch (d.type) {
    case 'duzgun':
      return d.min + (d.max - d.min) * u();
    case 'normal': {
      let u1 = u();
      while (u1 <= 1e-12) u1 = u();
      return d.mean + d.sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u());
    }
    case 'ucgen': {
      const { min: a, mode: c, max: b } = d;
      if (b <= a) return a;
      const x = u();
      const fc = (c - a) / (b - a);
      return x < fc ? a + Math.sqrt(x * (b - a) * (c - a)) : b - Math.sqrt((1 - x) * (b - a) * (b - c));
    }
  }
}

export function distMean(d: Distribution): number {
  if (d.type === 'normal') return d.mean;
  if (d.type === 'duzgun') return (d.min + d.max) / 2;
  return (d.min + d.mode + d.max) / 3;
}

export interface McResult {
  iterations: number;
  npvs: number[];
  irrs: (number | null)[];
  mean: number;
  sd: number;
  min: number;
  max: number;
  p5: number;
  p50: number;
  p95: number;
  probLoss: number;
  irrMean: number | null;
  histogram: { from: number; to: number; count: number }[];
  convergence: { i: number; mean: number }[];
  /** Değişken–NPV korelasyonu (etki sıralaması) */
  impact: { v: UncertainVar; correlation: number }[];
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let k = 0; k < n; k++) {
    sxy += (x[k] - mx) * (y[k] - my);
    sxx += (x[k] - mx) ** 2;
    syy += (y[k] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

export function monteCarlo(
  p: Project,
  vars: McVar[],
  iterations = 5000,
  seed = 12345,
  target: EvalTarget = 'proje',
  bins = 30,
): McResult {
  const u = rng(seed);
  const npvs: number[] = [];
  const irrs: (number | null)[] = [];
  const draws: number[][] = vars.map(() => []);
  const convergence: { i: number; mean: number }[] = [];
  let running = 0;
  const every = Math.max(1, Math.floor(iterations / 60));

  for (let i = 0; i < iterations; i++) {
    const deltas = vars.map((mv, k) => {
      const d = sample(mv.dist, u);
      draws[k].push(d);
      return { v: mv.v, delta: d };
    });
    const r = quickEvaluate(applyAll(p, deltas), target, true);
    npvs.push(r.npv);
    irrs.push(r.irr);
    running += r.npv;
    if ((i + 1) % every === 0 || i === iterations - 1) convergence.push({ i: i + 1, mean: running / (i + 1) });
  }

  const sorted = [...npvs].sort((a, b) => a - b);
  const mean = running / iterations;
  const sd = Math.sqrt(npvs.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, iterations - 1));
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const width = (max - min) / bins || 1;
  const histogram = Array.from({ length: bins }, (_, k) => ({ from: min + k * width, to: min + (k + 1) * width, count: 0 }));
  for (const x of npvs) histogram[Math.min(bins - 1, Math.floor((x - min) / width))].count++;
  const validIrr = irrs.filter((x): x is number => x !== null);

  return {
    iterations,
    npvs,
    irrs,
    mean,
    sd,
    min,
    max,
    p5: quantile(sorted, 0.05),
    p50: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    probLoss: npvs.filter((x) => x < 0).length / iterations,
    irrMean: validIrr.length ? validIrr.reduce((a, b) => a + b, 0) / validIrr.length : null,
    histogram,
    convergence,
    impact: vars
      .map((mv, k) => ({ v: mv.v, correlation: pearson(draws[k], npvs) }))
      .sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation)),
  };
}
