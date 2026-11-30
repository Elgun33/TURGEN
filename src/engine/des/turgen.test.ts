/**
 * TÜRGEN düzeltmeleri için testler (test raporundaki hatalar):
 *  - tanımsız adlar artık hata veriyor (önceden sessizce 0'dı)
 *  - Entity.SerialNumber ve Entity.CreateTime yerleşik adları
 *  - negatif süreler sayılıyor ve uyarı veriliyor
 *  - kararlı olmayan sistem uyarısı
 *  - ifade tipindeki Record sonuçları zaman birimi taşımıyor
 *  - uzun kuyruklar (Deque) doğrusal zamanda işleniyor
 */
import type { SimModel } from './model';
import { runSimulation, validateModel } from './sim';
import { Deque } from './stats';

const mm1 = (delay: string, extra: Partial<SimModel> = {}, ia = 'EXPO(5)'): SimModel => ({
  id: 't', name: 't', description: '', variables: [], updatedAt: '',
  resources: [{ id: 'r', name: 'Sunucu', capacity: 1, busyCost: 0, idleCost: 0 }],
  run: { replications: 2, length: 2000, warmup: 0, timeUnit: 'dakika', seed: 1 },
  modules: [
    { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Müşteri', interarrival: ia, batchSize: '1', maxArrivals: 0, firstCreation: '0', next: 'p' },
    { kind: 'process', id: 'p', name: 'Hizmet', action: 'seize-delay-release', priority: 2, resources: [{ resource: 'Sunucu', quantity: 1 }], delay, allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
    { kind: 'dispose', id: 'd', name: 'Çıkış' },
  ],
  ...extra,
} as SimModel);

describe('Tanımsız adlar', () => {
  it('yazım hatalı ad hata verir ve en yakın adı önerir', () => {
    const m = mm1('IslemSuresi', { variables: [{ name: 'IslemSüresi', initial: 3 }] } as Partial<SimModel>);
    const v = validateModel(m);
    expect(v.errors.length).toBe(1);
    expect(v.errors[0]).toMatch('"IslemSuresi" tanımlı değil');
    expect(v.errors[0]).toMatch('"IslemSüresi"');
  });
  it('tanımlı değişken ve yerleşik adlar hata vermez', () => {
    expect(validateModel(mm1('Sure', { variables: [{ name: 'Sure', initial: 3 }] } as Partial<SimModel>)).errors).toEqual([]);
    expect(validateModel(mm1('1 + 0*Entity.SerialNumber + 0*Entity.CreateTime')).errors).toEqual([]);
  });
  it('Entity.SerialNumber varlık numarasını verir', () => {
    // Süre = sıra no (1, 2, 3 …); 3 varlık, aralık 100 → ortalama süre 2
    const m = mm1('Entity.SerialNumber', { run: { replications: 1, length: 1000, warmup: 0, timeUnit: 'dakika', seed: 1 } } as Partial<SimModel>, '100');
    m.modules[0] = { ...m.modules[0], maxArrivals: 3 } as SimModel['modules'][number];
    const r = runSimulation(m);
    expect(r.reps[0].system.totalTime).toBeCloseTo(2, 9);
  });
});

describe('Uyarılar', () => {
  it('negatif süreler sayılır ve uyarılır', () => {
    const r = runSimulation(mm1('NORM(1,5)'));
    expect(r.reps[0].negativeDurations).toBeGreaterThan(0);
    expect(r.warnings.some((w) => w.includes('negatif'))).toBe(true);
  });
  it('kararlı olmayan sistem uyarılır, kararlı sistem uyarılmaz', () => {
    expect(runSimulation(mm1('EXPO(6)')).warnings.some((w) => w.includes('kararlı değildir'))).toBe(true);
    expect(runSimulation(mm1('EXPO(2)')).warnings).toEqual([]);
  });
});

describe('Record birimi', () => {
  it('ifade kaydı zaman birimi taşımaz, zaman aralığı taşır', () => {
    const m = mm1('1');
    m.modules = [
      { ...m.modules[0], next: 'a' } as SimModel['modules'][number],
      { kind: 'assign', id: 'a', name: 'Varış', assignments: [{ type: 'oznitelik', name: 'V', value: 'TNOW' }], next: 'p' },
      { ...m.modules[1], next: 'r1' } as SimModel['modules'][number],
      { kind: 'record', id: 'r1', name: 'Kâr', type: 'ifade', value: '5', tallyName: 'Kâr (TL)', next: 'r2' },
      { kind: 'record', id: 'r2', name: 'Çevrim', type: 'zaman-araligi', value: 'V', tallyName: 'Çevrim süresi', next: 'd' },
      m.modules[2],
    ] as SimModel['modules'];
    const rows = runSimulation(m).rows;
    expect(rows.find((r) => r.item === 'Kâr (TL)')!.unit).toBe('adet');
    expect(rows.find((r) => r.item === 'Çevrim süresi')!.unit).toBe('zaman');
  });
});

describe('Uzun kuyruklar', () => {
  it('Deque: FIFO, LIFO ve ortadan silme', () => {
    const q = new Deque<number>();
    for (let i = 0; i < 5000; i++) q.push(i);
    for (let i = 0; i < 3000; i++) expect(q.shift()).toBe(i);
    expect(q.length).toBe(2000);
    expect(q.at(0)).toBe(3000);
    expect(q.pop()).toBe(4999);
    expect(q.removeAt(1)).toBe(3001);
    expect(q.at(1)).toBe(3002);
    expect(q.findIndex((x) => x === 3010)).toBe(9);
  });
  it('aşırı yüklü kuyruk birkaç saniyede biter (önceden ~100 sn)', () => {
    const m = mm1('EXPO(2)', { run: { replications: 1, length: 300000, warmup: 0, timeUnit: 'dakika', seed: 3 } } as Partial<SimModel>, 'EXPO(1)');
    const t0 = Date.now();
    const r = runSimulation(m);
    expect(Date.now() - t0).toBeLessThan(15000);
    expect(r.rows.find((x) => x.stat === 'En fazla bekleyen')!.mean).toBeGreaterThan(100000);
  });
});
