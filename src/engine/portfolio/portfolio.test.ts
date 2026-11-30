/**
 * Portföy modülü doğrulama testleri:
 * Excel DURATION/MDURATION belge örneği, ders kitabı tahvil fiyatı, mevduat el hesabı,
 * iki varlıklı en düşük varyans kapalı formülü, teğet portföy.
 */
import { annualized, bondAnalytics, bondPrice, bondYield, depositReturn, priceIndexAt } from './fixedIncome';
import { covariance, efficientFrontier, maxSharpe, minVariance, parametricVaR, portfolioStats, projectSimplex } from './meanVariance';
import { compareInvestments, CompareInput } from './compare';

describe('Tahvil', () => {
  it('Excel DURATION/MDURATION örneği: 1.1.2008→1.1.2016, %8 kupon, %9 getiri, 6 aylık → 5,993775 / 5,73567', () => {
    const a = bondAnalytics({ face: 100, couponRate: 0.08, freq: 2, years: 8 }, 0.09);
    expect(a.macaulay).toBeCloseTo(5.993775, 5);
    expect(a.modified).toBeCloseTo(5.73567, 5);
  });
  it('Excel DURATION güncel örneği: 1.7.2018→1.1.2048 (29,5 yıl) → 10,9191453', () => {
    expect(bondAnalytics({ face: 100, couponRate: 0.08, freq: 2, years: 29.5 }, 0.09).macaulay).toBeCloseTo(10.9191453, 6);
  });
  it('ders kitabı: 10 yıl %8 yıllık kupon, %10 getiri → 87,71', () => {
    expect(bondPrice({ face: 100, couponRate: 0.08, freq: 1, years: 10 }, 0.1)).toBeCloseTo(87.7109, 4);
  });
  it('kupon = getiri ise fiyat nominale eşit (par)', () => {
    expect(bondPrice({ face: 100, couponRate: 0.12, freq: 2, years: 5 }, 0.12)).toBeCloseTo(100, 10);
  });
  it('kuponsuz bono: fiyat F/(1+y)ⁿ, süre = vade', () => {
    const a = bondAnalytics({ face: 100, couponRate: 0, freq: 1, years: 3 }, 0.3);
    expect(a.price).toBeCloseTo(100 / Math.pow(1.3, 3), 10);
    expect(a.macaulay).toBeCloseTo(3, 12);
  });
  it('getiri ↔ fiyat ters dönüşüm', () => {
    const b = { face: 100, couponRate: 0.08, freq: 1 as const, years: 10 };
    expect(bondYield(b, 87.7109)!).toBeCloseTo(0.1, 5);
  });
  it('konveksite sayısal ikinci türevle aynı; fiyat yaklaşımı', () => {
    const b = { face: 100, couponRate: 0.08, freq: 2 as const, years: 7.5 };
    const y = 0.09;
    const h = 1e-4;
    const a = bondAnalytics(b, y);
    const second = (bondPrice(b, y + h) - 2 * a.price + bondPrice(b, y - h)) / (h * h) / a.price;
    expect(a.convexity).toBeCloseTo(second, 3);
    const dy = 0.01;
    const approx = a.price * (1 - a.modified * dy + 0.5 * a.convexity * dy * dy);
    expect(Math.abs(approx - bondPrice(b, y + dy))).toBeLessThan(0.01);
  });
});

describe('Mevduat', () => {
  it('32 gün, brüt %40, stopaj %15: brüt faiz 3.506,85, net 2.980,82', () => {
    const d = depositReturn({ principal: 100000, rate: 0.4, termDays: 32, withholding: 0.15, horizonDays: 32, compound: true }, [0]);
    expect(d.rows[0].gross).toBeCloseTo((100000 * 0.4 * 32) / 365, 6);
    expect(d.rows[0].tax).toBeCloseTo(d.rows[0].gross * 0.15, 6);
    expect(d.finalValue).toBeCloseTo(100000 + 0.85 * ((100000 * 0.4 * 32) / 365), 6);
  });
  it('bileşik yenileme: efektif oran = (1 + net·g/365)^(365/g) − 1', () => {
    const d = depositReturn({ principal: 1000, rate: 0.365, termDays: 73, withholding: 0, horizonDays: 365, compound: true }, [0]);
    expect(d.rows).toHaveLength(5);
    expect(d.effectiveAnnual).toBeCloseTo(Math.pow(1.073, 5) - 1, 10);
  });
  it('faiz çekilirse bileşik etki yok', () => {
    const d = depositReturn({ principal: 1000, rate: 0.365, termDays: 73, withholding: 0, horizonDays: 365, compound: false }, [0]);
    expect(d.finalValue).toBeCloseTo(1365, 9);
  });
  it('enflasyon net getiriye eşitse reel getiri sıfır', () => {
    const d = depositReturn({ principal: 1000, rate: 0.365, termDays: 73, withholding: 0, horizonDays: 365, compound: true }, [Math.pow(1.073, 5) - 1]);
    expect(d.realAnnual).toBeCloseTo(0, 10);
  });
  it('kesirli yıl fiyat endeksi', () => {
    expect(priceIndexAt([0.2, 0.1], 1.5)).toBeCloseTo(1.2 * Math.sqrt(1.1), 12);
    expect(annualized(1.21, 2, [0]).nominal).toBeCloseTo(0.1, 12);
  });
});

describe('Portföy (ortalama–varyans)', () => {
  const two = [{ name: 'A', mu: 0.1, sigma: 0.2 }, { name: 'B', mu: 0.15, sigma: 0.3 }];
  const corr2 = [[1, 0.2], [0.2, 1]];
  it('simpleks izdüşümü', () => {
    const w = projectSimplex([0.8, 0.6, -0.5]);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(Math.min(...w)).toBeGreaterThanOrEqual(0);
    expect(w).toEqual([0.6, 0.4, 0].map((x) => expect.closeTo(x, 12)));
  });
  it('iki varlık en düşük varyans: w₁ = (σ₂² − ρσ₁σ₂)/(σ₁² + σ₂² − 2ρσ₁σ₂)', () => {
    const w = minVariance(two, covariance(two, corr2));
    expect(w[0]).toBeCloseTo((0.09 - 0.012) / (0.04 + 0.09 - 0.024), 6);
  });
  it('üç varlık en düşük varyans, ızgara aramasından iyi veya eşit', () => {
    const a = [{ name: 'A', mu: 0.1, sigma: 0.15 }, { name: 'B', mu: 0.2, sigma: 0.3 }, { name: 'C', mu: 0.05, sigma: 0.05 }];
    const corr = [[1, 0.3, 0.1], [0.3, 1, -0.2], [0.1, -0.2, 1]];
    const cov = covariance(a, corr);
    const best = portfolioStats(minVariance(a, cov), a, cov).sigma;
    let grid = Infinity;
    for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100 - i; j++) {
      grid = Math.min(grid, portfolioStats([i / 100, j / 100, (100 - i - j) / 100], a, cov).sigma);
    }
    expect(best).toBeLessThanOrEqual(grid + 1e-6);
  });
  it('teğet (en yüksek Sharpe) portföy kapalı formülle aynı: w ∝ Σ⁻¹(μ − r_f)', () => {
    const cov = covariance(two, corr2);
    const rf = 0.03;
    const det = cov[0][0] * cov[1][1] - cov[0][1] * cov[1][0];
    const ex = [0.1 - rf, 0.15 - rf];
    const z = [(cov[1][1] * ex[0] - cov[0][1] * ex[1]) / det, (-cov[1][0] * ex[0] + cov[0][0] * ex[1]) / det];
    const w = maxSharpe(two, cov, rf);
    expect(w[0]).toBeCloseTo(z[0] / (z[0] + z[1]), 3);
  });
  it('etkin sınır: risk arttıkça getiri artar', () => {
    const f = efficientFrontier(two, covariance(two, corr2));
    for (let k = 1; k < f.length; k++) expect(f[k].mu).toBeGreaterThanOrEqual(f[k - 1].mu - 1e-6);
  });
  it('parametrik VaR', () => {
    expect(parametricVaR(0.1, 0.2, 1000)).toBeCloseTo((1.6448536 * 0.2 - 0.1) * 1000, 6);
  });
});

describe('Yatırım karşılaştırma', () => {
  const base: CompareInput = {
    amount: 100000, years: 1, inflation: [0],
    deposit: { rate: 0.365, termDays: 73, withholding: 0, enabled: true },
    bond: { couponRate: 0.1, freq: 1, yield: 0.1, couponTax: 0, enabled: true },
    gold: { annualChange: 0.2, spread: 0.01, sigma: 0.2, enabled: true },
    fx: { name: 'USD', annualChange: 0.1, spread: 0, sigma: 0.15, enabled: true },
    equity: { name: 'Fon', annualReturn: 0.2, dividendYield: 0, dividendTax: 0, sigma: 0.3, cost: 0, enabled: true },
  };
  it('her aracın vade sonu değeri el hesabıyla aynı', () => {
    const r = compareInvestments(base);
    const get = (k: string) => r.find((x) => x.key === k)!.finalValue;
    expect(get('mevduat')).toBeCloseTo(100000 * Math.pow(1.073, 5), 4);
    expect(get('tahvil')).toBeCloseTo(110000, 4); // par tahvil, 1 yıl
    expect(get('altin')).toBeCloseTo(100000 * 0.99 * 1.2, 6);
    expect(get('doviz')).toBeCloseTo(110000, 6);
    expect(get('hisse')).toBeCloseTo(120000, 6);
  });
  it('reel getiri enflasyonla tutarlı', () => {
    const r = compareInvestments({ ...base, inflation: [0.1] });
    expect(r.find((x) => x.key === 'doviz')!.realAnnual).toBeCloseTo(0, 10);
  });
});
