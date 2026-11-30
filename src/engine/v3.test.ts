/**
 * Sürüm 3 doğrulama testleri: hızlı değerlendirme, duyarlılık, senaryo, Monte Carlo.
 */
import { analyzeProject, CashItem, Project, quickEvaluate } from './project';
import {
  defaultVars, distMean, monteCarlo, rng, runScenarios, sample, sensitivity, UncertainVar,
} from './simulation';
import { LoanInput } from './loan';
import { PA } from './tvm';

const LOAN: LoanInput = {
  principal: 500, rate: 0.03, rateBasis: 'aylik', termPeriods: 24, paymentsPerYear: 12,
  method: 'esit-taksit', gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0.05,
  feeRate: 0.01, feeFixed: 0, balloonRatio: 0,
};

function item(p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount' | 'id'>): CashItem {
  return { name: p.id, pattern: 'tek', startYear: 0, endYear: 0, escalation: { kind: 'enflasyon', realExtra: 0 }, ...p };
}

const simple: Project = {
  id: 's', name: 's', description: '', life: 5,
  economy: { inflation: [0], marrBasis: 'reel', marr: 0.1 },
  items: [
    item({ id: 'inv', category: 'yatirim', amount: 1000 }),
    item({ id: 'rev', category: 'gelir', amount: 300, pattern: 'yillik', startYear: 1, endYear: 5 }),
  ],
  financing: { enabled: false, loan: LOAN }, updatedAt: '',
};
const baseNpv = -1000 + 300 * PA(0.1, 5);

describe('Hızlı değerlendirme', () => {
  it('tam analizle aynı NPV (vergi + kredi + enflasyon)', () => {
    const p: Project = {
      ...simple,
      economy: { inflation: [0.3, 0.2], marrBasis: 'reel', marr: 0.08 },
      tax: { enabled: true, rate: 0.25, lossPolicy: 'devret', carryYears: 5, indexDepreciation: false },
      financing: { enabled: true, loan: LOAN },
    };
    const a = analyzeProject(p);
    expect(quickEvaluate(p, 'proje').npv).toBeCloseTo(a.projectMetrics.npv, 8);
    expect(quickEvaluate(p, 'ozkaynak').npv).toBeCloseTo(a.equityMetrics!.npv, 8);
    expect(quickEvaluate(p, 'proje', true).irr!).toBeCloseTo(a.projectMetrics.irrReal.value!, 7);
  });
});

describe('Duyarlılık', () => {
  const vars = defaultVars(simple);
  const res = sensitivity(simple, vars, 0.2, 0.05);
  const rev = res.rows.find((r) => r.v.itemId === 'rev')!;
  const marr = res.rows.find((r) => r.v.kind === 'marr')!;

  it('gelirde ±%20: NPV doğrusal değişir', () => {
    expect(res.baseNpv).toBeCloseTo(baseNpv, 8);
    expect(rev.npvHigh).toBeCloseTo(baseNpv + 0.2 * 300 * PA(0.1, 5), 6);
    expect(rev.npvLow).toBeCloseTo(baseNpv - 0.2 * 300 * PA(0.1, 5), 6);
  });
  it('gelir başabaşı: δ* = −NPV / BD(gelir)', () => {
    expect(rev.breakEvenDelta!).toBeCloseTo(-baseNpv / (300 * PA(0.1, 5)), 6);
  });
  it('MARR başabaşı = IRR', () => {
    expect(0.1 + marr.breakEvenDelta!).toBeCloseTo(0.152382, 5);
  });
  it('tornado en büyük etkiden küçüğe sıralı', () => {
    for (let k = 1; k < res.rows.length; k++) expect(res.rows[k - 1].swing).toBeGreaterThanOrEqual(res.rows[k].swing);
  });
});

describe('Senaryo', () => {
  it('olasılık ağırlıklı beklenen NPV', () => {
    const z = { yatirim: 0, gelir: 0, gider: 0, kalinti: 0 };
    const r = runScenarios(simple, [
      { id: 'k', name: 'Kötü', probability: 0.25, categoryChange: { ...z, gelir: -0.2 }, inflationShift: 0 },
      { id: 'b', name: 'Baz', probability: 0.5, categoryChange: z, inflationShift: 0 },
      { id: 'i', name: 'İyi', probability: 0.25, categoryChange: { ...z, gelir: 0.2 }, inflationShift: 0 },
    ]);
    expect(r.expectedNpv).toBeCloseTo(baseNpv, 6);
    expect(r.stdNpv).toBeCloseTo(Math.sqrt(0.5) * 0.2 * 300 * PA(0.1, 5), 6);
    expect(r.rows[0].npv).toBeLessThan(0);
    expect(r.probNegative).toBeCloseTo(0.25, 9);
  });
});

describe('Monte Carlo', () => {
  const revVar: UncertainVar = { key: 'kalem:rev', label: 'Gelir', kind: 'kalem', itemId: 'rev' };

  it('üçgen dağılım örnek ortalaması (a+b+c)/3', () => {
    const u = rng(7);
    const d = { type: 'ucgen' as const, min: -0.3, mode: 0, max: 0.6 };
    let s = 0;
    for (let k = 0; k < 200000; k++) s += sample(d, u);
    expect(s / 200000).toBeCloseTo(distMean(d), 2);
  });
  it('normal dağılım ortalama ve standart sapma', () => {
    const u = rng(3);
    const xs = Array.from({ length: 100000 }, () => sample({ type: 'normal', mean: 0.02, sd: 0.05 }, u));
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
    expect(m).toBeCloseTo(0.02, 2);
    expect(sd).toBeCloseTo(0.05, 2);
  });
  it('doğrusal modelde ortalama NPV = baz + E[δ]·BD(gelir)', () => {
    const d = { type: 'ucgen' as const, min: -0.3, mode: 0, max: 0.3 };
    const r = monteCarlo(simple, [{ v: revVar, dist: d }], 20000, 1);
    expect(r.mean).toBeCloseTo(baseNpv, -1); // ±5 TL tolerans
    expect(r.impact[0].correlation).toBeGreaterThan(0.99);
    expect(r.histogram.reduce((a, b) => a + b.count, 0)).toBe(20000);
  });
  it('aynı tohum aynı sonucu verir', () => {
    const d = { type: 'normal' as const, mean: 0, sd: 0.1 };
    const a = monteCarlo(simple, [{ v: revVar, dist: d }], 500, 42);
    const b = monteCarlo(simple, [{ v: revVar, dist: d }], 500, 42);
    expect(a.npvs).toEqual(b.npvs);
  });
  it('belirsizlik yoksa tüm NPV\'ler baz değere eşit', () => {
    const r = monteCarlo(simple, [{ v: revVar, dist: { type: 'duzgun', min: 0, max: 0 } }], 100, 1);
    expect(r.sd).toBeCloseTo(0, 9);
    expect(r.p50).toBeCloseTo(baseNpv, 8);
    expect(r.probLoss).toBe(0);
  });
});
