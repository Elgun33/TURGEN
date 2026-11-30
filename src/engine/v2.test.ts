/**
 * Sürüm 2 doğrulama testleri: vergi/amortisman, değiştirme analizi, kirala-al.
 */
import { assetBook, computeTax, depreciationSchedule, TaxSettings } from './tax';
import { analyzeProject, CashItem, Project } from './project';
import { economicServiceLife, profileFromParams, replacementDecision } from './replacement';
import { leaseVsBuy, LeaseBuyInput } from './leaseBuy';
import { LoanInput } from './loan';
import { AP, PA, PF } from './tvm';
import { npv } from './cashflow';

const TAX: TaxSettings = { enabled: true, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false };

const LOAN0: LoanInput = {
  principal: 0, rate: 0.1, rateBasis: 'yillik-efektif', termPeriods: 5, paymentsPerYear: 1,
  method: 'esit-taksit', gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0,
  feeRate: 0, feeFixed: 0, balloonRatio: 0,
};

function item(p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem {
  return {
    id: Math.random().toString(36), name: p.category, pattern: 'tek', startYear: 0, endYear: 0,
    escalation: { kind: 'enflasyon', realExtra: 0 }, ...p,
  };
}

function proj(items: CashItem[], opts: { life?: number; inflation?: number[]; marr?: number; tax?: Partial<TaxSettings> } = {}): Project {
  return {
    id: 'x', name: 'x', description: '', life: opts.life ?? 5,
    economy: { inflation: opts.inflation ?? [0], marrBasis: 'reel', marr: opts.marr ?? 0.1 },
    items, financing: { enabled: false, loan: LOAN0 }, tax: { ...TAX, ...opts.tax }, updatedAt: '',
  };
}

describe('Amortisman (VUK)', () => {
  it('normal amortisman', () => {
    expect(depreciationSchedule(1000, { method: 'normal', life: 5 })).toEqual([200, 200, 200, 200, 200]);
  });
  it('azalan bakiyeler: oran 2/ömür, son yıl kalanın tamamı', () => {
    const s = depreciationSchedule(1000, { method: 'azalan', life: 5 });
    [400, 240, 144, 86.4, 129.6].forEach((v, k) => expect(s[k]).toBeCloseTo(v, 9));
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 9);
  });
  it('azalan bakiyeler oranı %50 ile sınırlı', () => {
    expect(depreciationSchedule(1000, { method: 'azalan', life: 3 })[0]).toBeCloseTo(500, 9);
  });
  it('arsa amortismana tabi değil, defter değeri maliyette kalır', () => {
    const b = assetBook([{ cost: 500, acq: 0, spec: { method: 'yok', life: 1 } }], 3, [1, 1, 1, 1], false, null);
    expect(b.dep).toEqual([0, 0, 0, 0]);
    expect(b.book).toEqual([500, 500, 500, 500]);
  });
});

describe('Zarar mahsubu', () => {
  it('hemen mahsup: negatif vergi', () => {
    expect(computeTax([-100, 200], { rate: 0.25, lossPolicy: 'hemen', carryYears: 5 })).toEqual([-25, 50]);
  });
  it('devir: zarar sonraki kârdan düşülür', () => {
    expect(computeTax([-100, 60, 80], { rate: 0.25, lossPolicy: 'devret', carryYears: 5 })).toEqual([0, 0, 10]);
  });
  it('devir süresi dolan zarar düşülemez', () => {
    expect(computeTax([-100, 0, 0, 100], { rate: 0.25, lossPolicy: 'devret', carryYears: 2 })).toEqual([0, 0, 0, 25]);
  });
});

describe('Vergi sonrası proje analizi', () => {
  const base = [
    item({ category: 'yatirim', amount: 1000, depreciation: { method: 'normal', life: 5 } }),
    item({ category: 'gelir', amount: 400, pattern: 'yillik', startYear: 1, endYear: 5 }),
  ];

  it('ders kitabı: ATCF = BTCF − T·(BTCF − amortisman)', () => {
    const a = analyzeProject(proj(base));
    // 400 − 0,25·(400 − 200) = 350
    a.project.nominal.slice(1).forEach((v) => expect(v).toBeCloseTo(350, 9));
    expect(a.projectMetrics.npv).toBeCloseTo(-1000 + 350 * PA(0.1, 5), 6);
    expect(a.preTaxNpv).toBeCloseTo(-1000 + 400 * PA(0.1, 5), 6);
  });

  it('kalıntı değer: defter değeri üzerindeki kısım vergilenir', () => {
    const a = analyzeProject(proj([...base, item({ category: 'kalinti', amount: 100, startYear: 5, endYear: 5 })]));
    expect(a.tax!.gain[5]).toBeCloseTo(100, 9);
    expect(a.project.nominal[5]).toBeCloseTo(350 + 100 * 0.75, 9);
  });

  it('erken satış: kalan defter değeri düşülür', () => {
    const items = [
      item({ category: 'yatirim', amount: 1000, depreciation: { method: 'normal', life: 10 } }),
      item({ category: 'gelir', amount: 400, pattern: 'yillik', startYear: 1, endYear: 5 }),
      item({ category: 'kalinti', amount: 600, startYear: 5, endYear: 5 }),
    ];
    const a = analyzeProject(proj(items));
    expect(a.tax!.book[5]).toBeCloseTo(500, 9);
    expect(a.tax!.gain[5]).toBeCloseTo(100, 9);
  });

  it('enflasyon, tarihî maliyetli amortismanın vergi kalkanını eritir', () => {
    const a0 = analyzeProject(proj(base));
    const a1 = analyzeProject(proj(base, { inflation: [0.3] }));
    expect(a1.projectMetrics.npv).toBeLessThan(a0.projectMetrics.npv);
    expect(a1.inflationShieldLoss!).toBeGreaterThan(0);
  });

  it('endekslenmiş amortismanda reel sonuç enflasyondan bağımsız', () => {
    const a0 = analyzeProject(proj(base));
    const a1 = analyzeProject(proj(base, { inflation: [0.45, 0.3, 0.2], tax: { indexDepreciation: true } }));
    expect(a1.projectMetrics.npv).toBeCloseTo(a0.projectMetrics.npv, 6);
    expect(a1.inflationShieldLoss).toBeUndefined();
  });

  it('kalkan kaybı = endeksli ve endekssiz NPV farkı', () => {
    const a1 = analyzeProject(proj(base, { inflation: [0.3] }));
    const a2 = analyzeProject(proj(base, { inflation: [0.3], tax: { indexDepreciation: true } }));
    expect(a1.inflationShieldLoss!).toBeCloseTo(a2.projectMetrics.npv - a1.projectMetrics.npv, 6);
  });

  it('kredi faizi gider: MARR = r(1−T) ise özkaynak NPV = proje NPV', () => {
    const r = 0.12;
    const p = proj(base, { marr: r * 0.75 });
    p.financing = { enabled: true, loan: { ...LOAN0, principal: 600, rate: r } };
    const a = analyzeProject(p);
    expect(a.equityMetrics!.npv).toBeCloseTo(a.projectMetrics.npv, 6);
  });

  it('vergi kapalıyken Sürüm 1 sonuçları korunur', () => {
    const a = analyzeProject(proj(base, { tax: { enabled: false } }));
    expect(a.projectMetrics.npv).toBeCloseTo(-1000 + 400 * PA(0.1, 5), 6);
    expect(a.tax).toBeUndefined();
  });

  it('eski kayıt (vergi alanı yok) çalışır', () => {
    const p = proj(base);
    delete p.tax;
    expect(analyzeProject(p).tax).toBeUndefined();
  });
});

describe('Değiştirme analizi', () => {
  it('EUAC(1) = MV0·(1+i) − MV1 + OM1', () => {
    const prof = { marketValue: [1000, 700, 500], om: [0, 100, 150] };
    const r = economicServiceLife(prof, 0.1);
    expect(r.rows[0].euac).toBeCloseTo(1000 * 1.1 - 700 + 100, 9);
    expect(r.rows[1].euac).toBeCloseTo((1000 - 500 * PF(0.1, 2) + 100 * PF(0.1, 1) + 150 * PF(0.1, 2)) * AP(0.1, 2), 9);
  });

  it('ESL, EUAC eğrisinin minimumu', () => {
    const prof = profileFromParams({ value: 100000, maxLife: 12, valueDecline: 0.2, omFirst: 8000, omGrowth: 0.18 });
    const r = economicServiceLife(prof, 0.08);
    const min = Math.min(...r.rows.map((x) => x.euac));
    expect(r.minEuac).toBeCloseTo(min, 9);
    expect(r.eslYears).toBeGreaterThan(1);
    expect(r.eslYears).toBeLessThan(12);
  });

  it('pahalı işleyen eski makine: şimdi değiştir', () => {
    const def = profileFromParams({ value: 20000, maxLife: 5, valueDecline: 0.25, omFirst: 40000, omGrowth: 0.15 });
    const ch = profileFromParams({ value: 100000, maxLife: 10, valueDecline: 0.15, omFirst: 5000, omGrowth: 0.1 });
    expect(replacementDecision(def, ch, 0.08).replaceAfterYears).toBe(0);
  });

  it('ucuz işleyen eski makine: tut', () => {
    const def = profileFromParams({ value: 20000, maxLife: 5, valueDecline: 0.1, omFirst: 6000, omGrowth: 0.05 });
    const ch = profileFromParams({ value: 100000, maxLife: 10, valueDecline: 0.15, omFirst: 5000, omGrowth: 0.1 });
    expect(replacementDecision(def, ch, 0.08).replaceAfterYears).not.toBe(0);
  });
});

describe('Kirala mı al mı', () => {
  const inp: LeaseBuyInput = {
    years: 5,
    economy: { inflation: [0], marrBasis: 'reel', marr: 0.1 },
    tax: { ...TAX, enabled: false },
    buy: { price: 1000, depreciation: { method: 'normal', life: 5 }, salvage: 0, maintenance: 0, financing: { enabled: false, loan: LOAN0 } },
    lease: { annualRent: 200, escalation: { kind: 'enflasyon', realExtra: 0 }, advance: false, deposit: 0, maintenanceIncluded: true },
  };

  it('vergisiz, yıl sonu kira: başabaş kira = fiyat × (A/P,i,n)', () => {
    const r = leaseVsBuy(inp);
    expect(r.buy.metrics.npv).toBeCloseTo(-1000, 6);
    expect(r.lease.metrics.npv).toBeCloseTo(-200 * PA(0.1, 5), 6);
    expect(r.breakEvenRent!).toBeCloseTo(1000 * AP(0.1, 5), 4);
    expect(r.winner).toBe('kirala');
  });

  it('peşin kira daha pahalıdır', () => {
    const r = leaseVsBuy({ ...inp, lease: { ...inp.lease, advance: true } });
    expect(r.lease.metrics.npv).toBeCloseTo(-200 * (1 + PA(0.1, 4)), 6);
  });

  it('depozito: nominal sabit iade, enflasyonda reel kayıp', () => {
    const r = leaseVsBuy({ ...inp, economy: { ...inp.economy, inflation: [0.3] }, lease: { ...inp.lease, deposit: 100 } });
    const r0 = leaseVsBuy({ ...inp, economy: { ...inp.economy, inflation: [0.3] } });
    const loss = 100 - 100 / Math.pow(1.3, 5) / Math.pow(1.1, 5);
    expect(r0.lease.metrics.npv - r.lease.metrics.npv).toBeCloseTo(loss, 6);
  });

  it('başabaş kirada iki seçenek eşit (vergili, kredili)', () => {
    const taxed: LeaseBuyInput = {
      ...inp,
      economy: { inflation: [0.3, 0.2], marrBasis: 'reel', marr: 0.08 },
      tax: TAX,
      buy: { ...inp.buy, salvage: 200, maintenance: 50, financing: { enabled: true, loan: { ...LOAN0, principal: 500, rate: 0.4 } } },
    };
    const r = leaseVsBuy(taxed);
    const at = leaseVsBuy({ ...taxed, lease: { ...taxed.lease, annualRent: r.breakEvenRent! } });
    expect(at.lease.metrics.npv).toBeCloseTo(at.buy.metrics.npv, 3);
    expect(npv(at.lease.flows.nominal, 0)).toBeLessThan(0);
  });
});
