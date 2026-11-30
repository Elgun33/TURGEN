/**
 * Hesap motoru doğrulama testleri.
 * Beklenen değerler ders kitabı faktör tablolarından (Blank & Tarquin,
 * Engineering Economy) ve Microsoft Excel fonksiyon belgelerindeki örneklerden alınmıştır.
 */
import { AF, AG, AP, FA, FP, nominalToEffective, PA, PF, PG, PGeo, pmt, realToNominal, nominalToReal } from './tvm';
import { irr, irrAll, mirr, norstromUnique, npv, payback, discountedPayback } from './cashflow';
import { buildLoan, LoanInput, loanRealView } from './loan';
import { analyzeProject, CashItem, Project } from './project';
import { compareAlternatives } from './compare';
import { priceIndex } from './inflation';

describe('TVM faktörleri (faktör tabloları)', () => {
  it('tek ödeme', () => {
    expect(FP(0.1, 10)).toBeCloseTo(2.5937, 4);
    expect(PF(0.1, 10)).toBeCloseTo(0.3855, 4);
  });
  it('düzgün seri', () => {
    expect(PA(0.1, 10)).toBeCloseTo(6.1446, 4);
    expect(AP(0.1, 5)).toBeCloseTo(0.2638, 4);
    expect(FA(0.06, 10)).toBeCloseTo(13.1808, 4);
    expect(AF(0.06, 10)).toBeCloseTo(0.07587, 5);
  });
  it('aritmetik gradyan', () => {
    expect(PG(0.1, 10)).toBeCloseTo(22.8913, 4);
    expect(AG(0.1, 10)).toBeCloseTo(3.7255, 4);
  });
  it('geometrik gradyan doğrudan toplamla aynı', () => {
    const i = 0.1, g = 0.05, n = 10;
    let sum = 0;
    for (let t = 1; t <= n; t++) sum += Math.pow(1 + g, t - 1) / Math.pow(1 + i, t);
    expect(PGeo(i, g, n)).toBeCloseTo(sum, 10);
  });
  it('sıfır faiz limitleri', () => {
    expect(PA(0, 7)).toBe(7);
    expect(PG(0, 4)).toBe(6);
  });
  it('faiz dönüşümleri ve Fisher', () => {
    expect(nominalToEffective(0.12, 12)).toBeCloseTo(0.126825, 6);
    expect(realToNominal(0.1, 0.3)).toBeCloseTo(0.43, 10);
    expect(nominalToReal(0.43, 0.3)).toBeCloseTo(0.1, 10);
  });
  it('Excel PMT örneği: PMT(%8/12; 10; 10000) = -1.037,03', () => {
    expect(pmt(0.08 / 12, 10, 10000)).toBeCloseTo(-1037.03, 2);
  });
});

describe('Nakit akışı ölçütleri (Excel örnekleri)', () => {
  it('Excel NPV örneği: %10, -10000/3000/4200/6800 → 1.188,44', () => {
    expect(npv([0, -10000, 3000, 4200, 6800], 0.1)).toBeCloseTo(1188.44, 2);
  });
  it('Excel IRR örnekleri', () => {
    expect(irr([-70000, 12000, 15000, 18000, 21000, 26000]).value!).toBeCloseTo(0.08663, 5);
    expect(irr([-70000, 12000, 15000, 18000, 21000]).value!).toBeCloseTo(-0.021245, 5);
    expect(irr([-70000, 12000, 15000]).value!).toBeCloseTo(-0.443507, 5);
  });
  it('Excel MIRR örneği: finansman %10, yeniden yatırım %12 → %12,61', () => {
    expect(mirr([-120000, 39000, 30000, 21000, 37000, 46000], 0.1, 0.12)!).toBeCloseTo(0.126094, 5);
  });
  it('çoklu IRR tespiti: -1600/10000/-10000 → %25 ve %400', () => {
    const roots = irrAll([-1600, 10000, -10000]);
    expect(roots).toHaveLength(2);
    expect(roots[0]).toBeCloseTo(0.25, 8);
    expect(roots[1]).toBeCloseTo(4.0, 8);
    const r = irr([-1600, 10000, -10000]);
    expect(r.value).toBeNull();
    expect(r.warning).toBeTruthy();
  });
  it('Norström kriteri', () => {
    expect(norstromUnique([-1000, 300, 400, 500])).toBe(true);
  });
  it('geri ödeme süreleri', () => {
    expect(payback([-1000, 300, 400, 500])).toBeCloseTo(2.6, 10);
    expect(payback([-1000, 100, 100])).toBeNull();
    // İskontolu %10: 272.73 + 330.58 + 375.66 = 978.97 < 1000 → geri ödemez
    expect(discountedPayback([-1000, 300, 400, 500], 0.1)).toBeNull();
    // 600/1.331 = 450.79 → 2 + (1000 - 603.306) / 450.789
    expect(discountedPayback([-1000, 300, 400, 600], 0.1)!).toBeCloseTo(2 + (1000 - 272.727 - 330.579) / 450.789, 3);
  });
});

const baseLoan: LoanInput = {
  principal: 100000, rate: 0.01, rateBasis: 'aylik', termPeriods: 12, paymentsPerYear: 12,
  method: 'esit-taksit', gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0,
  feeRate: 0, feeFixed: 0, balloonRatio: 0,
};

describe('Kredi', () => {
  it('eşit taksit, vergisiz: Excel PMT ile aynı', () => {
    const l = buildLoan(baseLoan);
    expect(l.rows[0].payment).toBeCloseTo(-pmt(0.01, 12, 100000), 6);
    expect(l.rows[11].endBalance).toBeCloseTo(0, 6);
    expect(l.effectiveAnnualCost!).toBeCloseTo(Math.pow(1.01, 12) - 1, 8);
  });
  it('eşit taksit, KKDF+BSMV: taksit vergili oranla, tüm taksitler eşit', () => {
    const l = buildLoan({ ...baseLoan, rate: 0.03, kkdf: 0.15, bsmv: 0.15 });
    const rTax = 0.03 * 1.3;
    const expected = (100000 * rTax) / (1 - Math.pow(1 + rTax, -12));
    l.rows.forEach((r) => expect(r.payment).toBeCloseTo(expected, 6));
    expect(l.totalTax).toBeCloseTo(l.totalInterest * 0.3, 6);
    expect(l.rows[11].endBalance).toBeCloseTo(0, 6);
  });
  it('eşit anapara: anapara toplamı kredi tutarına eşit', () => {
    const l = buildLoan({ ...baseLoan, method: 'esit-anapara' });
    expect(l.rows.reduce((s, r) => s + r.principal, 0)).toBeCloseTo(100000, 6);
    expect(l.rows[0].principal).toBeCloseTo(100000 / 12, 6);
  });
  it('balon: son ödemede kalan anapara kapanır', () => {
    const l = buildLoan({ ...baseLoan, method: 'balon', balloonRatio: 0.5 });
    expect(l.rows[10].endBalance).toBeGreaterThan(50000);
    expect(l.rows[11].endBalance).toBeCloseTo(0, 6);
  });
  it('ödemesiz dönem (faiz anaparaya eklenir)', () => {
    const l = buildLoan({ ...baseLoan, gracePeriods: 3, graceType: 'faiz-ekle' });
    expect(l.rows[2].endBalance).toBeCloseTo(100000 * Math.pow(1.01, 3), 6);
    expect(l.rows[11].endBalance).toBeCloseTo(0, 6);
    expect(l.effectiveAnnualCost!).toBeCloseTo(Math.pow(1.01, 12) - 1, 8);
  });
  it('masraf efektif maliyeti artırır', () => {
    const l = buildLoan({ ...baseLoan, feeRate: 0.01 });
    expect(l.effectiveAnnualCost!).toBeGreaterThan(Math.pow(1.01, 12) - 1);
  });
  it('enflasyon kredi faizine eşitse reel maliyet sıfır', () => {
    const l = buildLoan(baseLoan);
    const rv = loanRealView(l, 12, [Math.pow(1.01, 12) - 1]);
    expect(rv.realEffectiveAnnualCost!).toBeCloseTo(0, 8);
  });
});

function item(p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem {
  return {
    id: Math.random().toString(36), name: p.category, pattern: 'tek', startYear: 0, endYear: 0,
    escalation: { kind: 'enflasyon', realExtra: 0 }, ...p,
  };
}

function project(life: number, items: CashItem[], inflation: number[], marr = 0.1): Project {
  return {
    id: 'p' + life + items.length, name: `P${life}`, description: '', life,
    economy: { inflation, marrBasis: 'reel', marr }, items,
    financing: { enabled: false, loan: baseLoan }, updatedAt: '',
  };
}

describe('Proje analizi', () => {
  const items = [
    item({ category: 'yatirim', amount: 1000 }),
    item({ category: 'gelir', amount: 300, pattern: 'yillik', startYear: 1, endYear: 5 }),
  ];

  it('enflasyonsuz klasik örnek', () => {
    const a = analyzeProject(project(5, items, [0]));
    expect(a.projectMetrics.npv).toBeCloseTo(-1000 + 300 * PA(0.1, 5), 6);
    expect(a.projectMetrics.irrReal.value!).toBeCloseTo(0.152382, 5);
    expect(a.projectMetrics.bcRatio!).toBeCloseTo((300 * PA(0.1, 5)) / 1000, 6);
    expect(a.decision.feasible).toBe(true);
  });

  it('enflasyona endeksli kalemlerde reel sonuç enflasyondan bağımsız', () => {
    const a0 = analyzeProject(project(5, items, [0]));
    const a1 = analyzeProject(project(5, items, [0.45, 0.3, 0.2, 0.15, 0.1]));
    expect(a1.projectMetrics.npv).toBeCloseTo(a0.projectMetrics.npv, 6);
    expect(a1.projectMetrics.irrReal.value!).toBeCloseTo(a0.projectMetrics.irrReal.value!, 6);
    expect(a1.npvRealCheck).toBeCloseTo(a1.projectMetrics.npv, 6);
  });

  it('sabit enflasyonda nominal IRR = Fisher(reel IRR, enflasyon)', () => {
    const a = analyzeProject(project(5, items, [0.3]));
    const r = a.projectMetrics.irrReal.value!;
    expect(a.projectMetrics.irrNominal.value!).toBeCloseTo((1 + r) * 1.3 - 1, 6);
  });

  it('sabit TL kira geliri yüksek enflasyonda reel değer kaybeder', () => {
    const fixed = [
      items[0],
      item({ category: 'gelir', amount: 300, pattern: 'yillik', startYear: 1, endYear: 5, escalation: { kind: 'sabit-oran', rate: 0 } }),
    ];
    const a = analyzeProject(project(5, fixed, [0.3]));
    const expected = -1000 + [1, 2, 3, 4, 5].reduce((s, t) => s + 300 / Math.pow(1.3, t) / Math.pow(1.1, t), 0);
    expect(a.projectMetrics.npv).toBeCloseTo(expected, 6);
    expect(a.decision.feasible).toBe(false);
  });

  it('fiyat endeksi', () => {
    // Patika kısa ise son oran devam eder: 1 → 1.5 → 1.8 → 2.16
    priceIndex([0.5, 0.2], 3).forEach((v, k) => expect(v).toBeCloseTo([1, 1.5, 1.8, 2.16][k], 12));
  });

  it('kredi ile özkaynak akışı: kredi faizi = MARR ise NPV değişmez', () => {
    const p = project(5, items, [0]);
    p.financing = {
      enabled: true,
      loan: { ...baseLoan, principal: 500, rate: 0.1, rateBasis: 'yillik-efektif', termPeriods: 5, paymentsPerYear: 1 },
    };
    const a = analyzeProject(p);
    expect(a.equityMetrics!.npv).toBeCloseTo(a.projectMetrics.npv, 6);
  });
});

describe('Alternatif karşılaştırma', () => {
  it('farklı ömürler: EAW ve EKOK artımlı analiz aynı kararı verir', () => {
    const A = project(5, [
      item({ category: 'yatirim', amount: 1000 }),
      item({ category: 'gelir', amount: 300, pattern: 'yillik', startYear: 1, endYear: 5 }),
    ], [0]);
    A.id = 'A'; A.name = 'A';
    const B = project(10, [
      item({ category: 'yatirim', amount: 1500 }),
      item({ category: 'gelir', amount: 330, pattern: 'yillik', startYear: 1, endYear: 10 }),
    ], [0]);
    B.id = 'B'; B.name = 'B';
    const r = compareAlternatives([A, B], A.economy);
    expect(r.horizon).toBe(10);
    const eawA = (-1000 + 300 * PA(0.1, 5)) * AP(0.1, 5);
    expect(r.rows[0].eaw).toBeCloseTo(eawA, 6);
    expect(r.bestByEaw).toBe('B');
    expect(r.incrementalWinner).toBe('B');
  });
});
