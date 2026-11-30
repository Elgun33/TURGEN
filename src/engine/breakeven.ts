/**
 * Başabaş analizi ve bütçe kısıtlı proje seçimi (sermaye rasyonlaması).
 *
 * Başabaş: kâr = (p − v)·Q − F = 0 → Q* = F / (p − v)
 *   güvenlik payı = (Q − Q*) / Q,  faaliyet kaldıracı DOL = (p − v)Q / [(p − v)Q − F]
 *   Yatırımın yıllık sermaye maliyeti: CR = P·(A/P, i, n) − S·(A/F, i, n)
 * İki alternatif (yap–satın al): F₁ + v₁Q = F₂ + v₂Q → Q× = (F₂ − F₁)/(v₁ − v₂)
 *
 * Sermaye rasyonlaması: bütçe altında toplam NPV'yi en büyükleyen bağımsız proje kümesi
 * (0-1 tamsayı programı); birbirini dışlayan gruplar ve ön koşul (bağımlılık) kısıtları desteklenir.
 * 20 projeye kadar tüm kombinasyonlar denenerek kesin çözüm bulunur.
 */
import { AF, AP } from './tvm';

export interface BreakEvenInput {
  fixedCost: number;
  price: number;
  variableCost: number;
  /** Planlanan / beklenen satış miktarı */
  volume: number;
}

export interface BreakEvenResult {
  margin: number;
  breakEvenQty: number | null;
  breakEvenRevenue: number | null;
  profit: number;
  safetyMargin: number | null;
  /** Faaliyet kaldıracı (kâr pozitifken anlamlı) */
  dol: number | null;
}

export function breakEven(inp: BreakEvenInput): BreakEvenResult {
  const margin = inp.price - inp.variableCost;
  const q = margin > 0 ? inp.fixedCost / margin : null;
  const profit = margin * inp.volume - inp.fixedCost;
  return {
    margin,
    breakEvenQty: q,
    breakEvenRevenue: q === null ? null : q * inp.price,
    profit,
    safetyMargin: q === null || inp.volume <= 0 ? null : (inp.volume - q) / inp.volume,
    dol: profit > 0 ? (margin * inp.volume) / profit : null,
  };
}

/** Yatırımın yıllık eşdeğer sermaye maliyeti: P·(A/P) − S·(A/F) */
export function capitalRecovery(P: number, salvage: number, i: number, n: number): number {
  return P * AP(i, n) - salvage * AF(i, n);
}

export interface CostOption {
  name: string;
  fixed: number;
  variable: number;
}

/** İki maliyet doğrusunun kesişimi; altında ve üstünde hangisinin ucuz olduğu */
export function crossover(a: CostOption, b: CostOption) {
  if (a.variable === b.variable) {
    return { qty: null as number | null, cheaperBelow: a.fixed <= b.fixed ? a.name : b.name, cheaperAbove: a.fixed <= b.fixed ? a.name : b.name };
  }
  const qty = (b.fixed - a.fixed) / (a.variable - b.variable);
  // Kesişimin altında düşük sabit maliyetli, üstünde düşük değişken maliyetli seçenek ucuzdur
  const lowVar = a.variable < b.variable ? a : b;
  const highVar = lowVar === a ? b : a;
  return { qty: qty > 0 ? qty : null, cheaperBelow: highVar.name, cheaperAbove: lowVar.name };
}

/* ───────── Sermaye rasyonlaması ───────── */

export interface Candidate {
  id: string;
  name: string;
  /** 0. dönem (bugün) yatırım tutarı */
  investment: number;
  /** Çok dönemli bütçede sonraki dönemlerin harcamaları: outlays[k] = (k+1). dönem */
  laterOutlays?: number[];
  npv: number;
  /** Aynı gruptaki projelerden en fazla biri seçilebilir (birbirini dışlayan) */
  group?: string;
  /** Bu proje seçilirse ön koşul projesi de seçilmeli */
  requires?: string | null;
}

export interface RationingResult {
  selected: string[];
  totalNpv: number;
  /** Tüm dönemlerin toplam harcaması */
  totalInvestment: number;
  /** 0. dönem bütçesinden kalan */
  unused: number;
  /** Dönem başına kullanılan bütçe */
  usedByPeriod: number[];
  /** Karlılık endeksine göre açgözlü seçim (karşılaştırma için) */
  greedy: { selected: string[]; totalNpv: number; totalInvestment: number };
  /** Dal-sınır aramasında incelenen düğüm sayısı */
  evaluated: number;
}

export const MAX_RATIONING = 40;

/**
 * Bütçe kısıtlı proje seçimi (0-1 tamsayı programı), dal-sınır (branch & bound) ile kesin çözüm:
 *   en büyükle Σ NBDⱼ xⱼ,  Σ harcamaⱼₚ xⱼ ≤ bütçeₚ (her dönem p),  gruptan en fazla bir proje,  xⱼ ≤ x(ön koşul)
 * Projeler NBD'ye göre azalan sırada dallanır; sınır = mevcut NBD + kalan pozitif NBD'lerin toplamı (iyimser).
 * `budgets` verilirse çok dönemli; verilmezse yalnız `budget` (0. dönem) kısıtı.
 */
export function capitalRationing(cands: Candidate[], budget: number, budgets?: number[]): RationingResult {
  const B = budgets && budgets.length ? budgets : [budget];
  const P = B.length;
  const outlay = (c: Candidate) => Array.from({ length: P }, (_, p) => (p === 0 ? c.investment : c.laterOutlays?.[p - 1] ?? 0));
  // NBD ≤ 0 projeler toplamı artırmaz; yalnız başka bir projenin ön koşuluysa adaydır
  const needed = new Set(cands.filter((c) => c.requires).map((c) => c.requires!));
  const items = cands.filter((c) => c.npv > 0 || needed.has(c.id)).sort((a, b) => b.npv - a.npv);
  if (items.length > MAX_RATIONING) throw new Error(`Kesin çözüm için en fazla ${MAX_RATIONING} aday proje desteklenir.`);
  const byId = new Map(cands.map((c) => [c.id, c]));
  const out = items.map(outlay);
  const optimistic = items.map((_, k) => items.slice(k).reduce((s, c) => s + Math.max(0, c.npv), 0));

  const requiresOk = (chosen: Set<string>) =>
    [...chosen].every((id) => { const r = byId.get(id)?.requires; return !r || !byId.has(r) || chosen.has(r); });

  let best = { npv: 0, ids: [] as string[], inv: 0 };
  let evaluated = 0;
  const used = new Array(P).fill(0);
  const groups = new Set<string>();
  const chosen = new Set<string>();
  const dfs = (k: number, npvSum: number) => {
    evaluated++;
    if (k === items.length) {
      if (!requiresOk(chosen)) return;
      const inv = used.reduce((s, x) => s + x, 0);
      if (npvSum > best.npv + 1e-9 || (Math.abs(npvSum - best.npv) <= 1e-9 && inv < best.inv)) best = { npv: npvSum, ids: [...chosen], inv };
      return;
    }
    if (npvSum + optimistic[k] < best.npv - 1e-9) return; // sınır: bu daldan daha iyisi çıkamaz
    const c = items[k];
    // Dal 1: projeyi al (bütçe ve grup kısıtı sağlanıyorsa)
    const fits = out[k].every((x, p) => used[p] + x <= B[p] + 1e-9) && !(c.group && groups.has(c.group));
    if (fits) {
      out[k].forEach((x, p) => (used[p] += x));
      if (c.group) groups.add(c.group);
      chosen.add(c.id);
      dfs(k + 1, npvSum + c.npv);
      chosen.delete(c.id);
      if (c.group) groups.delete(c.group);
      out[k].forEach((x, p) => (used[p] -= x));
    }
    // Dal 2: projeyi alma
    dfs(k + 1, npvSum);
  };
  dfs(0, 0);

  const feasibleSet = (set: Candidate[]) => {
    const u = new Array(P).fill(0);
    const g = new Set<string>();
    for (const c of set) {
      outlay(c).forEach((x, p) => (u[p] += x));
      if (c.group) { if (g.has(c.group)) return false; g.add(c.group); }
    }
    return u.every((x, p) => x <= B[p] + 1e-9) && requiresOk(new Set(set.map((c) => c.id)));
  };
  // Açgözlü: karlılık endeksine (NBD / toplam harcama) göre sırayla, kısıtlar sağlandıkça ekle
  const totalOut = (c: Candidate) => outlay(c).reduce((s, x) => s + x, 0);
  const order = [...cands].filter((c) => c.npv > 0).sort((a, b) => b.npv / Math.max(totalOut(b), 1e-9) - a.npv / Math.max(totalOut(a), 1e-9));
  const g: Candidate[] = [];
  for (const c of order) if (feasibleSet([...g, c])) g.push(c);

  const sel = best.ids.map((id) => byId.get(id)!);
  const usedByPeriod = Array.from({ length: P }, (_, p) => sel.reduce((s, c) => s + outlay(c)[p], 0));
  return {
    selected: cands.filter((c) => best.ids.includes(c.id)).map((c) => c.id),
    totalNpv: best.npv,
    totalInvestment: usedByPeriod.reduce((s, x) => s + x, 0),
    unused: B[0] - usedByPeriod[0],
    usedByPeriod,
    greedy: { selected: g.map((c) => c.id), totalNpv: g.reduce((s, c) => s + c.npv, 0), totalInvestment: g.reduce((s, c) => s + totalOut(c), 0) },
    evaluated,
  };
}
