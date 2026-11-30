/** Benzetim istatistikleri: gözlem (tally), zamana bağlı (time-persistent) ve güven aralığı. */

export class Tally {
  n = 0;
  sum = 0;
  sumSq = 0;
  min = Infinity;
  max = -Infinity;
  add(x: number) {
    this.n++;
    this.sum += x;
    this.sumSq += x * x;
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
  }
  reset() {
    this.n = 0;
    this.sum = 0;
    this.sumSq = 0;
    this.min = Infinity;
    this.max = -Infinity;
  }
  get mean() {
    return this.n ? this.sum / this.n : NaN;
  }
}

/** Zaman ağırlıklı ortalama: kuyruk uzunluğu, meşgul kaynak sayısı, WIP gibi. */
export class TimePersistent {
  value: number;
  private last: number;
  private start: number;
  private area = 0;
  max: number;
  min: number;
  constructor(initial = 0, t = 0) {
    this.value = initial;
    this.last = t;
    this.start = t;
    this.max = initial;
    this.min = initial;
  }
  set(t: number, v: number) {
    this.area += this.value * (t - this.last);
    this.last = t;
    this.value = v;
    if (v > this.max) this.max = v;
    if (v < this.min) this.min = v;
  }
  add(t: number, dv: number) {
    this.set(t, this.value + dv);
  }
  /** Isınma sonunda istatistik sıfırlanır; mevcut değer korunur. */
  reset(t: number) {
    this.area = 0;
    this.last = t;
    this.start = t;
    this.max = this.value;
    this.min = this.value;
  }
  mean(t: number) {
    const span = t - this.start;
    if (span <= 0) return this.value;
    return (this.area + this.value * (t - this.last)) / span;
  }
}

/** Student t dağılımının %97,5 yüzdeliği (iki yanlı %95 güven aralığı için). */
const T975 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

export function tQuantile975(df: number): number {
  if (df < 1) return NaN;
  if (df <= 30) return T975[df - 1];
  const z = 1.959964;
  // Cornish–Fisher açılımı (df > 30 için hata < 0,001)
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
}

export interface Summary {
  mean: number;
  halfWidth: number | null;
  min: number;
  max: number;
  sd: number;
}

/** Tekrarlar arası özet: ortalama, %95 yarı genişlik (Arena "Half Width"), en küçük/büyük ortalama. */
export function summarize(values: number[]): Summary {
  const xs = values.filter((v) => isFinite(v));
  const n = xs.length;
  if (n === 0) return { mean: NaN, halfWidth: null, min: NaN, max: NaN, sd: NaN };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  return {
    mean,
    halfWidth: n > 1 ? (tQuantile975(n - 1) * sd) / Math.sqrt(n) : null,
    min: Math.min(...xs),
    max: Math.max(...xs),
    sd,
  };
}

/** Olay takvimi için ikili yığın (zaman, sonra ekleme sırası). */
export class EventHeap<T> {
  private h: { t: number; s: number; v: T }[] = [];
  private seq = 0;
  get size() {
    return this.h.length;
  }
  push(t: number, v: T) {
    const node = { t, s: this.seq++, v };
    const h = this.h;
    h.push(node);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(h[i], h[p])) {
        [h[i], h[p]] = [h[p], h[i]];
        i = p;
      } else break;
    }
  }
  pop(): { t: number; v: T } | undefined {
    const h = this.h;
    if (h.length === 0) return undefined;
    const top = h[0];
    const last = h.pop()!;
    if (h.length > 0) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l], h[m])) m = l;
        if (r < h.length && this.less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }
  peekTime() {
    return this.h.length ? this.h[0].t : Infinity;
  }
  private less(a: { t: number; s: number }, b: { t: number; s: number }) {
    return a.t < b.t || (a.t === b.t && a.s < b.s);
  }
}

/**
 * Kuyruk için çift uçlu dizi: baştan çıkarma (FIFO) ve sondan çıkarma (LIFO) O(1).
 * Dizinin başındaki boşluk belli aralıklarla sıkıştırılır; ortadan silme O(n) kalır.
 * Uzun kuyruklarda (yüz binlerce varlık) Array.shift/splice'ın O(n) maliyetini ortadan kaldırır.
 */
export class Deque<T> {
  private a: (T | undefined)[] = [];
  private h = 0;
  get length() {
    return this.a.length - this.h;
  }
  /** i. eleman (0 = baş) */
  at(i: number): T {
    return this.a[this.h + i] as T;
  }
  push(x: T) {
    this.a.push(x);
  }
  /** Başa ekler (ör. kesintiye uğrayan varlık kuyruğun önüne döner) */
  unshift(x: T) {
    if (this.h > 0) this.a[--this.h] = x;
    else this.a.unshift(x);
  }
  shift(): T | undefined {
    if (this.h >= this.a.length) return undefined;
    const x = this.a[this.h];
    this.a[this.h] = undefined;
    this.h++;
    if (this.h === this.a.length) {
      this.a = [];
      this.h = 0;
    } else if (this.h > 1024 && this.h * 2 > this.a.length) {
      this.a = this.a.slice(this.h);
      this.h = 0;
    }
    return x as T;
  }
  pop(): T | undefined {
    if (this.h >= this.a.length) return undefined;
    const x = this.a.pop();
    if (this.h === this.a.length) {
      this.a = [];
      this.h = 0;
    }
    return x as T;
  }
  /** i. elemanı çıkarır: baş ve son O(1), ortası O(n) */
  removeAt(i: number): T {
    if (i === 0) return this.shift() as T;
    if (i === this.length - 1) return this.pop() as T;
    return this.a.splice(this.h + i, 1)[0] as T;
  }
  findIndex(pred: (x: T) => boolean): number {
    for (let i = this.h; i < this.a.length; i++) if (pred(this.a[i] as T)) return i - this.h;
    return -1;
  }
}
