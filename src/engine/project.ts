/**
 * Yatırım projesi modeli ve analizi.
 *
 * Tutarlar BUGÜNKÜ FİYATLARLA (0. yıl fiyatları) girilir. Her kalemin artış
 * kuralı nominal (cari fiyatlı) tutarı belirler:
 *   - 'enflasyon': N_t = A · I_t · (1+e)^t   (I_t fiyat endeksi, e reel ek artış)
 *   - 'sabit-oran': N_t = A · (1+g)^t        (g = 0 → sözleşmeyle sabit TL tutar)
 * Reel seri R_t = N_t / I_t. MARR reel veya nominal girilir; diğeri her yıl
 * Fisher denklemiyle o yılın enflasyonundan türetilir. Böylece nominal ve reel
 * NPV her zaman birbirine eşittir (tutarlılık kontrolü).
 *
 * Vergi açıksa vergi nominal (cari TL) matrah üzerinden hesaplanır; amortisman
 * tarihî maliyetle (veya seçilirse endekslenerek) ayrılır. Proje akışı vergi
 * sonrası akıştır ve MARR vergi sonrası getiri olarak yorumlanır.
 */
import {
  cumulative, discountFactors, discountedPayback, irr, irrFast, IrrResult, mirr, npv, payback,
} from './cashflow';
import { averageInflation, priceIndex, rateAt } from './inflation';
import { buildLoan, fxInterpolator, LoanInput, LoanResult, loanAnnualTotals, loanAnnualTotalsFx, LoanTlTotals } from './loan';
import { assetBook, AssetVintage, computeTax, DepreciationSpec, TaxSettings } from './tax';
import { AP } from './tvm';
import {
  activeIncentives, applyTaxReduction, INCENTIVE_LABEL, IncentiveKey, Incentives, onlyIncentive, timingFactor, Timing, withoutIncentives,
} from './incentives';

export type ItemCategory = 'yatirim' | 'gelir' | 'gider' | 'kalinti';

export type Escalation =
  | { kind: 'enflasyon'; realExtra: number }
  | { kind: 'sabit-oran'; rate: number };

export interface CashItem {
  id: string;
  name: string;
  category: ItemCategory;
  /** 'tek': yalnızca startYear'da; 'yillik': startYear..endYear arası her yıl. */
  pattern: 'tek' | 'yillik';
  /** Pozitif tutar, bugünkü fiyatlarla. İşaret kategoriden gelir. */
  amount: number;
  startYear: number;
  endYear: number;
  escalation: Escalation;
  /** Yalnızca yatırım kalemlerinde anlamlıdır. */
  depreciation?: DepreciationSpec;
  /** Kalemin para birimi (varsayılan TL). Döviz kalemlerinde tutar ve artış o para biriminde girilir. */
  currency?: Currency;
}

export type Currency = 'TRY' | 'USD' | 'EUR';

/** Döviz kuru varsayımı: bugünkü kur ve yıllara göre kur artışı (TL'nin değer kaybı) */
export interface FxSpec {
  /** Bugünkü kur (1 birim döviz = ? TL) */
  rate0: number;
  /** Döviz cinsinden fiyat artışı (yabancı enflasyon) — "enflasyonla artar" kalemlerde kullanılır */
  foreignInflation: number;
  /** change[k-1] = k. yılın kur artış oranı; son değer sonraki yıllarda da geçerli */
  change: number[];
}

export interface Economy {
  /** inflation[k-1] = k. yılın yıllık enflasyonu */
  inflation: number[];
  marrBasis: 'reel' | 'nominal';
  marr: number;
  fx?: { enabled: boolean; USD: FxSpec; EUR: FxSpec };
  /** Yıllık tekrarlayan kalemlerin yıl içi zamanlaması (varsayılan yıl sonu) */
  timing?: Timing;
}

/** Kur endeksi: TL karşılığı, fx[t] = kur₀ × Π(1 + değişimₖ) */
export function fxIndex(spec: FxSpec, n: number): number[] {
  const out = [spec.rate0];
  for (let t = 1; t <= n; t++) out.push(out[t - 1] * (1 + rateAt(spec.change, t)));
  return out;
}

/** Satın alma gücü paritesi: kur artışı = (1 + yurt içi enflasyon)/(1 + yabancı enflasyon) − 1 */
export function pppChange(inflation: number[], foreignInflation: number, years: number): number[] {
  return Array.from({ length: Math.max(1, years) }, (_, k) => (1 + rateAt(inflation, k + 1)) / (1 + foreignInflation) - 1);
}

export interface Financing {
  enabled: boolean;
  loan: LoanInput;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Analiz süresi / ekonomik ömür (yıl) */
  life: number;
  economy: Economy;
  items: CashItem[];
  financing: Financing;
  tax?: TaxSettings;
  incentives?: Incentives;
  updatedAt: string;
}

export interface SeriesSet {
  nominal: number[];
  real: number[];
}

export interface Metrics {
  npv: number;
  /** Yıllık eşdeğer: reel MARR ise bugünkü fiyatlarla, nominal ise nominal. */
  eaw: number;
  irrNominal: IrrResult;
  irrReal: IrrResult;
  mirr: number | null;
  bcRatio: number | null;
  profitabilityIndex: number | null;
  paybackSimple: number | null;
  paybackDiscounted: number | null;
}

export interface Decision {
  feasible: boolean;
  headline: string;
  reasons: string[];
  warnings: string[];
}

export interface TaxBreakdown {
  depreciation: number[];
  /** Yıl sonu defter değeri */
  book: number[];
  /** Varlık satış kazancı (+) / zararı (−) */
  gain: number[];
  taxable: number[];
  tax: number[];
}

export interface ProjectAnalysis {
  years: number[];
  priceIndex: number[];
  nominalRate: number[];
  realRate: number[];
  /** Kategori bazında nominal seriler (işaretli, vergi öncesi). */
  byCategory: Record<ItemCategory, number[]>;
  /** Vergi öncesi akış */
  preTax: SeriesSet;
  preTaxNpv: number;
  /** Karar akışı: vergi açıksa vergi sonrası, değilse vergi öncesi */
  project: SeriesSet;
  projectMetrics: Metrics;
  npvRealCheck: number;
  discountedCumulative: number[];
  tax?: TaxBreakdown;
  /** Amortisman endekslenmediği için kaybedilen NPV (vergi açık ve endeks kapalıysa) */
  inflationShieldLoss?: number;
  loan?: LoanResult;
  equity?: SeriesSet;
  equityTax?: EquityTax;
  equityMetrics?: Metrics;
  equityDiscountedCumulative?: number[];
  /** Dövizli kredide TL karşılıkları, kur farkı ve TL efektif maliyet */
  loanTl?: LoanTlTotals;
  /** Aylık nakit akışı, kesin IRR ve finansman ihtiyacı */
  monthly: MonthlyAnalysis;
  incentiveAnalysis?: IncentiveAnalysis;
  decision: Decision;
}

export const DEFAULT_TAX: TaxSettings = {
  enabled: false,
  rate: 0.25,
  lossPolicy: 'hemen',
  carryYears: 5,
  indexDepreciation: false,
};

export const DEFAULT_DEPRECIATION: DepreciationSpec = { method: 'normal', life: 5 };

/** Eski sürüm kayıtlarını güncel modele tamamlar. */
export function normalizeProject(p: Project): Project {
  return {
    ...p,
    tax: { ...DEFAULT_TAX, ...(p.tax ?? {}) },
    items: p.items.map((it) =>
      it.category === 'yatirim' && !it.depreciation ? { ...it, depreciation: { ...DEFAULT_DEPRECIATION } } : it,
    ),
  };
}

const SIGN: Record<ItemCategory, number> = { yatirim: -1, gelir: 1, gider: -1, kalinti: 1 };

/**
 * Kalemin nominal TL serisi.
 * TL kalem: Nₜ = A · Iₜ · (1+e)ᵗ (enflasyonla) veya A · (1+g)ᵗ (sabit oranla)
 * Döviz kalem: Nₜ = A · (döviz cinsinden artış)ₜ · kurₜ; "enflasyonla" seçiliyse döviz cinsinden artış yabancı enflasyondur.
 */
export function itemNominalSeries(item: CashItem, n: number, idx: number[], eco?: Economy): number[] {
  const out = new Array(n + 1).fill(0);
  const from = Math.max(0, Math.round(item.startYear));
  const to = item.pattern === 'tek' ? from : Math.min(n, Math.round(item.endYear));
  const fxSpec = item.currency && item.currency !== 'TRY' && eco?.fx?.enabled ? eco.fx[item.currency] : undefined;
  const fx = fxSpec ? fxIndex(fxSpec, n) : undefined;
  for (let t = from; t <= Math.min(to, n); t++) {
    let growth: number;
    if (fxSpec && fx) {
      const fc = item.escalation.kind === 'enflasyon'
        ? Math.pow((1 + fxSpec.foreignInflation) * (1 + item.escalation.realExtra), t)
        : Math.pow(1 + item.escalation.rate, t);
      growth = fc * fx[t];
    } else {
      growth = item.escalation.kind === 'enflasyon'
        ? idx[t] * Math.pow(1 + item.escalation.realExtra, t)
        : Math.pow(1 + item.escalation.rate, t);
    }
    out[t] = SIGN[item.category] * item.amount * growth;
  }
  return out;
}

/** Yıl bazlı nominal ve reel iskonto oranı patikaları (index k-1 = k. yıl). */
export function ratePaths(eco: Economy, n: number) {
  const nominal: number[] = [];
  const real: number[] = [];
  for (let t = 1; t <= n; t++) {
    const f = rateAt(eco.inflation, t);
    if (eco.marrBasis === 'reel') {
      real.push(eco.marr);
      nominal.push((1 + eco.marr) * (1 + f) - 1);
    } else {
      nominal.push(eco.marr);
      real.push((1 + eco.marr) / (1 + f) - 1);
    }
  }
  return { nominal, real };
}

export function computeMetrics(
  s: SeriesSet,
  eco: Economy,
  nominalRate: number[],
  realRate: number[],
  categories?: Record<ItemCategory, number[]>,
): Metrics {
  const n = s.nominal.length - 1;
  const baseFlows = eco.marrBasis === 'reel' ? s.real : s.nominal;
  const baseRate = eco.marrBasis === 'reel' ? realRate : nominalRate;
  const value = npv(s.nominal, nominalRate);

  // Fayda/maliyet (geleneksel): B/C = BD(gelir) / (BD(yatırım) + BD(gider) − BD(kalıntı))
  // Karlılık endeksi: PI = BD(yatırım dışı net akışlar) / BD(yatırım)
  let bcRatio: number | null = null;
  let pi: number | null = null;
  if (categories) {
    const pv = (c: ItemCategory) => Math.abs(npv(categories[c], nominalRate));
    const inv = pv('yatirim');
    const ben = pv('gelir');
    const om = pv('gider');
    const salv = pv('kalinti');
    const denom = inv + om - salv;
    if (denom > 0) bcRatio = ben / denom;
    if (inv > 0) pi = (ben - om + salv) / inv;
  }

  return {
    npv: value,
    eaw: value * AP(eco.marr, n),
    irrNominal: irr(s.nominal),
    irrReal: irr(s.real),
    mirr: mirr(baseFlows, eco.marr, eco.marr),
    bcRatio,
    profitabilityIndex: pi,
    paybackSimple: payback(s.real),
    paybackDiscounted: discountedPayback(baseFlows, baseRate),
  };
}

/** Projenin vergi hesabı (vergi öncesi kategori serilerinden). */
export function projectTax(
  p: Project,
  n: number,
  idx: number[],
  byCategory: Record<ItemCategory, number[]>,
  tax: TaxSettings,
  /** Yatırım maliyetine eklenen pay (ör. ödenen gümrük vergisi: 1 + ithal payı × gümrük oranı) */
  costFactor = 1,
): TaxBreakdown {
  const vintages: AssetVintage[] = [];
  for (const item of p.items) {
    if (item.category !== 'yatirim') continue;
    const s = itemNominalSeries(item, n, idx, p.economy);
    s.forEach((v, t) => {
      if (v !== 0) vintages.push({ cost: -v * costFactor, acq: t, spec: item.depreciation ?? DEFAULT_DEPRECIATION });
    });
  }
  const disposalYear = byCategory.kalinti.findIndex((v) => v !== 0);
  const disposal = disposalYear >= 0 ? disposalYear : null;
  const { dep, book } = assetBook(vintages, n, idx, tax.indexDepreciation, disposal);

  const gain = new Array(n + 1).fill(0);
  if (disposal !== null) {
    // Kalıntı değerin ilk görüldüğü yıl varlıkların tamamı elden çıkarılmış kabul edilir.
    for (let t = 0; t <= n; t++) {
      if (byCategory.kalinti[t] === 0) continue;
      gain[t] = byCategory.kalinti[t] - (t === disposal ? book[t] : 0);
    }
  } else {
    // Satış yoksa ömür sonunda kalan net defter değeri gider (zarar) yazılır.
    gain[n] = -book[n];
  }

  const taxable = idx.map((_, t) => byCategory.gelir[t] + byCategory.gider[t] - dep[t] + gain[t]);
  return { depreciation: dep, book, gain, taxable, tax: computeTax(taxable, tax) };
}

function num(x: number, digits: number) {
  return x.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pct(x: number) {
  return `%${(x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;
}

function tl(x: number) {
  return `${x.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`;
}

function decide(p: Project, m: Metrics, a: Omit<ProjectAnalysis, 'decision'>): Decision {
  const eco = p.economy;
  const feasible = m.npv >= 0;
  const reasons: string[] = [];
  const warnings: string[] = [];
  const taxed = !!a.tax;
  const marrLabel = `${taxed ? 'vergi sonrası ' : ''}${eco.marrBasis === 'reel' ? 'reel' : 'nominal'} MARR (${pct(eco.marr)})`;

  reasons.push(
    feasible
      ? `NPV pozitif: yatırım, ${marrLabel} üzerinde getiri sağlıyor.`
      : `NPV negatif: yatırım, ${marrLabel} kadar getiri sağlamıyor.`,
  );
  const ir = eco.marrBasis === 'reel' ? m.irrReal : m.irrNominal;
  if (ir.value !== null) {
    reasons.push(
      `${eco.marrBasis === 'reel' ? 'Reel' : 'Nominal'} IRR ${pct(ir.value)}, ` +
        `${ir.value >= eco.marr ? 'MARR\'ın üzerinde' : 'MARR\'ın altında'}.`,
    );
  }
  if (taxed) {
    reasons.push(`Vergi öncesi NPV ${tl(a.preTaxNpv)}, vergi sonrası NPV ${tl(m.npv)}.`);
  }
  if (m.bcRatio !== null) {
    reasons.push(
      `Fayda/maliyet oranı${taxed ? ' (vergi öncesi)' : ''} ${num(m.bcRatio, 2)} (${m.bcRatio >= 1 ? '≥ 1, kabul' : '< 1, ret'}).`,
    );
  }
  if (m.paybackDiscounted !== null) {
    reasons.push(`İskontolu geri ödeme süresi ${num(m.paybackDiscounted, 1)} yıl (ömür ${p.life} yıl).`);
  } else {
    reasons.push('Yatırım, iskontolu bazda ömrü içinde kendini geri ödemiyor.');
  }

  if (ir.warning) warnings.push(ir.warning);
  if (Math.abs(a.npvRealCheck - m.npv) > Math.max(1, Math.abs(m.npv) * 1e-9)) {
    warnings.push('Nominal ve reel NPV uyuşmuyor; girdileri kontrol edin.');
  }
  if (!p.items.some((x) => x.category === 'yatirim')) {
    warnings.push('Projede yatırım kalemi yok.');
  }
  if (p.items.some((x) => x.escalation.kind === 'sabit-oran')) {
    warnings.push(
      'Sabit oranla artan kalemler enflasyondan bağımsızdır; yüksek enflasyonda reel değerleri hızla erir.',
    );
  }
  if (a.inflationShieldLoss !== undefined && a.inflationShieldLoss > Math.max(1, Math.abs(a.preTaxNpv) * 0.005)) {
    warnings.push(
      `Amortisman tarihî maliyetle ayrıldığı için enflasyon vergi kalkanını eritiyor: ` +
        `endekslenmiş amortismana göre NPV kaybı ${tl(a.inflationShieldLoss)}.`,
    );
  }
  const ia = a.incentiveAnalysis;
  if (ia) {
    reasons.push(`Teşvikler NPV'ye ${tl(ia.npvWith - ia.npvWithout)} katkı sağlıyor (teşviksiz NPV ${tl(ia.npvWithout)}).`);
    if (ia.npvWithout < 0 && ia.npvWith >= 0) warnings.push('Proje ancak teşviklerle fizibl oluyor; teşvik belgesinin alınamaması veya koşulların değişmesi riskini değerlendirin.');
  }
  if (p.economy.timing && p.economy.timing !== 'yil-sonu') {
    reasons.push(`Yıllık kalemler ${p.economy.timing === 'aylik' ? 'aylara eşit dağıtılarak' : 'yıl ortasında'} iskontolandı; IRR aylık seriden hesaplandı.`);
  }
  if (a.monthly.minCumulative < 0) {
    reasons.push(`En yüksek finansman ihtiyacı (kümülatif nakdin en düşük noktası) ${tl(-a.monthly.minCumulative)}, ${a.monthly.minMonth}. ay.`);
  }
  if (a.equityMetrics && p.financing.enabled) {
    const loanYears = Math.ceil(p.financing.loan.termPeriods / p.financing.loan.paymentsPerYear);
    if (loanYears > p.life) warnings.push('Kredi vadesi proje ömründen uzun; özkaynak analizi kredi vadesine uzatıldı.');
    reasons.push(`Kredi ile (özkaynak bakışı) NPV: ${tl(a.equityMetrics.npv)}.`);
    if (a.loanTl) {
      const fxTotal = a.loanTl.fxDiff.reduce((s, x) => s + x, 0);
      reasons.push(`${p.financing.loan.currency} kredinin TL bazında efektif maliyeti ${a.loanTl.effectiveTlCost === null ? '—' : pct(a.loanTl.effectiveTlCost)} (döviz cinsinden ${a.loan?.effectiveAnnualCost == null ? '—' : pct(a.loan.effectiveAnnualCost)}); toplam kur farkı gideri ${tl(fxTotal)}.`);
      warnings.push('Dövizli kredide kur, varsayılan patikadan hızlı artarsa özkaynak getirisi düşer; kur için duyarlılık veya Monte Carlo analizi yapın.');
    }
  }

  const headline = feasible
    ? 'Yatırım ekonomik olarak fizibl görünüyor.'
    : 'Yatırım mevcut varsayımlarla fizibl değil.';
  return { feasible, headline, reasons, warnings };
}

export interface CashflowBuild {
  p: Project;
  n: number;
  idx: number[];
  nominalRate: number[];
  realRate: number[];
  byCategory: Record<ItemCategory, number[]>;
  preNom: number[];
  tax?: TaxSettings;
  taxBreak?: TaxBreakdown;
  /** Karar akışı (vergi açıksa vergi sonrası), nominal */
  nominal: number[];
  /** Teşviklerin nakit etkileri (nominal; + fayda / − maliyet) */
  incentives?: IncentiveFlows;
  /** Aylık seri için ham (zamanlama uygulanmamış) parçalar */
  timeline: {
    parts: { pattern: CashItem['pattern']; s: number[] }[];
    /** Tek seferlik ek akışlar (KDV, hibe) */
    point: number[];
    /** Yıla yayılan ek akışlar (SGK desteği) */
    spread: number[];
    tax: number[];
  };
  equity?: {
    loan: LoanResult;
    n: number;
    idx: number[];
    nominalRate: number[];
    realRate: number[];
    nominal: number[];
    equityTax?: EquityTax;
    /** Dövizli kredide TL karşılıkları ve kur farkı */
    loanTl?: LoanTlTotals;
    /** Faiz desteği (özkaynak akışına eklenen) ve özkaynak vergisindeki indirim tasarrufu */
    interestSupport?: number[];
    taxSaving?: number[];
  };
}

/** Özkaynak (kredili) bakışın vergi hesabı; fxDiff: dövizli kredinin kur farkı gideri */
export interface EquityTax { interest: number[]; fxDiff: number[]; taxable: number[]; tax: number[] }

export interface IncentiveFlows {
  /** Ödenen gümrük vergisi (muafiyet yoksa; yatırım kalemine dahil, bilgi amaçlı) */
  dutyPaid: number[];
  /** KDV ödeme (−) ve geri alma (+) akışları (istisna yoksa) */
  vat: number[];
  sgk: number[];
  grant: number[];
  /** İndirimli kurumlar vergisi tasarrufu (proje bakışı) */
  taxSaving: number[];
  /** Kalan katkı tutarı (yıl sonu) */
  contributionLeft: number[];
  contribution: number;
}

/** Projenin nakit akışlarını kurar (metrik hesaplamadan). Simülasyonda hızlı yol olarak kullanılır. */
export function buildCashflows(input: Project): CashflowBuild {
  const p = normalizeProject(input);
  const tax = p.tax!.enabled ? p.tax! : undefined;
  const n = Math.max(1, Math.round(p.life));
  const idx = priceIndex(p.economy.inflation, n);
  const { nominal: nominalRate, real: realRate } = ratePaths(p.economy, n);

  const zeros = (len = n + 1) => new Array(len).fill(0);
  const inc = p.incentives?.enabled ? p.incentives : undefined;
  // Yıl içi zamanlama: yıllık kalemlerin yıl sonu eşdeğeri (vergi matrahı ham tutarlarla hesaplanır)
  const tf = idx.map((_, t) => (t === 0 ? 1 : timingFactor(p.economy.timing, nominalRate[t - 1])));
  // Gümrük muafiyeti yoksa ödenen vergi yatırım maliyetine eklenir
  const dutyRate = inc && inc.customs.enabled && !inc.customs.exempt ? inc.customs.importShare * inc.customs.dutyRate : 0;

  const raw: Record<ItemCategory, number[]> = { yatirim: zeros(), gelir: zeros(), gider: zeros(), kalinti: zeros() };
  const byCategory: Record<ItemCategory, number[]> = { yatirim: zeros(), gelir: zeros(), gider: zeros(), kalinti: zeros() };
  const parts: CashflowBuild['timeline']['parts'] = [];
  const dutyPaid = zeros();
  for (const item of p.items) {
    let s = itemNominalSeries(item, n, idx, p.economy);
    if (item.category === 'yatirim' && dutyRate > 0) {
      s.forEach((v, t) => (dutyPaid[t] += -v * dutyRate));
      s = s.map((v) => v * (1 + dutyRate));
    }
    parts.push({ pattern: item.pattern, s });
    s.forEach((v, t) => {
      raw[item.category][t] += v;
      byCategory[item.category][t] += item.pattern === 'yillik' ? v * tf[t] : v;
    });
  }

  // Teşvik akışları
  const vat = zeros();
  const sgk = zeros();
  const grant = zeros();
  if (inc) {
    if (inc.vat.enabled && !inc.vat.exempt && inc.vat.rate > 0) {
      raw.yatirim.forEach((v, t) => {
        if (v === 0) return;
        const k = -v * inc.vat.rate;
        vat[t] -= k;
        vat[Math.min(n, t + Math.max(0, Math.round(inc.vat.recoveryYears)))] += k;
      });
    }
    if (inc.sgk.enabled) for (let t = 1; t <= Math.min(n, Math.round(inc.sgk.years)); t++) sgk[t] = inc.sgk.annualAmount * idx[t];
    if (inc.grant.enabled && inc.grant.amount) grant[Math.min(n, Math.max(0, Math.round(inc.grant.year)))] += inc.grant.amount;
  }
  const point = vat.map((v, t) => v + grant[t]);
  const preNom = idx.map((_, t) =>
    byCategory.yatirim[t] + byCategory.gelir[t] + byCategory.gider[t] + byCategory.kalinti[t] + point[t] + sgk[t] * tf[t],
  );

  // İndirimli kurumlar vergisi: katkı tutarı ve ilk yatırım yılı
  const reduce = inc?.taxReduction.enabled && inc.taxReduction.contributionRate > 0 && inc.taxReduction.reductionRate > 0 ? inc.taxReduction : undefined;
  const invTotal = raw.yatirim.reduce((a, v) => a - v, 0);
  const firstInv = Math.max(0, raw.yatirim.findIndex((v) => v !== 0));
  const contribution = reduce ? reduce.contributionRate * invTotal : 0;
  const inflAt = (t: number) => rateAt(p.economy.inflation, t);
  const reduceTax = (x: number[]) => (reduce ? applyTaxReduction(x, contribution, firstInv, reduce.reductionRate, reduce.indexed, inflAt) : null);

  let taxBreak: TaxBreakdown | undefined;
  let nominal = preNom;
  let taxSaving = zeros();
  let contributionLeft = zeros();
  if (tax) {
    const tb = projectTax(p, n, idx, raw, tax, 1 + dutyRate);
    // SGK desteği gider azalışıdır (matrahı artırır); hibe isteğe bağlı vergiye tabi
    const taxable = tb.taxable.map((x, t) => x + sgk[t] + (inc?.grant.taxable ? grant[t] : 0));
    let taxArr = computeTax(taxable, tax);
    const red = reduceTax(taxArr);
    if (red) {
      taxArr = red.taxAfter;
      taxSaving = red.saving;
      contributionLeft = red.remaining;
    }
    taxBreak = { ...tb, taxable, tax: taxArr };
    nominal = preNom.map((v, t) => v - taxBreak!.tax[t]);
  }
  const build: CashflowBuild = {
    p, n, idx, nominalRate, realRate, byCategory, preNom, tax, taxBreak, nominal,
    timeline: { parts, point, spread: sgk, tax: taxBreak ? taxBreak.tax : zeros() },
  };
  if (inc) build.incentives = { dutyPaid, vat, sgk, grant, taxSaving, contributionLeft, contribution };

  if (p.financing.enabled && p.financing.loan.principal > 0) {
    const loan = buildLoan(p.financing.loan);
    const m = p.financing.loan.paymentsPerYear;
    const loanYears = Math.ceil(p.financing.loan.termPeriods / m);
    const ne = Math.max(n, loanYears);
    const idxE = priceIndex(p.economy.inflation, ne);
    const rp = ratePaths(p.economy, ne);
    // Dövizli kredi: ödemeler ödeme anındaki kurla TL'ye çevrilir, kur farkı vergi matrahından düşülür
    const cur = p.financing.loan.currency;
    let lt: LoanTlTotals;
    if (cur && cur !== 'TRY') {
      const spec = p.economy.fx?.[cur];
      if (!spec) throw new Error(`Dövizli kredi için ${cur}/TRY kur varsayımı girilmeli (Ekonomik ortam → Döviz).`);
      lt = loanAnnualTotalsFx(loan, m, ne, fxInterpolator(fxIndex(spec, ne)));
    } else {
      lt = { ...loanAnnualTotals(loan, m, ne), fxDiff: new Array(ne + 1).fill(0), proceeds0: loan.borrowerFlows[0], feesTl: loan.fees, effectiveTlCost: loan.effectiveAnnualCost };
    }
    // Özkaynak akışı = vergi öncesi proje akışı + kredi akışı − özkaynak vergisi
    const eqNom = idxE.map((_, t) => (preNom[t] ?? 0) - lt.payment[t]);
    eqNom[0] += lt.proceeds0;
    let equityTax: EquityTax | undefined;
    let eqSaving: number[] | undefined;
    if (tax && taxBreak) {
      const interest = lt.interest.slice();
      interest[0] += lt.feesTl; // kredi masrafı gider yazılır
      const taxable = idxE.map((_, t) => (taxBreak!.taxable[t] ?? 0) - interest[t] - lt.fxDiff[t]);
      let eqTax = computeTax(taxable, tax);
      const red = reduceTax(eqTax);
      if (red) {
        eqTax = red.taxAfter;
        eqSaving = red.saving;
      }
      eqTax.forEach((x, t) => (eqNom[t] -= x));
      equityTax = { interest, fxDiff: lt.fxDiff, taxable, tax: eqTax };
    }
    // Faiz desteği: ilk N yıl faizin belirli oranı, toplam tavana kadar (vergi dışı varsayılır)
    let interestSupport: number[] | undefined;
    if (inc?.interestSupport.enabled && inc.interestSupport.share > 0) {
      interestSupport = new Array(ne + 1).fill(0);
      let capLeft = inc.interestSupport.cap > 0 ? inc.interestSupport.cap : Infinity;
      for (let t = 1; t <= Math.min(ne, Math.round(inc.interestSupport.years)); t++) {
        const s = Math.min(capLeft, lt.interest[t] * inc.interestSupport.share);
        interestSupport[t] = s;
        capLeft -= s;
        eqNom[t] += s;
      }
    }
    build.equity = { loan, n: ne, idx: idxE, nominalRate: rp.nominal, realRate: rp.real, nominal: eqNom, equityTax, interestSupport, taxSaving: eqSaving, loanTl: cur && cur !== 'TRY' ? lt : undefined };
  }
  return build;
}

export interface MonthlyAnalysis {
  /** Ay sonu nominal akışlar (0 = başlangıç, 12t = t. yıl sonu) */
  flows: number[];
  cumulative: number[];
  /** En düşük kümülatif nakit (en yüksek finansman ihtiyacı) ve ayı */
  minCumulative: number;
  minMonth: number;
  /** Aylık seriden yıllıklaştırılmış kesin IRR */
  irrNominal: number | null;
  irrReal: number | null;
  /** Aylık iskontoyla NPV (yıllık zamanlamalı NPV ile aynı olmalı — tutarlılık kontrolü) */
  npv: number;
}

/**
 * Aylık nakit akışı (proje bakışı, vergi sonrası): yıllık kalemler seçilen zamanlamaya göre aylara yerleşir;
 * tek seferlik kalemler ve vergi ilgili yılın sonunda (ay 12t) yer alır.
 * Ay m (t. yılda) iskonto: DF(t−1) × (1 + rₜ)^−(m − 12(t−1))/12. Fiyat endeksi ay içinde geometrik ara değerle bulunur.
 */
export function monthlyAnalysis(b: CashflowBuild): MonthlyAnalysis {
  const { n, idx, nominalRate } = b;
  const N = 12 * n;
  const flows = new Array(N + 1).fill(0);
  const timing = b.p.economy.timing ?? 'yil-sonu';
  const place = (v: number, t: number, spread: boolean) => {
    if (!v) return;
    if (!spread || t === 0 || timing === 'yil-sonu') flows[12 * t] += v;
    else if (timing === 'yil-ortasi') flows[12 * t - 6] += v;
    else for (let m = 1; m <= 12; m++) flows[12 * (t - 1) + m] += v / 12;
  };
  for (const part of b.timeline.parts) part.s.forEach((v, t) => place(v, t, part.pattern === 'yillik'));
  b.timeline.point.forEach((v, t) => place(v, t, false));
  b.timeline.spread.forEach((v, t) => place(v, t, true));
  b.timeline.tax.forEach((v, t) => place(-v, t, false));

  const df: number[] = [1];
  const pi: number[] = [idx[0]];
  for (let m = 1; m <= N; m++) {
    const t = Math.ceil(m / 12);
    const frac = (m - 12 * (t - 1)) / 12;
    let d = 1;
    for (let k = 1; k < t; k++) d /= 1 + nominalRate[k - 1];
    df.push(d * Math.pow(1 + nominalRate[t - 1], -frac));
    pi.push(idx[t - 1] * Math.pow(idx[t] / idx[t - 1], frac));
  }
  const cumulative = cumulativeSum(flows);
  let minCumulative = 0;
  let minMonth = 0;
  cumulative.forEach((v, m) => { if (v < minCumulative) { minCumulative = v; minMonth = m; } });
  const annual = (i: number | null) => (i === null ? null : Math.pow(1 + i, 12) - 1);
  return {
    flows, cumulative, minCumulative, minMonth,
    // Yıl sonu vergi ödemeleri aylık seride çok sayıda işaret değişimi yaratır: tüm kökler taranır, tek kök varsa o alınır
    irrNominal: annual(irr(flows).value),
    irrReal: annual(irr(flows.map((v, m) => v / pi[m])).value),
    npv: flows.reduce((a, v, m) => a + v * df[m], 0),
  };
}

function cumulativeSum(a: number[]) {
  let s = 0;
  return a.map((v) => (s += v));
}

export interface IncentiveAnalysis {
  flows: IncentiveFlows;
  interestSupport?: number[];
  npvWith: number;
  npvWithout: number;
  equityNpvWith?: number;
  equityNpvWithout?: number;
  /** Her teşvikin tek başına (teşviksiz duruma eklendiğinde) NPV katkısı */
  parts: { key: IncentiveKey; label: string; npv: number; equityNpv?: number }[];
}

export type EvalTarget = 'proje' | 'ozkaynak';

/**
 * Hızlı değerlendirme: yalnızca NPV ve (klasik akışlarda) MARR esasındaki IRR.
 * Monte Carlo ve duyarlılık analizinde binlerce kez çağrılır.
 */
export function quickEvaluate(input: Project, target: EvalTarget = 'proje', withIrr = false) {
  const b = buildCashflows(input);
  const useEq = target === 'ozkaynak' && b.equity;
  const nominal = useEq ? b.equity!.nominal : b.nominal;
  const rate = useEq ? b.equity!.nominalRate : b.nominalRate;
  const value = npv(nominal, rate);
  let irrValue: number | null = null;
  if (withIrr) {
    const idx = useEq ? b.equity!.idx : b.idx;
    const flows = b.p.economy.marrBasis === 'reel' ? nominal.map((v, t) => v / idx[t]) : nominal;
    irrValue = irrFast(flows);
  }
  return { npv: value, irr: irrValue };
}

export function analyzeProject(input: Project): ProjectAnalysis {
  const b = buildCashflows(input);
  const { p, n, idx, nominalRate, realRate, byCategory, preNom, tax, taxBreak, nominal } = b;

  const preTax: SeriesSet = { nominal: preNom, real: preNom.map((v, t) => v / idx[t]) };
  const preTaxNpv = npv(preNom, nominalRate);

  let inflationShieldLoss: number | undefined;
  if (tax && taxBreak && !tax.indexDepreciation && averageInflation(p.economy.inflation, n) > 0.005) {
    // Endekslenmiş amortismanla aynı proje (teşvikler ve zamanlama aynen) — fark, enflasyonun vergi kalkanını eritmesidir
    inflationShieldLoss = quickEvaluate({ ...p, tax: { ...tax, indexDepreciation: true } }).npv - npv(b.nominal, nominalRate);
  }
  const real = nominal.map((v, t) => v / idx[t]);
  const project: SeriesSet = { nominal, real };
  const projectMetrics = computeMetrics(project, p.economy, nominalRate, realRate, byCategory);
  const monthly = monthlyAnalysis(b);
  // Yıl içi zamanlama seçiliyse IRR, yıl sonu eşdeğerinden değil aylık seriden (kesin) alınır
  if (p.economy.timing && p.economy.timing !== 'yil-sonu') {
    projectMetrics.irrNominal = { ...projectMetrics.irrNominal, value: monthly.irrNominal };
    projectMetrics.irrReal = { ...projectMetrics.irrReal, value: monthly.irrReal };
  }
  let incentiveAnalysis: IncentiveAnalysis | undefined;
  if (p.incentives?.enabled && b.incentives) {
    const inc = p.incentives;
    const ev = (x: Incentives) => {
      const q = { ...p, incentives: x };
      return { npv: quickEvaluate(q).npv, eq: b.equity ? quickEvaluate(q, 'ozkaynak').npv : undefined };
    };
    const without = ev(withoutIncentives(inc));
    incentiveAnalysis = {
      flows: b.incentives,
      interestSupport: b.equity?.interestSupport,
      npvWith: projectMetrics.npv,
      npvWithout: without.npv,
      equityNpvWith: b.equity ? npv(b.equity.nominal, b.equity.nominalRate) : undefined,
      equityNpvWithout: without.eq,
      parts: activeIncentives(inc).map((key) => {
        const one = ev(onlyIncentive(inc, key));
        return {
          key, label: INCENTIVE_LABEL[key], npv: one.npv - without.npv,
          equityNpv: one.eq !== undefined && without.eq !== undefined ? one.eq - without.eq : undefined,
        };
      }),
    };
  }
  const npvRealCheck = npv(real, realRate);

  const baseFlows = p.economy.marrBasis === 'reel' ? real : nominal;
  const baseRate = p.economy.marrBasis === 'reel' ? realRate : nominalRate;
  const df = discountFactors(n, baseRate);
  const discountedCumulative = cumulative(baseFlows.map((v, t) => v * df[t]));

  const partial: Omit<ProjectAnalysis, 'decision'> = {
    years: idx.map((_, t) => t),
    priceIndex: idx,
    nominalRate,
    realRate,
    byCategory,
    preTax,
    preTaxNpv,
    project,
    projectMetrics,
    npvRealCheck,
    discountedCumulative,
    tax: taxBreak,
    inflationShieldLoss,
    monthly,
    incentiveAnalysis,
  };

  if (b.equity) {
    const e = b.equity;
    const eqReal = e.nominal.map((v, t) => v / e.idx[t]);
    partial.loan = e.loan;
    partial.equity = { nominal: e.nominal, real: eqReal };
    partial.equityTax = e.equityTax;
    partial.loanTl = e.loanTl;
    partial.equityMetrics = computeMetrics(partial.equity, p.economy, e.nominalRate, e.realRate);
    const eBase = p.economy.marrBasis === 'reel' ? eqReal : e.nominal;
    const eDf = discountFactors(e.n, p.economy.marrBasis === 'reel' ? e.realRate : e.nominalRate);
    partial.equityDiscountedCumulative = cumulative(eBase.map((v, t) => v * eDf[t]));
  }

  return { ...partial, decision: decide(p, projectMetrics, partial) };
}
