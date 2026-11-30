/**
 * Rassal sayı ve rassal değer üretimi (Banks, Carson, Nelson, Nicol — Discrete-Event System Simulation, 7. ve 8. bölüm).
 *  - Doğrusal eşlik üreteci (LCG): X(i+1) = (a·X(i) + c) mod m, R(i) = X(i) / m
 *  - Düzgünlük testleri: Kolmogorov–Smirnov, ki-kare; bağımsızlık testi: yukarı-aşağı dizi (runs up and down)
 *  - Ters dönüşüm ile rassal değer: X = F⁻¹(R)
 */
import { chiSquareP, lnGamma, normalCdf } from './mathstat';
import { mulberry32 } from './sim';

/* ───────────── Rassal sayı üreteçleri ───────────── */

export interface LcgResult {
  X: number[];
  R: number[];
  /** Çevrim uzunluğu (periyot); aranan sınırda bulunamazsa null */
  period: number | null;
  /** Çevrime girmeden önceki adım sayısı (saf çevrimde 0) */
  tail: number;
}

/** Tamsayı çarpımı taşmadan (a·x + c) mod m; m ≤ 2^53 için BigInt'e gerek kalmadan doğru sonuç */
function mulMod(a: number, x: number, c: number, m: number): number {
  if (a * x + c <= Number.MAX_SAFE_INTEGER) return (a * x + c) % m;
  return Number((BigInt(a) * BigInt(x) + BigInt(c)) % BigInt(m));
}

/** Doğrusal eşlik üreteci. n adet X1…Xn ve R1…Rn üretir (X0 tohumdur, listede yer almaz). */
export function lcg(a: number, c: number, m: number, x0: number, n: number, periodLimit = 200000): LcgResult {
  if (!(m > 0) || !Number.isInteger(m) || !Number.isInteger(a) || !Number.isInteger(c) || !Number.isInteger(x0)) {
    throw new Error('a, c, m ve X0 tamsayı, m > 0 olmalı.');
  }
  const X: number[] = [];
  let x = ((x0 % m) + m) % m;
  for (let i = 0; i < n; i++) {
    x = mulMod(a, x, c, m);
    X.push(x);
  }
  // Periyot: ilk tekrar eden değere kadar (Floyd yerine Map; sınırlı adım)
  const seen = new Map<number, number>();
  let y = ((x0 % m) + m) % m;
  let period: number | null = null;
  let tail = 0;
  seen.set(y, 0);
  for (let i = 1; i <= Math.min(periodLimit, m + 1); i++) {
    y = mulMod(a, y, c, m);
    const prev = seen.get(y);
    if (prev !== undefined) {
      period = i - prev;
      tail = prev;
      break;
    }
    seen.set(y, i);
  }
  return { X, R: X.map((v) => v / m), period, tail };
}

/** Programın benzetimde kullandığı üreteç (mulberry32) ile n sayı */
export function programRandoms(seed: number, n: number): number[] {
  const u = mulberry32(seed >>> 0);
  return Array.from({ length: n }, () => u());
}

/* ───────────── Testler ───────────── */

export interface KsResult { n: number; dPlus: number; dMinus: number; d: number; critical: number; alpha: number; reject: boolean }

const KS_C: Record<string, number> = { '0.1': 1.224, '0.05': 1.358, '0.01': 1.628 };

/** Kolmogorov–Smirnov düzgünlük testi (H0: R ~ U(0,1)). Kritik değer: Stephens yaklaşımı c_α / (√N + 0,12 + 0,11/√N). */
export function ksUniform(R: number[], alpha = 0.05): KsResult {
  const n = R.length;
  const s = [...R].sort((a, b) => a - b);
  let dPlus = 0;
  let dMinus = 0;
  s.forEach((r, k) => {
    const i = k + 1;
    dPlus = Math.max(dPlus, i / n - r);
    dMinus = Math.max(dMinus, r - (i - 1) / n);
  });
  const d = Math.max(dPlus, dMinus);
  const c = KS_C[String(alpha)] ?? KS_C['0.05'];
  const critical = c / (Math.sqrt(n) + 0.12 + 0.11 / Math.sqrt(n));
  return { n, dPlus, dMinus, d, critical, alpha, reject: d > critical };
}

/** Ki-kare üst kuyruk kritik değeri χ²(α; sd) — p(x) = α denklemini ikiye bölme ile çözer */
export function chiSquareCritical(alpha: number, df: number): number {
  let lo = 0;
  let hi = Math.max(10, df * 10);
  while (chiSquareP(hi, df) > alpha) hi *= 2;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (chiSquareP(mid, df) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface ChiResult { n: number; k: number; observed: number[]; expected: number; chi2: number; df: number; critical: number; p: number; alpha: number; reject: boolean }

/** Ki-kare düzgünlük testi: [0,1) k eşit sınıfa bölünür, E = N / k. */
export function chiSquareUniform(R: number[], k = 10, alpha = 0.05): ChiResult {
  const n = R.length;
  const observed = Array(k).fill(0) as number[];
  for (const r of R) observed[Math.min(k - 1, Math.max(0, Math.floor(r * k)))]++;
  const expected = n / k;
  const chi2 = observed.reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
  const df = k - 1;
  const critical = chiSquareCritical(alpha, df);
  return { n, k, observed, expected, chi2, df, critical, p: chiSquareP(chi2, df), alpha, reject: chi2 > critical };
}

export interface RunsResult { n: number; signs: string; runs: number; mean: number; variance: number; z: number; critical: number; alpha: number; reject: boolean }

/** Standart normal ters dağılım Φ⁻¹(p) — Acklam yaklaşımı + bir Newton (Halley) düzeltmesi, |hata| < 1e-12 */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let x: number;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pl) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  // Halley düzeltmesi
  const e = normalCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** Bağımsızlık: yukarı-aşağı dizi testi. a = dizi sayısı, μ = (2N − 1)/3, σ² = (16N − 29)/90, Z = (a − μ)/σ. */
export function runsUpDown(R: number[], alpha = 0.05): RunsResult {
  const n = R.length;
  const signs = R.slice(1).map((r, k) => (r > R[k] ? '+' : '−')).join('');
  let runs = signs.length ? 1 : 0;
  for (let k = 1; k < signs.length; k++) if (signs[k] !== signs[k - 1]) runs++;
  const mean = (2 * n - 1) / 3;
  const variance = (16 * n - 29) / 90;
  const z = (runs - mean) / Math.sqrt(variance);
  const critical = normInv(1 - alpha / 2);
  return { n, signs, runs, mean, variance, z, critical, alpha, reject: Math.abs(z) > critical };
}

/* ───────────── Ters dönüşüm ile rassal değer ───────────── */

export type VariateKind = 'unif' | 'expo' | 'tria' | 'norm' | 'weib' | 'disc';

export interface VariateSpec {
  kind: VariateKind;
  /** unif: [a, b] · expo: [ortalama] · tria: [a, c (tepe), b] · norm: [μ, σ] · weib: [β ölçek, α şekil] */
  params: number[];
  /** disc: birikimli olasılık – değer çiftleri */
  table?: { cum: number; value: number }[];
}

export const VARIATE_LABEL: Record<VariateKind, string> = {
  unif: 'Düzgün U(a, b)',
  expo: 'Üstel (ortalama)',
  tria: 'Üçgen (a, c, b)',
  norm: 'Normal N(μ, σ)',
  weib: 'Weibull (β ölçek, α şekil)',
  disc: 'Kesikli (tablo)',
};

/** Ters dönüşüm formülü (gösterim için) */
export function variateFormula(s: VariateSpec): string {
  const p = s.params;
  switch (s.kind) {
    case 'unif': return `X = a + (b − a)·R = ${p[0]} + ${p[1] - p[0]}·R`;
    case 'expo': return `X = −ortalama·ln(1 − R) = −${p[0]}·ln(1 − R)`;
    case 'tria': return `R ≤ (c − a)/(b − a) ise X = a + √(R(b − a)(c − a)), değilse X = b − √((1 − R)(b − a)(b − c))`;
    case 'norm': return `X = μ + σ·Z,  Z = Φ⁻¹(R)  (Excel: NORM.S.TERS(R))  → X = ${p[0]} + ${p[1]}·Z`;
    case 'weib': return `X = β·(−ln(1 − R))^(1/α) = ${p[0]}·(−ln(1 − R))^(1/${p[1]})`;
    case 'disc': return 'R ≤ birikimli olasılık olan ilk satırın değeri (Excel: DÜŞEYARA ile aralık tablosu)';
  }
}

/** Tek bir R için ters dönüşüm */
export function inverseTransform(s: VariateSpec, r: number): number {
  const p = s.params;
  switch (s.kind) {
    case 'unif': return p[0] + (p[1] - p[0]) * r;
    case 'expo': return -p[0] * Math.log(1 - r);
    case 'tria': {
      const [a, c, b] = p;
      if (b <= a) return a;
      const fc = (c - a) / (b - a);
      return r <= fc ? a + Math.sqrt(r * (b - a) * (c - a)) : b - Math.sqrt((1 - r) * (b - a) * (b - c));
    }
    case 'norm': return p[0] + p[1] * normInv(r);
    case 'weib': return p[0] * Math.pow(-Math.log(1 - r), 1 / p[1]);
    case 'disc': {
      const t = s.table ?? [];
      const row = t.find((x) => r <= x.cum + 1e-12);
      return (row ?? t[t.length - 1])?.value ?? NaN;
    }
  }
}

/** Kuramsal ortalama ve varyans (karşılaştırma için) */
export function variateMoments(s: VariateSpec): { mean: number; variance: number } {
  const p = s.params;
  switch (s.kind) {
    case 'unif': return { mean: (p[0] + p[1]) / 2, variance: (p[1] - p[0]) ** 2 / 12 };
    case 'expo': return { mean: p[0], variance: p[0] ** 2 };
    case 'tria': {
      const [a, c, b] = p;
      return { mean: (a + b + c) / 3, variance: (a * a + b * b + c * c - a * b - a * c - b * c) / 18 };
    }
    case 'norm': return { mean: p[0], variance: p[1] ** 2 };
    case 'weib': {
      const g = (z: number) => Math.exp(lnGamma(z));
      const m1 = p[0] * g(1 + 1 / p[1]);
      return { mean: m1, variance: p[0] ** 2 * g(1 + 2 / p[1]) - m1 * m1 };
    }
    case 'disc': {
      const t = s.table ?? [];
      let prev = 0;
      let m = 0;
      let m2 = 0;
      for (const x of t) {
        const pr = x.cum - prev;
        prev = x.cum;
        m += pr * x.value;
        m2 += pr * x.value * x.value;
      }
      return { mean: m, variance: m2 - m * m };
    }
  }
}

/** Üretilen değerleri modelde N. varlığa sırayla verecek ifade: (N==1)*x1 + (N==2)*x2 + … */
export function sequenceExpression(values: number[], counter = 'N', digits = 4): string {
  return values.map((v, k) => { const x = Number(v.toFixed(digits)); return `(${counter}==${k + 1})*${x < 0 ? `(${x})` : x}`; }).join(' + ');
}
