/**
 * Kesikli olay benzetimi doğrulama testleri.
 * Benzetim sonuçları analitik kuyruk teorisi değerleriyle karşılaştırılır
 * (M/M/1, M/M/2, M/D/1); dağılımların örnek ortalamaları teorik ortalamalarla sınanır.
 */
import { compile, ExprContext } from './expr';
import { mg1, mm1, mm1k, mmc, ggc } from './queueing';
import { runReplication, runSimulation, SimError, validateModel, mulberry32 } from './sim';
import { assign, batch, chain, create, decide, dispose, process, record, separate, SIM_TEMPLATES } from './templates';
import { SimModel } from './model';
import { summarize, tQuantile975 } from './stats';

function ctx(vals: Record<string, number> = {}, seed = 1): ExprContext {
  return { rand: mulberry32(seed), now: () => 42, lookup: (n) => vals[n] ?? 0, nq: () => 3, nr: () => 1, mr: () => 2 };
}
const ev = (s: string, vals?: Record<string, number>) => compile(s)(ctx(vals));

describe('İfade dili', () => {
  it('aritmetik ve öncelik', () => {
    expect(ev('2+3*4')).toBe(14);
    expect(ev('(2+3)*4')).toBe(20);
    expect(ev('2^3^2')).toBe(512);
    expect(ev('-2**2')).toBe(-4);
    expect(ev('10/4')).toBe(2.5);
  });
  it('karşılaştırma ve mantık (Arena nokta operatörleri dahil)', () => {
    expect(ev('3 > 2')).toBe(1);
    expect(ev('3 == 2')).toBe(0);
    expect(ev('X .EQ. 5 .AND. Y < 2', { X: 5, Y: 1 })).toBe(1);
    expect(ev('X<>5 .OR. Y>=1', { X: 5, Y: 1 })).toBe(1);
    expect(ev('X.AND.Y', { X: 1, Y: 0 })).toBe(0);
  });
  it('fonksiyonlar, TNOW, NQ, öznitelik', () => {
    expect(ev('MN(4,2,8)+MX(1,9)')).toBe(11);
    expect(ev('MOD(17,5)')).toBe(2);
    expect(ev('TNOW')).toBe(42);
    expect(ev('NQ(Vezne.Queue) + MR(Veznedar)')).toBe(5);
    expect(ev('Varis Zamani'.replace(' ', '') + ' * 2', { VarisZamani: 7 })).toBe(14);
  });
  it('hatalar Türkçe açıklanır', () => {
    expect(() => compile('EXPO(')).toThrow();
    // Arena'daki gibi Ad(…) bir dizi de olabilir: derleme geçer, doğrulama bilinmeyen fonksiyonu bildirir
    expect(() => compile('FOO(3)')).not.toThrow();
    expect(() => compile('TRIA(1,2)')).toThrow(/bağımsız değişken/);
    expect(() => compile('')).toThrow(/boş/);
  });
  it('dağılımlarda akış (stream) numarası yok sayılır', () => {
    const c = ctx();
    const a = compile('EXPO(5, 3)')(c);
    expect(a).toBeGreaterThan(0);
  });
});

describe('Dağılımlar (200.000 örnek ortalaması)', () => {
  const mean = (s: string) => {
    const f = compile(s);
    const c = ctx({}, 99);
    let sum = 0;
    for (let k = 0; k < 200000; k++) sum += f(c);
    return sum / 200000;
  };
  const gamma = (z: number) => {
    // Lanczos yaklaşımı
    const g = 7, p = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    z -= 1;
    let x = p[0];
    for (let i = 1; i < g + 2; i++) x += p[i] / (z + i);
    const t = z + g + 0.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  };
  it('EXPO, TRIA, UNIF, NORM', () => {
    expect(mean('EXPO(5)')).toBeCloseTo(5, 1);
    expect(mean('TRIA(1,3,6)')).toBeCloseTo(10 / 3, 1);
    expect(mean('UNIF(2,8)')).toBeCloseTo(5, 1);
    expect(mean('NORM(10,2)')).toBeCloseTo(10, 1);
  });
  it('ERLA, GAMM, WEIB, LOGN, BETA, POIS, DISC', () => {
    expect(mean('ERLA(2,3)')).toBeCloseTo(6, 1);
    expect(mean('GAMM(2,3)')).toBeCloseTo(6, 1);
    expect(mean('WEIB(2.5,5.3)')).toBeCloseTo(2.5 * gamma(1 + 1 / 5.3), 1);
    expect(mean('LOGN(10,3)')).toBeCloseTo(10, 1);
    expect(mean('BETA(2,3)')).toBeCloseTo(0.4, 2);
    expect(mean('POIS(4)')).toBeCloseTo(4, 1);
    expect(mean('DISC(0.3,1, 1.0,2)')).toBeCloseTo(1.7, 1);
  });
});

describe('Analitik kuyruk formülleri', () => {
  it('M/M/1: λ=0,2 μ=0,25 → Wq=16, Lq=3,2, ρ=0,8', () => {
    const r = mm1(0.2, 0.25);
    expect(r.Wq).toBeCloseTo(16, 9);
    expect(r.Lq).toBeCloseTo(3.2, 9);
    expect(r.W).toBeCloseTo(20, 9);
  });
  it('M/M/2: λ=1/3 μ=1/5 → P0=1/11, Lq=125/33', () => {
    const r = mmc(1 / 3, 1 / 5, 2);
    expect(r.P0).toBeCloseTo(1 / 11, 9);
    expect(r.Lq).toBeCloseTo(125 / 33, 9);
    expect(r.Pwait).toBeCloseTo(25 / 33, 9);
  });
  it('M/M/c, c=1 iken M/M/1 ile aynı', () => {
    expect(mmc(0.2, 0.25, 1).Wq).toBeCloseTo(16, 9);
  });
  it('M/D/1 (P-K): Wq = ρS / 2(1−ρ)', () => {
    expect(mg1(0.2, 4, 0).Wq).toBeCloseTo(8, 9);
    expect(mg1(0.2, 4, 4).Wq).toBeCloseTo(16, 9); // üstel hizmet → M/M/1
  });
  it('M/M/1/K olasılıkları toplamı 1, K büyüdükçe M/M/1\'e yaklaşır', () => {
    const r = mm1k(0.2, 0.25, 200);
    expect(r.L).toBeCloseTo(4, 3);
    expect(mm1k(0.2, 0.25, 5).Pblock!).toBeGreaterThan(0);
  });
  it('G/G/c üstel varış/hizmette M/M/c ile aynı', () => {
    expect(ggc(1 / 3, 1 / 5, 2, 1, 1).Wq).toBeCloseTo(mmc(1 / 3, 1 / 5, 2).Wq, 9);
  });
  it('kararsız sistem tespiti', () => {
    expect(mm1(0.3, 0.25).stable).toBe(false);
  });
  it('t dağılımı yüzdelikleri', () => {
    expect(tQuantile975(9)).toBeCloseTo(2.262, 3);
    expect(tQuantile975(60)).toBeCloseTo(2.0003, 2);
    const s = summarize([1, 2, 3, 4, 5]);
    expect(s.halfWidth!).toBeCloseTo((2.776 * Math.sqrt(2.5)) / Math.sqrt(5), 3);
  });
});

function queueModel(interarrival: string, service: string, servers: number, length = 60000, warmup = 5000, reps = 10): SimModel {
  const c = create({ name: 'Geliş', interarrival });
  const p = process({ name: 'Hizmet', resources: [{ resource: 'S', quantity: 1 }], delay: service });
  const d = dispose('Çıkış');
  return {
    id: 'q', name: 'q', description: '', modules: chain(c, p, d),
    resources: [{ id: 'r', name: 'S', capacity: servers, busyCost: 0, idleCost: 0 }], variables: [],
    run: { replications: reps, length, warmup, timeUnit: 'dakika', seed: 7 }, updatedAt: '',
  };
}

const row = (r: ReturnType<typeof runSimulation>, stat: string, item: string) => r.rows.find((x) => x.stat === stat && x.item === item)!;

describe('Benzetim ↔ kuyruk teorisi', () => {
  it('M/M/1: bekleme, kuyruk uzunluğu ve kullanım teoriye yakınsar', () => {
    const r = runSimulation(queueModel('EXPO(5)', 'EXPO(4)', 1));
    const wq = row(r, 'Bekleme süresi', 'Hizmet.Queue');
    const util = row(r, 'Anlık kullanım oranı', 'S');
    const lq = row(r, 'Bekleyen sayısı (ortalama)', 'Hizmet.Queue');
    expect(Math.abs(wq.mean - 16) / 16).toBeLessThan(0.1);
    expect(Math.abs(lq.mean - 3.2) / 3.2).toBeLessThan(0.1);
    expect(Math.abs(util.mean - 0.8)).toBeLessThan(0.02);
    expect(wq.halfWidth).not.toBeNull();
  });
  it('M/M/2: Erlang C ile tutarlı', () => {
    const r = runSimulation(queueModel('EXPO(3)', 'EXPO(5)', 2));
    const th = mmc(1 / 3, 1 / 5, 2);
    expect(Math.abs(row(r, 'Bekleme süresi', 'Hizmet.Queue').mean - th.Wq) / th.Wq).toBeLessThan(0.1);
    expect(Math.abs(row(r, 'Anlık kullanım oranı', 'S').mean - th.rho)).toBeLessThan(0.02);
    expect(Math.abs(row(r, 'Ortalama sistemde kalma süresi', 'Sistem').mean - th.W) / th.W).toBeLessThan(0.08);
  });
  it('M/D/1: Pollaczek–Khinchine ile tutarlı', () => {
    const r = runSimulation(queueModel('EXPO(5)', '4', 1));
    expect(Math.abs(row(r, 'Bekleme süresi', 'Hizmet.Queue').mean - 8) / 8).toBeLessThan(0.1);
  });
  it('Little yasası: L = λW', () => {
    const r = runSimulation(queueModel('EXPO(5)', 'EXPO(4)', 1));
    const L = row(r, 'Ortalama WIP', 'Sistem').mean;
    const W = row(r, 'Ortalama sistemde kalma süresi', 'Sistem').mean;
    expect(Math.abs(L - 0.2 * W) / L).toBeLessThan(0.05);
  });
});

describe('Modül davranışları', () => {
  it('Decide %30 olasılık dalı', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 20000 });
    const dc = decide({ name: 'D' });
    const r1 = record({ name: 'R1', tallyName: 'Evet' });
    const r2 = record({ name: 'R2', tallyName: 'Hayır' });
    const d1 = dispose('X1');
    const d2 = dispose('X2');
    c.next = dc.id;
    dc.branches = [{ value: '30', next: r1.id }];
    dc.elseNext = r2.id;
    chain(r1, d1);
    chain(r2, d2);
    const m = { ...queueModel('1', '1', 1), modules: [c, dc, r1, r2, d1, d2], resources: [] };
    m.run = { ...m.run, length: 0, warmup: 0, replications: 1 };
    const { result } = runReplication(m, 0);
    expect(result.counters['Evet'] + result.counters['Hayır']).toBe(20000);
    expect(result.counters['Evet'] / 20000).toBeCloseTo(0.3, 1);
    expect(result.system.numberOut).toBe(20000);
  });
  it('Koşullu Decide ve Assign (öznitelik + değişken)', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 10 });
    const a = assign({ name: 'A', assignments: [{ type: 'degisken', name: 'Sayac', value: 'Sayac + 1' }, { type: 'oznitelik', name: 'No', value: 'Sayac' }] });
    const dc = decide({ name: 'Çift mi?', type: 'kosul', branches: [{ value: 'MOD(No,2) == 0', next: null }] });
    const r1 = record({ name: 'R1', tallyName: 'Çift' });
    const r2 = record({ name: 'R2', tallyName: 'Tek' });
    const d = dispose('X');
    chain(c, a, dc);
    dc.branches[0].next = r1.id;
    dc.elseNext = r2.id;
    r1.next = d.id;
    r2.next = d.id;
    const m = { ...queueModel('1', '1', 1), modules: [c, a, dc, r1, r2, d], resources: [], variables: [{ id: 'v', name: 'Sayac', initial: 0 }] };
    m.run = { ...m.run, length: 0, replications: 1, warmup: 0 };
    const { result } = runReplication(m, 0);
    expect(result.counters['Çift']).toBe(5);
    expect(result.counters['Tek']).toBe(5);
  });
  it('Record zaman aralığı = sistemde kalma süresi', () => {
    const c = create({ name: 'C', interarrival: 'EXPO(5)' });
    const a = assign({ name: 'A', assignments: [{ type: 'oznitelik', name: 'T0', value: 'TNOW' }] });
    const p = process({ name: 'P', resources: [{ resource: 'S', quantity: 1 }], delay: 'EXPO(4)' });
    const rec = record({ name: 'R', type: 'zaman-araligi', value: 'T0', tallyName: 'Süre' });
    const d = dispose('X');
    const m = { ...queueModel('1', '1', 1, 20000, 0, 1), modules: chain(c, a, p, rec, d) };
    const { result } = runReplication(m, 0);
    expect(result.tallies['Süre'].mean).toBeCloseTo(result.system.totalTime, 6);
  });
  it('ısınma sonrası sayımlar yalnız ısınmadan sonrasını kapsar', () => {
    const m = queueModel('1', '0.5', 1, 1000, 400, 1);
    const { result } = runReplication(m, 0);
    // 400, 401, …, 1000 anlarındaki varışlar (iki uç dahil) = 601
    expect(result.entities['Varlık'].numberIn).toBe(601);
  });
  it('aynı tohum aynı sonuç, farklı tekrar farklı sonuç', () => {
    const m = queueModel('EXPO(5)', 'EXPO(4)', 1, 2000, 0, 1);
    const a = runReplication(m, 0).result.system.totalTime;
    expect(runReplication(m, 0).result.system.totalTime).toBe(a);
    expect(runReplication(m, 1).result.system.totalTime).not.toBe(a);
  });
  it('öncelik: yüksek öncelikli Process kaynağı önce alır', () => {
    // İki ayrı kuyruk aynı kaynağı ister; yüksek öncelikli olanın bekleme süresi daha kısa olmalı
    const c1 = create({ name: 'C1', entityType: 'Acil', interarrival: 'EXPO(10)' });
    const c2 = create({ name: 'C2', entityType: 'Normal', interarrival: 'EXPO(10)' });
    const p1 = process({ name: 'Acil hizmet', priority: 1, resources: [{ resource: 'S', quantity: 1 }], delay: 'EXPO(4)' });
    const p2 = process({ name: 'Normal hizmet', priority: 3, resources: [{ resource: 'S', quantity: 1 }], delay: 'EXPO(4)' });
    const d = dispose('X');
    chain(c1, p1, d);
    chain(c2, p2);
    p2.next = d.id;
    const m = { ...queueModel('1', '1', 1, 50000, 2000, 3), modules: [c1, c2, p1, p2, d] };
    const r = runSimulation(m);
    expect(row(r, 'Bekleme süresi', 'Acil hizmet.Queue').mean).toBeLessThan(row(r, 'Bekleme süresi', 'Normal hizmet.Queue').mean);
  });
});

describe('Batch, Separate, çizelge ve arıza', () => {
  const base = (modules: SimModel['modules'], resources: SimModel['resources'] = [], run: Partial<SimModel['run']> = {}): SimModel => ({
    id: 'b', name: 'b', description: '', modules, resources, variables: [{ id: 'v', name: 'Sayac', initial: 0 }],
    run: { replications: 1, length: 0, warmup: 0, timeUnit: 'dakika', seed: 3, ...run }, updatedAt: '',
  });

  it('kalıcı grup: 9 varış, 3\'lü grup → 3 çıkış; grupta ortalama bekleme 1', () => {
    // Varışlar 0..8; gruplar 2, 5, 8'de oluşur; beklemeler (2,1,0)×3 → ortalama 1
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 9 });
    const b = batch({ name: 'Grup', type: 'kalici', size: '3' });
    const d = dispose('X');
    const { result } = runReplication(base(chain(c, b, d)), 0);
    expect(result.system.numberOut).toBe(3);
    expect(result.queues['Grup.Queue'].waitTime).toBeCloseTo(1, 12);
  });
  it('geçici grup + Separate: üyeler geri gelir, süreleri korunur', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 9 });
    const b = batch({ name: 'Grup', type: 'gecici', size: '3' });
    const s = separate({ name: 'Ayır', type: 'grubu-ayir' });
    const d = dispose('X');
    const { result } = runReplication(base(chain(c, b, s, d)), 0);
    expect(result.system.numberOut).toBe(9);
    expect(result.system.totalTime).toBeCloseTo(1, 12);
    expect(result.entities['Varlık'].times.Wait).toBeCloseTo(1, 12);
  });
  it('kopyalama: her varlık + 2 kopya → 3 kat çıkış', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 10 });
    const s = separate({ name: 'Kopyala', type: 'kopyala', copies: '2' });
    const d1 = dispose('Asıl');
    const d2 = dispose('Kopya');
    c.next = s.id;
    s.next = d1.id;
    s.duplicateNext = d2.id;
    const { result, trace } = runReplication(base([c, s, d1, d2]), 0, { trace: true });
    expect(result.system.numberOut).toBe(30);
    expect(trace!.modules[d1.id].at(-1)![1]).toBe(10);
    expect(trace!.modules[d2.id].at(-1)![1]).toBe(20);
  });
  it('özniteliğe göre gruplama: aynı değerler birlikte', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 8 });
    const a = assign({ name: 'A', assignments: [{ type: 'degisken', name: 'Sayac', value: 'Sayac + 1' }, { type: 'oznitelik', name: 'Tip', value: 'MOD(Sayac, 2)' }] });
    const b = batch({ name: 'Grup', type: 'kalici', size: '2', rule: 'oznitelik', attribute: 'Tip' });
    const d = dispose('X');
    const { result } = runReplication(base(chain(c, a, b, d)), 0);
    expect(result.system.numberOut).toBe(4);
    // Tip 1: varış 0 ve 2 → bekleme 2,0; tüm gruplar için ortalama 1
    expect(result.queues['Grup.Queue'].waitTime).toBeCloseTo(1, 12);
  });
  it('vardiya çizelgesi: kapasite yarı zamanda 0 → hizmet sayısı yarıya iner', () => {
    const c = create({ name: 'C', interarrival: '1' });
    const p = process({ name: 'P', resources: [{ resource: 'S', quantity: 1 }], delay: '1' });
    const d = dispose('X');
    const m = base(chain(c, p, d), [{ id: 'r', name: 'S', capacity: 1, busyCost: 0, idleCost: 0, schedule: 'Vardiya' }], { length: 1000 });
    m.schedules = [{ id: 's', name: 'Vardiya', segments: [{ capacity: 1, duration: 10 }, { capacity: 0, duration: 10 }] }];
    const { result } = runReplication(m, 0);
    const r = result.resources['S'];
    expect(r.numberSeized).toBeGreaterThanOrEqual(495);
    expect(r.numberSeized).toBeLessThanOrEqual(505);
    expect(r.numberScheduled).toBeCloseTo(0.5, 2);
    expect(r.scheduledUtilization).toBeGreaterThan(0.98);
  });
  it('arıza: 9 çalışma / 1 tamir → %10 arızalı, 10 birimde 9 hizmet', () => {
    const c = create({ name: 'C', interarrival: '0.5' });
    const p = process({ name: 'P', resources: [{ resource: 'S', quantity: 1 }], delay: '1' });
    const d = dispose('X');
    const m = base(chain(c, p, d), [{ id: 'r', name: 'S', capacity: 1, busyCost: 0, idleCost: 0, failure: { enabled: true, upTime: '9', downTime: '1' } }], { length: 1000 });
    const { result } = runReplication(m, 0);
    expect(result.resources['S'].failedFraction).toBeCloseTo(0.1, 9);
    // 100 döngüde 9'ar hizmet + t = 1000'de tamir bitince başlayan 1 hizmet (bitiş anındaki olaylar dahildir)
    expect(result.resources['S'].numberSeized).toBe(901);
  });
  it('çizelge/arıza varken uzunluk 0 reddedilir', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 5 });
    const p = process({ name: 'P', resources: [{ resource: 'S', quantity: 1 }], delay: '1' });
    const m = base(chain(c, p, dispose('X')), [{ id: 'r', name: 'S', capacity: 1, busyCost: 0, idleCost: 0, failure: { enabled: true, upTime: '9', downTime: '1' } }]);
    expect(validateModel(m).errors.some((e) => e.includes('tekrar uzunluğu'))).toBe(true);
  });
});

describe('Animasyon izi', () => {
  it('modül sayaçları, kuyruk ve işlemdeki varlık sayıları tutarlı', () => {
    // D/D/1: 5 varış, işlem 15 dk → kuyruk en fazla 2, işlemde en fazla 1
    const m = queueModel('10', '15', 1, 0, 0, 1);
    m.modules[0] = { ...(m.modules[0] as ReturnType<typeof create>), maxArrivals: 5 };
    const { result, trace } = runReplication(m, 0, { trace: 100000 });
    const [c, p, d] = m.modules;
    const last = (s: [number, number][]) => s[s.length - 1][1];
    const max = (s: [number, number][]) => Math.max(...s.map((x) => x[1]));
    expect(last(trace!.modules[c.id])).toBe(5);
    expect(last(trace!.modules[d.id])).toBe(result.system.numberOut);
    expect(max(trace!.modules[p.id])).toBe(1);
    expect(last(trace!.modules[p.id])).toBe(0);
    expect(max(trace!.queueByModule[p.id])).toBe(2);
    expect(last(trace!.queueByModule[p.id])).toBe(0);
    expect(trace!.truncatedAt).toBeNull();
  });
  it('kayıt sınırı aşılınca işaretlenir', () => {
    const { trace } = runReplication(queueModel('EXPO(5)', 'EXPO(4)', 1, 5000, 0, 1), 0, { trace: 50 });
    expect(trace!.truncatedAt).not.toBeNull();
  });
});

describe('Model doğrulama', () => {
  it('eksik bağlantı, tanımsız kaynak, hatalı ifade', () => {
    const c = create({ name: 'C', interarrival: 'EXPO(' });
    const p = process({ name: 'P', resources: [{ resource: 'Yok', quantity: 1 }] });
    c.next = p.id;
    const m = { ...queueModel('1', '1', 1), modules: [c, p, dispose('X')] };
    const v = validateModel(m);
    expect(v.errors.some((e) => e.includes('ifade hatalı'))).toBe(true);
    expect(v.errors.some((e) => e.includes('tanımlı değil'))).toBe(true);
    expect(v.errors.some((e) => e.includes('çıkış bağlantısı yok'))).toBe(true);
  });
  it('sonsuz döngü yakalanır', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 1 });
    const a = assign({ name: 'A', assignments: [{ type: 'degisken', name: 'x', value: '1' }] });
    const d = dispose('X');
    c.next = a.id;
    a.next = a.id;
    const m = { ...queueModel('1', '1', 1), modules: [c, a, d], resources: [] };
    m.run.replications = 1;
    expect(() => runReplication(m, 0)).toThrow(SimError);
  });
  it('tüm örnek modeller hatasız doğrulanır ve çalışır', () => {
    for (const t of SIM_TEMPLATES) {
      const m = t.build();
      expect(validateModel(m).errors).toEqual([]);
      const r = runSimulation({ ...m, run: { ...m.run, replications: 2 } });
      expect(r.rows.length).toBeGreaterThan(0);
    }
  });
});
