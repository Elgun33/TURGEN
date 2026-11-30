/**
 * Rassal sayı / değer üretimi. Beklenen değerler:
 *  - Banks vd., Discrete-Event System Simulation, Örnek 7.1: X0 = 27, a = 17, c = 43, m = 100 → X = 2, 77, 52 (elle: 17·27 + 43 = 502 → 2; 17·2 + 43 = 77; 17·77 + 43 = 1352 → 52)
 *  - Örnek 7.2 (çarpımsal, a = 13, m = 64): X0 = 1 için periyot 16, X0 = 2 için 8, X0 = 4 için 4 (m/4 = 16 en büyük periyot)
 *  - KS testi elle: R = 0,44 0,81 0,14 0,05 0,93 → D+ = 0,26, D− = 0,21, D = 0,26; Dα(N = 5) = 0,565
 *  - Tam periyot (Hull–Dobell): m = 16, a = 5, c = 3 → periyot 16
 *  - Hafta 5 süpermarket: bay müşteri N(25, 4), Z = 1,82 → 32,28 dk (slayt 16–17)
 */
import { compile } from './expr';
import { normalCdf } from './mathstat';
import {
  chiSquareCritical, chiSquareUniform, inverseTransform, ksUniform, lcg, normInv, programRandoms, runsUpDown, sequenceExpression, variateMoments,
} from './rng';

describe('Doğrusal eşlik üreteci', () => {
  it('Banks Örnek 7.1: X = 2, 77, 52; R = 0,02, 0,77, 0,52', () => {
    const r = lcg(17, 43, 100, 27, 3);
    expect(r.X).toEqual([2, 77, 52]);
    expect(r.R).toEqual([0.02, 0.77, 0.52]);
  });
  it('Banks Örnek 7.2: çarpımsal a = 13, m = 64 → periyot 16 / 8 / 4', () => {
    expect(lcg(13, 0, 64, 1, 0).period).toBe(16);
    expect(lcg(13, 0, 64, 2, 0).period).toBe(8);
    expect(lcg(13, 0, 64, 4, 0).period).toBe(4);
  });
  it('tam periyot (c ile m aralarında asal, a − 1 ≡ 0 mod 4): m = 16, a = 5, c = 3 → 16', () => {
    expect(lcg(5, 3, 16, 7, 0).period).toBe(16);
  });
  it('büyük modülde taşma olmaz: a = 16807, m = 2^31 − 1 (Lewis–Goodman–Miller), X0 = 1 → 10.000. değer 1.043.618.065', () => {
    const r = lcg(16807, 0, 2147483647, 1, 10000, 10);
    expect(r.X[0]).toBe(16807);
    expect(r.X[9999]).toBe(1043618065);
  });
});

describe('Testler', () => {
  it('KS (elle hesap): D+ = 0,26, D− = 0,21, D = 0,26 < 0,565 → reddedilmez', () => {
    const k = ksUniform([0.44, 0.81, 0.14, 0.05, 0.93]);
    expect(k.dPlus).toBeCloseTo(0.26, 10);
    expect(k.dMinus).toBeCloseTo(0.21, 10);
    expect(k.critical).toBeCloseTo(0.565, 3);
    expect(k.reject).toBe(false);
  });
  it('ki-kare kritik değerleri tablo ile uyuşur: χ²(0,05; 9) = 16,919, χ²(0,05; 4) = 9,488', () => {
    expect(chiSquareCritical(0.05, 9)).toBeCloseTo(16.919, 3);
    expect(chiSquareCritical(0.05, 4)).toBeCloseTo(9.488, 3);
  });
  it('ki-kare: sınıf sayıları ve istatistik elle hesapla aynı', () => {
    const R = [0.05, 0.15, 0.25, 0.26, 0.55, 0.95, 0.99, 0.51, 0.52, 0.53];
    const c = chiSquareUniform(R, 5);
    expect(c.observed).toEqual([2, 2, 4, 0, 2]); // [0–0,2) [0,2–0,4) [0,4–0,6) [0,6–0,8) [0,8–1)
    expect(c.chi2).toBeCloseTo(((0) + 0 + 4 + 4 + 0) / 2, 12); // E = 2
  });
  it('dizi testi (elle): 0,1 0,5 0,3 0,6 0,9 0,2 → + − + + − → 4 dizi; μ = 11/3, σ² = 67/90', () => {
    const r = runsUpDown([0.1, 0.5, 0.3, 0.6, 0.9, 0.2]);
    expect(r.signs).toBe('+−++−');
    expect(r.runs).toBe(4);
    expect(r.mean).toBeCloseTo(11 / 3, 12);
    expect(r.variance).toBeCloseTo(67 / 90, 12);
    expect(r.critical).toBeCloseTo(1.959964, 5);
  });
  it('programın üreteci 10.000 sayıda üç testi de geçer', () => {
    const R = programRandoms(2026, 10000);
    expect(ksUniform(R).reject).toBe(false);
    expect(chiSquareUniform(R, 20).reject).toBe(false);
    expect(runsUpDown(R).reject).toBe(false);
  });
  it('kötü üreteç yakalanır: a = 13, m = 64 (periyot 16) tekrar eden dizi', () => {
    const R = lcg(13, 0, 64, 1, 200).R;
    expect(chiSquareUniform(R, 10).reject).toBe(true);
  });
});

describe('Ters dönüşüm', () => {
  it('Φ⁻¹: 0,975 → 1,959964; 0,5 → 0; 0,01 → −2,326348', () => {
    expect(normInv(0.975)).toBeCloseTo(1.959964, 6);
    expect(normInv(0.5)).toBeCloseTo(0, 10);
    expect(normInv(0.01)).toBeCloseTo(-2.326348, 6);
  });
  it('üstel: ortalama 1, R = 0,1306 → 0,1400', () => {
    expect(inverseTransform({ kind: 'expo', params: [1] }, 0.1306)).toBeCloseTo(-Math.log(0.8694), 12);
    expect(inverseTransform({ kind: 'expo', params: [1] }, 0.1306)).toBeCloseTo(0.14, 3);
  });
  it('süpermarket slaytı: N(25, 4), Z = 1,82 → 32,28; N(35, 7), Z = −1,37 → 25,41', () => {
    expect(25 + 4 * normInv(normalCdf(1.82))).toBeCloseTo(32.28, 6);
    expect(inverseTransform({ kind: 'norm', params: [35, 7] }, normalCdf(-1.37))).toBeCloseTo(25.41, 6);
  });
  it('kesikli: benzin istasyonu geliş tablosu (R = 0,25 → 1; 0,83 → 3; 0,99 → 4)', () => {
    const s = { kind: 'disc' as const, params: [], table: [{ cum: 0.3, value: 1 }, { cum: 0.7, value: 2 }, { cum: 0.9, value: 3 }, { cum: 1, value: 4 }] };
    expect([0.25, 0.83, 0.99, 0.3].map((r) => inverseTransform(s, r))).toEqual([1, 3, 4, 1]);
    expect(variateMoments(s).mean).toBeCloseTo(2.1, 12);
  });
  it('üçgen ve Weibull: 20.000 değerin ortalaması kuramsal değere yakın', () => {
    const R = programRandoms(7, 20000);
    for (const s of [{ kind: 'tria' as const, params: [1, 3, 6] }, { kind: 'weib' as const, params: [5.3, 2.5] }, { kind: 'unif' as const, params: [3, 7] }]) {
      const xs = R.map((r) => inverseTransform(s, r));
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      const { mean, variance } = variateMoments(s);
      expect(Math.abs(m - mean)).toBeLessThan(4 * Math.sqrt(variance / xs.length));
    }
  });
  it('modelde kullanılacak dizi ifadesi derlenir ve negatifleri doğru taşır', () => {
    const e = sequenceExpression([2.5, -1.37, 4]);
    expect(e).toBe('(N==1)*2.5 + (N==2)*(-1.37) + (N==3)*4');
    const f = compile(e);
    const ctx = (n: number) => ({ lookup: () => n, now: () => 0, rand: Math.random } as unknown as Parameters<typeof f>[0]);
    expect(f(ctx(2))).toBeCloseTo(-1.37, 12);
  });
});
