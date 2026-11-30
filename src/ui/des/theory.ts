import { CreateModule, ggc, mg1, mmc, ProcessModule, QueueMetrics, SimModel } from '../../engine/des';

/** Basit dağılım ifadelerinin ortalama ve varyansı (teorik karşılaştırma için). */
export function moments(src: string): { mean: number; variance: number; expo: boolean } | null {
  const s = src.replace(/\s/g, '').toUpperCase();
  const num = Number(s);
  if (s !== '' && isFinite(num)) return { mean: num, variance: 0, expo: false };
  const m = /^([A-Z]+)\(([^()]*)\)$/.exec(s);
  if (!m) return null;
  const a = m[2].split(',').map(Number);
  if (a.some((x) => !isFinite(x))) return null;
  switch (m[1]) {
    case 'EXPO': return { mean: a[0], variance: a[0] ** 2, expo: true };
    case 'TRIA': { const [lo, c, hi] = a; return { mean: (lo + c + hi) / 3, variance: (lo * lo + c * c + hi * hi - lo * c - lo * hi - c * hi) / 18, expo: false }; }
    case 'UNIF': return { mean: (a[0] + a[1]) / 2, variance: (a[1] - a[0]) ** 2 / 12, expo: false };
    case 'NORM': return { mean: a[0], variance: a[1] ** 2, expo: false };
    case 'ERLA': return { mean: a[0] * a[1], variance: a[1] * a[0] ** 2, expo: a[1] === 1 };
    case 'GAMM': return { mean: a[0] * a[1], variance: a[1] * a[0] ** 2, expo: a[1] === 1 };
    case 'LOGN': return { mean: a[0], variance: a[1] ** 2, expo: false };
    default: return null;
  }
}

export interface TheoryMatch {
  metrics: QueueMetrics;
  queue: string;
  resource: string;
  exact: boolean;
}

/**
 * Model "Create → Process (tek kaynak) → Dispose" yapısındaysa analitik kuyruk sonucunu hesaplar.
 * Poisson varışlı tek sunucuda M/G/1 kesin; çok sunucuda üstel hizmette M/M/c kesin, diğerlerinde G/G/c yaklaşık.
 */
export function theoryFor(model: SimModel): TheoryMatch | null {
  const creates = model.modules.filter((m): m is CreateModule => m.kind === 'create');
  const procs = model.modules.filter((m): m is ProcessModule => m.kind === 'process');
  if (creates.length !== 1 || procs.length !== 1 || model.modules.length !== 3) return null;
  const c = creates[0];
  const p = procs[0];
  if (p.action !== 'seize-delay-release' || p.resources.length !== 1 || p.resources[0].quantity !== 1) return null;
  // Zamana bağlı varış hızında kararlı durum formülleri geçerli değildir
  if (c.batchSize.trim() !== '1' || c.maxArrivals > 0 || c.arrivalType === 'cizelge') return null;
  if (c.next !== p.id) return null;
  const res = model.resources.find((r) => r.name === p.resources[0].resource);
  const ia = moments(c.interarrival);
  const sv = moments(p.delay);
  if (!res || !ia || !sv || ia.mean <= 0 || sv.mean <= 0) return null;
  const lambda = 1 / ia.mean;
  const mu = 1 / sv.mean;
  const k = res.capacity;
  const ca2 = ia.variance / ia.mean ** 2;
  const cs2 = sv.variance / sv.mean ** 2;
  let metrics: QueueMetrics;
  let exact: boolean;
  if (ia.expo && k === 1) { metrics = mg1(lambda, sv.mean, Math.sqrt(sv.variance)); exact = true; }
  else if (ia.expo && sv.expo) { metrics = mmc(lambda, mu, k); exact = true; }
  else { metrics = ggc(lambda, mu, k, ca2, cs2); exact = false; }
  return { metrics, queue: `${p.name}.Queue`, resource: res.name, exact };
}
