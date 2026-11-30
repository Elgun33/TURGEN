/**
 * Çok dönemli bütçe ve dal-sınır kesinliği.
 *  A: bugün 6, 1. yıl 4, NBD 5 · B: bugün 4, 1. yıl 3, NBD 4 · C: bugün 3, 1. yıl 0, NBD 2
 *  Yalnız bugünkü bütçe 10: A+B (NBD 9). İkinci dönem bütçesi 5 eklenince A+B (4+3 = 7 > 5) olmaz → A+C (NBD 7).
 */
import { Candidate, capitalRationing } from './breakeven';
import { mulberry32 } from './des/sim';

const c = (id: string, investment: number, later: number, npv: number): Candidate => ({ id, name: id, investment, laterOutlays: [later], npv });

describe('Çok dönemli bütçe kısıtı', () => {
  const cs = [c('A', 6, 4, 5), c('B', 4, 3, 4), c('C', 3, 0, 2)];
  it('tek dönem: A + B', () => {
    expect(capitalRationing(cs, 10).selected).toEqual(['A', 'B']);
  });
  it('iki dönem (10; 5): A + C, dönem kullanımları 9 ve 4', () => {
    const r = capitalRationing(cs, 10, [10, 5]);
    expect(r.selected).toEqual(['A', 'C']);
    expect(r.totalNpv).toBe(7);
    expect(r.usedByPeriod).toEqual([9, 4]);
  });
});

describe('Dal-sınır kesinliği (30 proje)', () => {
  it('tamsayı sırt çantası dinamik programlamasıyla aynı en iyi NBD', () => {
    const rand = mulberry32(42);
    const cands: Candidate[] = Array.from({ length: 30 }, (_, k) => ({
      id: 'p' + k, name: 'p' + k, investment: 1 + Math.floor(rand() * 20), npv: Math.round(rand() * 100) / 10,
    }));
    const budget = 120;
    // Bağımsız kontrol: dp[w] = w bütçeyle en büyük NBD
    const dp = new Array(budget + 1).fill(0);
    for (const x of cands) for (let w = budget; w >= x.investment; w--) dp[w] = Math.max(dp[w], dp[w - x.investment] + x.npv);
    const r = capitalRationing(cands, budget);
    expect(r.totalNpv).toBeCloseTo(dp[budget], 9);
    expect(r.totalInvestment).toBeLessThanOrEqual(budget);
    expect(r.totalNpv).toBeGreaterThanOrEqual(r.greedy.totalNpv - 1e-9);
  });
});
