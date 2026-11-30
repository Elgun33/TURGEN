/**
 * Yıl bazlı enflasyon patikası yardımcıları.
 * path[k-1] = k. yıl için yıllık enflasyon. Patika analiz süresinden kısa ise
 * son değer sonraki yıllar için de geçerli kabul edilir.
 */

export function rateAt(path: number[], year: number): number {
  if (path.length === 0) return 0;
  return path[Math.min(year - 1, path.length - 1)];
}

/** Fiyat endeksi: I[0] = 1, I[t] = Π(1+f_k), k=1..t */
export function priceIndex(path: number[], n: number): number[] {
  const idx = [1];
  for (let t = 1; t <= n; t++) idx.push(idx[t - 1] * (1 + rateAt(path, t)));
  return idx;
}

/** Nominal (cari fiyatlı) seriyi reel (bugünkü fiyatlı) seriye çevirir. */
export function toReal(nominal: number[], path: number[]): number[] {
  const idx = priceIndex(path, nominal.length - 1);
  return nominal.map((v, t) => v / idx[t]);
}

export function toNominal(real: number[], path: number[]): number[] {
  const idx = priceIndex(path, real.length - 1);
  return real.map((v, t) => v * idx[t]);
}

/** Analiz süresi boyunca ortalama (geometrik) yıllık enflasyon. */
export function averageInflation(path: number[], n: number): number {
  if (n <= 0) return 0;
  return Math.pow(priceIndex(path, n)[n], 1 / n) - 1;
}

/** Yıllık oranı aylık eşdeğer orana çevirir. */
export function monthlyFromAnnual(annual: number): number {
  return Math.pow(1 + annual, 1 / 12) - 1;
}
