/**
 * Doğrulama merkezi: bilinen sonuçlu örneklerle tüm modüllerin denetimi.
 *
 * Her örnekte BEKLENEN değer bağımsız bir kaynaktan gelir (Excel belgeleri, ders kitabı
 * faktör tabloları, elle hesap veya kapalı formül). Bulunan değer programın motorundan
 * hesaplanır; ikisi tolerans içinde ise örnek "geçti" sayılır.
 */
import { irrAll, irr, mirr, npv } from './cashflow';
import { buildLoan, fxInterpolator, LoanInput, loanAnnualTotalsFx } from './loan';
import { analyzeProject, CashItem, pppChange, Project } from './project';
import { defaultIncentives } from './incentives';
import { incrementalBC, PublicAlt } from './publicProject';
import { breakEven, Candidate, capitalRationing, crossover } from './breakeven';
import { compareAlternatives } from './compare';
import { economicServiceLife, profileFromParams, replacementDecision } from './replacement';
import { leaseVsBuy } from './leaseBuy';
import { defaultVars, monteCarlo, runScenarios, sensitivity } from './simulation';
import { AP, FP, PA, PG, pmt } from './tvm';
import { compile } from './des/expr';
import { mg1, mmc } from './des/queueing';
import { optimizeAll } from './des/optimizer';
import { mulberry32, runReplication, runSimulation } from './des/sim';
import { assign as desAssign, batch, chain, create, decide as desDecide, dispose, hold, record as desRecord, match, process, route, separate, signal, station } from './des/templates';
import type { SimModel } from './des/model';
import { chiSquareP, ksQ, normalCdf, tTwoSidedP } from './des/mathstat';
import { analyzeInput } from './des/inputAnalyzer';
import { chiSquareCritical, inverseTransform, ksUniform, lcg, normInv } from './des/rng';
import { baseControls, pairedT, runScenarios as runSimScenarios } from './des/processAnalyzer';
import { summarize } from './des/stats';
import { evalMf, linspace, setProperties } from './fuzzy/mf';
import { defuzzify, evaluateFis, Fis } from './fuzzy/fis';
import { fvar, rule as fuzzyRule, term, tipper, tipperSugeno } from './fuzzy/templates';
import { ahp, fuzzyAhp, fuzzyTopsis, TFN, topsis } from './fuzzy/mcdm';
import { bondAnalytics, bondPrice, bondYield, depositReturn } from './portfolio/fixedIncome';
import { covariance, maxSharpe, minVariance, parametricVaR } from './portfolio/meanVariance';
import { computeStocks, parseDate, StockTx, xirr } from './portfolio/stocks';
import { historyStats, parsePriceTable } from './portfolio/history';

export type CheckFormat = 'tl' | 'pct' | 'num' | 'sure';

export interface Check {
  label: string;
  expected: number;
  actual: number;
  /** Mutlak tolerans ('abs') veya göreli tolerans ('rel', 0.1 = %10) */
  tol: number;
  tolKind: 'abs' | 'rel';
  format: CheckFormat;
  pass: boolean;
}

export interface VerificationCase {
  id: string;
  module: string;
  title: string;
  /** Girdiler — kullanıcının programda aynısını kurabilmesi için */
  inputs: string;
  /** Beklenen değerin kaynağı */
  source: string;
  /** Rastgele (istatistiksel) bir test mi? */
  stochastic?: boolean;
  /** Programda açılabilecek proje (yatırım analizi örnekleri) */
  project?: () => Project;
  /** Programda açılabilecek benzetim modeli */
  simModel?: () => SimModel;
  run: () => Check[];
}

function check(label: string, expected: number, actual: number, tol: number, tolKind: 'abs' | 'rel', format: CheckFormat): Check {
  const pass = isFinite(actual) && (tolKind === 'abs' ? Math.abs(actual - expected) <= tol : Math.abs(actual - expected) <= Math.abs(expected) * tol);
  return { label, expected, actual, tol, tolKind, format, pass };
}

/* ───────── Yardımcı kurulumlar ───────── */

const LOAN: LoanInput = {
  principal: 0, rate: 0.01, rateBasis: 'aylik', termPeriods: 12, paymentsPerYear: 12, method: 'esit-taksit',
  gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0,
};

function item(id: string, p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem {
  return { id, name: p.name ?? id, pattern: 'tek', startYear: 0, endYear: 0, escalation: { kind: 'enflasyon', realExtra: 0 }, ...p };
}

function project(opts: { life?: number; inflation?: number[]; marr?: number; revenue?: number; invest?: number; tax?: boolean; name?: string } = {}): Project {
  const life = opts.life ?? 5;
  return {
    id: 'dogrulama-' + (opts.name ?? 'proje'),
    name: opts.name ?? 'Doğrulama projesi',
    description: 'Doğrulama merkezinden açıldı.',
    life,
    economy: { inflation: opts.inflation ?? [0], marrBasis: 'reel', marr: opts.marr ?? 0.1 },
    items: [
      item('yatirim', { name: 'Yatırım', category: 'yatirim', amount: opts.invest ?? 1000, depreciation: { method: 'normal', life } }),
      item('gelir', { name: 'Gelir', category: 'gelir', amount: opts.revenue ?? 300, pattern: 'yillik', startYear: 1, endYear: life }),
    ],
    financing: { enabled: false, loan: LOAN },
    tax: { enabled: !!opts.tax, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false },
    updatedAt: new Date().toISOString(),
  };
}

function queueModel(name: string, interarrival: string, service: string, servers: number, run: Partial<SimModel['run']>, maxArrivals = 0): SimModel {
  const c = create({ name: 'Geliş', entityType: 'Müşteri', interarrival, maxArrivals });
  const p = process({ name: 'Hizmet', resources: [{ resource: 'Sunucu', quantity: 1 }], delay: service });
  const d = dispose('Çıkış');
  return {
    id: 'dogrulama-' + name, name, description: 'Doğrulama merkezinden açıldı.', modules: chain(c, p, d),
    resources: [{ id: 'r', name: 'Sunucu', capacity: servers, busyCost: 0, idleCost: 0 }], variables: [],
    run: { replications: 10, length: 100000, warmup: 10000, timeUnit: 'dakika', seed: 2026, ...run },
    updatedAt: new Date().toISOString(),
  };
}

const simRow = (r: ReturnType<typeof runSimulation>, stat: string, item: string) => r.rows.find((x) => x.stat === stat && x.item === item)?.mean ?? NaN;

/* ───────── Örnekler ───────── */

export const VERIFICATION_CASES: VerificationCase[] = [
  {
    id: 'tvm', module: 'Paranın zaman değeri', title: 'Faiz faktörleri',
    inputs: 'i = %10; n = 10 (F/P, P/A, P/G) ve n = 5 (A/P)',
    source: 'Mühendislik ekonomisi faktör tabloları (Blank & Tarquin, Ek tablolar)',
    run: () => [
      check('(F/P, %10, 10)', 2.5937, FP(0.1, 10), 0.00005, 'abs', 'num'),
      check('(P/A, %10, 10)', 6.1446, PA(0.1, 10), 0.00005, 'abs', 'num'),
      check('(A/P, %10, 5)', 0.2638, AP(0.1, 5), 0.00005, 'abs', 'num'),
      check('(P/G, %10, 10)', 22.8913, PG(0.1, 10), 0.00005, 'abs', 'num'),
    ],
  },
  {
    id: 'excel', module: 'Paranın zaman değeri', title: 'Excel fonksiyon örnekleri',
    inputs: 'NPV(%10; −10000; 3000; 4200; 6800) · IRR(−70000; 12000; 15000; 18000; 21000; 26000) · MIRR(…; %10; %12) · PMT(%8/12; 10; 10000)',
    source: 'Microsoft Excel NPV, IRR, MIRR, PMT fonksiyon belgelerindeki örnekler',
    run: () => [
      check('NPV', 1188.44, npv([0, -10000, 3000, 4200, 6800], 0.1), 0.005, 'abs', 'tl'),
      check('IRR (5 yıl)', 0.0866, irr([-70000, 12000, 15000, 18000, 21000, 26000]).value ?? NaN, 0.00005, 'abs', 'pct'),
      check('IRR (2 yıl)', -0.4435, irr([-70000, 12000, 15000]).value ?? NaN, 0.00005, 'abs', 'pct'),
      check('MIRR', 0.1261, mirr([-120000, 39000, 30000, 21000, 37000, 46000], 0.1, 0.12) ?? NaN, 0.00005, 'abs', 'pct'),
      check('PMT', -1037.03, pmt(0.08 / 12, 10, 10000), 0.005, 'abs', 'tl'),
    ],
  },
  {
    id: 'coklu-irr', module: 'Paranın zaman değeri', title: 'Birden fazla IRR tespiti',
    inputs: 'Nakit akışı: −1600, +10000, −10000',
    source: 'Ders kitabı klasik örneği; elle çözüm: NPV(r)=0 → r = %25 ve r = %400',
    run: () => {
      const roots = irrAll([-1600, 10000, -10000]);
      return [
        check('Bulunan kök sayısı', 2, roots.length, 0, 'abs', 'num'),
        check('1. IRR', 0.25, roots[0] ?? NaN, 1e-6, 'abs', 'pct'),
        check('2. IRR', 4, roots[1] ?? NaN, 1e-6, 'abs', 'pct'),
      ];
    },
  },
  {
    id: 'yatirim', module: 'Yatırım analizi', title: 'Temel fizibilite (enflasyonsuz)',
    inputs: 'Ömür 5 yıl · enflasyon %0 · reel MARR %10 · yatırım 1.000 (0. yıl) · gelir 300 (1–5. yıllar) · vergi ve kredi kapalı',
    source: 'Elle hesap: NPV = −1000 + 300×3,79079 · Excel: =IRR({−1000;300;300;300;300;300})',
    project: () => project({ name: 'Temel fizibilite' }),
    run: () => {
      const a = analyzeProject(project());
      const m = a.projectMetrics;
      return [
        check('NPV', 137.24, m.npv, 0.005, 'abs', 'tl'),
        check('Reel IRR', 0.15238, m.irrReal.value ?? NaN, 0.00001, 'abs', 'pct'),
        check('Fayda/maliyet', 1.13724, m.bcRatio ?? NaN, 0.00001, 'abs', 'num'),
        check('Yıllık eşdeğer (EAW)', 36.20, m.eaw, 0.005, 'abs', 'tl'),
        // 4 yılda iskontolu toplam 950,96; kalan 49,04 / (300/1,1⁵ = 186,28) = 0,2633
        check('İskontolu geri ödeme (yıl)', 4.2633, m.paybackDiscounted ?? NaN, 0.0001, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'enflasyon', module: 'Yatırım analizi', title: 'Enflasyon değişmezliği',
    inputs: 'Aynı proje, enflasyon her yıl %30; kalemler enflasyonla artar; MARR reel %10',
    source: 'Fisher denklemi: reel NPV değişmez; nominal IRR = (1 + 0,15238)(1 + 0,30) − 1',
    project: () => project({ inflation: [0.3], name: 'Enflasyon değişmezliği' }),
    run: () => {
      const a = analyzeProject(project({ inflation: [0.3] }));
      return [
        check('NPV (enflasyonsuzla aynı)', 137.24, a.projectMetrics.npv, 0.005, 'abs', 'tl'),
        check('Nominal IRR', (1 + 0.152382) * 1.3 - 1, a.projectMetrics.irrNominal.value ?? NaN, 0.00001, 'abs', 'pct'),
        check('Nominal − reel NPV farkı', 0, a.npvRealCheck - a.projectMetrics.npv, 1e-6, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'vergi', module: 'Yatırım analizi', title: 'Vergi sonrası nakit akışı',
    inputs: 'Ömür 5 · MARR %10 · yatırım 1.000, normal amortisman 5 yıl · gelir 400 · vergi %25 (zarar hemen mahsup)',
    source: 'Ders kitabı formülü: VSNA = 400 − 0,25×(400 − 200) = 350; NPV = −1000 + 350×3,79079',
    project: () => project({ revenue: 400, tax: true, name: 'Vergi sonrası' }),
    run: () => {
      const a = analyzeProject(project({ revenue: 400, tax: true }));
      return [
        check('Yıllık vergi sonrası akış', 350, a.project.nominal[1], 1e-9, 'abs', 'tl'),
        check('Yıllık vergi', 50, a.tax?.tax[1] ?? NaN, 1e-9, 'abs', 'tl'),
        check('Vergi sonrası NPV', 326.78, a.projectMetrics.npv, 0.005, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'kredi', module: 'Kredi', title: 'Eşit taksitli kredi',
    inputs: '100.000 ₺ · aylık %1 · 12 ay · KKDF/BSMV %0 · masraf yok',
    source: 'Excel: =PMT(%1; 12; −100000) = 8.884,88 · efektif oran (1,01)¹² − 1',
    run: () => {
      const l = buildLoan({ ...LOAN, principal: 100000 });
      return [
        check('Aylık taksit', 8884.88, l.rows[0].payment, 0.005, 'abs', 'tl'),
        check('Toplam faiz', 12 * 8884.8788 - 100000, l.totalInterest, 0.01, 'abs', 'tl'),
        check('Efektif yıllık maliyet', Math.pow(1.01, 12) - 1, l.effectiveAnnualCost ?? NaN, 1e-8, 'abs', 'pct'),
        check('Son bakiye', 0, l.rows[11].endBalance, 1e-6, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'kredi-vergi', module: 'Kredi', title: 'KKDF ve BSMV\'li kredi',
    inputs: '100.000 ₺ · aylık %3 · 12 ay · KKDF %15 · BSMV %15',
    source: 'Bankacılık uygulaması: taksit, vergili oran r(1+KKDF+BSMV) = %3,9 ile annüite formülünden',
    run: () => {
      const l = buildLoan({ ...LOAN, principal: 100000, rate: 0.03, kkdf: 0.15, bsmv: 0.15 });
      const r = 0.039;
      const expected = (100000 * r) / (1 - Math.pow(1 + r, -12));
      return [
        check('Aylık taksit', expected, l.rows[0].payment, 0.005, 'abs', 'tl'),
        check('Vergiler = faizin %30\'u', l.totalInterest * 0.3, l.totalTax, 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'kirala', module: 'Kirala mı, al mı?', title: 'Başabaş kira',
    inputs: 'Birey · enflasyon %0 · MARR %10 · 5 yıl · fiyat 1.000.000 · ikinci el 0 · bakım 0 · kira dönem sonunda · depozito 0',
    source: 'Elle hesap: başabaş yıllık kira = 1.000.000 × (A/P, %10, 5) = 263.797,48',
    run: () => {
      const r = leaseVsBuy({
        years: 5,
        economy: { inflation: [0], marrBasis: 'reel', marr: 0.1 },
        tax: { enabled: false, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false },
        buy: { price: 1_000_000, depreciation: { method: 'normal', life: 5 }, salvage: 0, maintenance: 0, financing: { enabled: false, loan: LOAN } },
        lease: { annualRent: 240_000, escalation: { kind: 'enflasyon', realExtra: 0 }, advance: false, deposit: 0, maintenanceIncluded: true },
      });
      return [
        check('Başabaş aylık kira', 263797.48 / 12, (r.breakEvenRent ?? NaN) / 12, 0.01, 'abs', 'tl'),
        check('Satın almanın bugünkü maliyeti', 1_000_000, -r.buy.metrics.npv, 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'karsilastirma', module: 'Alternatif karşılaştırma', title: 'Farklı ömürlü alternatifler',
    inputs: 'A: yatırım 1.000, gelir 300 × 5 yıl · B: yatırım 1.500, gelir 330 × 10 yıl · MARR %10, enflasyon %0',
    source: 'Elle hesap: EAW_A = 137,24×0,26380 = 36,20 · EAW_B = (−1500 + 330×6,14457)×0,16275 = 85,88',
    run: () => {
      const A = { ...project({ name: 'A' }), id: 'A', name: 'A' };
      const B = { ...project({ life: 10, invest: 1500, revenue: 330, name: 'B' }), id: 'B', name: 'B' };
      const r = compareAlternatives([A, B], A.economy);
      return [
        check('EAW (A)', 36.20, r.rows[0].eaw, 0.005, 'abs', 'tl'),
        check('EAW (B)', 85.88, r.rows[1].eaw, 0.005, 'abs', 'tl'),
        check('Artımlı analiz B\'yi seçti (1 = evet)', 1, r.incrementalWinner === 'B' ? 1 : 0, 0, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'degistirme', module: 'Değiştirme analizi', title: 'EUAC ve marjinal maliyet',
    inputs: 'MV = 1000, 700, 500 · işletme gideri 100, 150 · i = %10 · ayrıca sayfa varsayılanı: MV₀ 400.000, %20 düşüş, ilk yıl gider 450.000, MARR %8',
    source: 'Elle hesap: EUAC(1) = 1000×1,1 − 700 + 100 = 500; EUAC(2) = 461,90; marjinal maliyet = 400.000×1,08 − 320.000 + 450.000',
    run: () => {
      const esl = economicServiceLife({ marketValue: [1000, 700, 500], om: [0, 100, 150] }, 0.1);
      const d = replacementDecision(
        profileFromParams({ value: 400_000, maxLife: 6, valueDecline: 0.2, omFirst: 450_000, omGrowth: 0.15 }),
        profileFromParams({ value: 3_000_000, maxLife: 12, valueDecline: 0.15, omFirst: 150_000, omGrowth: 0.1 }),
        0.08,
      );
      return [
        check('EUAC (1 yıl)', 500, esl.rows[0].euac, 1e-6, 'abs', 'tl'),
        check('EUAC (2 yıl)', 461.90, esl.rows[1].euac, 0.005, 'abs', 'tl'),
        check('Ekonomik ömür (yıl)', 2, esl.eslYears, 0, 'abs', 'num'),
        check('Savunanın 1. yıl marjinal maliyeti', 562000, d.defender.rows[0].marginalCost, 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'duyarlilik', module: 'Duyarlılık / senaryo / Monte Carlo', title: 'Başabaş değerleri',
    inputs: 'Temel fizibilite projesi; ±%20 ve ±5 puan',
    source: 'MARR başabaşı = IRR (%15,238) · gelir başabaşı = −NPV / BD(gelir) = −137,24 / 1137,24',
    run: () => {
      const p = project();
      const s = sensitivity(p, defaultVars(p), 0.2, 0.05);
      const marr = s.rows.find((x) => x.v.kind === 'marr')!;
      const rev = s.rows.find((x) => x.v.itemId === 'gelir')!;
      return [
        check('MARR başabaşı', 0.152382, 0.1 + (marr.breakEvenDelta ?? NaN), 0.00001, 'abs', 'pct'),
        check('Gelir başabaşı (değişim)', -137.2360 / (300 * 3.790787), rev.breakEvenDelta ?? NaN, 0.00001, 'abs', 'pct'),
        check('Gelir +%20\'de NPV', 137.236 + 0.2 * 300 * 3.790787, rev.npvHigh, 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'senaryo-mc', module: 'Duyarlılık / senaryo / Monte Carlo', title: 'Senaryo ve Monte Carlo tutarlılığı',
    inputs: 'Temel fizibilite projesi · senaryolar: gelir −%20 / 0 / +%20, olasılık %25 / %50 / %25 · Monte Carlo: sıfır genişlikli dağılım',
    source: 'Simetrik senaryolarda beklenen NPV = baz NPV; belirsizlik yoksa tüm Monte Carlo sonuçları baz NPV\'ye eşit',
    run: () => {
      const p = project();
      const z = { yatirim: 0, gelir: 0, gider: 0, kalinti: 0 };
      const sc = runScenarios(p, [
        { id: 'k', name: 'Kötü', probability: 0.25, categoryChange: { ...z, gelir: -0.2 }, inflationShift: 0 },
        { id: 'b', name: 'Baz', probability: 0.5, categoryChange: z, inflationShift: 0 },
        { id: 'i', name: 'İyi', probability: 0.25, categoryChange: { ...z, gelir: 0.2 }, inflationShift: 0 },
      ]);
      const v = defaultVars(p).find((x) => x.itemId === 'gelir')!;
      const mc = monteCarlo(p, [{ v, dist: { type: 'duzgun', min: 0, max: 0 } }], 200, 1);
      return [
        check('Beklenen NPV', 137.24, sc.expectedNpv, 0.005, 'abs', 'tl'),
        check('Baz senaryo NPV', 137.24, sc.rows[1].npv, 0.005, 'abs', 'tl'),
        check('Monte Carlo ortalama', 137.24, mc.mean, 0.005, 'abs', 'tl'),
        check('Monte Carlo std. sapma', 0, mc.sd, 1e-9, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'dd1-a', module: 'Benzetim', title: 'Elle izlenebilen kuyruk (D/D/1, işlem 15 dk)',
    inputs: 'Create: varışlar arası 10, en fazla 5 varış · Process: süre 15, 1 kaynak · tekrar 1, uzunluk 0, ısınma 0',
    source: 'Elle izleme: varışlar 0,10,20,30,40; beklemeler 0,5,10,15,20 → Wq = 10; kaynak 0–75 arası sürekli meşgul; kuyruk alanı 50 → Lq = 50/75',
    simModel: () => queueModel('D/D/1 doğrulama', '10', '15', 1, { replications: 1, length: 0, warmup: 0 }, 5),
    run: () => {
      const m = queueModel('dd1', '10', '15', 1, { replications: 1, length: 0, warmup: 0 }, 5);
      const r = runReplication(m, 0).result;
      return [
        check('Kuyrukta ortalama bekleme', 10, r.queues['Hizmet.Queue'].waitTime, 1e-9, 'abs', 'sure'),
        check('Sistemde ortalama süre', 25, r.system.totalTime, 1e-9, 'abs', 'sure'),
        check('Kaynak kullanımı', 1, r.resources['Sunucu'].utilization, 1e-9, 'abs', 'pct'),
        check('Kuyrukta ortalama bekleyen', 50 / 75, r.queues['Hizmet.Queue'].numberWaiting, 1e-9, 'abs', 'num'),
        check('Bitiş zamanı', 75, r.endTime, 1e-9, 'abs', 'sure'),
      ];
    },
  },
  {
    id: 'dd1-b', module: 'Benzetim', title: 'Elle izlenebilen kuyruk (D/D/1, işlem 4 dk)',
    inputs: 'Aynı model, işlem süresi 4',
    source: 'Elle izleme: hiç bekleme yok; meşgul süre 5×4 = 20, bitiş 44 → kullanım 20/44',
    run: () => {
      const r = runReplication(queueModel('dd1b', '10', '4', 1, { replications: 1, length: 0, warmup: 0 }, 5), 0).result;
      return [
        check('Kuyrukta ortalama bekleme', 0, r.queues['Hizmet.Queue'].waitTime, 1e-9, 'abs', 'sure'),
        check('Kaynak kullanımı', 20 / 44, r.resources['Sunucu'].utilization, 1e-9, 'abs', 'pct'),
        check('Çıkan varlık', 5, r.system.numberOut, 0, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'mm1', module: 'Benzetim', title: 'M/M/1 — benzetim ve kuyruk teorisi', stochastic: true,
    inputs: 'Varışlar arası EXPO(5) · hizmet EXPO(4) · 1 sunucu · 10 tekrar × 100.000 dk · ısınma 10.000 dk',
    source: 'M/M/1 formülleri: ρ = 0,8; Wq = ρ/(μ−λ) = 16; Lq = ρ²/(1−ρ) = 3,2 (istatistiksel tolerans %10)',
    simModel: () => queueModel('M/M/1 doğrulama', 'EXPO(5)', 'EXPO(4)', 1, {}),
    run: () => {
      const r = runSimulation(queueModel('mm1', 'EXPO(5)', 'EXPO(4)', 1, {}));
      return [
        check('Kuyrukta bekleme (Wq)', 16, simRow(r, 'Bekleme süresi', 'Hizmet.Queue'), 0.1, 'rel', 'sure'),
        check('Kuyruktaki varlık (Lq)', 3.2, simRow(r, 'Bekleyen sayısı (ortalama)', 'Hizmet.Queue'), 0.1, 'rel', 'num'),
        check('Kullanım (ρ)', 0.8, simRow(r, 'Anlık kullanım oranı', 'Sunucu'), 0.02, 'abs', 'pct'),
        check('Little yasası: L / (λW)', 1, simRow(r, 'Ortalama WIP', 'Sistem') / (0.2 * simRow(r, 'Ortalama sistemde kalma süresi', 'Sistem')), 0.05, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'mm2', module: 'Benzetim', title: 'M/M/2 — Erlang C', stochastic: true,
    inputs: 'Varışlar arası EXPO(3) · hizmet EXPO(5) · 2 sunucu · 10 tekrar × 100.000 dk',
    source: 'Erlang C: P0 = 1/11; Lq = 125/33 = 3,788; Wq = Lq/λ = 11,364',
    simModel: () => queueModel('M/M/2 doğrulama', 'EXPO(3)', 'EXPO(5)', 2, {}),
    run: () => {
      const th = mmc(1 / 3, 1 / 5, 2);
      const r = runSimulation(queueModel('mm2', 'EXPO(3)', 'EXPO(5)', 2, {}));
      return [
        check('Formül: P0', 1 / 11, th.P0, 1e-12, 'abs', 'num'),
        check('Formül: Lq', 125 / 33, th.Lq, 1e-12, 'abs', 'num'),
        check('Benzetim: Wq', 125 / 33 * 3, simRow(r, 'Bekleme süresi', 'Hizmet.Queue'), 0.1, 'rel', 'sure'),
        check('Benzetim: kullanım', 5 / 6, simRow(r, 'Anlık kullanım oranı', 'Sunucu'), 0.02, 'abs', 'pct'),
      ];
    },
  },
  {
    id: 'md1', module: 'Benzetim', title: 'M/D/1 — Pollaczek–Khinchine', stochastic: true,
    inputs: 'Varışlar arası EXPO(5) · sabit hizmet 4 · 1 sunucu',
    source: 'P-K formülü: Wq = ρS / 2(1−ρ) = 0,8×4 / 0,4 = 8',
    simModel: () => queueModel('M/D/1 doğrulama', 'EXPO(5)', '4', 1, {}),
    run: () => {
      const r = runSimulation(queueModel('md1', 'EXPO(5)', '4', 1, {}));
      return [
        check('Formül: Wq', 8, mg1(0.2, 4, 0).Wq, 1e-12, 'abs', 'sure'),
        check('Benzetim: Wq', 8, simRow(r, 'Bekleme süresi', 'Hizmet.Queue'), 0.1, 'rel', 'sure'),
      ];
    },
  },
  {
    id: 'dagilim', module: 'Benzetim', title: 'Olasılık dağılımları', stochastic: true,
    inputs: 'Her dağılımdan 200.000 örnek',
    source: 'Teorik ortalamalar: EXPO(5)=5; TRIA(1,3,6)=10/3; UNIF(2,8)=5; NORM(10,2)=10; ERLA(2,3)=6; GAMM(2,3)=6; LOGN(10,3)=10; BETA(2,3)=0,4; POIS(4)=4',
    run: () => {
      const mean = (s: string) => {
        const f = compile(s);
        const u = mulberry32(31);
        const ctx = { rand: u, now: () => 0, lookup: () => 0, nq: () => 0, nr: () => 0, mr: () => 0 };
        let sum = 0;
        for (let k = 0; k < 200000; k++) sum += f(ctx);
        return sum / 200000;
      };
      const cases: [string, number][] = [
        ['EXPO(5)', 5], ['TRIA(1,3,6)', 10 / 3], ['UNIF(2,8)', 5], ['NORM(10,2)', 10], ['ERLA(2,3)', 6],
        ['GAMM(2,3)', 6], ['LOGN(10,3)', 10], ['BETA(2,3)', 0.4], ['POIS(4)', 4],
      ];
      return cases.map(([s, m]) => check(`${s} ortalaması`, m, mean(s), 0.02, 'rel', 'num'));
    },
  },
];

VERIFICATION_CASES.push(
  {
    id: 'istatistik-tablo', module: 'Benzetim analiz araçları', title: 'İstatistik tablo değerleri',
    inputs: 'χ²(sd=10) = 18,307 · χ²(sd=1) = 3,841 · Kolmogorov λ = 1,358 · t(sd=9) = 2,262 · z = 1,96',
    source: 'İstatistik tabloları: bu kritik değerlerin üst kuyruk olasılıkları 0,05; Φ(1,96) = 0,975',
    run: () => [
      check('Ki-kare p (sd = 10)', 0.05, chiSquareP(18.307, 10), 0.0005, 'abs', 'num'),
      check('Ki-kare p (sd = 1)', 0.05, chiSquareP(3.841, 1), 0.0005, 'abs', 'num'),
      check('Kolmogorov–Smirnov p', 0.05, ksQ(1.358), 0.001, 'abs', 'num'),
      check('t testi iki yanlı p (sd = 9)', 0.05, tTwoSidedP(2.262, 9), 0.0005, 'abs', 'num'),
      check('Standart normal Φ(1,96)', 0.975, normalCdf(1.96), 0.0001, 'abs', 'num'),
    ],
  },
  {
    id: 'rassal', module: 'Benzetim analiz araçları', title: 'Rassal sayı ve değer üretimi',
    inputs: 'LCG a = 17, c = 43, m = 100, X0 = 27 · çarpımsal a = 13, m = 64, X0 = 1 · a = 16807, m = 2³¹ − 1, X0 = 1 · KS: R = 0,44 0,81 0,14 0,05 0,93 · üstel ortalama 1, R = 0,1306',
    source: 'Banks vd., Discrete-Event System Simulation Örnek 7.1–7.2 (elle: 17·77 + 43 = 1352 → 52); Park–Miller (1988): 10.000. değer 1.043.618.065; KS elle: D⁺ = 0,26, D⁻ = 0,21, D(0,05; 5) = 0,565; χ²(0,05; 9) = 16,919; −ln(0,8694) = 0,13995; Φ⁻¹(0,975) = 1,959964',
    run: () => {
      const k = ksUniform([0.44, 0.81, 0.14, 0.05, 0.93]);
      return [
        check('LCG X₃ (Örnek 7.1)', 52, lcg(17, 43, 100, 27, 3).X[2], 0, 'abs', 'num'),
        check('Çarpımsal üreteç periyodu (Örnek 7.2)', 16, lcg(13, 0, 64, 1, 0).period ?? NaN, 0, 'abs', 'num'),
        check('Park–Miller 10.000. değer', 1043618065, lcg(16807, 0, 2147483647, 1, 10000, 10).X[9999], 0, 'abs', 'num'),
        check('KS D⁺', 0.26, k.dPlus, 1e-9, 'abs', 'num'),
        check('KS D (= max)', 0.26, k.d, 1e-9, 'abs', 'num'),
        check('KS kritik değer (N = 5, α = 0,05)', 0.565, k.critical, 0.001, 'abs', 'num'),
        check('Ki-kare kritik χ²(0,05; 9)', 16.919, chiSquareCritical(0.05, 9), 0.001, 'abs', 'num'),
        check('Üstel ters dönüşüm (R = 0,1306)', 0.13995, inverseTransform({ kind: 'expo', params: [1] }, 0.1306), 0.00001, 'abs', 'num'),
        check('Φ⁻¹(0,975)', 1.959964, normInv(0.975), 0.000001, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'girdi-analizi', module: 'Benzetim analiz araçları', title: 'Girdi analizi: bilinen dağılımı geri bulma', stochastic: true,
    inputs: 'GAMM(2, 3) dağılımından 4.000 örnek (ölçek β = 2, şekil α = 3) ve EXPO(5) dağılımından 2.000 örnek',
    source: 'Veri bilinen parametrelerle üretildi; en çok olabilirlik kestirimi gerçek değerlere yakınsamalı ve uyum testleri kabul etmeli',
    run: () => {
      const gen = (expr: string, n: number) => {
        const f = compile(expr);
        const ctx = { rand: mulberry32(77), now: () => 0, lookup: () => 0, nq: () => 0, nr: () => 0, mr: () => 0 };
        return Array.from({ length: n }, () => f(ctx));
      };
      const g = analyzeInput(gen('GAMM(2,3)', 4000)).fits.find((x) => x.key === 'GAMM')!;
      const e = analyzeInput(gen('EXPO(5)', 2000));
      const ex = e.fits.find((x) => x.key === 'EXPO')!;
      return [
        check('Gamma şekil α', 3, g.params['şekil α'], 0.08, 'rel', 'num'),
        check('Gamma ölçek β', 2, g.params['ölçek β'], 0.08, 'rel', 'num'),
        check('Gamma uyum testleri geçti (1 = evet)', 1, g.accepted ? 1 : 0, 0, 'abs', 'num'),
        check('Üstel ortalama', 5, ex.params.ortalama, 0.05, 'rel', 'num'),
        check('Normal dağılım reddedildi (1 = evet)', 1, e.fits.find((x) => x.key === 'NORM')!.accepted ? 0 : 1, 0, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'surec-analizi', module: 'Benzetim analiz araçları', title: 'Senaryo karşılaştırma: 2 ve 3 veznedar', stochastic: true,
    inputs: 'Banka modeli EXPO(3) varış, EXPO(5) hizmet; senaryo A: 2 veznedar, B: 3 veznedar; 10 tekrar × 50.000 dk, ısınma 5.000',
    source: 'Erlang C: Wq(c=2) = 11,364; c=3 için P0 = 0,17266, Pbekle = 0,29976, Lq = 0,37470, Wq = 1,1241 dk → fark ≈ 10,24 dk; ortak rastgele sayılarla varış sayıları aynı kalmalı',
    run: () => {
      const base = queueModel('banka', 'EXPO(3)', 'EXPO(5)', 2, { length: 50000, warmup: 5000 });
      const c2 = baseControls(base);
      const c3 = { ...c2, capacity: { ...c2.capacity, Sunucu: 3 } };
      const runs = runSimScenarios(base, [{ id: 'a', name: 'A', controls: c2 }, { id: 'b', name: 'B', controls: c3 }]);
      const w = (k: number) => runs[k].rows.find((x) => x.stat === 'Bekleme süresi' && x.item === 'Hizmet.Queue')!.values;
      const out = (k: number) => runs[k].rows.find((x) => x.stat === 'Sistemden çıkan varlık')!.values;
      const t = pairedT(w(0), w(1));
      const th3 = mmc(1 / 3, 1 / 5, 3).Wq;
      return [
        check('Formül: Wq (3 veznedar)', 1.1241, th3, 0.0001, 'abs', 'sure'),
        check('Benzetim: Wq (3 veznedar)', th3, summarize(w(1)).mean, 0.1, 'rel', 'sure'),
        check('Bekleme farkı (A − B)', 11.3636 - th3, t.meanDiff, 0.1, 'rel', 'sure'),
        check('Fark anlamlı (1 = evet)', 1, t.significant ? 1 : 0, 0, 'abs', 'num'),
        check('Çıkan varlık farkı anlamsız (1 = evet)', 1, pairedT(out(0), out(1)).significant ? 0 : 1, 0, 'abs', 'num'),
      ];
    },
  },
);

VERIFICATION_CASES.push(
  {
    id: 'bulanik-mf', module: 'Bulanık mantık', title: 'Üyelik fonksiyonları ve küme özellikleri',
    inputs: 'trimf [0 5 10], trapmf [0 2 6 10], gaussmf [2 5], gbellmf [2 4 6]; α = 0,4 kesimi; 101 noktalı evren',
    source: 'El hesabı: trimf(2,5) = 0,5; trapmf(9) = 0,25; gauss(c+σ) = e^−0,5; gbell(c+a) = 0,5; α-kesim [2, 8]; üçgen alanı 5',
    run: () => {
      const xs = linspace(0, 10, 101);
      const p = setProperties(xs, xs.map((x) => evalMf({ type: 'trimf', params: [0, 5, 10] }, x)), 0.4);
      return [
        check('trimf [0 5 10] (2,5)', 0.5, evalMf({ type: 'trimf', params: [0, 5, 10] }, 2.5), 1e-12, 'abs', 'num'),
        check('trapmf [0 2 6 10] (9)', 0.25, evalMf({ type: 'trapmf', params: [0, 2, 6, 10] }, 9), 1e-12, 'abs', 'num'),
        check('gaussmf [2 5] (7)', Math.exp(-0.5), evalMf({ type: 'gaussmf', params: [2, 5] }, 7), 1e-12, 'abs', 'num'),
        check('gbellmf [2 4 6] (8)', 0.5, evalMf({ type: 'gbellmf', params: [2, 4, 6] }, 8), 1e-12, 'abs', 'num'),
        check('α-kesim alt sınır', 2, p.alphaCut?.[0] ?? NaN, 1e-9, 'abs', 'num'),
        check('α-kesim üst sınır', 8, p.alphaCut?.[1] ?? NaN, 1e-9, 'abs', 'num'),
        check('Alan (kardinalite)', 5, p.area, 1e-9, 'abs', 'num'),
      ];
    },
  },
  {
    id: 'bulanik-matlab', module: 'Bulanık mantık', title: 'MATLAB bahşiş örneği (Mamdani)',
    inputs: 'Servis gaussmf [1,5 0/5/10], yemek trapmf [0 0 1 3] / [7 9 10 10], bahşiş trimf; 3 kural; min/max, ağırlık merkezi, 101 nokta',
    source: 'MATLAB Fuzzy Logic Toolbox belgesi: evalfis(fis, [1 2]) = 5,5586; simetri: evalfis(fis, [5 5]) = 15',
    run: () => [
      check('Bahşiş (servis 1, yemek 2)', 5.5586, evaluateFis(tipper(), [1, 2]).outputs[0].crisp, 0.0001, 'abs', 'num'),
      check('Bahşiş (servis 5, yemek 5)', 15, evaluateFis(tipper(), [5, 5]).outputs[0].crisp, 1e-9, 'abs', 'num'),
      check('Kural 1 ateşleme = max(e^−1/4,5 ; 0,5)', Math.exp(-1 / 4.5), evaluateFis(tipper(), [1, 2]).firing[0].strength, 1e-12, 'abs', 'num'),
    ],
  },
  {
    id: 'bulanik-defuzz', module: 'Bulanık mantık', title: 'Durulaştırma ve Sugeno',
    inputs: 'Dik üçgen trimf [0 0 10], 101 nokta; kesilmiş simetrik üçgen (α = 0,5); 1. dereceden Sugeno: z₁ = 2x + 1, z₂ = 5x, x = 4',
    source: 'El hesabı: ayrık ağırlık merkezi Σxμ/Σμ = 166,65/50,5 = 3,3; SOM/LOM = 2,5/7,5; Sugeno (0,6·9 + 0,4·20)/1 = 13,4',
    run: () => {
      const xs = linspace(0, 10, 101);
      const right = xs.map((x) => evalMf({ type: 'trimf', params: [0, 0, 10] }, x));
      const clipped = xs.map((x) => Math.min(0.5, evalMf({ type: 'trimf', params: [0, 5, 10] }, x)));
      const a = fvar('x', [0, 10], [term('düşük', 'trimf', [0, 0, 10]), term('yüksek', 'trimf', [0, 10, 10])]);
      const z = fvar('z', [0, 100], [term('L1', 'dogrusal', [2, 1]), term('L2', 'dogrusal', [5, 0])]);
      const f = { ...tipperSugeno(), inputs: [a], outputs: [z], rules: [] as Fis['rules'] };
      f.rules = [fuzzyRule(f, ['düşük'], ['L1']), fuzzyRule(f, ['yüksek'], ['L2'])];
      return [
        check('Ağırlık merkezi (dik üçgen)', 3.3, defuzzify(xs, right, 'centroid'), 1e-9, 'abs', 'num'),
        check('SOM (kesilmiş üçgen)', 2.5, defuzzify(xs, clipped, 'som'), 1e-9, 'abs', 'num'),
        check('LOM (kesilmiş üçgen)', 7.5, defuzzify(xs, clipped, 'lom'), 1e-9, 'abs', 'num'),
        check('Sugeno doğrusal çıkış', 13.4, evaluateFis(f, [4]).outputs[0].crisp, 1e-9, 'abs', 'num'),
      ];
    },
  },
);

VERIFICATION_CASES.push(
  {
    id: 'tahvil-excel', module: 'Portföy yatırımları', title: 'Tahvil: Excel DURATION / MDURATION ve ders kitabı fiyatı',
    inputs: '%8 kupon, %9 getiri, 6 aylık kupon; 8 yıl (1.1.2008→1.1.2016) ve 29,5 yıl (1.7.2018→1.1.2048) · 10 yıl %8 yıllık kupon %10 getiri',
    source: 'Microsoft Excel DURATION/MDURATION belge örnekleri: 5,993775 / 5,73567 ve 10,9191453 · ders kitabı: 8×(P/A,%10,10) + 100×(P/F,%10,10) = 87,71',
    run: () => {
      const a = bondAnalytics({ face: 100, couponRate: 0.08, freq: 2, years: 8 }, 0.09);
      const b10 = { face: 100, couponRate: 0.08, freq: 1 as const, years: 10 };
      return [
        check('Macaulay süresi (8 yıl)', 5.993775, a.macaulay, 0.000001, 'abs', 'num'),
        check('Düzeltilmiş süre (8 yıl)', 5.73567, a.modified, 0.000005, 'abs', 'num'),
        check('Macaulay süresi (29,5 yıl)', 10.9191453, bondAnalytics({ face: 100, couponRate: 0.08, freq: 2, years: 29.5 }, 0.09).macaulay, 0.0000001, 'abs', 'num'),
        check('Fiyat (10 yıl, %8 kupon, %10 getiri)', 87.7109, bondPrice(b10, 0.1), 0.0001, 'abs', 'num'),
        check('Fiyattan getiri (ters dönüşüm)', 0.1, bondYield(b10, bondPrice(b10, 0.1)) ?? NaN, 1e-9, 'abs', 'pct'),
      ];
    },
  },
  {
    id: 'mevduat', module: 'Portföy yatırımları', title: 'Mevduat: stopaj ve bileşik yenileme',
    inputs: '100.000 ₺, brüt %40, 32 gün, stopaj %15 · 1.000 ₺, %36,5, 73 gün, stopajsız, 1 yıl bileşik',
    source: 'El hesabı: brüt faiz = 100.000×0,40×32/365 = 3.506,85; net = %85 · efektif = 1,073⁵ − 1 = %42,26',
    run: () => {
      const d = depositReturn({ principal: 100000, rate: 0.4, termDays: 32, withholding: 0.15, horizonDays: 32, compound: true }, [0]);
      const c = depositReturn({ principal: 1000, rate: 0.365, termDays: 73, withholding: 0, horizonDays: 365, compound: true }, [0]);
      return [
        check('Brüt faiz', 3506.85, d.rows[0].gross, 0.005, 'abs', 'tl'),
        check('Net faiz', 2980.82, d.rows[0].net, 0.005, 'abs', 'tl'),
        check('Efektif yıllık getiri', Math.pow(1.073, 5) - 1, c.effectiveAnnual, 1e-10, 'abs', 'pct'),
      ];
    },
  },
  {
    id: 'markowitz', module: 'Portföy yatırımları', title: 'Portföy: en düşük varyans ve teğet portföy',
    inputs: 'A: μ %10, σ %20 · B: μ %15, σ %30 · ρ = 0,2 · risksiz getiri %3',
    source: 'Kapalı formüller: w₁ = (σ₂² − ρσ₁σ₂)/(σ₁² + σ₂² − 2ρσ₁σ₂) = 0,7358; teğet portföy z = Σ⁻¹(μ − r_f) = (1,40625 ; 1,14583) → w₁ = 0,5510; VaR = (1,6449×0,20 − 0,10)×1.000',
    run: () => {
      const assets = [{ name: 'A', mu: 0.1, sigma: 0.2 }, { name: 'B', mu: 0.15, sigma: 0.3 }];
      const cov = covariance(assets, [[1, 0.2], [0.2, 1]]);
      const mv = minVariance(assets, cov);
      const ms = maxSharpe(assets, cov, 0.03);
      return [
        check('En düşük varyans: A ağırlığı', 0.078 / 0.106, mv[0], 0.0001, 'abs', 'pct'),
        check('Teğet portföy: A ağırlığı', 0.5510, ms[0], 0.002, 'abs', 'pct'),
        check('VaR %95 (μ %10, σ %20, 1.000 ₺)', 228.97, parametricVaR(0.1, 0.2, 1000), 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'hisse-maliyet', module: 'Portföy yatırımları', title: 'Hisse takibi: ortalama maliyet, FIFO, reel K/Z ve XIRR',
    inputs: '100 adet @ 10 ₺ (+10 ₺ masraf) · 100 adet @ 20 ₺ · 50 adet satış @ 30 ₺ (−5 ₺) · fiyat 25 ₺ · enflasyon testi: %100 TÜFE, fiyat 1 yılda 2 katı',
    source: 'El hesabı: ort. maliyet (1.010 + 2.000)/200 = 15,05 → K/Z 1.495 − 752,5 = 742,5; FIFO 1.495 − 505 = 990; reel K/Z 200 − 100×2 = 0 · Microsoft Excel XIRR belge örneği 0,373362535',
    run: () => {
      const txs: StockTx[] = [
        { id: '1', date: '2025-01-02', symbol: 'A', type: 'alis', quantity: 100, price: 10, fee: 10 },
        { id: '2', date: '2025-02-03', symbol: 'A', type: 'alis', quantity: 100, price: 20, fee: 0 },
        { id: '3', date: '2025-03-03', symbol: 'A', type: 'satis', quantity: 50, price: 30, fee: 5 },
      ];
      const o = { method: 'ortalama' as const, cpi: { 2025: 0 }, today: '2025-06-01', prices: { A: 25 }, depositRate: 0 };
      const avg = computeStocks(txs, o).holdings[0];
      const fifo = computeStocks(txs, { ...o, method: 'fifo' }).holdings[0];
      const real = computeStocks([{ id: '4', date: '2024-01-01', symbol: 'Z', type: 'alis', quantity: 1, price: 100, fee: 0 }],
        { ...o, cpi: { 2024: 1 }, today: '2025-01-01', prices: { Z: 200 } }).holdings[0];
      const x = xirr([
        { date: parseDate('2008-01-01'), amount: -10000 }, { date: parseDate('2008-03-01'), amount: 2750 },
        { date: parseDate('2008-10-30'), amount: 4250 }, { date: parseDate('2009-02-15'), amount: 3250 }, { date: parseDate('2009-04-01'), amount: 2750 },
      ]);
      return [
        check('Ağırlıklı ortalama maliyet', 15.05, avg.avgCost, 1e-9, 'abs', 'tl'),
        check('Gerçekleşen K/Z (ortalama)', 742.5, avg.realized, 1e-6, 'abs', 'tl'),
        check('Gerçekleşen K/Z (FIFO)', 990, fifo.realized, 1e-6, 'abs', 'tl'),
        check('Gerçekleşmemiş K/Z (ortalama)', 150 * 25 - 150 * 15.05, avg.unrealized ?? NaN, 1e-6, 'abs', 'tl'),
        check('Reel K/Z (fiyat artışı = enflasyon)', 0, real.realUnrealized ?? NaN, 1e-6, 'abs', 'tl'),
        check('XIRR (Excel örneği)', 0.373362535, x ?? NaN, 1e-7, 'abs', 'pct'),
      ];
    },
  },
  {
    id: 'gecmis-veri', module: 'Portföy yatırımları', title: 'Geçmiş fiyat verisinden yıllık getiri ve oynaklık',
    inputs: 'Aylık fiyatlar 100 × 1,01ᵏ (k = 0…12) · ikinci seri aynı yönde, üçüncü seri ters yönde',
    source: 'Tanım: sabit %1 aylık getiri → yıllık (1,01)¹² − 1 = %12,6825, oynaklık 0; doğrusal ilişkili serilerde korelasyon +1',
    run: () => {
      const lines = ['Tarih;A;B'];
      for (let k = 0; k <= 12; k++) {
        const y = 2024 + Math.floor(k / 12);
        lines.push(`${y}-${String((k % 12) + 1).padStart(2, '0')}-01;${100 * 1.01 ** k};${(50 * 1.01 ** k) * (k % 2 ? 1.05 : 1)}`);
      }
      const s = historyStats(parsePriceTable(lines.join('\n')).series);
      const lines2 = 'Tarih;A;B\n2025-01-01;100;200\n2025-01-02;110;220\n2025-01-03;99;198\n2025-01-06;120;240';
      const s2 = historyStats(parsePriceTable(lines2).series);
      return [
        check('Dönem sıklığı (yılda)', 12, s.periodsPerYear, 0, 'abs', 'num'),
        check('Yıllık getiri', 1.01 ** 12 - 1, s.assets[0].annualMean, 1e-9, 'abs', 'pct'),
        check('Yıllık bileşik getiri', 1.01 ** 12 - 1, s.assets[0].annualGeometric, 0.002, 'abs', 'pct'),
        check('Yıllık oynaklık', 0, s.assets[0].annualVol, 1e-9, 'abs', 'pct'),
        check('Korelasyon (orantılı seriler)', 1, s2.correlation[0][1], 1e-12, 'abs', 'num'),
      ];
    },
  },
);

VERIFICATION_CASES.push({
  id: 'batch-schedule', module: 'Benzetim', title: 'Batch, Separate, vardiya çizelgesi ve arıza (elle izleme)',
  inputs: 'Varışlar 0, 1, …, 8 → 3\'lü geçici grup → ayır · kapasite 10 dk açık / 10 dk kapalı, 1.000 dk · 9 dk çalışma / 1 dk tamir, 1.000 dk',
  source: 'Elle izleme: gruplar 2, 5, 8\'de oluşur, beklemeler (2, 1, 0)×3 → ortalama 1; planlanan kapasite 0,5; arızalı süre oranı 1/10',
  run: () => {
    const base = (modules: SimModel['modules'], resources: SimModel['resources'] = [], length = 0): SimModel => ({
      id: 'v', name: 'v', description: '', modules, resources, variables: [],
      run: { replications: 1, length, warmup: 0, timeUnit: 'dakika', seed: 1 }, updatedAt: '',
    });
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 9 });
    const b = batch({ name: 'Grup', type: 'gecici', size: '3' });
    const s = separate({ name: 'Ayır' });
    const r1 = runReplication(base(chain(c, b, s, dispose('X'))), 0).result;
    const sv = (res: SimModel['resources'][number]) => {
      const cc = create({ name: 'C', interarrival: '1' });
      const p = process({ name: 'P', resources: [{ resource: 'S', quantity: 1 }], delay: '1' });
      const m = base(chain(cc, p, dispose('X')), [res], 1000);
      m.schedules = [{ id: 's', name: 'V', segments: [{ capacity: 1, duration: 10 }, { capacity: 0, duration: 10 }] }];
      return runReplication(m, 0).result.resources['S'];
    };
    const sch = sv({ id: 'r', name: 'S', capacity: 1, busyCost: 0, idleCost: 0, schedule: 'V' });
    const fl = sv({ id: 'r', name: 'S', capacity: 1, busyCost: 0, idleCost: 0, failure: { enabled: true, upTime: '9', downTime: '1' } });
    return [
      check('Grupta ortalama bekleme', 1, r1.queues['Grup.Queue'].waitTime, 1e-12, 'abs', 'sure'),
      check('Ayrılan varlık sayısı', 9, r1.system.numberOut, 0, 'abs', 'num'),
      check('Planlanan kapasite (ortalama)', 0.5, sch.numberScheduled, 0.01, 'abs', 'num'),
      check('Arızalı süre oranı', 0.1, fl.failedFraction, 1e-9, 'abs', 'pct'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'hold-match-route', module: 'Benzetim', title: 'Hold/Signal, Match ve iş sırasıyla Route (elle izleme)',
  inputs: 'Varışlar 0, 1, 2 → sinyal bekle; 5. dakikada sinyal · A: 0, 4, 8 ve B: 1, 2, 3 → Match · iş sırası İst1 (T=3) → İst2 (T=5) → Çıkış, her taşıma 2 dk',
  source: 'Elle izleme: Hold beklemeleri 5, 4, 3 → 4 · eşleşmeler 1, 4, 8\'de: A beklemesi (1+0+0)/3, B beklemesi (0+2+5)/3 · çevrim 2+3+2+5+2 = 14, taşıma 6',
  run: () => {
    const base = (modules: SimModel['modules']): SimModel => ({
      id: 'v', name: 'v', description: '', modules, resources: [], variables: [],
      run: { replications: 1, length: 100, warmup: 0, timeUnit: 'dakika', seed: 1 }, updatedAt: '',
    });
    const c = create({ name: 'C', entityType: 'İş', interarrival: '1', maxArrivals: 3 });
    const h = hold({ name: 'Bekle', type: 'sinyal', signal: '1' });
    const cs = create({ name: 'S', entityType: 'Sinyal', interarrival: '1', maxArrivals: 1, firstCreation: '5' });
    const sg = signal({ name: 'Gönder', value: '1' });
    const d1 = dispose('D1');
    const d2 = dispose('D2');
    const r1 = runReplication(base([...chain(c, h, d1), ...chain(cs, sg, d2)]), 0).result;

    const ca = create({ name: 'CA', entityType: 'A', interarrival: '4', maxArrivals: 3 });
    const cb = create({ name: 'CB', entityType: 'B', interarrival: '1', maxArrivals: 3, firstCreation: '1' });
    const mt = match({ name: 'Eşle', inputs: [{ entityType: 'A', next: null }, { entityType: 'B', next: null }] });
    const d3 = dispose('D3');
    mt.inputs.forEach((i) => (i.next = d3.id));
    chain(ca, mt);
    chain(cb, mt);
    const r2 = runReplication(base([ca, cb, mt, d3]), 0).result;

    const cp = create({ name: 'CP', entityType: 'Parça', interarrival: '1', maxArrivals: 1 });
    const as = desAssign({ name: 'Sıra', assignments: [{ type: 'is-sirasi', name: 'Sequence', value: 'S' }] });
    const rt = route({ name: 'R', type: 'sira', duration: '2' });
    const s1 = station({ name: 'İst1' });
    const s2 = station({ name: 'İst2' });
    const p = process({ name: 'İşle', action: 'delay', delay: 'T' });
    const out = station({ name: 'Çıkış' });
    const d4 = dispose('D4');
    chain(cp, as, rt);
    s1.next = p.id;
    s2.next = p.id;
    p.next = rt.id;
    out.next = d4.id;
    const m3 = base([cp, as, rt, s1, s2, p, out, d4]);
    m3.sequences = [{ id: 'q', name: 'S', steps: [
      { station: s1.id, assignments: [{ name: 'T', value: '3' }] },
      { station: s2.id, assignments: [{ name: 'T', value: '5' }] },
      { station: out.id, assignments: [] },
    ] }];
    const r3 = runReplication(m3, 0).result.entities['Parça'];
    return [
      check('Hold: ortalama bekleme', 4, r1.queues['Bekle.Queue'].waitTime, 1e-12, 'abs', 'sure'),
      check('Match: A kuyruğunda bekleme', 1 / 3, r2.queues['Eşle.Queue1'].waitTime, 1e-12, 'abs', 'sure'),
      check('Match: B kuyruğunda bekleme', 7 / 3, r2.queues['Eşle.Queue2'].waitTime, 1e-12, 'abs', 'sure'),
      check('Route: sistemde kalma süresi', 14, r3.totalTime, 1e-12, 'abs', 'sure'),
      check('Route: taşıma süresi', 6, r3.times.Transfer, 1e-12, 'abs', 'sure'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'nspp', module: 'Benzetim', title: 'Zamana bağlı varış hızı (varış çizelgesi)',
  inputs: 'Her saatin ilk 30 dakikası saatte 120, son 30 dakikası 0 varış · 600 dk · 40 tekrar · banka şubesi örneği: 20, 30, 45, 60, 45, 30, 25, 20 / saat',
  source: 'Dönemsel Poisson süreci: beklenen varış = ∫λ(t)dt = 10 saat × (120 × 0,5) = 600; kapalı dilimde varış olasılığı 0 · şube: 20+30+45+60+45+30+25+20 = 275',
  run: () => {
    const base = (length: number, segments: { capacity: number; duration: number }[], reps: number) => {
      const c = create({ name: 'C', entityType: 'M', arrivalType: 'cizelge', schedule: 'V' });
      const dc = desDecide({ name: 'Kapalı mı', type: 'kosul', branches: [{ value: 'MOD(TNOW, 60) >= 30', next: null }] });
      const rc = desRecord({ name: 'Kapalıda', type: 'sayac', value: '1', tallyName: 'Kapalıda' });
      const d = dispose('D');
      chain(c, dc);
      dc.branches[0].next = rc.id;
      dc.elseNext = d.id;
      chain(rc, d);
      const m: SimModel = {
        id: 'v', name: 'v', description: '', modules: [c, dc, rc, d], resources: [], variables: [],
        schedules: [{ id: 's', name: 'V', type: 'varis', segments }],
        run: { replications: reps, length, warmup: 0, timeUnit: 'dakika', seed: 7 }, updatedAt: '',
      };
      let n = 0;
      let off = 0;
      for (let k = 0; k < reps; k++) {
        const r = runReplication(m, k).result;
        n += r.entities.M.numberIn;
        off += r.counters['Kapalıda'] ?? 0;
      }
      return { mean: n / reps, off };
    };
    const a = base(600, [{ capacity: 120, duration: 30 }, { capacity: 0, duration: 30 }], 40);
    const b = base(480, [20, 30, 45, 60, 45, 30, 25, 20].map((r) => ({ capacity: r, duration: 60 })), 40);
    return [
      check('Ortalama varış sayısı (40 tekrar, ±%2)', 600, a.mean, 12, 'abs', 'num'),
      check('Kapalı dilimde varış', 0, a.off, 0, 'abs', 'num'),
      check('Şube: günlük ortalama müşteri (±%3)', 275, b.mean, 8.25, 'abs', 'num'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'tesvik-zamanlama', module: 'Yatırım analizi', title: 'Yatırım teşvikleri ve yıl içi zamanlama',
  inputs: 'Yatırım 1.000 (0. yıl, 3 yıl normal amortisman), gelir 500/yıl (1–3), enflasyon 0, nominal MARR %10, vergi %25 · KDV %20, 2 yılda geri alınır · katkı %5, indirim %100 · gelir 300/yıl × 5 yıl, yıl ortası',
  source: 'El hesabı: matrah 500 − 333,33 = 166,67, vergi 41,67 → katkı 50: tasarruf 41,67 + 8,33 · KDV istisnasının değeri 200 × (1 − 1,1⁻²) = 34,71 · yıl ortası NPV = −1.000 + 300 × 3,790787 × √1,1 = 192,74',
  run: () => {
    const inv: CashItem = { id: 'i', name: 'Yatırım', category: 'yatirim', pattern: 'tek', amount: 1000, startYear: 0, endYear: 0, escalation: { kind: 'enflasyon', realExtra: 0 }, depreciation: { method: 'normal', life: 3 } };
    const gel = (amount: number, end: number): CashItem => ({ id: 'g', name: 'Gelir', category: 'gelir', pattern: 'yillik', amount, startYear: 1, endYear: end, escalation: { kind: 'enflasyon', realExtra: 0 } });
    const mk = (life: number, items: CashItem[], extra: Partial<Project>): Project => ({
      id: 'p', name: 'p', description: '', life, items, economy: { inflation: [0], marrBasis: 'nominal', marr: 0.1 },
      financing: { enabled: false, loan: { principal: 0, rate: 0, rateBasis: 'yillik-efektif', termPeriods: 1, paymentsPerYear: 1, method: 'esit-taksit', gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0 } },
      updatedAt: '', ...extra,
    });
    const inc = defaultIncentives();
    inc.taxReduction = { enabled: true, contributionRate: 0.05, reductionRate: 1, indexed: false };
    inc.vat = { enabled: true, rate: 0.2, recoveryYears: 2, exempt: true };
    const a = analyzeProject(mk(3, [inv, gel(500, 3)], { tax: { enabled: true, rate: 0.25, lossPolicy: 'hemen', carryYears: 5, indexDepreciation: false }, incentives: inc }));
    const f = a.incentiveAnalysis!.flows;
    const kdv = a.incentiveAnalysis!.parts.find((x) => x.key === 'kdv')!.npv;
    const m = mk(5, [inv, gel(300, 5)], {});
    m.economy.timing = 'yil-ortasi';
    const t = analyzeProject(m);
    return [
      check('1. yıl vergi indirimi tasarrufu', 125 / 3, f.taxSaving[1], 1e-9, 'abs', 'tl'),
      check('2. yıl tasarrufu (katkı 50 tükenir)', 50 - 125 / 3, f.taxSaving[2], 1e-9, 'abs', 'tl'),
      check('KDV istisnasının NPV değeri', 200 * (1 - 1.1 ** -2), kdv, 1e-9, 'abs', 'tl'),
      check('Yıl ortası NPV', -1000 + 300 * ((1 - 1.1 ** -5) / 0.1) * Math.sqrt(1.1), t.projectMetrics.npv, 1e-6, 'abs', 'tl'),
      check('Aylık iskontolu NPV = yıllık eşdeğer NPV', t.projectMetrics.npv, t.monthly.npv, 1e-6, 'abs', 'tl'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'dovizli-kredi', module: 'Kredi', title: 'Dövizli kredi: TL ödemeler, kur farkı ve TL efektif maliyet',
  inputs: '1.000 USD, yıllık efektif %10, 2 yıl eşit anapara · kur 10 → 12 → 14,4 (yılda %20 artış)',
  source: 'El hesabı: ödemeler (500+100)×12 = 7.200 ve (500+50)×14,4 = 7.920 TL · kur farkı 500×2 + 500×2 = 2.000 ve 500×2,4 = 1.200 · TL maliyet (1,10)(1,20) − 1 = %32',
  run: () => {
    const t = loanAnnualTotalsFx(buildLoan({
      principal: 1000, rate: 0.1, rateBasis: 'yillik-efektif', termPeriods: 2, paymentsPerYear: 1, method: 'esit-anapara',
      gracePeriods: 0, graceType: 'faiz-ode', kkdf: 0, bsmv: 0, feeRate: 0, feeFixed: 0, balloonRatio: 0, currency: 'USD',
    }), 1, 2, fxInterpolator([10, 12, 14.4]));
    return [
      check('1. yıl ödeme (TL)', 7200, t.payment[1], 1e-9, 'abs', 'tl'),
      check('2. yıl ödeme (TL)', 7920, t.payment[2], 1e-9, 'abs', 'tl'),
      check('1. yıl kur farkı', 2000, t.fxDiff[1], 1e-9, 'abs', 'tl'),
      check('2. yıl kur farkı', 1200, t.fxDiff[2], 1e-9, 'abs', 'tl'),
      check('TL bazında efektif maliyet', 0.32, t.effectiveTlCost ?? NaN, 1e-9, 'abs', 'pct'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'kamu-bc', module: 'Alternatif karşılaştırma', title: 'Kamu projesi: B/C oranları ve artımsal analiz',
  inputs: 'Sosyal iskonto %10, 10 yıl · A: I 1.000, işletme 50, fayda 250, dezavantaj 20 · B: I 1.500, işletme 60, fayda 330, dezavantaj 20',
  source: 'El hesabı, (A/P,%10,10) = 0,162745: A klasik B/C = 230/212,745 = 1,0811, değiştirilmiş = 180/162,745 = 1,1060; B−A: ΔB/ΔC = 80/91,373 = 0,8755 < 1 → A',
  run: () => {
    const mk = (name: string, I: number, om: number, b: number): PublicAlt => ({ id: name, name, initialCost: I, annualOM: om, annualBenefit: b, benefitGrowth: 0, annualDisbenefit: 20, salvage: 0, life: 10, effectiveness: 0 });
    const r = incrementalBC([mk('A', 1000, 50, 250), mk('B', 1500, 60, 330)], 0.1);
    const a = r.evals.find((e) => e.name === 'A')!;
    const crf = AP(0.1, 10);
    return [
      check('A klasik B/C', 230 / (1000 * crf + 50), a.bcConventional ?? NaN, 1e-12, 'abs', 'num'),
      check('A değiştirilmiş B/C', 180 / (1000 * crf), a.bcModified ?? NaN, 1e-12, 'abs', 'num'),
      check('B − A artımsal ΔB/ΔC', 80 / (500 * crf + 10), r.steps[1]?.ratio ?? NaN, 1e-12, 'abs', 'num'),
      check('Seçilen = A (en yüksek net YE ile aynı)', 1, r.winner === 'A' && r.npvWinner === 'A' ? 1 : 0, 0, 'abs', 'num'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'cok-donemli-butce', module: 'Alternatif karşılaştırma', title: 'Çok dönemli bütçe kısıtı ve dal-sınır kesinliği',
  inputs: 'A: bugün 6, 1. yıl 4, NBD 5 · B: bugün 4, 1. yıl 3, NBD 4 · C: bugün 3, 1. yıl 0, NBD 2 · bütçe 10 (ve 1. yıl 5) · 30 rastgele projeli sırt çantası, bütçe 120',
  source: 'El hesabı: tek dönemde A+B (NBD 9); 1. yıl bütçesi 5 iken A+B (7 > 5) olmaz → A+C (NBD 7) · bağımsız kontrol: tamsayı sırt çantası dinamik programlaması',
  run: () => {
    const c = (id: string, inv: number, later: number, npv: number): Candidate => ({ id, name: id, investment: inv, laterOutlays: [later], npv });
    const cs = [c('A', 6, 4, 5), c('B', 4, 3, 4), c('C', 3, 0, 2)];
    const one = capitalRationing(cs, 10);
    const two = capitalRationing(cs, 10, [10, 5]);
    const rand = mulberry32(42);
    const many: Candidate[] = Array.from({ length: 30 }, (_, k) => ({ id: 'p' + k, name: 'p' + k, investment: 1 + Math.floor(rand() * 20), npv: Math.round(rand() * 100) / 10 }));
    const dp = new Array(121).fill(0);
    for (const x of many) for (let w = 120; w >= x.investment; w--) dp[w] = Math.max(dp[w], dp[w - x.investment] + x.npv);
    return [
      check('Tek dönem: toplam NBD (A+B)', 9, one.totalNpv, 1e-12, 'abs', 'num'),
      check('İki dönem: toplam NBD (A+C)', 7, two.totalNpv, 1e-12, 'abs', 'num'),
      check('30 proje: dal-sınır = dinamik programlama', dp[120], capitalRationing(many, 120).totalNpv, 1e-9, 'abs', 'num'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'optimizasyon', module: 'Benzetim', title: 'Optimizasyon: en az veznedarla bekleme ≤ 1 dk',
  inputs: 'λ = 1 müşteri/dk, hizmet EXPO(3) dk · veznedar 1–8, birim maliyet 10 · kısıt: kuyrukta bekleme ≤ 1 dk · 5 tekrar × 6.000 dk',
  source: 'Erlang C (M/M/c): c = 4 → Wq = 1,53 dk (ihlal), c = 5 → Wq = 0,35 dk → en iyi c = 5, amaç 5 × 10 = 50',
  run: () => {
    const m: SimModel = {
      id: 'o', name: 'o', description: '',
      modules: chain(
        create({ name: 'C', entityType: 'M', interarrival: 'EXPO(1)' }),
        process({ name: 'Vezne', resources: [{ resource: 'Veznedar', quantity: 1 }], delay: 'EXPO(3)' }),
        dispose('D'),
      ),
      resources: [{ id: 'r', name: 'Veznedar', capacity: 4, busyCost: 0, idleCost: 0 }], variables: [],
      run: { replications: 5, length: 6000, warmup: 600, timeUnit: 'dakika', seed: 3 }, updatedAt: '',
    };
    const r = optimizeAll(m, {
      vars: [{ kind: 'kapasite', name: 'Veznedar', lo: 1, hi: 8, step: 1, cost: 10 }],
      objective: { stat: 'Ortalama sistemde kalma süresi', item: 'Sistem', goal: 'min', weight: 0 },
      constraints: [{ stat: 'Bekleme süresi', item: 'Vezne.Queue', op: '<=', value: 1 }],
      maxEvals: 50,
    }, [4]);
    const c5 = r.evals.find((e) => e.x[0] === 5)!;
    return [
      check('En iyi veznedar sayısı', 5, r.best?.x[0] ?? NaN, 0, 'abs', 'num'),
      check('Amaç değeri (5 × 10)', 50, r.best?.objective ?? NaN, 1e-9, 'abs', 'num'),
      check('c = 5 için kuyrukta bekleme (teori 0,354; ±%25)', mmc(1, 1 / 3, 5).Wq, c5.constraintMeans[0], 0.09, 'abs', 'sure'),
    ];
  },
});

VERIFICATION_CASES.push({
  id: 'mcdm', module: 'Bulanık mantık', title: 'AHP, bulanık AHP ve TOPSIS',
  inputs: 'Saaty matrisi [[1,3,5],[1/3,1,3],[1/5,1/3,1]] · TOPSIS X = [[2,1],[1,3]], eşit ağırlık, fayda · bulanık TOPSIS (5) ve (10), ağırlık 1',
  source: 'Saaty örneği: ağırlıklar ∛15, 1, ∛(1/15) normalleştirilmiş = 0,6370 / 0,2583 / 0,1047, λmax 3,0385, CR 0,0332 · TOPSIS el hesabı: C = √2 − 1, 2 − √2 · Chen: C = 0,5 ve 1',
  run: () => {
    const A = [[1, 3, 5], [1 / 3, 1, 3], [1 / 5, 1 / 3, 1]];
    const r = ahp(A);
    const g = Math.cbrt(15) + 1 + Math.cbrt(1 / 15);
    const f = fuzzyAhp(A.map((row) => row.map((a) => [a, a, a] as TFN)));
    const t = topsis([[2, 1], [1, 3]], [0.5, 0.5], ['fayda', 'fayda']);
    const ft = fuzzyTopsis([[[5, 5, 5]], [[10, 10, 10]]], [[1, 1, 1]], ['fayda']);
    return [
      check('AHP ağırlık 1', Math.cbrt(15) / g, r.weights[0], 1e-9, 'abs', 'num'),
      check('AHP ağırlık 3', Math.cbrt(1 / 15) / g, r.weights[2], 1e-9, 'abs', 'num'),
      check('λmax', 3.0385, r.lambdaMax, 0.0001, 'abs', 'num'),
      check('Tutarlılık oranı CR', 0.0332, r.cr ?? NaN, 0.0001, 'abs', 'num'),
      check('Bulanık AHP (kesin girdi) = AHP', r.weights[0], f.weights[0], 1e-9, 'abs', 'num'),
      check('TOPSIS C₁ = √2 − 1', Math.SQRT2 - 1, t.closeness[0], 1e-12, 'abs', 'num'),
      check('Bulanık TOPSIS C₁', 0.5, ft.closeness[0], 1e-12, 'abs', 'num'),
    ];
  },
});

VERIFICATION_CASES.push(
  {
    id: 'doviz', module: 'Yatırım analizi', title: 'Döviz bazlı kalemler',
    inputs: 'Gelir 600 USD/yıl (yabancı enflasyonla), yatırım 2.000 USD; kur 40; TL enflasyonu %30/%20/%15, ABD %2,5; kur artışı satın alma gücü paritesiyle; reel MARR %10',
    source: 'Satın alma gücü paritesi: kur artışı = 1,30/1,025 − 1 …; dövizli kalemin reel TL değeri sabit kalır → NPV = −80.000 + 24.000 × (P/A, %10, 5)',
    run: () => {
      const infl = [0.3, 0.2, 0.15];
      const usd = { rate0: 40, foreignInflation: 0.025, change: pppChange(infl, 0.025, 5) };
      const it = (p: Partial<CashItem> & Pick<CashItem, 'category' | 'amount'>): CashItem => ({ id: Math.random().toString(36), name: 'k', pattern: 'tek', startYear: 0, endYear: 0, escalation: { kind: 'enflasyon', realExtra: 0 }, ...p });
      const p = project();
      p.economy = { inflation: infl, marrBasis: 'reel', marr: 0.1, fx: { enabled: true, USD: usd, EUR: { ...usd, rate0: 45 } } };
      p.items = [it({ category: 'yatirim', amount: 2000, currency: 'USD' }), it({ category: 'gelir', amount: 600, pattern: 'yillik', startYear: 1, endYear: 5, currency: 'USD' })];
      const a = analyzeProject(p);
      return [
        check('Kur artışı (1. yıl)', 1.3 / 1.025 - 1, pppChange(infl, 0.025, 1)[0], 1e-12, 'abs', 'pct'),
        check('Reel TL gelir (3. yıl)', 24000, a.project.real[3], 1e-6, 'abs', 'tl'),
        check('NPV', -80000 + 24000 * 3.790787, a.projectMetrics.npv, 0.01, 'abs', 'tl'),
      ];
    },
  },
  {
    id: 'basabas', module: 'Yatırım analizi', title: 'Başabaş ve bütçe kısıtlı seçim',
    inputs: 'F = 100.000, p = 50, v = 30, plan 8.000 · yap (10.000 + 5Q) – satın al (4.000 + 8Q) · bütçe 100: A(70; 35), B(50; 24), C(50; 24)',
    source: 'El hesabı: Q* = 100.000/20 = 5.000; güvenlik payı 3.000/8.000; Q× = 6.000/3 = 2.000; en iyi B + C = 48 (karlılık endeksiyle A = 35)',
    run: () => {
      const b = breakEven({ fixedCost: 100000, price: 50, variableCost: 30, volume: 8000 });
      const x = crossover({ name: 'Yap', fixed: 10000, variable: 5 }, { name: 'Satın al', fixed: 4000, variable: 8 });
      const r = capitalRationing([
        { id: 'A', name: 'A', investment: 70, npv: 35 }, { id: 'B', name: 'B', investment: 50, npv: 24 }, { id: 'C', name: 'C', investment: 50, npv: 24 },
      ], 100);
      return [
        check('Başabaş miktarı', 5000, b.breakEvenQty ?? NaN, 1e-9, 'abs', 'num'),
        check('Güvenlik payı', 0.375, b.safetyMargin ?? NaN, 1e-12, 'abs', 'pct'),
        check('Yap–satın al kesişimi', 2000, x.qty ?? NaN, 1e-9, 'abs', 'num'),
        check('Bütçe kısıtlı en iyi NPV', 48, r.totalNpv, 1e-9, 'abs', 'num'),
        check('Karlılık endeksi sıralamasıyla NPV', 35, r.greedy.totalNpv, 1e-9, 'abs', 'num'),
      ];
    },
  },
);

export interface CaseResult {
  id: string;
  checks: Check[];
  pass: boolean;
  error?: string;
  ms: number;
}

export function runCase(c: VerificationCase): CaseResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const checks = c.run();
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { id: c.id, checks, pass: checks.every((x) => x.pass), ms: t1 - t0 };
  } catch (e) {
    return { id: c.id, checks: [], pass: false, error: (e as Error).message, ms: 0 };
  }
}
