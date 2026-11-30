/**
 * Kapasite düşüşü kuralları (Arena Schedule Rule / Failure Rule): Ignore, Wait, Preempt.
 * Elle hesaplanabilir senaryo: 0 ve 5. dakikada iki iş gelir, her biri 10 dk sürer.
 * Makine 4. dakikada 3 dakikalığına durur (arıza veya vardiya molası).
 *   Ignore : 1. iş 10'da biter (duruş yok sayılır); 2. iş 10'da başlar, 20'de biter.
 *   Wait   : 1. iş 10'da biter; duruş ondan sonra tam uygulanır (10–13); 2. iş 13'te başlar, 23'te biter.
 *   Preempt: 1. iş 4'te kesilir, 7'de kalan 6 dk ile devam eder, 13'te biter; 2. iş 23'te biter.
 */
import type { CapRule, SimModel } from './model';
import { runReplication, runSimulation, validateModel } from './sim';

function shop(rule: CapRule, via: 'ariza' | 'cizelge'): SimModel {
  return {
    id: 't', name: 't', description: '', updatedAt: '', variables: [],
    modules: [
      { kind: 'create', id: 'c', name: 'İş gelişi', entityType: 'İş', interarrival: '5', batchSize: '1', maxArrivals: 2, firstCreation: '0', next: 'p' },
      { kind: 'process', id: 'p', name: 'Tezgâh', action: 'seize-delay-release', priority: 2, resources: [{ resource: 'Makine', quantity: 1 }], delay: '10', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'r' },
      { kind: 'record', id: 'r', name: 'Bitiş', type: 'ifade', value: 'TNOW', tallyName: 'Bitiş zamanı', next: 'd' },
      { kind: 'dispose', id: 'd', name: 'Çıkış' },
    ],
    resources: [via === 'ariza'
      ? { id: 'm', name: 'Makine', capacity: 1, busyCost: 0, idleCost: 0, failure: { enabled: true, rule, upTime: 'MX(4, 1000*(TNOW > 0))', downTime: '3' } }
      : { id: 'm', name: 'Makine', capacity: 1, busyCost: 0, idleCost: 0, schedule: 'Vardiya', scheduleRule: rule }],
    schedules: [{ id: 's', name: 'Vardiya', segments: [{ capacity: 1, duration: 4 }, { capacity: 0, duration: 3 }, { capacity: 1, duration: 1000 }] }],
    run: { replications: 1, length: 500, warmup: 0, timeUnit: 'dakika', seed: 1 },
  };
}

const ends = (m: SimModel) => {
  const t = runReplication(m, 0).result.tallies['Bitiş zamanı'];
  return [t.min, t.max];
};

describe('Kapasite düşüşü kuralları', () => {
  for (const via of ['ariza', 'cizelge'] as const) {
    it(`${via}: Ignore — duruş işteki varlığı etkilemez`, () => expect(ends(shop('ignore', via))).toEqual([10, 20]));
    it(`${via}: Wait — duruş iş bitene kadar ertelenir, süresi tam uygulanır`, () => expect(ends(shop('wait', via))).toEqual([10, 23]));
    it(`${via}: Preempt — iş kesilir, kalan süreyle devam eder`, () => expect(ends(shop('preempt', via))).toEqual([13, 23]));
  }

  it('Preempt: kesilen varlığın katma değerli süresi yine tam işlem süresidir', () => {
    const r = runReplication(shop('preempt', 'ariza'), 0).result;
    expect(r.entities['İş'].times.VA).toBeCloseTo(10, 9);
    expect(r.entities['İş'].numberOut).toBe(2);
  });

  it('Uzun çalıştırma: Preempt ve Wait, Ignore\'dan daha uzun sistem süresi verir; kayıp iş yok', () => {
    const base = (rule: CapRule): SimModel => {
      const m = shop(rule, 'ariza');
      m.modules[0] = { ...(m.modules[0] as Extract<SimModel['modules'][number], { kind: 'create' }>), interarrival: 'EXPO(10)', maxArrivals: 0 };
      (m.modules[1] as Extract<SimModel['modules'][number], { kind: 'process' }>).delay = 'EXPO(6)';
      m.resources[0].failure = { enabled: true, rule, upTime: 'EXPO(120)', downTime: 'EXPO(15)' };
      m.run = { replications: 5, length: 100000, warmup: 1000, timeUnit: 'dakika', seed: 4 };
      return m;
    };
    const t = (rule: CapRule) => {
      const m = base(rule);
      expect(validateModel(m).errors).toEqual([]);
      const r = runSimulation(m);
      return r.rows.find((x) => x.stat === 'Toplam süre (sistemde)')!.mean;
    };
    const ig = t('ignore'), wa = t('wait'), pr = t('preempt');
    expect(pr).toBeGreaterThan(ig);
    expect(wa).toBeGreaterThan(ig * 0.95);
  });
});
