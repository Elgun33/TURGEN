/**
 * Hold / Signal / Match / Station / Route / Sequence — elle izlenebilen deterministik modeller.
 */
import type { SimModel } from './model';
import { runReplication, runSimulation as runSimulationSafe, validateModel } from './sim';
import { assign, chain, create, decide, dispose, hold, record, holdSignalMatch, jobShop, match, process, route, signal, station } from './templates';

const base = (modules: SimModel['modules'], extra: Partial<SimModel> = {}, length = 100): SimModel => ({
  id: 'v', name: 'v', description: '', modules, resources: [], variables: [],
  run: { replications: 1, length, warmup: 0, timeUnit: 'dakika', seed: 1 }, updatedAt: '', ...extra,
});

describe('Hold / Signal', () => {
  const build = (limit: string) => {
    const c = create({ name: 'C', entityType: 'İş', interarrival: '1', maxArrivals: 3 });
    const h = hold({ name: 'Bekle', type: 'sinyal', signal: '1' });
    const d = dispose('Çık');
    const cs = create({ name: 'Sinyalci', entityType: 'Sinyal', interarrival: '1', maxArrivals: 1, firstCreation: '5' });
    const s = signal({ name: 'Gönder', value: '1', limit });
    const d2 = dispose('Çık2');
    chain(c, h, d);
    chain(cs, s, d2);
    return base([c, h, d, cs, s, d2]);
  };
  it('0, 1, 2\'de gelenler 5\'teki sinyalle çıkar: bekleme 5, 4, 3 → ortalama 4', () => {
    const r = runReplication(build(''), 0).result;
    expect(r.queues['Bekle.Queue'].waitTime).toBeCloseTo(4, 12);
    expect(r.queues['Bekle.Queue'].count).toBe(3);
    expect(r.entities['İş'].numberOut).toBe(3);
  });
  it('sinyal sınırı 2: ilk iki varlık çıkar (5, 4 → 4,5), biri bekler', () => {
    const r = runReplication(build('2'), 0).result;
    expect(r.queues['Bekle.Queue'].waitTime).toBeCloseTo(4.5, 12);
    expect(r.entities['İş'].numberOut).toBe(2);
  });
  it('farklı değeri bekleyen varlık serbest kalmaz', () => {
    const m = build('');
    (m.modules[1] as ReturnType<typeof hold>).signal = '2';
    expect(runReplication(m, 0).result.entities['İş'].numberOut).toBe(0);
  });
});

describe('Hold — koşul bekle (Scan)', () => {
  it('X = 1 olunca (t = 10) hepsi çıkar: bekleme 10, 9, 8 → 9', () => {
    const c = create({ name: 'C', entityType: 'İş', interarrival: '1', maxArrivals: 3 });
    const h = hold({ name: 'Bekle', type: 'kosul', condition: 'X == 1' });
    const d = dispose('Çık');
    const cx = create({ name: 'Açıcı', entityType: 'Açıcı', interarrival: '1', maxArrivals: 1, firstCreation: '10' });
    const ax = assign({ name: 'X=1', assignments: [{ type: 'degisken', name: 'X', value: '1' }] });
    const d2 = dispose('Çık2');
    chain(c, h, d);
    chain(cx, ax, d2);
    const r = runReplication(base([c, h, d, cx, ax, d2], { variables: [{ id: 'x', name: 'X', initial: 0 }] }), 0).result;
    expect(r.queues['Bekle.Queue'].waitTime).toBeCloseTo(9, 12);
    expect(r.entities['İş'].numberOut).toBe(3);
  });
});

describe('Match', () => {
  it('A: 0, 4, 8 · B: 1, 2, 3 → eşleşme 1, 4, 8; A bekleme 1/3, B bekleme 7/3', () => {
    const ca = create({ name: 'CA', entityType: 'A', interarrival: '4', maxArrivals: 3 });
    const cb = create({ name: 'CB', entityType: 'B', interarrival: '1', maxArrivals: 3, firstCreation: '1' });
    const mt = match({ name: 'Eşle', inputs: [{ entityType: 'A', next: null }, { entityType: 'B', next: null }] });
    const d = dispose('Çık');
    mt.inputs[0].next = d.id;
    mt.inputs[1].next = d.id;
    chain(ca, mt);
    chain(cb, mt);
    const r = runReplication(base([ca, cb, mt, d]), 0).result;
    expect(r.queues['Eşle.Queue1'].waitTime).toBeCloseTo(1 / 3, 12);
    expect(r.queues['Eşle.Queue2'].waitTime).toBeCloseTo(7 / 3, 12);
    expect(r.entities.A.numberOut).toBe(3);
    expect(r.entities.B.numberOut).toBe(3);
  });
  it('öznitelik eşleştirme: aynı SiparisNo bekler', () => {
    const ca = create({ name: 'CA', entityType: 'A', interarrival: '1', maxArrivals: 2 });
    const aa = assign({ name: 'NoA', assignments: [{ type: 'oznitelik', name: 'No', value: 'TNOW' }] });
    const cb = create({ name: 'CB', entityType: 'B', interarrival: '1', maxArrivals: 2, firstCreation: '5' });
    // B'ler ters sırada numaralanır: 5'te gelen No=1, 6'da gelen No=0
    const ab = assign({ name: 'NoB', assignments: [{ type: 'oznitelik', name: 'No', value: '6 - TNOW' }] });
    const mt = match({ name: 'Eşle', rule: 'oznitelik', attribute: 'No', inputs: [{ entityType: 'A', next: null }, { entityType: 'B', next: null }] });
    const d = dispose('Çık');
    mt.inputs.forEach((i) => (i.next = d.id));
    chain(ca, aa, mt);
    chain(cb, ab, mt);
    const r = runReplication(base([ca, aa, cb, ab, mt, d]), 0).result;
    // A(No=1, t=1) ↔ B(t=5): A bekler 4; A(No=0, t=0) ↔ B(t=6): A bekler 6 → ortalama 5
    expect(r.queues['Eşle.Queue1'].waitTime).toBeCloseTo(5, 12);
    expect(r.queues['Eşle.Queue2'].waitTime).toBeCloseTo(0, 12);
  });
});

describe('Station / Route / Sequence', () => {
  const build = () => {
    const c = create({ name: 'C', entityType: 'Parça', interarrival: '1', maxArrivals: 1 });
    const a = assign({ name: 'Sıra', assignments: [{ type: 'is-sirasi', name: 'Sequence', value: 'S' }] });
    const r = route({ name: 'Yönlendir', type: 'sira', duration: '2' });
    const s1 = station({ name: 'İst1' });
    const s2 = station({ name: 'İst2' });
    const p = process({ name: 'İşle', action: 'delay', delay: 'T' });
    const out = station({ name: 'Çıkış' });
    const d = dispose('Bitti');
    chain(c, a, r);
    s1.next = p.id;
    s2.next = p.id;
    p.next = r.id;
    out.next = d.id;
    const m = base([c, a, r, s1, s2, p, out, d]);
    m.sequences = [{ id: 'q', name: 'S', steps: [
      { station: s1.id, assignments: [{ name: 'T', value: '3' }] },
      { station: s2.id, assignments: [{ name: 'T', value: '5' }] },
      { station: out.id, assignments: [] },
    ] }];
    return m;
  };
  it('2 + 3 + 2 + 5 + 2 = 14 dk; taşıma 6, işlem 8', () => {
    const m = build();
    expect(validateModel(m).errors).toEqual([]);
    const r = runReplication(m, 0).result;
    expect(r.entities['Parça'].totalTime).toBeCloseTo(14, 12);
    expect(r.entities['Parça'].times.Transfer).toBeCloseTo(6, 12);
    expect(r.entities['Parça'].times.VA).toBeCloseTo(8, 12);
  });
  it('istasyona Route: sabit hedef', () => {
    const c = create({ name: 'C', entityType: 'P', interarrival: '1', maxArrivals: 1 });
    const r = route({ name: 'R', duration: '4' });
    const s = station({ name: 'S' });
    const d = dispose('D');
    chain(c, r, s, d);
    expect(runReplication(base([c, r, s, d]), 0).result.entities.P.totalTime).toBeCloseTo(4, 12);
  });
  it('doğrulama: Route hedefi istasyon değilse hata; iş sırası tanımsızsa hata', () => {
    const c = create({ name: 'C', interarrival: '1', maxArrivals: 1 });
    const r = route({ name: 'R' });
    const d = dispose('D');
    chain(c, r);
    r.destination = d.id;
    expect(validateModel(base([c, r, d])).errors.join(' ')).toMatch(/Station/);
    const m = build();
    m.sequences = [];
    expect(validateModel(m).errors.length).toBeGreaterThan(0);
  });
});

describe('Varış çizelgesi (NSPP)', () => {
  const build = (segments: { capacity: number; duration: number }[], length = 600) => {
    const c = create({ name: 'C', entityType: 'M', arrivalType: 'cizelge', schedule: 'V' });
    const dc = decide({ name: 'Kapalı dilimde mi?', type: 'kosul', branches: [{ value: 'MOD(TNOW, 60) >= 30', next: null }] });
    const rc = record({ name: 'Kapalıda', type: 'sayac', value: '1', tallyName: 'Kapalıda' });
    const d = dispose('D');
    chain(c, dc);
    dc.branches[0].next = rc.id;
    dc.elseNext = d.id;
    chain(rc, d);
    return base([c, dc, rc, d], { schedules: [{ id: 's', name: 'V', type: 'varis', segments }] }, length);
  };
  const mean = (m: SimModel, n: number) => {
    let s = 0;
    for (let k = 0; k < n; k++) s += runReplication(m, k).result.entities.M.numberIn;
    return s / n;
  };
  it('sabit 60/saat, 600 dk → beklenen 600 varış (40 tekrar ortalaması ±%2)', () => {
    expect(mean(build([{ capacity: 60, duration: 60 }]), 40)).toBeGreaterThan(588);
    expect(mean(build([{ capacity: 60, duration: 60 }]), 40)).toBeLessThan(612);
  });
  it('30 dk 120/saat + 30 dk kapalı → beklenen 600 varış, kapalı dilimde hiç varış yok', () => {
    const m = build([{ capacity: 120, duration: 30 }, { capacity: 0, duration: 30 }]);
    const avg = mean(m, 40);
    expect(avg).toBeGreaterThan(588);
    expect(avg).toBeLessThan(612);
    expect(runReplication(m, 3).result.counters['Kapalıda']).toBe(0);
  });
  it('saat birimi: 2/saat, 1.000 saat → ~2.000', () => {
    const m = build([{ capacity: 2, duration: 1 }], 1000);
    m.run.timeUnit = 'saat';
    m.modules[1] = { ...(m.modules[1] as ReturnType<typeof decide>), branches: [{ value: '0', next: (m.modules[1] as ReturnType<typeof decide>).branches[0].next }] };
    const avg = mean(m, 20);
    expect(Math.abs(avg - 2000)).toBeLessThan(40);
  });
  it('doğrulama: kapasite çizelgesi varışa, varış çizelgesi kaynağa atanamaz', () => {
    const m = build([{ capacity: 60, duration: 60 }]);
    m.schedules![0].type = 'kapasite';
    expect(validateModel(m).errors.join(' ')).toMatch(/varış çizelgesi seçin/);
  });
});

describe('Örnek modeller', () => {
  it('iş sıralı atölye ve eşleştirme/sinyal modelleri geçerli ve çalışır', () => {
    for (const m of [jobShop(), holdSignalMatch()]) {
      expect(validateModel(m).errors).toEqual([]);
      const r = runSimulationSafe({ ...m, run: { ...m.run, replications: 2 } });
      expect(r.reps[0].system.numberOut).toBeGreaterThan(0);
    }
  });
  it('eşleştirme modelinde taşınan palet ≈ ürün / 5', () => {
    const m = holdSignalMatch();
    const r = runReplication(m, 0).result;
    const urun = r.entities['Ürün'].numberOut;
    expect(Math.abs(r.counters['Taşınan palet'] - urun / 5)).toBeLessThanOrEqual(3);
  });
});
