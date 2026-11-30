/**
 * Ortalama–varyans portföy analizi (Markowitz), açığa satış yok (ağırlıklar ≥ 0, toplam 1).
 *
 *   μₚ = wᵀμ,   σₚ² = wᵀΣw,   Σᵢⱼ = ρᵢⱼ σᵢ σⱼ
 *   Sharpe = (μₚ − r_f) / σₚ
 *   Parametrik VaR (%95, 1 yıl) = −(μₚ − 1,645 σₚ) × portföy değeri
 * En düşük varyans ve etkin sınır, simpleks üzerinde izdüşümlü gradyan yöntemiyle çözülür.
 */

export interface Asset {
  name: string;
  /** Beklenen yıllık getiri */
  mu: number;
  /** Yıllık oynaklık (standart sapma) */
  sigma: number;
}

export function covariance(assets: Asset[], corr: number[][]): number[][] {
  return assets.map((a, i) => assets.map((b, j) => (i === j ? 1 : corr[i]?.[j] ?? 0) * a.sigma * b.sigma));
}

export function portfolioStats(w: number[], assets: Asset[], cov: number[][], rf = 0) {
  const mu = w.reduce((s, wi, i) => s + wi * assets[i].mu, 0);
  let v = 0;
  for (let i = 0; i < w.length; i++) for (let j = 0; j < w.length; j++) v += w[i] * w[j] * cov[i][j];
  const sigma = Math.sqrt(Math.max(0, v));
  return { mu, sigma, sharpe: sigma > 0 ? (mu - rf) / sigma : null };
}

/** Bir vektörün olasılık simpleksine (wᵢ ≥ 0, Σwᵢ = 1) Öklid izdüşümü */
export function projectSimplex(v: number[]): number[] {
  const u = [...v].sort((a, b) => b - a);
  let css = 0;
  let theta = 0;
  for (let i = 0; i < u.length; i++) {
    css += u[i];
    const t = (css - 1) / (i + 1);
    if (u[i] - t > 0) theta = t;
  }
  return v.map((x) => Math.max(0, x - theta));
}

/** min wᵀΣw − λ·wᵀμ  (λ = 0 → en düşük varyans) */
function solve(assets: Asset[], cov: number[][], lambda: number, iters = 4000): number[] {
  const n = assets.length;
  let w = Array(n).fill(1 / n);
  const L = 2 * Math.max(...cov.map((row) => row.reduce((s, x) => s + Math.abs(x), 0))) || 1;
  const step = 1 / L;
  for (let it = 0; it < iters; it++) {
    const g = cov.map((row, i) => 2 * row.reduce((s, c, j) => s + c * w[j], 0) - lambda * assets[i].mu);
    const nw = projectSimplex(w.map((wi, i) => wi - step * g[i]));
    const diff = nw.reduce((s, x, i) => s + Math.abs(x - w[i]), 0);
    w = nw;
    if (diff < 1e-12) break;
  }
  return w;
}

export function minVariance(assets: Asset[], cov: number[][]) {
  return solve(assets, cov, 0);
}

export interface FrontierPoint {
  w: number[];
  mu: number;
  sigma: number;
}

/** Etkin sınır: farklı risk iştahları (λ) için çözümler */
export function efficientFrontier(assets: Asset[], cov: number[][], points = 30): FrontierPoint[] {
  const maxMu = Math.max(...assets.map((a) => a.mu));
  const out: FrontierPoint[] = [];
  const scale = Math.max(1e-6, ...cov.map((r, i) => r[i]));
  for (let k = 0; k < points; k++) {
    const lambda = (Math.pow(k / (points - 1), 2) * 40 * scale) / Math.max(1e-6, Math.abs(maxMu));
    const w = solve(assets, cov, lambda, 2500);
    const s = portfolioStats(w, assets, cov);
    if (!out.some((p) => Math.abs(p.mu - s.mu) < 1e-6 && Math.abs(p.sigma - s.sigma) < 1e-6)) out.push({ w, mu: s.mu, sigma: s.sigma });
  }
  // En yüksek getirili tek varlık noktasını ekle (sınırın üst ucu)
  const top = assets.reduce((b, a, i) => (a.mu > assets[b].mu ? i : b), 0);
  const wTop = assets.map((_, i) => (i === top ? 1 : 0));
  const sTop = portfolioStats(wTop, assets, cov);
  out.push({ w: wTop, mu: sTop.mu, sigma: sTop.sigma });
  return out.sort((a, b) => a.sigma - b.sigma);
}

/** En yüksek Sharpe oranlı portföy: etkin sınır boyunca arama + yerel iyileştirme */
export function maxSharpe(assets: Asset[], cov: number[][], rf: number) {
  const front = efficientFrontier(assets, cov, 60);
  let best = front[0];
  let bestS = -Infinity;
  for (const p of front) {
    const s = p.sigma > 0 ? (p.mu - rf) / p.sigma : -Infinity;
    if (s > bestS) { bestS = s; best = p; }
  }
  // Yerel iyileştirme: izdüşümlü gradyan ile Sharpe'ı artır
  let w = best.w;
  for (let it = 0; it < 3000; it++) {
    const { mu, sigma } = portfolioStats(w, assets, cov);
    if (sigma <= 0) break;
    const sw = cov.map((row) => row.reduce((s, c, j) => s + c * w[j], 0));
    const g = assets.map((a, i) => (a.mu * sigma - (mu - rf) * (sw[i] / sigma)) / (sigma * sigma));
    const nw = projectSimplex(w.map((wi, i) => wi + 0.002 * g[i]));
    const ns = portfolioStats(nw, assets, cov, rf).sharpe ?? -Infinity;
    if (ns <= bestS + 1e-14) break;
    bestS = ns;
    w = nw;
  }
  return w;
}

export const Z95 = 1.6448536;

export function parametricVaR(mu: number, sigma: number, value: number, z = Z95) {
  return Math.max(0, -(mu - z * sigma)) * value;
}
