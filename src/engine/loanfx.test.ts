/**
 * Dövizli kredi ve kur farkı — el hesabı.
 * 1.000 USD, yıllık %10, 2 yıl eşit anapara (500 + faiz), kur 10 → 12 → 14,4 (%20/yıl).
 *  Ödemeler: 1. yıl (500 + 100) × 12 = 7.200 TL; 2. yıl (500 + 50) × 14,4 = 7.920 TL
 *  Kur farkı: 1. yıl 500 × (12 − 10) + kalan 500 × (12 − 10) = 2.000; 2. yıl 500 × (14,4 − 12) = 1.200
 *  Toplam kur farkı 3.200 = ödenen anaparanın TL'si (6.000 + 7.200) − 10.000
 *  TL efektif maliyet: 10.000 = 7.200/(1+i) + 7.920/(1+i)² → i = %32 = 1,1 × 1,2 − 1
 */
import { buildLoan, fxInterpolator, LoanInput, loanAnnualTotalsFx } from './loan';
import { analyzeProject, buildCashflows, Project } from './project';

const loanIn: LoanInput = {
  principal: 1000, rate: 0.1, rateBasis: 'yillik-efektif', termPeriods: 2, paymentsPerYear: 1, method: 'esit-anapara',
  gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0, currency: 'USD',
};
const fx = fxInterpolator([10, 12, 14.4]);

describe('Dövizli kredi', () => {
  const t = loanAnnualTotalsFx(buildLoan(loanIn), 1, 2, fx);
  it('ödemeler ödeme anındaki kurla: 7.200 ve 7.920 TL', () => {
    expect(t.payment[1]).toBeCloseTo(7200, 9);
    expect(t.payment[2]).toBeCloseTo(7920, 9);
    expect(t.proceeds0).toBeCloseTo(10000, 9);
  });
  it('kur farkı 2.000 ve 1.200; toplam = ödenen anaparanın TL karşılığı − kullanılan', () => {
    expect(t.fxDiff[1]).toBeCloseTo(2000, 9);
    expect(t.fxDiff[2]).toBeCloseTo(1200, 9);
    expect(t.fxDiff[1] + t.fxDiff[2]).toBeCloseTo(t.principal[1] + t.principal[2] - 10000, 9);
  });
  it('TL bazında efektif maliyet %32 = (1 + %10)(1 + %20) − 1', () => {
    expect(t.effectiveTlCost!).toBeCloseTo(0.32, 9);
  });
  it('aylık ödemede yıl içi kur geometrik ara değerle: 6. ay kuru 10 × 1,2^0,5', () => {
    expect(fx(0.5)).toBeCloseTo(10 * Math.sqrt(1.2), 12);
    const m = loanAnnualTotalsFx(buildLoan({ ...loanIn, termPeriods: 24, paymentsPerYear: 12, rate: 0.12, rateBasis: 'yillik-nominal' }), 12, 2, fx);
    const sum = m.fxDiff[1] + m.fxDiff[2];
    expect(sum).toBeCloseTo(m.principal[1] + m.principal[2] - 10000, 6);
  });

  it('projede: özkaynak akışına TL ödemeler, vergi matrahından faiz + kur farkı düşülür', () => {
    const p: Project = {
      id: 'p', name: 'p', description: '', life: 2,
      items: [
        { id: 'i', name: 'Yatırım', category: 'yatirim', pattern: 'tek', amount: 10000, startYear: 0, endYear: 0, escalation: { kind: 'sabit-oran', rate: 0 }, depreciation: { method: 'yok', life: 1 } },
        { id: 'g', name: 'Gelir', category: 'gelir', pattern: 'yillik', amount: 9000, startYear: 1, endYear: 2, escalation: { kind: 'sabit-oran', rate: 0 } },
      ],
      economy: {
        inflation: [0.2], marrBasis: 'nominal', marr: 0.3,
        fx: { enabled: false, USD: { rate0: 10, foreignInflation: 0, change: [0.2] }, EUR: { rate0: 11, foreignInflation: 0, change: [0.2] } },
      },
      tax: { enabled: true, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false },
      financing: { enabled: true, loan: loanIn },
      updatedAt: '',
    };
    const b = buildCashflows(p);
    const e = b.equity!;
    expect(e.equityTax!.fxDiff[1]).toBeCloseTo(2000, 9);
    expect(e.equityTax!.interest[1]).toBeCloseTo(1200, 9); // 100 USD × 12
    // 1. yıl özkaynak: gelir 9.000 − ödeme 7.200 − vergi; vergi matrahı = 9.000 − 1.200 − 2.000 (arsa: amortisman yok)
    expect(e.equityTax!.taxable[1]).toBeCloseTo(9000 - 1200 - 2000, 9);
    expect(e.nominal[1]).toBeCloseTo(9000 - 7200 - 0.25 * 5800, 9);
    expect(e.nominal[0]).toBeCloseTo(-10000 + 10000, 9);
    const a = analyzeProject(p);
    expect(a.loanTl!.effectiveTlCost!).toBeCloseTo(0.32, 9);
  });
});
