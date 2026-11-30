/**
 * Çok ölçütlü karar verme (ÇÖKV): AHP, bulanık AHP (Buckley), TOPSIS, bulanık TOPSIS (Chen 2000).
 *
 * AHP (Saaty):
 *   ikili karşılaştırma matrisi A (aᵢⱼ = 1/aⱼᵢ), ağırlıklar = en büyük özdeğerin özvektörü (kuvvet yöntemi)
 *   λmax, CI = (λmax − n)/(n − 1), CR = CI / RI(n); CR < 0,10 ise tutarlı kabul edilir.
 * Bulanık AHP (Buckley 1985):
 *   aᵢⱼ üçgen bulanık sayı (l, m, u); rᵢ = (Πⱼ ãᵢⱼ)^(1/n) bileşen bazında;
 *   w̃ᵢ = rᵢ ⊗ (Σ r)⁻¹ = (lᵢ/Σu, mᵢ/Σm, uᵢ/Σl); durulaştırma (l + m + u)/3 ve normalleştirme.
 * TOPSIS (Hwang & Yoon):
 *   vektör normalleştirme rᵢⱼ = xᵢⱼ/√Σxᵢⱼ², vᵢⱼ = wⱼ rᵢⱼ; A⁺ / A⁻ (fayda: maks/min, maliyet: min/maks);
 *   dᵢ⁺, dᵢ⁻ Öklid uzaklıkları; yakınlık Cᵢ = dᵢ⁻ / (dᵢ⁺ + dᵢ⁻).
 * Bulanık TOPSIS (Chen 2000):
 *   fayda: r̃ = (l/u*, m/u*, u/u*), maliyet: r̃ = (l⁻/u, l⁻/m, l⁻/l); ṽ = r̃ ⊗ w̃;
 *   FPIS = (1,1,1), FNIS = (0,0,0); d(ã, b̃) = √(⅓ Σ (aₖ − bₖ)²) (köşe yöntemi).
 */

export type TFN = [number, number, number];

/** Saaty rastgele tutarlılık indeksi RI(n), n = 1..15 */
export const RANDOM_INDEX = [0, 0, 0.58, 0.9, 1.12, 1.24, 1.32, 1.41, 1.45, 1.49, 1.51, 1.48, 1.56, 1.57, 1.59];

export const SAATY_LABELS: Record<number, string> = {
  1: 'Eşit önemli',
  2: 'Eşit – biraz',
  3: 'Biraz daha önemli',
  4: 'Biraz – kuvvetli',
  5: 'Kuvvetle daha önemli',
  6: 'Kuvvetli – çok kuvvetli',
  7: 'Çok kuvvetle daha önemli',
  8: 'Çok kuvvetli – kesin',
  9: 'Kesinlikle daha önemli',
};

/** Saaty değerinin üçgen bulanık karşılığı (yaygın kullanılan ölçek; 1 ve 9 uçlarda sınırlanır) */
export function saatyToTfn(v: number): TFN {
  if (v >= 1) {
    const k = Math.round(v);
    if (k === 1) return [1, 1, 1];
    if (k === 9) return [8, 9, 9];
    return [k - 1, k, k + 1];
  }
  const [l, m, u] = saatyToTfn(1 / v);
  return [1 / u, 1 / m, 1 / l];
}

export interface AhpResult {
  weights: number[];
  lambdaMax: number;
  ci: number;
  ri: number;
  cr: number | null;
  consistent: boolean;
}

/** Klasik AHP: özvektör ağırlıkları ve tutarlılık */
export function ahp(A: number[][]): AhpResult {
  const n = A.length;
  let w = Array(n).fill(1 / n);
  for (let it = 0; it < 1000; it++) {
    const nw = A.map((row) => row.reduce((s, a, j) => s + a * w[j], 0));
    const sum = nw.reduce((a, b) => a + b, 0);
    const norm = nw.map((x) => x / sum);
    const diff = norm.reduce((s, x, i) => s + Math.abs(x - w[i]), 0);
    w = norm;
    if (diff < 1e-14) break;
  }
  const Aw = A.map((row) => row.reduce((s, a, j) => s + a * w[j], 0));
  const lambdaMax = Aw.reduce((s, x, i) => s + x / w[i], 0) / n;
  const ci = n > 2 ? (lambdaMax - n) / (n - 1) : 0;
  const ri = RANDOM_INDEX[n - 1] ?? 1.59;
  const cr = ri > 0 ? ci / ri : null;
  return { weights: w, lambdaMax, ci, ri, cr, consistent: cr === null || cr < 0.1 };
}

/** Geometrik ortalama (satır) yöntemiyle yaklaşık AHP ağırlıkları */
export function ahpGeometric(A: number[][]): number[] {
  const g = A.map((row) => Math.pow(row.reduce((p, a) => p * a, 1), 1 / row.length));
  const s = g.reduce((a, b) => a + b, 0);
  return g.map((x) => x / s);
}

export interface FuzzyAhpResult {
  fuzzyWeights: TFN[];
  /** Durulaştırılmış ve normalleştirilmiş ağırlıklar */
  weights: number[];
  /** Orta değer (m) matrisinin tutarlılığı */
  crisp: AhpResult;
}

/** Buckley bulanık AHP: Ã üçgen bulanık karşılaştırma matrisi */
export function fuzzyAhp(F: TFN[][]): FuzzyAhpResult {
  const n = F.length;
  const r: TFN[] = F.map((row) => [0, 1, 2].map((k) => Math.pow(row.reduce((p, a) => p * a[k], 1), 1 / n)) as TFN);
  const sum: TFN = [0, 1, 2].map((k) => r.reduce((s, x) => s + x[k], 0)) as TFN;
  const fuzzyWeights: TFN[] = r.map(([l, m, u]) => [l / sum[2], m / sum[1], u / sum[0]]);
  const def = fuzzyWeights.map(([l, m, u]) => (l + m + u) / 3);
  const s = def.reduce((a, b) => a + b, 0);
  return { fuzzyWeights, weights: def.map((x) => x / s), crisp: ahp(F.map((row) => row.map((a) => a[1]))) };
}

/** Üst üçgende girilen Saaty değerlerinden tam (karşılıklı) matris */
export function reciprocalMatrix(upper: number[][]): number[][] {
  const n = upper.length;
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : i < j ? upper[i][j] : 1 / upper[j][i])));
}

export type CriterionType = 'fayda' | 'maliyet';

export interface TopsisResult {
  normalized: number[][];
  weighted: number[][];
  ideal: number[];
  antiIdeal: number[];
  dPlus: number[];
  dMinus: number[];
  closeness: number[];
  /** Sıra numaraları (1 = en iyi) */
  rank: number[];
}

function ranks(scores: number[]): number[] {
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  const r = Array(scores.length).fill(0);
  order.forEach((o, k) => (r[o.i] = k + 1));
  return r;
}

export function topsis(X: number[][], weights: number[], types: CriterionType[]): TopsisResult {
  const n = weights.length;
  const norms = Array.from({ length: n }, (_, j) => Math.sqrt(X.reduce((s, row) => s + row[j] ** 2, 0)) || 1);
  const normalized = X.map((row) => row.map((x, j) => x / norms[j]));
  const weighted = normalized.map((row) => row.map((r, j) => r * weights[j]));
  const col = (j: number) => weighted.map((row) => row[j]);
  const ideal = Array.from({ length: n }, (_, j) => (types[j] === 'fayda' ? Math.max(...col(j)) : Math.min(...col(j))));
  const antiIdeal = Array.from({ length: n }, (_, j) => (types[j] === 'fayda' ? Math.min(...col(j)) : Math.max(...col(j))));
  const dist = (row: number[], ref: number[]) => Math.sqrt(row.reduce((s, v, j) => s + (v - ref[j]) ** 2, 0));
  const dPlus = weighted.map((row) => dist(row, ideal));
  const dMinus = weighted.map((row) => dist(row, antiIdeal));
  const closeness = dPlus.map((dp, i) => (dp + dMinus[i] > 0 ? dMinus[i] / (dp + dMinus[i]) : 0));
  return { normalized, weighted, ideal, antiIdeal, dPlus, dMinus, closeness, rank: ranks(closeness) };
}

/* ───────── Bulanık TOPSIS ───────── */

export interface LinguisticTerm {
  key: string;
  label: string;
  tfn: TFN;
}

/** Chen (2000) puanlama ölçeği (0–10) */
export const RATING_SCALE: LinguisticTerm[] = [
  { key: 'CZ', label: 'Çok zayıf', tfn: [0, 0, 1] },
  { key: 'Z', label: 'Zayıf', tfn: [0, 1, 3] },
  { key: 'OZ', label: 'Orta-zayıf', tfn: [1, 3, 5] },
  { key: 'O', label: 'Orta', tfn: [3, 5, 7] },
  { key: 'OI', label: 'Orta-iyi', tfn: [5, 7, 9] },
  { key: 'I', label: 'İyi', tfn: [7, 9, 10] },
  { key: 'CI', label: 'Çok iyi', tfn: [9, 10, 10] },
];

/** Chen (2000) önem (ağırlık) ölçeği (0–1) */
export const WEIGHT_SCALE: LinguisticTerm[] = [
  { key: 'CD', label: 'Çok düşük', tfn: [0, 0, 0.1] },
  { key: 'D', label: 'Düşük', tfn: [0, 0.1, 0.3] },
  { key: 'OD', label: 'Orta-düşük', tfn: [0.1, 0.3, 0.5] },
  { key: 'O', label: 'Orta', tfn: [0.3, 0.5, 0.7] },
  { key: 'OY', label: 'Orta-yüksek', tfn: [0.5, 0.7, 0.9] },
  { key: 'Y', label: 'Yüksek', tfn: [0.7, 0.9, 1] },
  { key: 'CY', label: 'Çok yüksek', tfn: [0.9, 1, 1] },
];

export const vertexDistance = (a: TFN, b: TFN) => Math.sqrt(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / 3);

export interface FuzzyTopsisResult {
  normalized: TFN[][];
  weighted: TFN[][];
  dPlus: number[];
  dMinus: number[];
  closeness: number[];
  rank: number[];
}

/** Chen (2000) bulanık TOPSIS: X̃ bulanık puanlar, W̃ bulanık ağırlıklar */
export function fuzzyTopsis(X: TFN[][], W: TFN[], types: CriterionType[]): FuzzyTopsisResult {
  const n = W.length;
  const uStar = Array.from({ length: n }, (_, j) => Math.max(...X.map((row) => row[j][2])) || 1);
  const lMinus = Array.from({ length: n }, (_, j) => Math.min(...X.map((row) => row[j][0])));
  const normalized: TFN[][] = X.map((row) =>
    row.map(([l, m, u], j) => {
      if (types[j] === 'fayda') return [l / uStar[j], m / uStar[j], u / uStar[j]] as TFN;
      // Maliyet (küçük iyidir): değerler pozitifse Chen formülü (l⁻/u, l⁻/m, l⁻/l);
      // sıfır içeren puanlarda ters doğrusal ölçek ((u* − u)/u*, (u* − m)/u*, (u* − l)/u*)
      if (lMinus[j] > 0) return [lMinus[j] / u, lMinus[j] / m, lMinus[j] / l] as TFN;
      return [(uStar[j] - u) / uStar[j], (uStar[j] - m) / uStar[j], (uStar[j] - l) / uStar[j]] as TFN;
    }),
  );
  const weighted: TFN[][] = normalized.map((row) => row.map((r, j) => [r[0] * W[j][0], r[1] * W[j][1], r[2] * W[j][2]] as TFN));
  const dPlus = weighted.map((row) => row.reduce((s, v) => s + vertexDistance(v, [1, 1, 1]), 0));
  const dMinus = weighted.map((row) => row.reduce((s, v) => s + vertexDistance(v, [0, 0, 0]), 0));
  const closeness = dPlus.map((dp, i) => dMinus[i] / (dp + dMinus[i]));
  return { normalized, weighted, dPlus, dMinus, closeness, rank: ranks(closeness) };
}

/** Kesin ağırlığı üçgen bulanık sayıya çevirir (ağırlık zaten kesinse l = m = u) */
export const crispTfn = (x: number): TFN => [x, x, x];
