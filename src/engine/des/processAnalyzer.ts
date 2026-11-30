/**
 * Senaryo karşılaştırma (Arena Process Analyzer + Output Analyzer karşılığı).
 *
 * Kontroller: kaynak kapasiteleri, değişken başlangıç değerleri, Create varış ifadeleri,
 * Process süre ifadeleri. Her senaryo aynı tekrar sayısı ve aynı tohumla çalışır
 * (ortak rastgele sayılar); böylece senaryo farkları gürültüden daha iyi ayrılır.
 *
 * İki senaryonun karşılaştırması eşleştirilmiş t testiyle yapılır:
 *   dᵢ = Xᵢ(A) − Xᵢ(B), d̄ ± t(0,975; n−1) · s_d / √n
 * Aralık sıfırı içermiyorsa fark %95 güvenle anlamlıdır.
 */
import { tTwoSidedP } from './mathstat';
import type { SimModel } from './model';
import { runSimulation, StatRow } from './sim';
import { summarize, Summary, tQuantile975 } from './stats';

export interface Controls {
  capacity: Record<string, number>;
  variables: Record<string, number>;
  /** Create modül kimliği → varışlar arası süre ifadesi */
  interarrival: Record<string, string>;
  /** Process modül kimliği → süre ifadesi */
  delay: Record<string, string>;
}

export interface Scenario {
  id: string;
  name: string;
  controls: Controls;
}

export interface ResponseDef {
  stat: string;
  item: string;
  /** Hedef: küçük mü iyi, büyük mü iyi (en iyi senaryoyu işaretlemek için) */
  goal: 'min' | 'max' | 'none';
}

export function baseControls(m: SimModel): Controls {
  return {
    capacity: Object.fromEntries(m.resources.map((r) => [r.name, r.capacity])),
    variables: Object.fromEntries(m.variables.map((v) => [v.name, v.initial])),
    interarrival: Object.fromEntries(m.modules.flatMap((x) => (x.kind === 'create' ? [[x.id, x.interarrival]] : []))),
    delay: Object.fromEntries(m.modules.flatMap((x) => (x.kind === 'process' ? [[x.id, x.delay]] : []))),
  };
}

export function applyControls(m: SimModel, c: Controls): SimModel {
  return {
    ...m,
    resources: m.resources.map((r) => ({ ...r, capacity: c.capacity[r.name] ?? r.capacity })),
    variables: m.variables.map((v) => ({ ...v, initial: c.variables[v.name] ?? v.initial })),
    modules: m.modules.map((x) => {
      if (x.kind === 'create' && c.interarrival[x.id] !== undefined) return { ...x, interarrival: c.interarrival[x.id] };
      if (x.kind === 'process' && c.delay[x.id] !== undefined) return { ...x, delay: c.delay[x.id] };
      return x;
    }),
  };
}

/** Varsayılan hedef: süre, bekleme, WIP, maliyet → küçük; çıkan sayısı → büyük */
export function defaultGoal(stat: string): ResponseDef['goal'] {
  if (/çıkan|Number Out|Sayaç/i.test(stat)) return 'max';
  if (/süre|bekle|WIP|maliyet|Bekleyen/i.test(stat)) return 'min';
  return 'none';
}

export interface ScenarioRun {
  scenario: Scenario;
  rows: StatRow[];
  error?: string;
}

export function runScenarios(model: SimModel, scenarios: Scenario[], onProgress?: (k: number) => void): ScenarioRun[] {
  return scenarios.map((s, k) => {
    onProgress?.(k);
    try {
      return { scenario: s, rows: runSimulation(applyControls(model, s.controls)).rows };
    } catch (e) {
      return { scenario: s, rows: [], error: (e as Error).message };
    }
  });
}

export function responseValues(run: ScenarioRun, r: Pick<ResponseDef, 'stat' | 'item'>): number[] {
  return run.rows.find((x) => x.stat === r.stat && x.item === r.item)?.values ?? [];
}

export interface PairedResult {
  meanDiff: number;
  halfWidth: number | null;
  lo: number | null;
  hi: number | null;
  p: number | null;
  significant: boolean;
  n: number;
}

/** Eşleştirilmiş t testi: a − b farklarının %95 güven aralığı */
export function pairedT(a: number[], b: number[]): PairedResult {
  const n = Math.min(a.length, b.length);
  const d = Array.from({ length: n }, (_, i) => a[i] - b[i]).filter((x) => isFinite(x));
  const s: Summary = summarize(d);
  if (d.length < 2) return { meanDiff: s.mean, halfWidth: null, lo: null, hi: null, p: null, significant: false, n: d.length };
  const hw = s.halfWidth!;
  const se = s.sd / Math.sqrt(d.length);
  const p = se === 0 ? (s.mean === 0 ? 1 : 0) : tTwoSidedP(s.mean / se, d.length - 1);
  return { meanDiff: s.mean, halfWidth: hw, lo: s.mean - hw, hi: s.mean + hw, p, significant: s.mean - hw > 0 || s.mean + hw < 0, n: d.length };
}

/** Bağımsız (Welch) iki örneklem güven aralığı — ortak rastgele sayı kullanılmadığında */
export function welch(a: number[], b: number[]) {
  const sa = summarize(a);
  const sb = summarize(b);
  const va = sa.sd ** 2 / a.length;
  const vb = sb.sd ** 2 / b.length;
  const df = (va + vb) ** 2 / ((va * va) / (a.length - 1) + (vb * vb) / (b.length - 1));
  const hw = tQuantile975(Math.max(1, Math.floor(df))) * Math.sqrt(va + vb);
  return { meanDiff: sa.mean - sb.mean, halfWidth: hw, df };
}
