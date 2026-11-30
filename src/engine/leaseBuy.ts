/**
 * Kirala mı, satın al mı?
 * İki seçenek maliyet projesi olarak kurulur ve aynı ekonomik ortam + vergi
 * ayarlarıyla analiz edilir. NPV'si daha yüksek (bugünkü maliyeti daha düşük)
 * seçenek önerilir. Başabaş kira, iki seçeneği eşitleyen yıllık kira tutarıdır.
 *
 * Varsayımlar:
 *   - Kira ödemeleri yıllık; 'peşin' seçilirse her yılın kirası yıl başında (t−1) ödenir.
 *   - Depozito vergiden bağımsızdır; sözleşme sonunda aynı nominal tutarla iade edilir.
 *   - Firma (vergi açık): kira gider yazılır; satın almada amortisman ve kredi faizi gider yazılır.
 */
import { computeMetrics, Economy, Escalation, Financing, Metrics, Project, analyzeProject, ratePaths, SeriesSet } from './project';
import { DepreciationSpec, TaxSettings } from './tax';
import { priceIndex } from './inflation';
import { uid } from './util';

export interface LeaseBuyInput {
  years: number;
  economy: Economy;
  tax: TaxSettings;
  buy: {
    price: number;
    depreciation: DepreciationSpec;
    /** Analiz sonunda ikinci el değeri, bugünkü fiyatlarla */
    salvage: number;
    /** Sahip olunca yıllık bakım + sigorta, bugünkü fiyatlarla */
    maintenance: number;
    financing: Financing;
  };
  lease: {
    /** Yıllık kira, bugünkü fiyatlarla (ilk yıl kirası) */
    annualRent: number;
    escalation: Escalation;
    advance: boolean;
    deposit: number;
    /** Bakım kiralayana ait mi? */
    maintenanceIncluded: boolean;
  };
}

export interface OptionResult {
  name: string;
  flows: SeriesSet;
  metrics: Metrics;
  /** Analizde kullanılan proje (rapor/şeffaflık için) */
  project: Project;
}

export interface LeaseBuyResult {
  buy: OptionResult;
  lease: OptionResult;
  winner: 'kirala' | 'satin-al';
  advantage: number;
  breakEvenRent: number | null;
  reasons: string[];
}

function baseProject(name: string, inp: LeaseBuyInput): Project {
  return {
    id: uid(),
    name,
    description: '',
    life: inp.years,
    economy: inp.economy,
    items: [],
    financing: { enabled: false, loan: inp.buy.financing.loan },
    tax: inp.tax,
    updatedAt: '',
  };
}

export function buildBuyProject(inp: LeaseBuyInput): Project {
  const p = baseProject('Satın al', inp);
  const N = inp.years;
  p.items = [
    { id: uid(), name: 'Satın alma bedeli', category: 'yatirim', pattern: 'tek', amount: inp.buy.price, startYear: 0, endYear: 0,
      escalation: { kind: 'enflasyon', realExtra: 0 }, depreciation: inp.buy.depreciation },
  ];
  if (inp.buy.maintenance > 0) {
    p.items.push({ id: uid(), name: 'Bakım + sigorta', category: 'gider', pattern: 'yillik', amount: inp.buy.maintenance,
      startYear: 1, endYear: N, escalation: { kind: 'enflasyon', realExtra: 0 } });
  }
  if (inp.buy.salvage > 0) {
    p.items.push({ id: uid(), name: 'İkinci el değeri', category: 'kalinti', pattern: 'tek', amount: inp.buy.salvage,
      startYear: N, endYear: N, escalation: { kind: 'enflasyon', realExtra: 0 } });
  }
  p.financing = inp.buy.financing;
  return p;
}

export function buildLeaseProject(inp: LeaseBuyInput, rent = inp.lease.annualRent): Project {
  const p = baseProject('Kirala', inp);
  const N = inp.years;
  const start = inp.lease.advance ? 0 : 1;
  p.items = [
    { id: uid(), name: 'Kira', category: 'gider', pattern: 'yillik', amount: rent, startYear: start, endYear: start + N - 1,
      escalation: inp.lease.escalation },
  ];
  if (!inp.lease.maintenanceIncluded && inp.buy.maintenance > 0) {
    p.items.push({ id: uid(), name: 'Bakım + sigorta', category: 'gider', pattern: 'yillik', amount: inp.buy.maintenance,
      startYear: 1, endYear: N, escalation: { kind: 'enflasyon', realExtra: 0 } });
  }
  return p;
}

function evaluate(p: Project, inp: LeaseBuyInput, deposit = 0): OptionResult {
  const a = analyzeProject(p);
  const useEquity = !!a.equity;
  let nominal = (useEquity ? a.equity!.nominal : a.project.nominal).slice();
  const n = nominal.length - 1;
  if (deposit > 0) {
    nominal[0] -= deposit;
    nominal[inp.years] += deposit;
  }
  const idx = priceIndex(inp.economy.inflation, n);
  const flows = { nominal, real: nominal.map((v, t) => v / idx[t]) };
  const rp = ratePaths(inp.economy, n);
  return { name: p.name, flows, metrics: computeMetrics(flows, inp.economy, rp.nominal, rp.real), project: p };
}

export function leaseVsBuy(inp: LeaseBuyInput): LeaseBuyResult {
  const buy = evaluate(buildBuyProject(inp), inp);
  const leaseNpv = (rent: number) => evaluate(buildLeaseProject(inp, rent), inp, inp.lease.deposit).metrics.npv;
  const lease = evaluate(buildLeaseProject(inp), inp, inp.lease.deposit);

  // Başabaş kira: leaseNpv(R) = buy.npv; leaseNpv R'de azalan.
  let breakEvenRent: number | null = null;
  if (leaseNpv(0) >= buy.metrics.npv) {
    let lo = 0;
    let hi = Math.max(1, inp.lease.annualRent, inp.buy.price / Math.max(1, inp.years));
    let guard = 0;
    while (leaseNpv(hi) > buy.metrics.npv && guard++ < 60) hi *= 2;
    for (let k = 0; k < 80; k++) {
      const mid = (lo + hi) / 2;
      if (leaseNpv(mid) > buy.metrics.npv) lo = mid;
      else hi = mid;
    }
    breakEvenRent = (lo + hi) / 2;
  }

  const winner = lease.metrics.npv > buy.metrics.npv ? 'kirala' : 'satin-al';
  const advantage = Math.abs(lease.metrics.npv - buy.metrics.npv);
  const fmt = (x: number) => x.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' TL';
  const reasons = [
    `Satın almanın bugünkü toplam maliyeti ${fmt(-buy.metrics.npv)}, kiralamanın ${fmt(-lease.metrics.npv)}.`,
    `${winner === 'kirala' ? 'Kiralamak' : 'Satın almak'} bugünkü değerle ${fmt(advantage)} daha avantajlı.`,
  ];
  if (breakEvenRent !== null) {
    reasons.push(
      `Başabaş yıllık kira (bugünkü fiyatla): ${fmt(breakEvenRent)}. Bunun altındaki kira teklifi kiralamayı avantajlı kılar.`,
    );
  }
  if (inp.buy.financing.enabled) reasons.push('Satın alma seçeneği kredi ile (özkaynak akışı) değerlendirildi.');
  return { buy, lease, winner, advantage, breakEvenRent, reasons };
}
