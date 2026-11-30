/**
 * Optimizasyon: M/M/c veznedar sayısı. λ = 1/dk, ortalama hizmet 3 dk.
 * Kuyruk teorisi (Erlang C): c = 4 → Wq ≈ 1,53 dk; c = 5 → Wq ≈ 0,35 dk.
 * "Wq ≤ 1 dk, veznedar maliyeti en küçük" → en iyi c = 5 (bağımsız el hesabı ile aynı).
 */
import type { SimModel } from './model';
import { optimizeAll, OptSpec } from './optimizer';
import { mmc } from './queueing';
import { mulberry32 } from './sim';
import { chain, create, dispose, process } from './templates';

const bank = (): SimModel => ({
  id: 'b', name: 'b', description: '',
  modules: chain(
    create({ name: 'C', entityType: 'M', interarrival: 'EXPO(1)' }),
    process({ name: 'Vezne', resources: [{ resource: 'Veznedar', quantity: 1 }], delay: 'EXPO(3)' }),
    dispose('D'),
  ),
  resources: [{ id: 'r', name: 'Veznedar', capacity: 4, busyCost: 0, idleCost: 0 }],
  variables: [{ id: 'x', name: 'X', initial: 0 }],
  run: { replications: 5, length: 6000, warmup: 600, timeUnit: 'dakika', seed: 3 }, updatedAt: '',
});

const spec = (maxEvals: number, withX = false): OptSpec => ({
  vars: [
    { kind: 'kapasite', name: 'Veznedar', lo: 1, hi: withX ? 15 : 8, step: 1, cost: 10 },
    ...(withX ? [{ kind: 'degisken' as const, name: 'X', lo: 0, hi: 20, step: 1, cost: 1 }] : []),
  ],
  objective: { stat: 'Ortalama sistemde kalma süresi', item: 'Sistem', goal: 'min', weight: 0 },
  constraints: [{ stat: 'Bekleme süresi', item: 'Vezne.Queue', op: '<=', value: 1 }],
  maxEvals,
});

describe('Benzetim optimizasyonu', () => {
  it('teori: c = 4 kısıtı ihlal eder, c = 5 sağlar', () => {
    expect(mmc(1, 1 / 3, 4).Wq).toBeGreaterThan(1.4);
    expect(mmc(1, 1 / 3, 5).Wq).toBeLessThan(0.4);
  });
  it('tam sayım: en iyi veznedar sayısı 5; 1–3 kararsız/uygunsuz', () => {
    const r = optimizeAll(bank(), spec(50), [4]);
    expect(r.method).toBe('tam-sayim');
    expect(r.evals.length).toBe(8);
    expect(r.best!.x).toEqual([5]);
    expect(r.best!.feasible).toBe(true);
    expect(r.best!.objective).toBeCloseTo(50, 9); // ağırlık 0 → yalnız maliyet 5 × 10
    expect(r.evals.find((e) => e.x[0] === 4)!.feasible).toBe(false);
  });
  it('komşuluk araması (16 × 21 = 336 nokta, 40 değerlendirme): aynı en iyi (c = 5, X = 0)', () => {
    const r = optimizeAll(bank(), spec(40, true), [2, 10], mulberry32(9));
    expect(r.method).toBe('komsuluk');
    expect(r.evals.length).toBeLessThanOrEqual(40);
    expect(r.best!.x).toEqual([5, 0]);
  });
});
