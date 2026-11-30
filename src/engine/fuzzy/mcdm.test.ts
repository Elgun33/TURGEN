/**
 * Çok ölçütlü karar verme testleri: Saaty AHP örneği, tutarlı matris, bulanık AHP'nin kesin durumda
 * klasik AHP'ye indirgenmesi, TOPSIS el hesabı (√2 − 1), bulanık TOPSIS el hesabı.
 */
import { ahp, ahpGeometric, fuzzyAhp, fuzzyTopsis, RATING_SCALE, reciprocalMatrix, saatyToTfn, TFN, topsis } from './mcdm';

describe('AHP', () => {
  const A = [[1, 3, 5], [1 / 3, 1, 3], [1 / 5, 1 / 3, 1]];
  it('Saaty 3×3 örneği: ağırlıklar 0,6370 / 0,2583 / 0,1047, λmax 3,0385, CR 0,0332', () => {
    const r = ahp(A);
    expect(r.weights[0]).toBeCloseTo(0.637, 4);
    expect(r.weights[1]).toBeCloseTo(0.2583, 4);
    expect(r.weights[2]).toBeCloseTo(0.1047, 4);
    expect(r.lambdaMax).toBeCloseTo(3.0385, 4);
    expect(r.cr!).toBeCloseTo(0.0332, 4);
    expect(r.consistent).toBe(true);
  });
  it('3×3 karşılıklı matriste geometrik ortalama = özvektör', () => {
    const e = ahp(A).weights;
    ahpGeometric(A).forEach((w, i) => expect(w).toBeCloseTo(e[i], 10));
  });
  it('tam tutarlı matris: ağırlıklar kesin, λmax = n, CR = 0', () => {
    const w = [0.5, 0.3, 0.15, 0.05];
    const M = w.map((a) => w.map((b) => a / b));
    const r = ahp(M);
    r.weights.forEach((x, i) => expect(x).toBeCloseTo(w[i], 10));
    expect(r.lambdaMax).toBeCloseTo(4, 10);
    expect(r.cr!).toBeCloseTo(0, 10);
  });
  it('tutarsız matris yakalanır (CR > 0,10)', () => {
    const r = ahp(reciprocalMatrix([[1, 9, 1 / 9], [0, 1, 9], [0, 0, 1]]));
    expect(r.consistent).toBe(false);
  });
  it('üst üçgenden karşılıklı matris', () => {
    expect(reciprocalMatrix([[1, 3], [0, 1]])).toEqual([[1, 3], [1 / 3, 1]]);
  });
});

describe('Bulanık AHP (Buckley)', () => {
  it('Saaty → üçgen bulanık sayı ve tersi', () => {
    expect(saatyToTfn(3)).toEqual([2, 3, 4]);
    expect(saatyToTfn(1)).toEqual([1, 1, 1]);
    saatyToTfn(1 / 3).forEach((v, k) => expect(v).toBeCloseTo([1 / 4, 1 / 3, 1 / 2][k], 12));
  });
  it('kesin sayılarla (l = m = u) klasik geometrik AHP ile aynı', () => {
    const A = [[1, 3, 5], [1 / 3, 1, 3], [1 / 5, 1 / 3, 1]];
    const F = A.map((row) => row.map((a) => [a, a, a] as TFN));
    const r = fuzzyAhp(F);
    const g = ahpGeometric(A);
    r.weights.forEach((w, i) => expect(w).toBeCloseTo(g[i], 10));
  });
  it('bulanık ağırlıklar l ≤ m ≤ u, durulaştırılmış toplam 1, sıralama korunur', () => {
    const A = [[1, 3, 5], [1 / 3, 1, 3], [1 / 5, 1 / 3, 1]];
    const r = fuzzyAhp(A.map((row) => row.map(saatyToTfn)));
    r.fuzzyWeights.forEach(([l, m, u]) => { expect(l).toBeLessThanOrEqual(m); expect(m).toBeLessThanOrEqual(u); });
    expect(r.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(r.weights[0]).toBeGreaterThan(r.weights[1]);
    expect(r.weights[1]).toBeGreaterThan(r.weights[2]);
  });
});

describe('TOPSIS', () => {
  it('el hesabı: X = [[2,1],[1,3]], eşit ağırlık → C = √2 − 1 ve 2 − √2', () => {
    const r = topsis([[2, 1], [1, 3]], [0.5, 0.5], ['fayda', 'fayda']);
    expect(r.closeness[0]).toBeCloseTo(Math.SQRT2 - 1, 10);
    expect(r.closeness[1]).toBeCloseTo(2 - Math.SQRT2, 10);
    expect(r.rank).toEqual([2, 1]);
  });
  it('baskın alternatif C = 1, baskılanan C = 0', () => {
    const r = topsis([[5, 5], [1, 1], [3, 2]], [0.6, 0.4], ['fayda', 'fayda']);
    expect(r.closeness[0]).toBeCloseTo(1, 12);
    expect(r.closeness[1]).toBeCloseTo(0, 12);
  });
  it('maliyet ölçütünde küçük değer kazanır', () => {
    const r = topsis([[100], [200]], [1], ['maliyet']);
    expect(r.rank).toEqual([1, 2]);
  });
});

describe('Bulanık TOPSIS (Chen 2000)', () => {
  it('kesin puanlarla el hesabı: (5) ve (10), ağırlık 1 → C = 0,5 ve 1', () => {
    const r = fuzzyTopsis([[[5, 5, 5]], [[10, 10, 10]]], [[1, 1, 1]], ['fayda']);
    expect(r.closeness[0]).toBeCloseTo(0.5, 12);
    expect(r.closeness[1]).toBeCloseTo(1, 12);
  });
  it('daha iyi sözel puan daha yüksek yakınlık verir', () => {
    const t = (k: string) => RATING_SCALE.find((x) => x.key === k)!.tfn;
    const r = fuzzyTopsis([[t('O'), t('I')], [t('I'), t('CI')], [t('Z'), t('O')]], [[0.5, 0.7, 0.9], [0.7, 0.9, 1]], ['fayda', 'fayda']);
    expect(r.rank).toEqual([2, 1, 3]);
  });
  it('maliyet ölçütü: düşük maliyet kazanır (pozitif değerlerde Chen formülü)', () => {
    const r = fuzzyTopsis([[[80, 100, 120]], [[150, 200, 250]]], [[1, 1, 1]], ['maliyet']);
    expect(r.rank).toEqual([1, 2]);
    expect(r.normalized[0][0][2]).toBeCloseTo(1, 12); // 80/80
  });
});
