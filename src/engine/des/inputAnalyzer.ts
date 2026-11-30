/**
 * Girdi analizi (Arena Input Analyzer karşılığı).
 *
 * Veriye 10 dağılım uydurulur; parametreler en çok olabilirlik (MLE) veya momentler
 * yöntemiyle kestirilir. Uyum ölçütleri:
 *   - Kare hata: histogram göreli frekansları ile dağılım olasılıkları arasındaki farkların kareleri toplamı
 *     (Arena'nın sıralama ölçütü)
 *   - Ki-kare testi: beklenen frekansı 5'ten küçük sınıflar birleştirilir; sd = sınıf − 1 − parametre sayısı
 *   - Kolmogorov–Smirnov testi: D = max |Fₙ(x) − F(x)|
 * Not: parametreler aynı veriden kestirildiği için K-S p-değeri iyimserdir (Arena da aynı yaklaşımı kullanır).
 *
 * Parametre sırası Arena ile aynıdır: GAMM(ölçek β, şekil α), WEIB(ölçek β, şekil α), ERLA(üstel ort., k).
 */
import { betaI, chiSquareP, digamma, gammaP, ksQ, lnGamma, normalCdf, trigamma } from './mathstat';

export interface DataSummary {
  n: number;
  min: number;
  max: number;
  mean: number;
  sd: number;
  skewness: number;
  integer: boolean;
}

export interface FitResult {
  key: string;
  name: string;
  /** Arena ifadesi, ör. GAMM(1.82, 2.75) */
  expr: string;
  params: Record<string, number>;
  nParams: number;
  cdf: (x: number) => number;
  /** Yoğunluk (sürekli) veya olasılık kütlesi (kesikli) */
  pdf: (x: number) => number;
  discrete: boolean;
  squareError: number;
  chiSquare: { stat: number; df: number; p: number | null; bins: number };
  ks: { d: number; p: number };
  /** %5 anlamlılık düzeyinde iki testten de geçti mi */
  accepted: boolean;
}

export interface InputAnalysis {
  summary: DataSummary;
  bins: { from: number; to: number; count: number }[];
  fits: FitResult[];
  skipped: { name: string; reason: string }[];
}

/** Yapıştırılan metinden sayıları okur (Türkçe ondalık virgül desteklenir). */
export function parseData(text: string): number[] {
  const t = text.trim();
  if (!t) return [];
  // Metinde nokta yoksa ve "3,25" biçimi varsa virgül ondalık ayırıcıdır (Türkçe Excel);
  // aksi halde virgül değerleri ayıran karakter kabul edilir (CSV).
  const commaDecimal = !t.includes('.') && /\d,\d/.test(t);
  const tokens = t.split(commaDecimal ? /[\s;\t]+/ : /[\s;,\t]+/);
  return tokens
    .map((s) => (commaDecimal ? s.replace(',', '.') : s))
    .map(Number)
    .filter((v) => isFinite(v));
}

export function summarizeData(xs: number[]): DataSummary {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const m2 = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const m3 = xs.reduce((a, b) => a + (b - mean) ** 3, 0) / n;
  const sd = Math.sqrt((m2 * n) / Math.max(1, n - 1));
  return {
    n, min: Math.min(...xs), max: Math.max(...xs), mean, sd,
    skewness: m2 > 0 ? m3 / Math.pow(m2, 1.5) : 0,
    integer: xs.every((x) => Number.isInteger(x)),
  };
}

const r4 = (x: number) => {
  // Arena ifadesinde anlamlı 4 basamak, nokta ondalık ayırıcı
  if (x === 0) return '0';
  const d = Math.max(0, 3 - Math.floor(Math.log10(Math.abs(x))));
  return String(Number(x.toFixed(Math.min(6, d))));
};

/* ───────── Parametre kestirimleri ───────── */

function gammaMle(xs: number[]) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const meanLog = xs.reduce((a, b) => a + Math.log(b), 0) / n;
  const s = Math.log(mean) - meanLog;
  let k = (3 - s + Math.sqrt((s - 3) ** 2 + 24 * s)) / (12 * s);
  for (let i = 0; i < 50; i++) {
    const f = Math.log(k) - digamma(k) - s;
    const df = 1 / k - trigamma(k);
    const step = f / df;
    k -= step;
    if (k <= 0) k = 1e-3;
    if (Math.abs(step) < 1e-12 * k) break;
  }
  return { shape: k, scale: mean / k };
}

function weibullMle(xs: number[]) {
  const n = xs.length;
  const logs = xs.map(Math.log);
  const meanLog = logs.reduce((a, b) => a + b, 0) / n;
  const sdLog = Math.sqrt(logs.reduce((a, b) => a + (b - meanLog) ** 2, 0) / n);
  let k = sdLog > 0 ? 1.2825 / sdLog : 1; // başlangıç: Gumbel momentleri
  for (let i = 0; i < 100; i++) {
    let s0 = 0, s1 = 0, s2 = 0;
    for (let j = 0; j < n; j++) {
      const xk = Math.pow(xs[j], k);
      s0 += xk;
      s1 += xk * logs[j];
      s2 += xk * logs[j] * logs[j];
    }
    const f = s1 / s0 - 1 / k - meanLog;
    const df = (s2 * s0 - s1 * s1) / (s0 * s0) + 1 / (k * k);
    const step = f / df;
    k -= step;
    if (k <= 0) k = 0.05;
    if (Math.abs(step) < 1e-12 * k) break;
  }
  const scale = Math.pow(xs.reduce((a, x) => a + Math.pow(x, k), 0) / n, 1 / k);
  return { shape: k, scale };
}

/* ───────── Uydurma ───────── */

interface Candidate {
  key: string;
  name: string;
  expr: string;
  params: Record<string, number>;
  nParams: number;
  cdf: (x: number) => number;
  pdf: (x: number) => number;
  discrete?: boolean;
}

function candidates(xs: number[], s: DataSummary): { list: Candidate[]; skipped: { name: string; reason: string }[] } {
  const list: Candidate[] = [];
  const skipped: { name: string; reason: string }[] = [];
  const positive = s.min > 0;
  const nonneg = s.min >= 0;

  // Normal
  list.push({
    key: 'NORM', name: 'Normal', expr: `NORM(${r4(s.mean)}, ${r4(s.sd)})`, params: { ortalama: s.mean, ss: s.sd }, nParams: 2,
    cdf: (x) => normalCdf((x - s.mean) / s.sd),
    pdf: (x) => Math.exp(-0.5 * ((x - s.mean) / s.sd) ** 2) / (s.sd * Math.sqrt(2 * Math.PI)),
  });

  // Düzgün
  const ua = s.min, ub = s.max;
  list.push({
    key: 'UNIF', name: 'Düzgün', expr: `UNIF(${r4(ua)}, ${r4(ub)})`, params: { min: ua, maks: ub }, nParams: 2,
    cdf: (x) => (x <= ua ? 0 : x >= ub ? 1 : (x - ua) / (ub - ua)),
    pdf: (x) => (x < ua || x > ub ? 0 : 1 / (ub - ua)),
  });

  // Üçgen (tepe momentlerden: ortalama = (a+c+b)/3)
  const ta = s.min, tb = s.max;
  const tc = Math.min(tb, Math.max(ta, 3 * s.mean - ta - tb));
  list.push({
    key: 'TRIA', name: 'Üçgen', expr: `TRIA(${r4(ta)}, ${r4(tc)}, ${r4(tb)})`, params: { min: ta, tepe: tc, maks: tb }, nParams: 3,
    cdf: (x) => {
      if (x <= ta) return 0;
      if (x >= tb) return 1;
      return x <= tc ? (x - ta) ** 2 / ((tb - ta) * (tc - ta || 1e-12)) : 1 - (tb - x) ** 2 / ((tb - ta) * (tb - tc || 1e-12));
    },
    pdf: (x) => {
      if (x < ta || x > tb) return 0;
      return x <= tc ? (2 * (x - ta)) / ((tb - ta) * (tc - ta || 1e-12)) : (2 * (tb - x)) / ((tb - ta) * (tb - tc || 1e-12));
    },
  });

  if (nonneg) {
    const m = s.mean;
    list.push({
      key: 'EXPO', name: 'Üstel', expr: `EXPO(${r4(m)})`, params: { ortalama: m }, nParams: 1,
      cdf: (x) => (x <= 0 ? 0 : 1 - Math.exp(-x / m)),
      pdf: (x) => (x < 0 ? 0 : Math.exp(-x / m) / m),
    });
  } else skipped.push({ name: 'Üstel', reason: 'veride negatif değer var' });

  if (positive) {
    const g = gammaMle(xs);
    list.push({
      key: 'GAMM', name: 'Gamma', expr: `GAMM(${r4(g.scale)}, ${r4(g.shape)})`, params: { 'ölçek β': g.scale, 'şekil α': g.shape }, nParams: 2,
      cdf: (x) => (x <= 0 ? 0 : gammaP(g.shape, x / g.scale)),
      pdf: (x) => (x <= 0 ? 0 : Math.exp((g.shape - 1) * Math.log(x) - x / g.scale - lnGamma(g.shape) - g.shape * Math.log(g.scale))),
    });
    const k = Math.max(1, Math.round(g.shape));
    const em = s.mean / k;
    list.push({
      key: 'ERLA', name: 'Erlang', expr: `ERLA(${r4(em)}, ${k})`, params: { 'üstel ort.': em, k }, nParams: 2,
      cdf: (x) => (x <= 0 ? 0 : gammaP(k, x / em)),
      pdf: (x) => (x <= 0 ? 0 : Math.exp((k - 1) * Math.log(x) - x / em - lnGamma(k) - k * Math.log(em))),
    });
    const w = weibullMle(xs);
    list.push({
      key: 'WEIB', name: 'Weibull', expr: `WEIB(${r4(w.scale)}, ${r4(w.shape)})`, params: { 'ölçek β': w.scale, 'şekil α': w.shape }, nParams: 2,
      cdf: (x) => (x <= 0 ? 0 : 1 - Math.exp(-Math.pow(x / w.scale, w.shape))),
      pdf: (x) => (x <= 0 ? 0 : (w.shape / w.scale) * Math.pow(x / w.scale, w.shape - 1) * Math.exp(-Math.pow(x / w.scale, w.shape))),
    });
    const logs = xs.map(Math.log);
    const mu = logs.reduce((a, b) => a + b, 0) / logs.length;
    const sg = Math.sqrt(logs.reduce((a, b) => a + (b - mu) ** 2, 0) / logs.length);
    const lm = Math.exp(mu + (sg * sg) / 2);
    const lsd = lm * Math.sqrt(Math.exp(sg * sg) - 1);
    list.push({
      key: 'LOGN', name: 'Lognormal', expr: `LOGN(${r4(lm)}, ${r4(lsd)})`, params: { ortalama: lm, ss: lsd }, nParams: 2,
      cdf: (x) => (x <= 0 ? 0 : normalCdf((Math.log(x) - mu) / sg)),
      pdf: (x) => (x <= 0 ? 0 : Math.exp(-0.5 * ((Math.log(x) - mu) / sg) ** 2) / (x * sg * Math.sqrt(2 * Math.PI))),
    });
  } else ['Gamma', 'Erlang', 'Weibull', 'Lognormal'].forEach((name) => skipped.push({ name, reason: 'sıfır veya negatif değer var' }));

  // Beta: [min, maks] aralığına ölçeklenmiş, momentler yöntemi
  if (s.max > s.min) {
    const pad = (s.max - s.min) * 0.001;
    const a = s.min - pad;
    const b = s.max + pad;
    const ys = xs.map((x) => (x - a) / (b - a));
    const m = ys.reduce((p, q) => p + q, 0) / ys.length;
    const v = ys.reduce((p, q) => p + (q - m) ** 2, 0) / (ys.length - 1);
    const common = (m * (1 - m)) / v - 1;
    if (common > 0) {
      const al = m * common;
      const be = (1 - m) * common;
      const lnB = lnGamma(al) + lnGamma(be) - lnGamma(al + be);
      list.push({
        key: 'BETA', name: 'Beta', expr: `${r4(a)} + ${r4(b - a)} * BETA(${r4(al)}, ${r4(be)})`, params: { alt: a, genişlik: b - a, 'α1': al, 'α2': be }, nParams: 4,
        cdf: (x) => betaI(al, be, Math.min(1, Math.max(0, (x - a) / (b - a)))),
        pdf: (x) => {
          const y = (x - a) / (b - a);
          if (y <= 0 || y >= 1) return 0;
          return Math.exp((al - 1) * Math.log(y) + (be - 1) * Math.log(1 - y) - lnB) / (b - a);
        },
      });
    } else skipped.push({ name: 'Beta', reason: 'varyans beta için çok büyük' });
  }

  // Poisson (yalnız negatif olmayan tamsayı verilerde)
  if (s.integer && nonneg) {
    const lam = s.mean;
    const pmf = (k: number) => (k < 0 || !Number.isInteger(k) ? 0 : Math.exp(k * Math.log(lam) - lam - lnGamma(k + 1)));
    list.push({
      key: 'POIS', name: 'Poisson', expr: `POIS(${r4(lam)})`, params: { ortalama: lam }, nParams: 1, discrete: true,
      cdf: (x) => (x < 0 ? 0 : 1 - gammaP(Math.floor(x) + 1, lam)),
      pdf: pmf,
    });
  }
  return { list, skipped };
}

/** Eşit genişlikli sınıflar; Arena gibi yaklaşık √n sınıf (5–40 arası). */
export function histogram(xs: number[], s: DataSummary, k?: number) {
  if (s.integer && s.max - s.min <= 40) {
    // Tamsayı veride her değer bir sınıf (k − 0,5, k + 0,5)
    const out: { from: number; to: number; count: number }[] = [];
    for (let v = s.min; v <= s.max; v++) out.push({ from: v - 0.5, to: v + 0.5, count: 0 });
    xs.forEach((x) => out[x - s.min].count++);
    return out;
  }
  const nb = k ?? Math.max(5, Math.min(40, Math.round(Math.sqrt(s.n))));
  const w = (s.max - s.min) / nb || 1;
  const out = Array.from({ length: nb }, (_, i) => ({ from: s.min + i * w, to: s.min + (i + 1) * w, count: 0 }));
  xs.forEach((x) => out[Math.min(nb - 1, Math.floor((x - s.min) / w))].count++);
  return out;
}

export function analyzeInput(xs: number[]): InputAnalysis {
  if (xs.length < 5) throw new Error('En az 5 veri gerekir (güvenilir uydurma için 50+ önerilir).');
  const s = summarizeData(xs);
  if (s.sd === 0) throw new Error('Tüm değerler aynı; sabit bir değer kullanın.');
  const bins = histogram(xs, s);
  const sorted = [...xs].sort((a, b) => a - b);
  const { list, skipped } = candidates(xs, s);

  const fits: FitResult[] = list.map((c) => {
    // Sınıf olasılıkları (ilk ve son sınıf kuyrukları da içerir)
    const probs = bins.map((b, i) => {
      const lo = i === 0 ? -Infinity : b.from;
      const hi = i === bins.length - 1 ? Infinity : b.to;
      return Math.max(0, (hi === Infinity ? 1 : c.cdf(hi)) - (lo === -Infinity ? 0 : c.cdf(lo)));
    });
    const squareError = bins.reduce((a, b, i) => a + (b.count / s.n - probs[i]) ** 2, 0);

    // Ki-kare: beklenen < 5 olan komşu sınıfları birleştir
    const merged: { o: number; e: number }[] = [];
    let acc = { o: 0, e: 0 };
    bins.forEach((b, i) => {
      acc.o += b.count;
      acc.e += probs[i] * s.n;
      if (acc.e >= 5) {
        merged.push(acc);
        acc = { o: 0, e: 0 };
      }
    });
    if (acc.e > 0 || acc.o > 0) {
      if (merged.length) {
        merged[merged.length - 1].o += acc.o;
        merged[merged.length - 1].e += acc.e;
      } else merged.push(acc);
    }
    const stat = merged.reduce((a, m) => a + (m.e > 0 ? (m.o - m.e) ** 2 / m.e : 0), 0);
    const df = merged.length - 1 - c.nParams;
    const chiP = df >= 1 ? chiSquareP(stat, df) : null;

    // Kolmogorov–Smirnov
    let d = 0;
    if (c.discrete) {
      // Kesikli dağılımda farklı değerler üzerinden
      const uniq = [...new Set(sorted)];
      let cnt = 0;
      uniq.forEach((v) => {
        const before = cnt / s.n;
        while (cnt < s.n && sorted[cnt] <= v) cnt++;
        const F = c.cdf(v);
        d = Math.max(d, Math.abs(cnt / s.n - F), Math.abs(before - c.cdf(v - 1)));
      });
    } else {
      sorted.forEach((x, i) => {
        const F = c.cdf(x);
        d = Math.max(d, Math.abs((i + 1) / s.n - F), Math.abs(F - i / s.n));
      });
    }
    const sq = Math.sqrt(s.n);
    const ksP = ksQ((sq + 0.12 + 0.11 / sq) * d);
    const accepted = ksP >= 0.05 && (chiP === null || chiP >= 0.05);
    return {
      key: c.key, name: c.name, expr: c.expr, params: c.params, nParams: c.nParams, cdf: c.cdf, pdf: c.pdf,
      discrete: !!c.discrete, squareError, chiSquare: { stat, df, p: chiP, bins: merged.length }, ks: { d, p: ksP }, accepted,
    };
  });
  fits.sort((a, b) => a.squareError - b.squareError);
  return { summary: s, bins, fits, skipped };
}
