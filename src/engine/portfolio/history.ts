/**
 * Geçmiş fiyat verisinden getiri, oynaklık, korelasyon ve düşüş istatistikleri.
 * Girdi: ilk sütun tarih, diğer sütunlar varlık fiyatları (başlık satırında varlık adları).
 * Dönem sıklığı tarihler arası medyan gün farkından bulunur (günlük ≈ 252, haftalık 52, aylık 12 dönem/yıl).
 *
 *   basit getiri rₜ = Pₜ / Pₜ₋₁ − 1
 *   yıllık ortalama getiri = (1 + ortalama dönemsel getiri)^k − 1 (aritmetik ortalamadan),
 *   yıllık bileşik (geometrik) getiri = (P_son / P_ilk)^(1/yıl) − 1
 *   yıllık oynaklık = σ(rₜ) · √k
 *   en büyük düşüş = maks (zirve − dip) / zirve
 */

export interface PriceSeries {
  dates: number[];
  names: string[];
  /** prices[i][j]: i. tarih, j. varlık */
  prices: (number | null)[][];
}

export interface AssetStats {
  name: string;
  observations: number;
  periodicMean: number;
  annualMean: number;
  annualGeometric: number;
  annualVol: number;
  maxDrawdown: number;
  first: number;
  last: number;
}

export interface HistoryStats {
  periodsPerYear: number;
  frequency: string;
  years: number;
  assets: AssetStats[];
  correlation: number[][];
}

function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  if (!t) return null;
  const norm = t.includes(',') && (!t.includes('.') || t.lastIndexOf(',') > t.lastIndexOf('.')) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const v = Number(norm);
  return isFinite(v) ? v : null;
}

function parseDateAny(s: string): number | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(t);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  return null;
}

export function parsePriceTable(text: string): { series: PriceSeries; errors: string[] } {
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 3) return { series: { dates: [], names: [], prices: [] }, errors: ['En az başlık + 2 fiyat satırı gerekir.'] };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const header = lines[0].split(sep).map((x) => x.trim());
  const names = header.slice(1);
  const rows: { d: number; p: (number | null)[] }[] = [];
  lines.slice(1).forEach((l, k) => {
    const c = l.split(sep);
    const d = parseDateAny(c[0] ?? '');
    if (d === null) { errors.push(`Satır ${k + 2}: tarih okunamadı ("${c[0]}")`); return; }
    rows.push({ d, p: names.map((_, j) => parseNum(c[j + 1] ?? '')) });
  });
  rows.sort((a, b) => a.d - b.d);
  return { series: { dates: rows.map((r) => r.d), names, prices: rows.map((r) => r.p) }, errors };
}

export function historyStats(s: PriceSeries): HistoryStats {
  const gaps = s.dates.slice(1).map((d, i) => (d - s.dates[i]) / 86400000).sort((a, b) => a - b);
  const med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 1;
  const [k, frequency] = med <= 4 ? [252, 'günlük'] : med <= 10 ? [52, 'haftalık'] : med <= 45 ? [12, 'aylık'] : med <= 120 ? [4, 'çeyreklik'] : [1, 'yıllık'];
  const years = s.dates.length > 1 ? (s.dates[s.dates.length - 1] - s.dates[0]) / (365.25 * 86400000) : 0;

  // Varlık başına getiri serisi (eksik fiyatlı dönemler atlanır)
  const rets: (number | null)[][] = s.names.map((_, j) =>
    s.prices.slice(1).map((row, i) => {
      const a = s.prices[i][j];
      const b = row[j];
      return a && b ? b / a - 1 : null;
    }),
  );
  const assets: AssetStats[] = s.names.map((name, j) => {
    const r = rets[j].filter((x): x is number => x !== null);
    const n = r.length;
    const mean = n ? r.reduce((a, b) => a + b, 0) / n : NaN;
    const sd = n > 1 ? Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
    const ps = s.prices.map((row) => row[j]).filter((x): x is number => x !== null && x > 0);
    let peak = -Infinity;
    let mdd = 0;
    ps.forEach((p) => { peak = Math.max(peak, p); mdd = Math.max(mdd, (peak - p) / peak); });
    const first = ps[0] ?? NaN;
    const last = ps[ps.length - 1] ?? NaN;
    return {
      name, observations: n, periodicMean: mean,
      annualMean: Math.pow(1 + mean, k) - 1,
      annualGeometric: years > 0 ? Math.pow(last / first, 1 / years) - 1 : NaN,
      annualVol: sd * Math.sqrt(k),
      maxDrawdown: mdd, first, last,
    };
  });
  const correlation = s.names.map((_, a) => s.names.map((__, b) => {
    if (a === b) return 1;
    const pairs = rets[a].map((x, i) => [x, rets[b][i]] as const).filter(([x, y]) => x !== null && y !== null) as [number, number][];
    const n = pairs.length;
    if (n < 3) return 0;
    const mx = pairs.reduce((s2, p) => s2 + p[0], 0) / n;
    const my = pairs.reduce((s2, p) => s2 + p[1], 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    pairs.forEach(([x, y]) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; });
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  }));
  return { periodsPerYear: k, frequency, years, assets, correlation };
}
