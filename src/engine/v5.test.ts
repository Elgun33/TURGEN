/**
 * Mühendislik ekonomisi ileri özellikleri: döviz bazlı kalemler, başabaş analizi, sermaye rasyonlaması.
 */
import { analyzeProject, CashItem, FxSpec, fxIndex, pppChange, Project } from './project';
import { breakEven, capitalRationing, capitalRecovery, crossover } from './breakeven';
import { PA } from './tvm';

const LOAN = {
  principal: 0, rate: 0.1, rateBasis: 'yillik-efektif' as const, termPeriods: 5, paymentsPerYear: 1 as const,
  method: 'esit-taksit' as const, gracePeriods: 0, graceType: 'faiz-ode' as const, kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0,
};

function proj(items: CashItem[], inflation: number[], fx?: { USD: FxSpec; EUR: FxSpec }): Project {
  return {
    id: 'p', name: 'p', description: '', life: 5,
    economy: { inflation, marrBasis: 'reel', marr: 0.1, fx: fx ? { enabled: true, ...fx } : undefined },
    items, financing: { enabled: false, loan: LOAN }, updatedAt: '',
  };
}
const item = (p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem => ({
  id: Math.random().toString(36), name: 'k', pattern: 'tek', startYear: 0, endYear: 0, escalation: { kind: 'enflasyon', realExtra: 0 }, ...p,
});

describe('Döviz bazlı kalemler', () => {
  const eur: FxSpec = { rate0: 45, foreignInflation: 0.02, change: [0] };
  it('kur endeksi ve satın alma gücü paritesi', () => {
    expect(fxIndex({ rate0: 30, foreignInflation: 0, change: [0.2, 0.1] }, 3)).toEqual([30, 36, 39.6, 39.6 * 1.1].map((x) => expect.closeTo(x, 10)));
    expect(pppChange([0.3], 0.025, 1)[0]).toBeCloseTo(1.3 / 1.025 - 1, 12);
  });
  it('sabit USD gelir: TL nominal = USD × kur', () => {
    const usd: FxSpec = { rate0: 30, foreignInflation: 0.025, change: [0.2] };
    const p = proj([
      item({ category: 'yatirim', amount: 100000 }),
      item({ category: 'gelir', amount: 1000, pattern: 'yillik', startYear: 1, endYear: 5, currency: 'USD', escalation: { kind: 'sabit-oran', rate: 0 } }),
    ], [0.2], { USD: usd, EUR: eur });
    const a = analyzeProject(p);
    expect(a.byCategory.gelir[1]).toBeCloseTo(1000 * 30 * 1.2, 8);
    expect(a.byCategory.gelir[3]).toBeCloseTo(1000 * 30 * 1.2 ** 3, 8);
  });
  it('satın alma gücü paritesinde döviz kalemi reel TL değerini korur', () => {
    const infl = [0.3, 0.2, 0.15];
    const usd: FxSpec = { rate0: 40, foreignInflation: 0.025, change: pppChange(infl, 0.025, 5) };
    const p = proj([
      item({ category: 'yatirim', amount: 2000, currency: 'USD' }),
      item({ category: 'gelir', amount: 600, pattern: 'yillik', startYear: 1, endYear: 5, currency: 'USD' }),
    ], infl, { USD: usd, EUR: eur });
    const a = analyzeProject(p);
    // Reel TL: 600 × 40 = 24.000 her yıl; NPV = −80.000 + 24.000 × (P/A, %10, 5)
    a.project.real.slice(1).forEach((v) => expect(v).toBeCloseTo(24000, 6));
    expect(a.projectMetrics.npv).toBeCloseTo(-80000 + 24000 * PA(0.1, 5), 4);
  });
  it('döviz kapalıyken kalem TL kabul edilir (eski projeler etkilenmez)', () => {
    const p = proj([item({ category: 'gelir', amount: 100, pattern: 'yillik', startYear: 1, endYear: 5, currency: 'USD' })], [0]);
    expect(analyzeProject(p).byCategory.gelir[1]).toBeCloseTo(100, 12);
  });
});

describe('Başabaş analizi', () => {
  it('F = 100.000, p = 50, v = 30: Q* = 5.000; plan 8.000 → kâr 60.000, güvenlik payı %37,5, DOL 2,667', () => {
    const r = breakEven({ fixedCost: 100000, price: 50, variableCost: 30, volume: 8000 });
    expect(r.breakEvenQty).toBe(5000);
    expect(r.breakEvenRevenue).toBe(250000);
    expect(r.profit).toBe(60000);
    expect(r.safetyMargin).toBeCloseTo(0.375, 12);
    expect(r.dol!).toBeCloseTo(160000 / 60000, 12);
  });
  it('birim katkı ≤ 0 ise başabaş yok', () => {
    expect(breakEven({ fixedCost: 100, price: 10, variableCost: 12, volume: 5 }).breakEvenQty).toBeNull();
  });
  it('yıllık sermaye maliyeti: 10.000 × (A/P, %10, 5) = 2.637,97', () => {
    expect(capitalRecovery(10000, 0, 0.1, 5)).toBeCloseTo(2637.97, 2);
    expect(capitalRecovery(10000, 10000, 0.1, 5)).toBeCloseTo(1000, 8); // tam kalıntı → yalnız faiz
  });
  it('yap–satın al kesişimi: (10.000 + 5Q) = (4.000 + 8Q) → Q = 2.000', () => {
    const r = crossover({ name: 'Yap', fixed: 10000, variable: 5 }, { name: 'Satın al', fixed: 4000, variable: 8 });
    expect(r.qty).toBe(2000);
    expect(r.cheaperBelow).toBe('Satın al');
    expect(r.cheaperAbove).toBe('Yap');
  });
});

describe('Sermaye rasyonlaması', () => {
  it('açgözlü karlılık endeksi en iyi çözümü kaçırır, kesin çözüm bulur', () => {
    const r = capitalRationing([
      { id: 'A', name: 'A', investment: 70, npv: 35 },
      { id: 'B', name: 'B', investment: 50, npv: 24 },
      { id: 'C', name: 'C', investment: 50, npv: 24 },
    ], 100);
    expect(r.selected.sort()).toEqual(['B', 'C']);
    expect(r.totalNpv).toBe(48);
    expect(r.greedy.totalNpv).toBe(35);
  });
  it('birbirini dışlayan grup ve ön koşul', () => {
    const r = capitalRationing([
      { id: 'A', name: 'A', investment: 40, npv: 20, group: 'g' },
      { id: 'B', name: 'B', investment: 40, npv: 25, group: 'g' },
      { id: 'C', name: 'C', investment: 30, npv: 30, requires: 'D' },
      { id: 'D', name: 'D', investment: 30, npv: -5 },
    ], 100);
    // B (25) + C (30) + D (−5) = 50, yatırım 100; A+B aynı grupta olamaz
    expect(r.selected.sort()).toEqual(['B', 'C', 'D']);
    expect(r.totalNpv).toBe(50);
  });
  it('kaba kuvvet kontrolü: 10 rastgele projede sonuç tüm alt kümelerin en iyisi', () => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const c = Array.from({ length: 10 }, (_, k) => ({ id: String(k), name: String(k), investment: Math.round(10 + rnd() * 90), npv: Math.round(rnd() * 60) }));
    const budget = 250;
    let best = 0;
    for (let m = 0; m < 1 << 10; m++) {
      let inv = 0, npv = 0;
      for (let k = 0; k < 10; k++) if (m & (1 << k)) { inv += c[k].investment; npv += c[k].npv; }
      if (inv <= budget) best = Math.max(best, npv);
    }
    expect(capitalRationing(c, budget).totalNpv).toBe(best);
  });
});
