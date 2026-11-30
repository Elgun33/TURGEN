/**
 * Benzetim Aşama 3 testleri: istatistik fonksiyonları (tablo değerleri), girdi analizi
 * (bilinen dağılımdan üretilen verinin parametrelerini geri bulma), senaryo karşılaştırma.
 */
import { betaI, chiSquareP, digamma, erf, gammaP, ksQ, lnGamma, normalCdf, tTwoSidedP } from './mathstat';
import { analyzeInput, parseData } from './inputAnalyzer';
import { applyControls, baseControls, pairedT, runScenarios } from './processAnalyzer';
import { compile } from './expr';
import { mulberry32 } from './sim';
import { bankMM2 } from './templates';

function sample(expr: string, n: number, seed = 5) {
  const f = compile(expr);
  const ctx = { rand: mulberry32(seed), now: () => 0, lookup: () => 0, nq: () => 0, nr: () => 0, mr: () => 0 };
  return Array.from({ length: n }, () => f(ctx));
}

describe('İstatistik fonksiyonları (tablo değerleri)', () => {
  it('gamma, beta, hata fonksiyonu', () => {
    expect(lnGamma(5)).toBeCloseTo(Math.log(24), 12);
    expect(lnGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12);
    expect(gammaP(1, 2)).toBeCloseTo(1 - Math.exp(-2), 12);
    expect(betaI(2, 2, 0.5)).toBeCloseTo(0.5, 12);
    expect(betaI(1, 1, 0.3)).toBeCloseTo(0.3, 12);
    expect(erf(1)).toBeCloseTo(0.8427007929, 9);
    expect(normalCdf(1.96)).toBeCloseTo(0.9750021, 6);
    expect(digamma(1)).toBeCloseTo(-0.5772156649, 9);
  });
  it('ki-kare, Kolmogorov ve t kritik değerleri', () => {
    expect(chiSquareP(18.307, 10)).toBeCloseTo(0.05, 4);
    expect(chiSquareP(3.841, 1)).toBeCloseTo(0.05, 3);
    expect(ksQ(1.358)).toBeCloseTo(0.05, 3);
    expect(tTwoSidedP(2.262, 9)).toBeCloseTo(0.05, 3);
    expect(tTwoSidedP(0, 5)).toBeCloseTo(1, 9);
  });
});

describe('Veri okuma', () => {
  it('Türkçe ondalık virgül ve farklı ayırıcılar', () => {
    expect(parseData('1,5\n2,25\n3')).toEqual([1.5, 2.25, 3]);
    expect(parseData('1.5,2.5;3 4\t5')).toEqual([1.5, 2.5, 3, 4, 5]);
    expect(parseData('  ')).toEqual([]);
  });
});

describe('Girdi analizi: bilinen dağılımı geri bulma', () => {
  it('EXPO(5): üstel kabul edilir, normal reddedilir', () => {
    const r = analyzeInput(sample('EXPO(5)', 2000));
    const expo = r.fits.find((f) => f.key === 'EXPO')!;
    const norm = r.fits.find((f) => f.key === 'NORM')!;
    expect(expo.params.ortalama).toBeCloseTo(5, 0);
    expect(expo.accepted).toBe(true);
    expect(norm.accepted).toBe(false);
    expect(r.fits.find((f) => f.key === 'GAMM')!.params['şekil α']).toBeCloseTo(1, 0);
  });
  it('GAMM(2, 3): MLE şekil ≈ 3, ölçek ≈ 2', () => {
    const g = analyzeInput(sample('GAMM(2,3)', 4000)).fits.find((f) => f.key === 'GAMM')!;
    expect(Math.abs(g.params['şekil α'] - 3)).toBeLessThan(0.25);
    expect(Math.abs(g.params['ölçek β'] - 2)).toBeLessThan(0.2);
    expect(g.accepted).toBe(true);
  });
  it('WEIB(2.5, 5.3): MLE şekil ≈ 5,3', () => {
    const w = analyzeInput(sample('WEIB(2.5,5.3)', 4000)).fits.find((f) => f.key === 'WEIB')!;
    expect(Math.abs(w.params['şekil α'] - 5.3)).toBeLessThan(0.3);
    expect(Math.abs(w.params['ölçek β'] - 2.5)).toBeLessThan(0.05);
    expect(w.accepted).toBe(true);
  });
  it('NORM(10, 2): normal kabul edilir, ifade çalıştırılabilir', () => {
    const r = analyzeInput(sample('NORM(10,2)', 3000));
    const n = r.fits.find((f) => f.key === 'NORM')!;
    expect(n.accepted).toBe(true);
    expect(() => compile(n.expr)).not.toThrow();
    r.fits.forEach((f) => expect(() => compile(f.expr)).not.toThrow());
  });
  it('POIS(4) tamsayı verisi: Poisson kabul edilir', () => {
    const r = analyzeInput(sample('POIS(4)', 3000));
    const p = r.fits.find((f) => f.key === 'POIS')!;
    expect(p.params.ortalama).toBeCloseTo(4, 0);
    expect(p.accepted).toBe(true);
  });
  it('yetersiz veya sabit veri reddedilir', () => {
    expect(() => analyzeInput([1, 2, 3])).toThrow();
    expect(() => analyzeInput([2, 2, 2, 2, 2, 2])).toThrow();
  });
});

describe('Senaryo karşılaştırma', () => {
  it('eşleştirilmiş t testi', () => {
    const r = pairedT([1, 2, 3, 4, 5], [0.9, 2.2, 2.7, 4.1, 4.8]);
    expect(r.meanDiff).toBeCloseTo(0.06, 9);
    expect(r.significant).toBe(false);
    const s = pairedT([10, 12, 11, 13, 12], [5, 6, 5.5, 7, 6]);
    expect(s.significant).toBe(true);
    expect(s.p!).toBeLessThan(0.001);
  });
  it('kontroller modele uygulanır; 3 veznedar beklemeyi anlamlı azaltır', () => {
    const base = bankMM2();
    base.run = { ...base.run, length: 20000, warmup: 2000, replications: 8 };
    const c2 = baseControls(base);
    const c3 = { ...c2, capacity: { ...c2.capacity, Veznedar: 3 } };
    expect(applyControls(base, c3).resources[0].capacity).toBe(3);
    const runs = runScenarios(base, [{ id: 'a', name: '2 veznedar', controls: c2 }, { id: 'b', name: '3 veznedar', controls: c3 }]);
    const w = (k: number) => runs[k].rows.find((x) => x.stat === 'Bekleme süresi')!.values;
    const t = pairedT(w(0), w(1));
    expect(t.significant).toBe(true);
    expect(t.meanDiff).toBeGreaterThan(5);
  });
});
