/**
 * Nakit akışı ölçütleri: NPV, IRR (tüm kökler), MIRR, geri ödeme süreleri.
 * Nakit akışı dizisi: flows[t], t = 0..n (dönem sonu varsayımı, t=0 bugün).
 */

/** Sabit oran veya dönemsel oran patikasından iskonto faktörleri (df[0] = 1). */
export function discountFactors(n: number, rate: number | number[]): number[] {
  const df = [1];
  for (let t = 1; t <= n; t++) {
    const r = typeof rate === 'number' ? rate : rate[Math.min(t - 1, rate.length - 1)];
    df.push(df[t - 1] / (1 + r));
  }
  return df;
}

/**
 * Net bugünkü değer. rate sabit bir sayı ya da yıl bazlı oran patikası olabilir
 * (rate[k-1] = k. yılın oranı; patika kısa ise son değer devam eder).
 */
export function npv(flows: number[], rate: number | number[]): number {
  const df = discountFactors(flows.length - 1, rate);
  return flows.reduce((s, cf, t) => s + cf * df[t], 0);
}

/** Gelecek değer (n. dönem sonunda). */
export function fv(flows: number[], rate: number): number {
  const n = flows.length - 1;
  return flows.reduce((s, cf, t) => s + cf * Math.pow(1 + rate, n - t), 0);
}

export function signChanges(flows: number[]): number {
  let count = 0;
  let prev = 0;
  for (const cf of flows) {
    if (cf === 0) continue;
    const s = Math.sign(cf);
    if (prev !== 0 && s !== prev) count++;
    prev = s;
  }
  return count;
}

/**
 * Norström kriteri: kümülatif nakit akışı tek kez işaret değiştiriyor ve son
 * kümülatif değer sıfırdan farklıysa pozitif IRR tektir.
 */
export function norstromUnique(flows: number[]): boolean {
  const cum: number[] = [];
  let s = 0;
  for (const cf of flows) {
    s += cf;
    cum.push(s);
  }
  return signChanges(cum) === 1 && Math.abs(s) > 1e-9;
}

function bisect(f: (r: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let k = 0; k < 200; k++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (fm === 0 || (b - a) / 2 < 1e-14) return m;
    if (Math.sign(fm) === Math.sign(fa)) {
      a = m;
      fa = fm;
    } else {
      b = m;
    }
  }
  return (a + b) / 2;
}

/**
 * NPV(r) = 0 denkleminin -%99 ile +%10000 arasındaki tüm köklerini bulur.
 * ln(1+r) ekseninde sık bir tarama yapılır, işaret değişimi olan aralıklar
 * ikiye bölme yöntemiyle daraltılır.
 */
export function irrAll(flows: number[]): number[] {
  if (signChanges(flows) === 0) return [];
  const f = (r: number) => npv(flows, r);
  const lo = Math.log(1 - 0.99);
  const hi = Math.log(1 + 100);
  const steps = 4000;
  const roots: number[] = [];
  let xPrev = lo;
  let fPrev = f(Math.exp(xPrev) - 1);
  for (let k = 1; k <= steps; k++) {
    const x = lo + ((hi - lo) * k) / steps;
    const r = Math.exp(x) - 1;
    const fr = f(r);
    if (fPrev === 0) {
      roots.push(Math.exp(xPrev) - 1);
    } else if (Math.sign(fr) !== Math.sign(fPrev) && fr !== 0) {
      roots.push(bisect(f, Math.exp(xPrev) - 1, r));
    }
    xPrev = x;
    fPrev = fr;
  }
  return roots;
}

/**
 * Hızlı IRR (simülasyon için): yalnızca tek işaret değişimli (klasik) akışlarda,
 * NPV(r) monoton olduğundan doğrudan ikiye bölme. Diğer durumlarda null.
 */
export function irrFast(flows: number[]): number | null {
  if (signChanges(flows) !== 1) return null;
  const f = (r: number) => npv(flows, r);
  let lo = -0.99;
  let hi = 100;
  const flo = f(lo);
  const fhi = f(hi);
  if (Math.sign(flo) === Math.sign(fhi)) return null;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-10) break;
  }
  return (lo + hi) / 2;
}

export interface IrrResult {
  /** Tek ve anlamlı bir IRR varsa değeri, yoksa null. */
  value: number | null;
  roots: number[];
  signChanges: number;
  /** Klasik (tek işaret değişimli) yatırım profili mi? */
  conventional: boolean;
  /** Birden fazla IRR veya hiç IRR yoksa kullanıcıya gösterilecek açıklama. */
  warning?: string;
}

export function irr(flows: number[]): IrrResult {
  const sc = signChanges(flows);
  const roots = irrAll(flows);
  const res: IrrResult = { value: null, roots, signChanges: sc, conventional: sc === 1 };
  if (sc === 0) {
    res.warning = 'Nakit akışında işaret değişimi yok; IRR tanımsızdır.';
  } else if (roots.length === 0) {
    res.warning = 'IRR bulunamadı (-%99 ile %10.000 aralığında kök yok).';
  } else if (roots.length === 1) {
    res.value = roots[0];
  } else {
    res.warning =
      `Nakit akışı ${sc} kez işaret değiştiriyor ve ${roots.length} farklı IRR var. ` +
      'Bu durumda IRR karar ölçütü olarak güvenilmezdir; NPV veya MIRR kullanın.';
  }
  return res;
}

/**
 * Değiştirilmiş iç verim oranı (Excel MIRR ile aynı tanım):
 * negatif akışlar finansman oranıyla t=0'a, pozitif akışlar yeniden yatırım
 * oranıyla t=n'e taşınır.
 */
export function mirr(flows: number[], financeRate: number, reinvestRate: number): number | null {
  const n = flows.length - 1;
  if (n < 1) return null;
  let pvNeg = 0;
  let fvPos = 0;
  flows.forEach((cf, t) => {
    if (cf < 0) pvNeg += cf / Math.pow(1 + financeRate, t);
    else fvPos += cf * Math.pow(1 + reinvestRate, n - t);
  });
  if (pvNeg === 0 || fvPos === 0) return null;
  return Math.pow(fvPos / -pvNeg, 1 / n) - 1;
}

/**
 * Geri ödeme süresi (yıl). Kümülatif akışın negatiften sıfır/pozitife
 * geçtiği ilk yıl, yıl içinde doğrusal enterpolasyonla bulunur.
 * Hiç geri dönmüyorsa null.
 */
export function payback(flows: number[]): number | null {
  let cum = flows[0];
  if (cum >= 0) return 0;
  for (let t = 1; t < flows.length; t++) {
    const next = cum + flows[t];
    if (next >= 0 && flows[t] > 0) {
      return t - 1 + -cum / flows[t];
    }
    cum = next;
  }
  return null;
}

export function discountedPayback(flows: number[], rate: number | number[]): number | null {
  const df = discountFactors(flows.length - 1, rate);
  return payback(flows.map((cf, t) => cf * df[t]));
}

export function cumulative(flows: number[]): number[] {
  const out: number[] = [];
  let s = 0;
  for (const cf of flows) {
    s += cf;
    out.push(s);
  }
  return out;
}
