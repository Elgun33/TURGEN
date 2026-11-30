/**
 * Paranın zaman değeri (TVM) faktörleri ve faiz dönüşümleri.
 * Gösterim ders kitaplarındaki standart notasyonu izler (Blank & Tarquin, Park):
 *   (F/P,i,n) = (1+i)^n           (P/F,i,n) = 1/(1+i)^n
 *   (P/A,i,n) = ((1+i)^n-1)/(i(1+i)^n)
 *   (A/P,i,n) = 1/(P/A,i,n)
 *   (F/A,i,n) = ((1+i)^n-1)/i     (A/F,i,n) = 1/(F/A,i,n)
 *   (P/G,i,n) = ((1+i)^n - i·n - 1)/(i²(1+i)^n)
 *   (A/G,i,n) = 1/i - n/((1+i)^n - 1)
 * Tüm oranlar ondalık (0.10 = %10). i = 0 durumunda limit değerler döner.
 */

const EPS = 1e-12;

export function FP(i: number, n: number): number {
  return Math.pow(1 + i, n);
}

export function PF(i: number, n: number): number {
  return 1 / Math.pow(1 + i, n);
}

export function PA(i: number, n: number): number {
  if (Math.abs(i) < EPS) return n;
  const f = Math.pow(1 + i, n);
  return (f - 1) / (i * f);
}

export function AP(i: number, n: number): number {
  return 1 / PA(i, n);
}

export function FA(i: number, n: number): number {
  if (Math.abs(i) < EPS) return n;
  return (Math.pow(1 + i, n) - 1) / i;
}

export function AF(i: number, n: number): number {
  return 1 / FA(i, n);
}

/** Aritmetik gradyan bugünkü değer faktörü (ilk gradyan 2. dönem sonunda). */
export function PG(i: number, n: number): number {
  if (Math.abs(i) < EPS) return (n * (n - 1)) / 2;
  const f = Math.pow(1 + i, n);
  return (f - i * n - 1) / (i * i * f);
}

/** Aritmetik gradyan yıllık eşdeğer faktörü. */
export function AG(i: number, n: number): number {
  if (Math.abs(i) < EPS) return (n - 1) / 2;
  return 1 / i - n / (Math.pow(1 + i, n) - 1);
}

/** Geometrik gradyan: A1 ilk ödeme, g artış oranı. (P/A1,g,i,n) */
export function PGeo(i: number, g: number, n: number): number {
  if (Math.abs(i - g) < EPS) return n / (1 + i);
  return (1 - Math.pow((1 + g) / (1 + i), n)) / (i - g);
}

/** Yıllık nominal oran (m dönem bileşik) → yıllık efektif oran. */
export function nominalToEffective(r: number, m: number): number {
  return Math.pow(1 + r / m, m) - 1;
}

/** Yıllık efektif oran → yıllık nominal oran (m dönem). */
export function effectiveToNominal(ieff: number, m: number): number {
  return m * (Math.pow(1 + ieff, 1 / m) - 1);
}

/** Dönemsel oran → yıllık efektif oran (m: yıldaki dönem sayısı). */
export function periodicToEffective(ip: number, m: number): number {
  return Math.pow(1 + ip, m) - 1;
}

/** Yıllık efektif oran → dönemsel oran. */
export function effectiveToPeriodic(ieff: number, m: number): number {
  return Math.pow(1 + ieff, 1 / m) - 1;
}

/** Fisher denklemi: nominal = (1+reel)(1+enflasyon) - 1 */
export function realToNominal(real: number, inflation: number): number {
  return (1 + real) * (1 + inflation) - 1;
}

/** Fisher denklemi: reel = (1+nominal)/(1+enflasyon) - 1 */
export function nominalToReal(nominal: number, inflation: number): number {
  return (1 + nominal) / (1 + inflation) - 1;
}

/**
 * Excel PMT ile aynı işaret kuralı: PMT(rate, nper, pv, fv=0, type=0).
 * type=1 → dönem başı ödeme.
 */
export function pmt(rate: number, nper: number, pv: number, fv = 0, type: 0 | 1 = 0): number {
  if (Math.abs(rate) < EPS) return -(pv + fv) / nper;
  const f = Math.pow(1 + rate, nper);
  return (-(pv * f + fv) * rate) / ((1 + rate * type) * (f - 1));
}
