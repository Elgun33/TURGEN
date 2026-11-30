/**
 * Analitik kuyruk modelleri (kararlı durum).
 * λ: varış hızı, μ: sunucu başına hizmet hızı, c: sunucu sayısı.
 * L: sistemdeki ortalama varlık, Lq: kuyruktaki ortalama varlık,
 * W: sistemde ortalama süre, Wq: kuyrukta ortalama bekleme, ρ: sunucu kullanım oranı.
 */

export interface QueueMetrics {
  model: string;
  stable: boolean;
  rho: number;
  L: number;
  Lq: number;
  W: number;
  Wq: number;
  /** Hiç varlık olmama olasılığı */
  P0: number;
  /** Gelen varlığın beklemek zorunda kalma olasılığı */
  Pwait: number;
  /** Sonlu kapasitede sisteme giremeyen oran */
  Pblock?: number;
  lambdaEff?: number;
  note?: string;
}

const unstable = (model: string, rho: number): QueueMetrics => ({
  model, stable: false, rho, L: Infinity, Lq: Infinity, W: Infinity, Wq: Infinity, P0: 0, Pwait: 1,
  note: 'ρ ≥ 1: varış hızı hizmet kapasitesini aşıyor, kuyruk sınırsız büyür.',
});

export function mm1(lambda: number, mu: number): QueueMetrics {
  const rho = lambda / mu;
  if (rho >= 1) return unstable('M/M/1', rho);
  return {
    model: 'M/M/1', stable: true, rho,
    L: rho / (1 - rho), Lq: (rho * rho) / (1 - rho), W: 1 / (mu - lambda), Wq: rho / (mu - lambda), P0: 1 - rho, Pwait: rho,
  };
}

/** Erlang C ile M/M/c */
export function mmc(lambda: number, mu: number, c: number): QueueMetrics {
  const a = lambda / mu;
  const rho = a / c;
  if (rho >= 1) return unstable(`M/M/${c}`, rho);
  let sum = 0;
  let term = 1; // a^n / n!
  for (let n = 0; n < c; n++) {
    if (n > 0) term *= a / n;
    sum += term;
  }
  const last = (term * a) / c / (1 - rho); // a^c / (c! (1-ρ))
  const P0 = 1 / (sum + last);
  const Pwait = last * P0;
  const Lq = (Pwait * rho) / (1 - rho);
  const Wq = Lq / lambda;
  const W = Wq + 1 / mu;
  return { model: `M/M/${c}`, stable: true, rho, L: lambda * W, Lq, W, Wq, P0, Pwait };
}

/** Pollaczek–Khinchine: M/G/1, hizmet süresi std. sapması sigma */
export function mg1(lambda: number, meanService: number, sigma: number): QueueMetrics {
  const mu = 1 / meanService;
  const rho = lambda * meanService;
  if (rho >= 1) return unstable('M/G/1', rho);
  const Lq = (lambda * lambda * sigma * sigma + rho * rho) / (2 * (1 - rho));
  const Wq = Lq / lambda;
  const W = Wq + 1 / mu;
  return { model: sigma === 0 ? 'M/D/1' : 'M/G/1', stable: true, rho, L: lambda * W, Lq, W, Wq, P0: 1 - rho, Pwait: rho };
}

/** Sonlu kapasiteli M/M/1/K (sistemde en fazla K varlık) */
export function mm1k(lambda: number, mu: number, K: number): QueueMetrics {
  const rho = lambda / mu;
  const probs: number[] = [];
  if (Math.abs(rho - 1) < 1e-12) for (let n = 0; n <= K; n++) probs.push(1 / (K + 1));
  else {
    const P0 = (1 - rho) / (1 - Math.pow(rho, K + 1));
    for (let n = 0; n <= K; n++) probs.push(P0 * Math.pow(rho, n));
  }
  const L = probs.reduce((s, p, n) => s + n * p, 0);
  const Pblock = probs[K];
  const lambdaEff = lambda * (1 - Pblock);
  const Lq = L - (1 - probs[0]);
  return {
    model: `M/M/1/${K}`, stable: true, rho: lambdaEff / mu, L, Lq, W: L / lambdaEff, Wq: Lq / lambdaEff,
    P0: probs[0], Pwait: 1 - probs[0], Pblock, lambdaEff,
  };
}

/** Allen–Cunneen yaklaşımı: G/G/c, ca² ve cs² varış ve hizmet sürelerinin değişkenlik katsayılarının kareleri */
export function ggc(lambda: number, mu: number, c: number, ca2: number, cs2: number): QueueMetrics {
  const base = mmc(lambda, mu, c);
  if (!base.stable) return { ...base, model: `G/G/${c}` };
  const Wq = base.Wq * ((ca2 + cs2) / 2);
  const W = Wq + 1 / mu;
  return {
    ...base, model: `G/G/${c} (yaklaşık)`, Wq, W, Lq: lambda * Wq, L: lambda * W,
    note: 'Allen–Cunneen yaklaşımı; özellikle yüksek kullanımda iyi sonuç verir.',
  };
}
