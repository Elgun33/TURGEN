/**
 * Malzeme taşıma (Arena Advanced Transfer): taşıyıcılar (Request / Transport / Free) ve konveyörler (Access / Convey / Exit).
 * Senaryolar elle hesaplanabilir sürelerle kurulmuştur.
 */
import type { FlowModule, SimModel } from './model';
import { runReplication, validateModel } from './sim';

const base = (modules: FlowModule[], extra: Partial<SimModel>, length = 100): SimModel => ({
  id: 't', name: 't', description: '', updatedAt: '', variables: [], resources: [], modules,
  run: { replications: 1, length, warmup: 0, timeUnit: 'dakika', seed: 1 }, ...extra,
});

/** A'dan B'ye forklift: mesafe 100, hız 50 → 2 dk */
function forklift(interarrival: string, max: number): SimModel {
  return base([
    { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Parça', interarrival, batchSize: '1', maxArrivals: max, firstCreation: '0', next: 'sa' },
    { kind: 'station', id: 'sa', name: 'A', next: 'rq' },
    { kind: 'request', id: 'rq', name: 'Forklift çağır', transporter: 'Forklift', rule: 'en-yakin', saveAttr: 'Birim', next: 'tr' },
    { kind: 'transport', id: 'tr', name: 'B\'ye taşı', transporter: 'Forklift', type: 'istasyon', destination: 'sb' },
    { kind: 'station', id: 'sb', name: 'B', next: 'fr' },
    { kind: 'free', id: 'fr', name: 'Forklifti bırak', transporter: 'Forklift', next: 'rec' },
    { kind: 'record', id: 'rec', name: 'Bitiş', type: 'ifade', value: 'TNOW', tallyName: 'Bitiş', next: 'd' },
    { kind: 'dispose', id: 'd', name: 'Çıkış' },
  ], {
    transporters: [{ id: 'f', name: 'Forklift', units: 1, velocity: 50, home: 'A' }],
    distances: [{ id: 'd1', from: 'A', to: 'B', distance: 100 }],
  }, 30);
}

describe('Taşıyıcılar', () => {
  it('model geçerli', () => expect(validateModel(forklift('10', 3)).errors).toEqual([]));

  it('boş birim geri döner: sistem süreleri 2, 4, 4 dk; kullanım 10/30', () => {
    const r = runReplication(forklift('10', 3), 0).result;
    expect(r.entities['Parça'].totalTime).toBeCloseTo(10 / 3, 9);
    expect(r.resources['Forklift'].utilization).toBeCloseTo(10 / 30, 9);
    expect(r.tallies['Bitiş'].max).toBeCloseTo(24, 9);
  });

  it('birim meşgulse varlık kuyrukta bekler (1 dk), sonra birim boş döner', () => {
    const r = runReplication(forklift('1', 2), 0).result;
    expect(r.tallies['Bitiş'].max).toBeCloseTo(6, 9); // 2'de serbest, 4'te A'da, 6'da B'de
    expect(r.queues['Forklift çağır.Queue'].waitMax).toBeCloseTo(1, 9);
  });

  it('doğrulama: tanımsız taşıyıcı, istasyon olmayan başlangıç, eksik mesafe çalışırken bildirilir', () => {
    const m = forklift('10', 3);
    expect(validateModel({ ...m, transporters: [] }).errors.some((e) => e.includes('taşıyıcı tanımlı değil'))).toBe(true);
    expect(validateModel({ ...m, transporters: [{ ...m.transporters![0], home: 'Depo' }] }).errors.some((e) => e.includes('"Depo"'))).toBe(true);
    expect(() => runReplication({ ...m, distances: [] }, 0)).toThrow(/mesafe tanımlı değil/);
  });
});

/** P → Q → R konveyörü: 10 + 10 uzunluk, hız 5/dk, hücre 1 → 20 hücre; yolculuk 4 dk */
function belt(batch: string, cells: string): SimModel {
  return base([
    { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Kutu', interarrival: '1000', batchSize: batch, maxArrivals: 0, firstCreation: '0', next: 'sp' },
    { kind: 'station', id: 'sp', name: 'P', next: 'ac' },
    { kind: 'access', id: 'ac', name: 'Banda bin', conveyor: 'Bant', cells, next: 'cv' },
    { kind: 'convey', id: 'cv', name: 'R\'ye git', conveyor: 'Bant', type: 'istasyon', destination: 'sr' },
    { kind: 'station', id: 'sr', name: 'R', next: 'ex' },
    { kind: 'exit', id: 'ex', name: 'Banttan in', conveyor: 'Bant', next: 'rec' },
    { kind: 'record', id: 'rec', name: 'Bitiş', type: 'ifade', value: 'TNOW', tallyName: 'Bitiş', next: 'd' },
    { kind: 'dispose', id: 'd', name: 'Çıkış' },
    { kind: 'station', id: 'sq', name: 'Q', next: 'd' },
  ], {
    conveyors: [{ id: 'b', name: 'Bant', velocity: 5, cellSize: 1, type: 'birikimli', segments: [{ from: 'P', to: 'Q', length: 10 }, { from: 'Q', to: 'R', length: 10 }] }],
  }, 50);
}

describe('Konveyörler', () => {
  it('model geçerli (ara istasyon Q yalnız konum için)', () => expect(validateModel(belt('1', '1')).errors).toEqual([]));

  it('yolculuk süresi = yol / hız (20 / 5 = 4 dk)', () => {
    const r = runReplication(belt('1', '1'), 0).result;
    expect(r.tallies['Bitiş'].max).toBeCloseTo(4, 9);
    expect(r.entities['Kutu'].times.Transfer).toBeCloseTo(4, 9);
  });

  it('aynı anda gelen ikinci kutu, birincinin boyu kadar (2 hücre / 5 = 0,4 dk) sonra biner', () => {
    const r = runReplication(belt('2', '2'), 0).result;
    expect(r.tallies['Bitiş'].min).toBeCloseTo(4, 9);
    expect(r.tallies['Bitiş'].max).toBeCloseTo(4.4, 9);
  });

  it('hücre yetmezse beklenir: 8 hücrelik üç kutu (24 > 20), üçüncüsü ilki inince biner ve 8. dakikada varır', () => {
    const r = runReplication(belt('3', '8'), 0).result;
    expect(r.tallies['Bitiş'].max).toBeCloseTo(8, 9);
    expect(r.queues['Banda bin.Queue'].waitMax).toBeCloseTo(4, 9);
  });

  it('tek yönlü bantta geri gidilemez; bölümler ardışık olmalı', () => {
    const m = belt('1', '1');
    m.conveyors![0].segments = [{ from: 'R', to: 'Q', length: 10 }, { from: 'Q', to: 'P', length: 10 }];
    expect(() => runReplication(m, 0)).toThrow(/geri yönde/);
    m.conveyors![0].segments = [{ from: 'P', to: 'Q', length: 10 }, { from: 'R', to: 'P', length: 10 }];
    expect(validateModel(m).errors.some((e) => e.includes('ardışık'))).toBe(true);
  });
});
