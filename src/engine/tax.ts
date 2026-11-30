/**
 * Vergi ve amortisman (Türkiye, VUK esaslı).
 *
 * Amortisman yöntemleri:
 *   - normal: maliyet / faydalı ömür (doğrusal)
 *   - azalan: oran = min(2 / ömür, %50), her yıl kalan değer × oran;
 *     son yılda kalan net değerin tamamı amortisman olarak ayrılır (VUK md. 315-316)
 *   - yok: arsa gibi amortismana tabi olmayan varlıklar
 * Varlık, edinildiği zaman noktasını (t) izleyen yıldan (t+1) itibaren amortismana tabidir.
 *
 * Vergi matrahı_t = gelir_t − gider_t − amortisman_t + satış kazancı_t (− faiz_t, özkaynak bakışında)
 * Zarar politikası:
 *   - 'hemen': zarar firmanın diğer kârlarından hemen düşülür (negatif vergi = vergi tasarrufu)
 *   - 'devret': proje tek başına vergilenir; zarar en çok `carryYears` yıl ileri taşınır (FIFO)
 */

export type DepMethod = 'yok' | 'normal' | 'azalan';

export interface DepreciationSpec {
  method: DepMethod;
  life: number;
}

export interface TaxSettings {
  enabled: boolean;
  rate: number;
  lossPolicy: 'hemen' | 'devret';
  carryYears: number;
  /** Amortisman matrahı ve defter değeri fiyat endeksiyle güncellenir (yeniden değerleme). */
  indexDepreciation: boolean;
}

/** Tek bir varlığın kullanım yıllarına (k = 1..ömür) göre amortisman tutarları. */
export function depreciationSchedule(cost: number, spec: DepreciationSpec): number[] {
  const L = Math.max(1, Math.round(spec.life));
  if (spec.method === 'yok' || cost <= 0) return [];
  if (spec.method === 'normal') return new Array(L).fill(cost / L);
  const rate = Math.min(2 / L, 0.5);
  const out: number[] = [];
  let book = cost;
  for (let k = 1; k <= L; k++) {
    const d = k === L ? book : book * rate;
    out.push(d);
    book -= d;
  }
  return out;
}

export interface AssetVintage {
  cost: number;
  /** Edinme zamanı (yıl indeksi) */
  acq: number;
  spec: DepreciationSpec;
}

/**
 * Varlıkların proje yıllarına göre amortismanı ve yıl sonu defter değeri.
 * disposalYear verilirse o yıldan sonra amortisman ayrılmaz.
 */
export function assetBook(
  vintages: AssetVintage[],
  horizon: number,
  priceIdx: number[],
  indexDep: boolean,
  disposalYear: number | null,
) {
  const dep = new Array(horizon + 1).fill(0);
  const book = new Array(horizon + 1).fill(0);
  for (const v of vintages) {
    const sched = depreciationSchedule(v.cost, v.spec);
    let accumulated = 0;
    for (let y = v.acq; y <= horizon; y++) {
      if (disposalYear !== null && y > disposalYear) break;
      const factor = indexDep ? priceIdx[y] / priceIdx[v.acq] : 1;
      const k = y - v.acq;
      if (k >= 1 && k <= sched.length) {
        accumulated += sched[k - 1];
        dep[y] += sched[k - 1] * factor;
      }
      book[y] += (v.cost - accumulated) * factor;
    }
  }
  return { dep, book };
}

/** Matrah dizisinden ödenecek vergiyi hesaplar (zarar politikasıyla). */
export function computeTax(taxable: number[], s: Pick<TaxSettings, 'rate' | 'lossPolicy' | 'carryYears'>): number[] {
  if (s.lossPolicy === 'hemen') return taxable.map((x) => x * s.rate);
  const pool: { year: number; amount: number }[] = [];
  return taxable.map((x, t) => {
    if (x <= 0) {
      if (x < 0) pool.push({ year: t, amount: -x });
      return 0;
    }
    let base = x;
    for (const loss of pool) {
      if (base <= 0) break;
      if (t - loss.year > s.carryYears || loss.amount <= 0) continue;
      const use = Math.min(loss.amount, base);
      loss.amount -= use;
      base -= use;
    }
    return base * s.rate;
  });
}
