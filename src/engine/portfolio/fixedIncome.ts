/**
 * Sabit getirili yatırımlar: mevduat ve tahvil/bono.
 *
 * Mevduat (Türkiye bankacılık uygulaması):
 *   brüt faiz = anapara × yıllık oran × gün / 365, stopaj = brüt faiz × stopaj oranı
 *   vade sonunda net faiz anaparaya eklenerek (bileşik) veya çekilerek yenilenir.
 *
 * Tahvil (ders kitabı ve Excel PRICE/YIELD/DURATION/MDURATION ile aynı, kupon tarihinde değerleme):
 *   P = Σₖ (C/m)·F / (1 + y/m)ᵏ + F / (1 + y/m)ⁿ,   n = vade × m
 *   Macaulay süresi D = Σ tₖ · PV(CFₖ) / P (yıl),  düzeltilmiş süre D* = D / (1 + y/m)
 *   Konveksite = Σ CFₖ · k(k+1) / [m² (1 + y/m)^(k+2)] / P
 *   Fiyat değişimi yaklaşımı: ΔP/P ≈ −D*·Δy + ½·Konveksite·Δy²
 */
import { rateAt } from '../inflation';

/* ───────── Enflasyon yardımcıları ───────── */

/** Kesirli yıl için fiyat endeksi: tam yıllar bileşik, kalan kısım o yılın oranıyla */
export function priceIndexAt(path: number[], years: number): number {
  let idx = 1;
  const whole = Math.floor(years);
  for (let y = 1; y <= whole; y++) idx *= 1 + rateAt(path, y);
  const frac = years - whole;
  if (frac > 0) idx *= Math.pow(1 + rateAt(path, whole + 1), frac);
  return idx;
}

/** Nominal birikim çarpanı ve süreden yıllık nominal ve reel getiri */
export function annualized(growth: number, years: number, inflationPath: number[]) {
  const nominal = years > 0 ? Math.pow(growth, 1 / years) - 1 : 0;
  const idx = priceIndexAt(inflationPath, years);
  const realGrowth = growth / idx;
  const real = years > 0 ? Math.pow(realGrowth, 1 / years) - 1 : 0;
  return { nominal, real, realGrowth, priceIndex: idx };
}

/* ───────── Mevduat ───────── */

export interface DepositInput {
  principal: number;
  /** Yıllık brüt (basit) faiz oranı */
  rate: number;
  termDays: number;
  /** Faiz üzerinden stopaj oranı */
  withholding: number;
  /** Toplam yatırım süresi (gün); vade katlarına yuvarlanır */
  horizonDays: number;
  /** true: net faiz anaparaya eklenir (bileşik yenileme) */
  compound: boolean;
}

export interface DepositRow {
  term: number;
  startDay: number;
  endDay: number;
  principal: number;
  gross: number;
  tax: number;
  net: number;
  endBalance: number;
  withdrawn: number;
}

export interface DepositResult {
  rows: DepositRow[];
  days: number;
  years: number;
  finalValue: number;
  totalGross: number;
  totalTax: number;
  totalNet: number;
  /** Tek vadenin net basit yıllık oranı */
  netSimpleRate: number;
  /** Efektif yıllık net getiri (bileşik) */
  effectiveAnnual: number;
  realAnnual: number;
  realFinalValue: number;
}

export function depositReturn(inp: DepositInput, inflationPath: number[]): DepositResult {
  const n = Math.max(1, Math.round(inp.horizonDays / inp.termDays));
  const rows: DepositRow[] = [];
  let bal = inp.principal;
  let withdrawnTotal = 0;
  for (let k = 0; k < n; k++) {
    const gross = (bal * inp.rate * inp.termDays) / 365;
    const tax = gross * inp.withholding;
    const net = gross - tax;
    const endBalance = inp.compound ? bal + net : bal;
    const withdrawn = inp.compound ? 0 : net;
    withdrawnTotal += withdrawn;
    rows.push({ term: k + 1, startDay: k * inp.termDays, endDay: (k + 1) * inp.termDays, principal: bal, gross, tax, net, endBalance, withdrawn });
    bal = endBalance;
  }
  const days = n * inp.termDays;
  const years = days / 365;
  const finalValue = bal + withdrawnTotal;
  const a = annualized(finalValue / inp.principal, years, inflationPath);
  return {
    rows, days, years, finalValue,
    totalGross: rows.reduce((s, r) => s + r.gross, 0),
    totalTax: rows.reduce((s, r) => s + r.tax, 0),
    totalNet: rows.reduce((s, r) => s + r.net, 0),
    netSimpleRate: inp.rate * (1 - inp.withholding),
    effectiveAnnual: a.nominal,
    realAnnual: a.real,
    realFinalValue: finalValue / a.priceIndex,
  };
}

/* ───────── Tahvil / bono ───────── */

export interface Bond {
  face: number;
  /** Yıllık kupon oranı (0 → kuponsuz bono) */
  couponRate: number;
  /** Yıllık kupon sayısı */
  freq: 1 | 2 | 4;
  /** Vadeye kalan yıl (kupon dönemi katı) */
  years: number;
}

export interface BondFlow {
  k: number;
  t: number;
  coupon: number;
  principal: number;
  cash: number;
  df: number;
  pv: number;
}

export const periods = (b: Bond) => Math.max(1, Math.round(b.years * b.freq));

export function bondFlows(b: Bond, y: number): BondFlow[] {
  const n = periods(b);
  const c = (b.couponRate / b.freq) * b.face;
  const r = y / b.freq;
  return Array.from({ length: n }, (_, i) => {
    const k = i + 1;
    const principal = k === n ? b.face : 0;
    const cash = c + principal;
    const df = Math.pow(1 + r, -k);
    return { k, t: k / b.freq, coupon: c, principal, cash, df, pv: cash * df };
  });
}

export function bondPrice(b: Bond, y: number): number {
  return bondFlows(b, y).reduce((s, f) => s + f.pv, 0);
}

/** Vadeye kadar getiri (yıllık nominal, m dönem bileşik); ikiye bölme ile */
export function bondYield(b: Bond, price: number): number | null {
  const f = (y: number) => bondPrice(b, y) - price;
  let lo = -0.99 * b.freq;
  let hi = 10;
  if (Math.sign(f(lo)) === Math.sign(f(hi))) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(f(mid)) === Math.sign(f(lo))) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-13) break;
  }
  return (lo + hi) / 2;
}

export interface BondAnalytics {
  price: number;
  yieldNominal: number;
  /** Yıllık efektif (bileşik) getiri (1 + y/m)^m − 1 */
  yieldEffective: number;
  currentYield: number;
  macaulay: number;
  modified: number;
  convexity: number;
  /** 1 baz puanlık getiri artışında fiyat değişimi (PV01 / DV01) */
  dv01: number;
  flows: BondFlow[];
}

export function bondAnalytics(b: Bond, y: number): BondAnalytics {
  const flows = bondFlows(b, y);
  const price = flows.reduce((s, f) => s + f.pv, 0);
  const r = y / b.freq;
  const macaulay = flows.reduce((s, f) => s + f.t * f.pv, 0) / price;
  const convexity = flows.reduce((s, f) => s + (f.cash * f.k * (f.k + 1)) / (b.freq * b.freq * Math.pow(1 + r, f.k + 2)), 0) / price;
  return {
    price,
    yieldNominal: y,
    yieldEffective: Math.pow(1 + r, b.freq) - 1,
    currentYield: (b.couponRate * b.face) / price,
    macaulay,
    modified: macaulay / (1 + r),
    convexity,
    dv01: price - bondPrice(b, y + 0.0001),
    flows,
  };
}

/** Elde tutma getirisi: kuponlar yeniden yatırım oranıyla (yıllık efektif) vadeye kadar değerlendirilir */
export function bondHoldingValue(b: Bond, y: number, reinvestEffective: number, couponTax = 0) {
  const flows = bondFlows(b, y);
  const T = b.years;
  const fv = flows.reduce((s, f) => s + (f.coupon * (1 - couponTax) * Math.pow(1 + reinvestEffective, T - f.t) + f.principal), 0);
  return { price: bondPrice(b, y), futureValue: fv };
}
