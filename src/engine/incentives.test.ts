/**
 * Teşvikler ve yıl içi zamanlama — el hesabıyla doğrulanan küçük projeler.
 * Ortak varsayım: enflasyon 0, nominal MARR %10, tutarlar TL.
 */
import { defaultIncentives, Incentives, timingFactor } from './incentives';
import { analyzeProject, buildCashflows, CashItem, Project } from './project';
import { AP } from './tvm';

const item = (p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem => ({
  id: Math.random().toString(36), name: p.category, pattern: 'yillik', startYear: 1, endYear: 5,
  escalation: { kind: 'enflasyon', realExtra: 0 }, ...p,
});

const base = (life: number, items: CashItem[], extra: Partial<Project> = {}): Project => ({
  id: 'p', name: 'p', description: '', life, items,
  economy: { inflation: [0], marrBasis: 'nominal', marr: 0.1 },
  financing: { enabled: false, loan: {
    principal: 0, rate: 0.1, rateBasis: 'yillik-efektif', termPeriods: 2, paymentsPerYear: 1, method: 'esit-taksit',
    gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0,
  } },
  updatedAt: '', ...extra,
});

const inv = (amount: number, life = 3) => item({ category: 'yatirim', pattern: 'tek', amount, startYear: 0, endYear: 0, depreciation: { method: 'normal', life } });
const off = (): Incentives => {
  const d = defaultIncentives();
  return { ...d, taxReduction: { ...d.taxReduction, enabled: false }, vat: { ...d.vat, enabled: false }, customs: { ...d.customs, enabled: false } };
};

describe('Yıl içi zamanlama', () => {
  const p = (timing?: Project['economy']['timing']) => {
    const q = base(5, [inv(1000), item({ category: 'gelir', amount: 300 })]);
    q.economy.timing = timing;
    return q;
  };
  it('yıl ortası: NPV = −1.000 + 300 × (P/A,%10,5) × √1,1 = 192,74', () => {
    const a = analyzeProject(p('yil-ortasi'));
    // (P/A,%10,5) = 1 / (A/P,%10,5)
    expect(a.projectMetrics.npv).toBeCloseTo(-1000 + (300 / AP(0.1, 5)) * Math.sqrt(1.1), 6);
    expect(a.projectMetrics.npv).toBeCloseTo(192.743, 2);
  });
  it('aylık: yıl sonu eşdeğeri çarpanı (1/12)Σ1,1^((12−m)/12); aylık iskontolu NPV ile aynı', () => {
    const a = analyzeProject(p('aylik'));
    const f = timingFactor('aylik', 0.1);
    expect(a.projectMetrics.npv).toBeCloseTo(-1000 + 300 * f * (1 - 1.1 ** -5) / 0.1, 6);
    expect(a.monthly.npv).toBeCloseTo(a.projectMetrics.npv, 6);
    expect(f).toBeGreaterThan(1.04);
    expect(f).toBeLessThan(Math.sqrt(1.1));
  });
  it('yıl sonu: aylık seriden IRR, yıllık IRR ile aynı; finansman ihtiyacı 1.000', () => {
    const a = analyzeProject(p());
    expect(a.monthly.irrNominal!).toBeCloseTo(a.projectMetrics.irrNominal.value!, 6);
    expect(a.monthly.minCumulative).toBeCloseTo(-1000, 9);
    expect(a.monthly.npv).toBeCloseTo(a.projectMetrics.npv, 6);
  });
  it('vergili projede aylık IRR bulunur (yıl sonu vergisi çok işaret değişimi yaratsa da)', () => {
    const q = p('aylik');
    q.tax = { enabled: true, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false };
    q.items[0] = { ...q.items[0], depreciation: { method: 'normal', life: 5 } };
    const a = analyzeProject(q);
    expect(a.projectMetrics.irrNominal.value).not.toBeNull();
    // Aylık IRR ile iskonto edilen aylık seri ≈ 0
    const i = Math.pow(1 + a.monthly.irrNominal!, 1 / 12) - 1;
    expect(Math.abs(a.monthly.flows.reduce((s, v, m) => s + v / (1 + i) ** m, 0))).toBeLessThan(1e-6);
  });
  it('aylık zamanlamada IRR yükselir (gelir yıl içine yayılır)', () => {
    expect(analyzeProject(p('aylik')).projectMetrics.irrNominal.value!).toBeGreaterThan(analyzeProject(p()).projectMetrics.irrNominal.value!);
  });
});

describe('Teşvikler', () => {
  const taxed = (inc: Incentives, items = [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })]) =>
    base(3, items, { tax: { enabled: true, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false }, incentives: inc });

  it('indirimli KV: matrah 166,67, vergi 41,67; katkı 50 → tasarruf 41,67 ve 8,33', () => {
    const inc = off();
    inc.taxReduction = { enabled: true, contributionRate: 0.05, reductionRate: 1, indexed: false };
    const b = buildCashflows(taxed(inc));
    expect(b.taxBreak!.taxable[1]).toBeCloseTo(500 - 1000 / 3, 9);
    expect(b.incentives!.contribution).toBeCloseTo(50, 9);
    expect(b.incentives!.taxSaving[1]).toBeCloseTo(41.6667, 3);
    expect(b.incentives!.taxSaving[2]).toBeCloseTo(50 - 41.6667, 3);
    expect(b.incentives!.taxSaving[3]).toBeCloseTo(0, 9);
  });
  it('indirim oranı %60: her yıl 25 tasarruf (katkı 300 bağlamaz)', () => {
    const inc = off();
    inc.taxReduction = { enabled: true, contributionRate: 0.3, reductionRate: 0.6, indexed: false };
    const b = buildCashflows(taxed(inc));
    [1, 2, 3].forEach((t) => expect(b.incentives!.taxSaving[t]).toBeCloseTo(25, 9));
  });
  it('KDV istisnası: %20 KDV 2 yılda geri alınıyorsa değeri 200 × (1 − 1/1,1²) = 34,71', () => {
    const inc = off();
    inc.vat = { enabled: true, rate: 0.2, recoveryYears: 2, exempt: true };
    const a = analyzeProject(base(3, [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })], { incentives: inc }));
    expect(a.incentiveAnalysis!.parts.find((x) => x.key === 'kdv')!.npv).toBeCloseTo(200 * (1 - 1.1 ** -2), 9);
    expect(a.incentiveAnalysis!.npvWith - a.incentiveAnalysis!.npvWithout).toBeCloseTo(34.7107, 3);
  });
  it('gümrük muafiyeti: ithal payı %50 × %10 = 50 TL ek maliyet önlenir (vergisiz)', () => {
    const inc = off();
    inc.customs = { enabled: true, importShare: 0.5, dutyRate: 0.1, exempt: true };
    const a = analyzeProject(base(3, [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })], { incentives: inc }));
    expect(a.incentiveAnalysis!.parts[0].npv).toBeCloseTo(50, 9);
  });
  it('SGK desteği 100 TL × 2 yıl → 100/1,1 + 100/1,1² = 173,55', () => {
    const inc = off();
    inc.sgk = { enabled: true, annualAmount: 100, years: 2 };
    const a = analyzeProject(base(3, [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })], { incentives: inc }));
    expect(a.incentiveAnalysis!.parts[0].npv).toBeCloseTo(100 / 1.1 + 100 / 1.21, 9);
  });
  it('faiz desteği: 1.000 TL, %10, 2 yıl eşit taksit → faiz 100 ve 52,38; %50 destek, tavan 60 → 50 ve 10', () => {
    const inc = off();
    inc.interestSupport = { enabled: true, share: 0.5, years: 2, cap: 60 };
    const q = base(3, [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })], { incentives: inc });
    q.financing = { ...q.financing, enabled: true, loan: { ...q.financing.loan, principal: 1000 } };
    const b = buildCashflows(q);
    expect(b.equity!.interestSupport![1]).toBeCloseTo(50, 9);
    expect(b.equity!.interestSupport![2]).toBeCloseTo(10, 9);
  });
  it('teşvik kapalı proje eskisiyle aynı sonucu verir', () => {
    const plain = base(3, [inv(1000), item({ category: 'gelir', amount: 500, endYear: 3 })]);
    const withOff = { ...plain, incentives: { ...defaultIncentives(), enabled: false } };
    expect(analyzeProject(withOff).projectMetrics.npv).toBeCloseTo(analyzeProject(plain).projectMetrics.npv, 12);
  });
});
