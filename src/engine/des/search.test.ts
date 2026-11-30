/**
 * Search / Remove (kuyrukta arama ve çıkarma) ve PickStation (en uygun istasyonu seçme).
 */
import type { FlowModule, SimModel } from './model';
import { runReplication, validateModel } from './sim';

const base = (modules: FlowModule[], extra: Partial<SimModel> = {}): SimModel => ({
  id: 't', name: 't', description: '', updatedAt: '', variables: [], resources: [], modules,
  run: { replications: 1, length: 100, warmup: 0, timeUnit: 'dakika', seed: 1 }, ...extra,
});

function searchModel(cond: string): SimModel {
  return base([
    { kind: 'create', id: 'c', name: 'Parça gelişi', entityType: 'Parça', interarrival: '1', batchSize: '1', maxArrivals: 4, firstCreation: '0', next: 'a' },
    { kind: 'assign', id: 'a', name: 'Tip ver', assignments: [{ type: 'oznitelik', name: 'Tip', value: 'MOD(Entity.SerialNumber, 2) + 1' }], next: 'h' },
    { kind: 'hold', id: 'h', name: 'Bekle', type: 'sinyal', signal: '99', condition: '', limit: '', next: 'd' },
    { kind: 'create', id: 'k', name: 'Kontrol', entityType: 'Kontrol', interarrival: '1000', batchSize: '1', maxArrivals: 1, firstCreation: '10', next: 's' },
    { kind: 'search', id: 's', name: 'Tip 1 ara', queue: 'Bekle.Queue', condition: cond, saveVar: 'J', next: 'r', elseNext: 'nf' },
    { kind: 'remove', id: 'r', name: 'Çıkar', queue: 'Bekle.Queue', rank: 'J', next: 'kd', removedNext: 'rc' },
    { kind: 'record', id: 'rc', name: 'Say', type: 'sayac', value: '1', tallyName: 'Çıkarılan', next: 'rt' },
    { kind: 'record', id: 'rt', name: 'Bekleme', type: 'ifade', value: 'TNOW - Entity.CreateTime', tallyName: 'Çıkarılanın beklemesi', next: 'd' },
    { kind: 'record', id: 'nf', name: 'Bulunamadı', type: 'sayac', value: '1', tallyName: 'Bulunamadı', next: 'kd' },
    { kind: 'dispose', id: 'kd', name: 'Kontrol çık' },
    { kind: 'dispose', id: 'd', name: 'Çıkış' },
  ] as FlowModule[], { statistics: [{ id: 'o', name: 'J', type: 'cikti', expression: 'J' }] });
}

describe('Search / Remove', () => {
  it('model geçerli', () => expect(validateModel(searchModel('Tip == 1')).errors).toEqual([]));

  it('koşulu sağlayan ilk varlık bulunur (2. sıra) ve kuyruktan çıkarılıp ayrı yola gider', () => {
    const r = runReplication(searchModel('Tip == 1'), 0).result;
    // Sıra numaraları 1,2,3,4 → Tip 2,1,2,1: ilk Tip 1 kuyruğun 2. sırasında
    expect(r.userStats['J|out'].value).toBe(2);
    expect(r.counters['Çıkarılan']).toBe(1);
    // Çıkarılan varlık 1. dakikada gelmişti, 10'da çıkarıldı
    expect(r.tallies['Çıkarılanın beklemesi'].mean).toBeCloseTo(9, 9);
    expect(r.queues['Bekle.Queue'].count).toBe(1);
  });

  it('bulunamazsa değişken 0 olur ve "bulunamadı" çıkışına gidilir', () => {
    const r = runReplication(searchModel('Tip == 3'), 0).result;
    expect(r.userStats['J|out'].value).toBe(0);
    expect(r.counters['Bulunamadı']).toBe(1);
    expect(r.counters['Çıkarılan']).toBe(0);
  });

  it('geçersiz sıra anlaşılır hata verir', () => {
    const m = searchModel('Tip == 1');
    (m.modules[5] as Extract<FlowModule, { kind: 'remove' }>).rank = '9';
    expect(() => runReplication(m, 0)).toThrow(/9\. sırada varlık yok/);
  });
});

describe('PickStation', () => {
  const model = (rule: 'min' | 'max') => base([
    { kind: 'create', id: 'c', name: 'Geliş', entityType: 'İş', interarrival: '1', batchSize: '1', maxArrivals: 4, firstCreation: '0', next: 'ps' },
    {
      kind: 'pickstation', id: 'ps', name: 'Hücre seç', rule, transfer: 'baglanti', duration: '0',
      candidates: [{ station: 'sa', expr: 'NQ(İşlem A.Queue) + NR(Makine A)' }, { station: 'sb', expr: 'NQ(İşlem B.Queue) + NR(Makine B)' }],
    },
    { kind: 'station', id: 'sa', name: 'Hücre A', next: 'pa' },
    { kind: 'process', id: 'pa', name: 'İşlem A', action: 'seize-delay-release', priority: 2, resources: [{ resource: 'Makine A', quantity: 1 }], delay: '10', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
    { kind: 'station', id: 'sb', name: 'Hücre B', next: 'pb' },
    { kind: 'process', id: 'pb', name: 'İşlem B', action: 'seize-delay-release', priority: 2, resources: [{ resource: 'Makine B', quantity: 1 }], delay: '10', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
    { kind: 'dispose', id: 'd', name: 'Çıkış' },
  ] as FlowModule[], {
    resources: [
      { id: 'a', name: 'Makine A', capacity: 1, busyCost: 0, idleCost: 0 },
      { id: 'b', name: 'Makine B', capacity: 1, busyCost: 0, idleCost: 0 },
    ],
  });

  it('en az yüklü hücre seçilir: işler sırayla A, B, A, B', () => {
    const m = model('min');
    expect(validateModel(m).errors).toEqual([]);
    const r = runReplication(m, 0).result;
    expect(r.resources['Makine A'].numberSeized).toBe(2);
    expect(r.resources['Makine B'].numberSeized).toBe(2);
  });

  it('en büyük kuralı: hep aynı (yüklü) hücre seçilir', () => {
    const r = runReplication(model('max'), 0).result;
    expect(r.resources['Makine A'].numberSeized).toBe(4);
    expect(r.resources['Makine B'].numberSeized).toBe(0);
  });
});
