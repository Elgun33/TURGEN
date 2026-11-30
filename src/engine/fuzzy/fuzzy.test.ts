/**
 * Bulanık mantık doğrulama testleri: üyelik fonksiyonlarının el hesabı değerleri,
 * durulaştırma yöntemleri, Mamdani/Sugeno çıkarımı ve MATLAB bahşiş örneği.
 */
import { evalMf, linspace, setProperties, snorm, tnorm } from './mf';
import { defuzzify, evaluateFis, Fis, validateFis, ruleText, controlSurface } from './fis';
import { airConditioner, fvar, investmentAttractiveness, rule, term, tipper, tipperSugeno, FIS_TEMPLATES } from './templates';

const mf = (type: Parameters<typeof term>[1], params: number[], x: number) => evalMf({ type, params }, x);

describe('Üyelik fonksiyonları (el hesabı)', () => {
  it('üçgen ve yamuk', () => {
    expect(mf('trimf', [0, 5, 10], 5)).toBe(1);
    expect(mf('trimf', [0, 5, 10], 2.5)).toBe(0.5);
    expect(mf('trimf', [0, 5, 10], 8)).toBeCloseTo(0.4, 12);
    expect(mf('trimf', [0, 5, 10], 11)).toBe(0);
    expect(mf('trimf', [0, 0, 10], 0)).toBe(1); // sol omuz
    expect(mf('trapmf', [0, 2, 6, 10], 4)).toBe(1);
    expect(mf('trapmf', [0, 2, 6, 10], 1)).toBe(0.5);
    expect(mf('trapmf', [0, 2, 6, 10], 9)).toBe(0.25);
  });
  it('Gauss, çan, sigmoid', () => {
    expect(mf('gaussmf', [2, 5], 5)).toBe(1);
    expect(mf('gaussmf', [2, 5], 7)).toBeCloseTo(Math.exp(-0.5), 12);
    expect(mf('gbellmf', [2, 4, 6], 8)).toBeCloseTo(0.5, 12);
    expect(mf('gbellmf', [2, 4, 6], 6)).toBe(1);
    expect(mf('sigmf', [2, 4], 4)).toBeCloseTo(0.5, 12);
    expect(mf('gauss2mf', [1, 3, 2, 7], 5)).toBe(1); // c1 ile c2 arası düz
  });
  it('Z ve S fonksiyonları birbirinin tümleyeni', () => {
    for (const x of [0, 2, 3.5, 5, 6.5, 8, 10]) {
      expect(mf('zmf', [2, 8], x) + mf('smf', [2, 8], x)).toBeCloseTo(1, 12);
    }
    expect(mf('smf', [2, 8], 5)).toBeCloseTo(0.5, 12);
  });
  it('t-normlar ve s-normlar', () => {
    expect(tnorm('min', 0.3, 0.6)).toBe(0.3);
    expect(tnorm('prod', 0.3, 0.6)).toBeCloseTo(0.18, 12);
    expect(snorm('max', 0.3, 0.6)).toBe(0.6);
    expect(snorm('probor', 0.3, 0.6)).toBeCloseTo(0.72, 12);
  });
  it('küme özellikleri: α-kesim, destek, çekirdek, alan', () => {
    const xs = linspace(0, 10, 101);
    const mu = xs.map((x) => mf('trimf', [0, 5, 10], x));
    const p = setProperties(xs, mu, 0.4);
    expect(p.alphaCut![0]).toBeCloseTo(2, 9);
    expect(p.alphaCut![1]).toBeCloseTo(8, 9);
    expect(p.core).toEqual([5, 5]);
    expect(p.area).toBeCloseTo(5, 9); // üçgen alanı = taban × yükseklik / 2
    expect(p.normal).toBe(true);
  });
});

describe('Durulaştırma', () => {
  const xs = linspace(0, 10, 101);
  it('simetrik kesilmiş üçgen: tüm yöntemler merkezde', () => {
    const mu = xs.map((x) => Math.min(0.5, mf('trimf', [0, 5, 10], x)));
    expect(defuzzify(xs, mu, 'centroid')).toBeCloseTo(5, 9);
    expect(defuzzify(xs, mu, 'bisector')).toBeCloseTo(5, 9);
    expect(defuzzify(xs, mu, 'mom')).toBeCloseTo(5, 9);
    expect(defuzzify(xs, mu, 'som')).toBeCloseTo(2.5, 9);
    expect(defuzzify(xs, mu, 'lom')).toBeCloseTo(7.5, 9);
  });
  it('dik üçgenin ağırlık merkezi: 101 noktada 3,3 (sürekli: 10/3)', () => {
    const mu = xs.map((x) => mf('trimf', [0, 0, 10], x));
    expect(defuzzify(xs, mu, 'centroid')).toBeCloseTo(3.3, 9);
    const fine = linspace(0, 10, 100001);
    expect(defuzzify(fine, fine.map((x) => mf('trimf', [0, 0, 10], x)), 'centroid')).toBeCloseTo(10 / 3, 4);
  });
  it('boş küme: evrenin orta noktası', () => {
    expect(defuzzify(xs, xs.map(() => 0), 'centroid')).toBe(5);
  });
});

describe('Mamdani çıkarımı', () => {
  it('tek kural: x = 2,5 → ateşleme 0,5, merkez 5', () => {
    const a = fvar('x', [0, 10], [term('A', 'trimf', [0, 5, 10])]);
    const b = fvar('y', [0, 10], [term('B', 'trimf', [0, 5, 10])]);
    const f: Fis = { ...tipper(), inputs: [a], outputs: [b], rules: [] };
    f.rules = [rule(f, ['A'], ['B'])];
    const r = evaluateFis(f, [2.5]);
    expect(r.firing[0].strength).toBe(0.5);
    expect(r.outputs[0].crisp).toBeCloseTo(5, 9);
  });
  it('MATLAB bahşiş: servis 5, yemek 5 → 15 (simetri)', () => {
    expect(evaluateFis(tipper(), [5, 5]).outputs[0].crisp).toBeCloseTo(15, 9);
  });
  it('MATLAB bahşiş: evalfis([1 2]) = 5,5586 (MATLAB belgesi)', () => {
    expect(evaluateFis(tipper(), [1, 2]).outputs[0].crisp).toBeCloseTo(5.5586, 3);
  });
  it('kural ağırlığı ve DEĞİL', () => {
    const f = tipper();
    f.rules[1] = { ...f.rules[1], weight: 0.5 };
    expect(evaluateFis(f, [5, 5]).firing[1].strength).toBeCloseTo(0.5, 12);
    const g = tipper();
    g.rules[1] = { ...g.rules[1], antecedents: g.rules[1].antecedents.map((c, i) => (i === 0 ? { ...c, not: true } : c)) };
    expect(evaluateFis(g, [5, 5]).firing[1].strength).toBeCloseTo(0, 12);
  });
  it('aralık dışı giriş sınıra çekilir', () => {
    expect(evaluateFis(tipper(), [15, -3]).inputs).toEqual([10, 0]);
  });
  it('kural metni', () => {
    const f = tipper();
    expect(ruleText(f, f.rules[0])).toBe('EĞER servis kötü VEYA yemek bayat İSE bahşiş az');
  });
});

describe('Sugeno çıkarımı', () => {
  it('ağırlıklı ortalama el hesabı', () => {
    const r = evaluateFis(tipperSugeno(), [5, 5]);
    const w = r.firing.map((f) => f.strength);
    const expected = (w[0] * 5 + w[1] * 15 + w[2] * 25) / (w[0] + w[1] + w[2]);
    expect(r.outputs[0].crisp).toBeCloseTo(expected, 12);
    expect(r.outputs[0].crisp).toBeCloseTo(15, 9);
  });
  it('birinci dereceden (doğrusal) çıkış', () => {
    const a = fvar('x', [0, 10], [term('düşük', 'trimf', [0, 0, 10]), term('yüksek', 'trimf', [0, 10, 10])]);
    const z = fvar('z', [0, 100], [term('L1', 'dogrusal', [2, 1]), term('L2', 'dogrusal', [5, 0])]);
    const f: Fis = { ...tipperSugeno(), inputs: [a], outputs: [z], rules: [] };
    f.rules = [rule(f, ['düşük'], ['L1']), rule(f, ['yüksek'], ['L2'])];
    // x = 4: w1 = 0,6, w2 = 0,4; z1 = 2·4+1 = 9, z2 = 20 → (0,6·9 + 0,4·20) / 1 = 13,4
    expect(evaluateFis(f, [4]).outputs[0].crisp).toBeCloseTo(13.4, 12);
  });
});

describe('Örnek sistemler', () => {
  it('tüm örnekler geçerli ve çalışır', () => {
    for (const t of FIS_TEMPLATES) {
      const f = t.build();
      expect(validateFis(f)).toEqual([]);
      const r = evaluateFis(f, f.inputs.map((v) => (v.range[0] + v.range[1]) / 2));
      expect(isFinite(r.outputs[0].crisp)).toBe(true);
    }
  });
  it('klima: daha sıcak ve nemli → daha hızlı fan (monoton eğilim)', () => {
    const f = airConditioner();
    const lo = evaluateFis(f, [15, 20]).outputs[0].crisp;
    const hi = evaluateFis(f, [35, 85]).outputs[0].crisp;
    expect(hi).toBeGreaterThan(lo + 30);
    const s = controlSurface(f, 0, 1, 0, [25, 50], 7);
    expect(s.z.length).toBe(7);
  });
  it('yatırım çekiciliği: iyi proje > kötü proje', () => {
    const f = investmentAttractiveness();
    expect(evaluateFis(f, [15, 3, 0.25]).outputs[0].crisp).toBeGreaterThan(7.5);
    expect(evaluateFis(f, [-6, 45, 1]).outputs[0].crisp).toBeLessThan(2);
  });
});
