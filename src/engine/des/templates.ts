/**
 * Örnek benzetim modelleri. Benzetim derslerindeki klasik örneklerin (tek sunuculu atölye,
 * çok sunuculu banka, yeniden işlemeli kalite kontrol, iki parça tipli montaj) yapısını izler.
 */
import {
  AssignModule, BatchModule, CreateModule, DecideModule, DisposeModule, FlowModule, HoldModule, MatchModule, ProcessModule, RecordModule,
  RouteModule, SeparateModule, SignalModule, SimModel, StationModule,
  AccessModule, ConveyModule, ExitModule, FreeModule, isMove, PickStationModule, RemoveModule, SearchModule, RequestModule, TransportModule,
} from './model';

let n = 0;
const id = () => 'm' + (++n).toString(36) + Math.random().toString(36).slice(2, 6);
const rid = () => 'r' + Math.random().toString(36).slice(2, 8);

export function create(p: Partial<CreateModule> & Pick<CreateModule, 'name'>): CreateModule {
  return { kind: 'create', id: id(), entityType: 'Varlık', interarrival: 'EXPO(5)', batchSize: '1', maxArrivals: 0, firstCreation: '0', next: null, ...p };
}
export function process(p: Partial<ProcessModule> & Pick<ProcessModule, 'name'>): ProcessModule {
  return {
    kind: 'process', id: id(), action: 'seize-delay-release', priority: 2, resources: [], delay: 'TRIA(1,3,6)',
    allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: null, ...p,
  };
}
export function decide(p: Partial<DecideModule> & Pick<DecideModule, 'name'>): DecideModule {
  return { kind: 'decide', id: id(), type: 'olasilik', branches: [{ value: '50', next: null }], elseNext: null, ...p };
}
export function assign(p: Partial<AssignModule> & Pick<AssignModule, 'name'>): AssignModule {
  return { kind: 'assign', id: id(), assignments: [], next: null, ...p };
}
export function record(p: Partial<RecordModule> & Pick<RecordModule, 'name'>): RecordModule {
  return { kind: 'record', id: id(), type: 'sayac', value: '1', tallyName: p.name, next: null, ...p };
}
export function dispose(name: string): DisposeModule {
  return { kind: 'dispose', id: id(), name };
}
export function batch(p: Partial<BatchModule> & Pick<BatchModule, 'name'>): BatchModule {
  return { kind: 'batch', id: id(), type: 'gecici', size: '2', rule: 'herhangi', attribute: '', next: null, ...p };
}
export function separate(p: Partial<SeparateModule> & Pick<SeparateModule, 'name'>): SeparateModule {
  return { kind: 'separate', id: id(), type: 'grubu-ayir', copies: '1', next: null, duplicateNext: null, ...p };
}

export function hold(p: Partial<HoldModule> & Pick<HoldModule, 'name'>): HoldModule {
  return { kind: 'hold', id: id(), type: 'sinyal', signal: '1', limit: '', condition: 'NQ(Kuyruk) < 5', next: null, ...p };
}
export function signal(p: Partial<SignalModule> & Pick<SignalModule, 'name'>): SignalModule {
  return { kind: 'signal', id: id(), value: '1', limit: '', next: null, ...p };
}
export function match(p: Partial<MatchModule> & Pick<MatchModule, 'name'>): MatchModule {
  return { kind: 'match', id: id(), inputs: [{ entityType: 'A', next: null }, { entityType: 'B', next: null }], rule: 'herhangi', attribute: '', ...p };
}
export function station(p: Partial<StationModule> & Pick<StationModule, 'name'>): StationModule {
  return { kind: 'station', id: id(), next: null, ...p };
}
export function request(p: Partial<RequestModule> & Pick<RequestModule, 'name' | 'transporter'>): RequestModule {
  return { kind: 'request', id: id(), rule: 'en-yakin', saveAttr: '', next: null, ...p };
}
export function transport(p: Partial<TransportModule> & Pick<TransportModule, 'name' | 'transporter'>): TransportModule {
  return { kind: 'transport', id: id(), type: 'istasyon', destination: null, ...p };
}
export function freeT(p: Partial<FreeModule> & Pick<FreeModule, 'name' | 'transporter'>): FreeModule {
  return { kind: 'free', id: id(), next: null, ...p };
}
export function access(p: Partial<AccessModule> & Pick<AccessModule, 'name' | 'conveyor'>): AccessModule {
  return { kind: 'access', id: id(), cells: '1', next: null, ...p };
}
export function convey(p: Partial<ConveyModule> & Pick<ConveyModule, 'name' | 'conveyor'>): ConveyModule {
  return { kind: 'convey', id: id(), type: 'istasyon', destination: null, ...p };
}
export function exitC(p: Partial<ExitModule> & Pick<ExitModule, 'name' | 'conveyor'>): ExitModule {
  return { kind: 'exit', id: id(), next: null, ...p };
}
export function search(p: Partial<SearchModule> & Pick<SearchModule, 'name'>): SearchModule {
  return { kind: 'search', id: id(), queue: '', condition: '1', saveVar: 'J', next: null, elseNext: null, ...p };
}
export function remove(p: Partial<RemoveModule> & Pick<RemoveModule, 'name'>): RemoveModule {
  return { kind: 'remove', id: id(), queue: '', rank: 'J', next: null, removedNext: null, ...p };
}
export function pickStation(p: Partial<PickStationModule> & Pick<PickStationModule, 'name'>): PickStationModule {
  return { kind: 'pickstation', id: id(), rule: 'min', candidates: [{ station: null, expr: '0' }, { station: null, expr: '0' }], transfer: 'baglanti', duration: '0', ...p };
}
export function route(p: Partial<RouteModule> & Pick<RouteModule, 'name'>): RouteModule {
  return { kind: 'route', id: id(), duration: '2', type: 'istasyon', destination: null, ...p };
}

/** Modülleri verilen sırayla birbirine bağlar (yalnız tek çıkışlı olanlar; Route'ta hedef istasyon). */
export function chain(...mods: FlowModule[]) {
  for (let k = 0; k + 1 < mods.length; k++) {
    const m = mods[k];
    if (isMove(m)) m.destination = mods[k + 1].id;
    else if (m.kind !== 'dispose' && m.kind !== 'decide' && m.kind !== 'match' && m.kind !== 'pickstation') m.next = mods[k + 1].id;
  }
  return mods;
}

function model(name: string, description: string, modules: FlowModule[], resources: [string, number][], run: Partial<SimModel['run']> = {}): SimModel {
  return {
    id: 's' + Math.random().toString(36).slice(2, 10),
    name,
    description,
    modules,
    resources: resources.map(([nm, cap]) => ({ id: rid(), name: nm, capacity: cap, busyCost: 0, idleCost: 0 })),
    variables: [],
    run: { replications: 10, length: 480, warmup: 0, timeUnit: 'dakika', seed: 12345, ...run },
    updatedAt: new Date().toISOString(),
  };
}

export function emptyModel(): SimModel {
  const c = create({ name: 'Varış', entityType: 'Müşteri', interarrival: 'EXPO(5)' });
  const p = process({ name: 'Hizmet', resources: [{ resource: 'Sunucu', quantity: 1 }], delay: 'EXPO(4)' });
  const d = dispose('Çıkış');
  return model('Yeni benzetim modeli', '', chain(c, p, d), [['Sunucu', 1]]);
}

export function singleServerShop(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(5)' });
  const p = process({ name: 'Delme tezgâhı', resources: [{ resource: 'Matkap', quantity: 1 }], delay: 'TRIA(1,3,6)' });
  const d = dispose('Parça çıkışı');
  return model(
    'Tek tezgâhlı atölye',
    'Parçalar ortalama 5 dakikada bir (üstel) gelir, tek matkapta TRIA(1,3,6) dakika işlenip sistemden çıkar. Benzetim derslerinin ilk örneği.',
    chain(c, p, d), [['Matkap', 1]], { replications: 10, length: 480 },
  );
}

export function bankMM2(): SimModel {
  const c = create({ name: 'Müşteri gelişi', entityType: 'Müşteri', interarrival: 'EXPO(3)' });
  const p = process({ name: 'Vezne', resources: [{ resource: 'Veznedar', quantity: 1 }], delay: 'EXPO(5)' });
  const d = dispose('Müşteri çıkışı');
  return model(
    'Banka (2 veznedar)',
    'Müşteriler ortalama 3 dakikada bir gelir, 2 veznedardan birinde ortalama 5 dakika hizmet alır (M/M/2). Sonuçları Kuyruk Teorisi sekmesindeki M/M/c formülüyle karşılaştırın.',
    chain(c, p, d), [['Veznedar', 2]], { replications: 10, length: 10000, warmup: 1000 },
  );
}

export function qualityRework(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(6)' });
  const a = assign({ name: 'Varış zamanını kaydet', assignments: [{ type: 'oznitelik', name: 'VarisZamani', value: 'TNOW' }] });
  const m = process({ name: 'Montaj', resources: [{ resource: 'Montajcı', quantity: 1 }], delay: 'TRIA(3,4,5)' });
  const i = process({ name: 'Muayene', resources: [{ resource: 'Kontrolcü', quantity: 1 }], delay: 'UNIF(1,2)', allocation: 'NVA' });
  const dc = decide({ name: 'Sağlam mı?', type: 'olasilik' });
  const rec = record({ name: 'Sağlam parça çevrim süresi', type: 'zaman-araligi', value: 'VarisZamani', tallyName: 'Çevrim süresi' });
  const ok = dispose('Sevkiyat');
  const cnt = record({ name: 'Yeniden işleme sayısı', type: 'sayac', value: '1', tallyName: 'Yeniden işlenen' });
  const rw = process({ name: 'Yeniden işleme', resources: [{ resource: 'Tamirci', quantity: 1 }], delay: 'TRIA(2,3,6)', allocation: 'NVA' });
  chain(c, a, m, i, dc);
  dc.branches = [{ value: '90', next: rec.id }];
  dc.elseNext = cnt.id;
  chain(rec, ok);
  chain(cnt, rw);
  rw.next = i.id; // yeniden işlenen parça tekrar muayeneye döner
  return model(
    'Kalite kontrol ve yeniden işleme',
    'Montajdan sonra muayene edilen parçaların %90\'ı sevk edilir, %10\'u yeniden işlenip tekrar muayeneye döner. Record ile çevrim süresi ve yeniden işleme sayısı ölçülür.',
    [c, a, m, i, dc, rec, ok, cnt, rw], [['Montajcı', 1], ['Kontrolcü', 1], ['Tamirci', 1]], { replications: 10, length: 2400, warmup: 240 },
  );
}

export function electronicAssembly(): SimModel {
  const ca = create({ name: 'A parçası gelişi', entityType: 'A parçası', interarrival: 'EXPO(5)' });
  const aa = assign({ name: 'A mühürleme süresi', assignments: [{ type: 'oznitelik', name: 'MuhurSuresi', value: 'TRIA(1,3,4)' }, { type: 'oznitelik', name: 'Varis', value: 'TNOW' }] });
  const pa = process({ name: 'A hazırlık', resources: [{ resource: 'A hazırlık tezgâhı', quantity: 1 }], delay: 'TRIA(1,4,8)' });
  const cb = create({ name: 'B parçası gelişi', entityType: 'B parçası', interarrival: 'EXPO(30)', batchSize: '4' });
  const ab = assign({ name: 'B mühürleme süresi', assignments: [{ type: 'oznitelik', name: 'MuhurSuresi', value: 'WEIB(2.5,5.3)' }, { type: 'oznitelik', name: 'Varis', value: 'TNOW' }] });
  const pb = process({ name: 'B hazırlık', resources: [{ resource: 'B hazırlık tezgâhı', quantity: 1 }], delay: 'TRIA(3,5,10)' });
  const seal = process({ name: 'Mühürleme', resources: [{ resource: 'Mühürleyici', quantity: 1 }], delay: 'MuhurSuresi' });
  const dc = decide({ name: 'Muayene geçti mi?' });
  const shipRec = record({ name: 'Sevk edilen süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Sevk edilen parça süresi' });
  const ship = dispose('Sevk edildi');
  const rw = process({ name: 'Yeniden işleme', resources: [{ resource: 'Yeniden işleme tezgâhı', quantity: 1 }], delay: 'EXPO(45)', allocation: 'NVA' });
  const dc2 = decide({ name: 'Kurtarıldı mı?' });
  const salv = dispose('Kurtarıldı');
  const scrap = dispose('Hurda');
  chain(ca, aa, pa, seal, dc);
  chain(cb, ab, pb);
  pb.next = seal.id;
  dc.branches = [{ value: '91', next: shipRec.id }];
  dc.elseNext = rw.id;
  chain(shipRec, ship);
  chain(rw, dc2);
  dc2.branches = [{ value: '80', next: salv.id }];
  dc2.elseNext = scrap.id;
  return model(
    'Elektronik montaj (2 parça tipi)',
    'A ve B parçaları ayrı hazırlık tezgâhlarından sonra ortak mühürleyiciye gider. Muayeneyi geçemeyenler yeniden işlenir; bunların %80\'i kurtarılır, kalanı hurdaya ayrılır. B parçaları 4\'lü gruplar halinde gelir.',
    [ca, aa, pa, cb, ab, pb, seal, dc, shipRec, ship, rw, dc2, salv, scrap],
    [['A hazırlık tezgâhı', 1], ['B hazırlık tezgâhı', 1], ['Mühürleyici', 1], ['Yeniden işleme tezgâhı', 1]],
    { replications: 10, length: 1920 },
  );
}

/** Vardiyalı, arızalı paketleme hattı: Batch ile koli, Separate ile ayırma, çizelge ve arıza */
export function packagingLine(): SimModel {
  const c = create({ name: 'Ürün gelişi', entityType: 'Ürün', interarrival: 'EXPO(2)' });
  const p = process({ name: 'Dolum', resources: [{ resource: 'Dolum makinesi', quantity: 1 }], delay: 'TRIA(1,1.5,2)' });
  const b = batch({ name: 'Koliye koy', type: 'gecici', size: '6' });
  const k = process({ name: 'Koli bantlama', resources: [{ resource: 'Operatör', quantity: 1 }], delay: 'UNIF(3,5)' });
  const s = separate({ name: 'Koliden çıkar', type: 'grubu-ayir' });
  const d = dispose('Sevkiyat');
  const m = model(
    'Paketleme hattı (vardiya + arıza)',
    'Ürünler dolum makinesinden geçer, 6\'lı kolilere gruplanır (Batch), bantlanır ve ürünler sayılmak üzere yeniden ayrılır (Separate). Operatör 8 saatlik vardiyada 1 saat molaya çıkar (çizelge); dolum makinesi ortalama 4 saatte bir arızalanır.',
    chain(c, p, b, k, s, d), [['Dolum makinesi', 1], ['Operatör', 1]], { replications: 10, length: 2880, warmup: 0 },
  );
  m.schedules = [{ id: rid(), name: 'Operatör vardiyası', segments: [{ capacity: 1, duration: 240 }, { capacity: 0, duration: 60 }, { capacity: 1, duration: 180 }] }];
  m.resources[1].schedule = 'Operatör vardiyası';
  m.resources[0].failure = { enabled: true, upTime: 'EXPO(240)', downTime: 'TRIA(10,20,40)' };
  return m;
}

/**
 * İş sıralı atölye (Arena ders kitaplarındaki "küçük imalat sistemi" yapısı): üç parça tipi farklı
 * iş sıralarıyla hücreler arasında Route ile taşınır; işlem süresi iş sırası adımında atanır.
 */
export function jobShop(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(13)' });
  const a = assign({
    name: 'Parça tipi ve iş sırası',
    assignments: [
      { type: 'oznitelik', name: 'Tip', value: 'DISC(0.26,1, 0.74,2, 1.0,3)' },
      { type: 'oznitelik', name: 'Varis', value: 'TNOW' },
    ],
  });
  const dt = decide({ name: 'Hangi tip?', type: 'kosul', branches: [{ value: 'Tip == 1', next: null }, { value: 'Tip == 2', next: null }] });
  const s1 = assign({ name: 'Sıra 1', assignments: [{ type: 'is-sirasi', name: 'Sequence', value: 'Tip 1 sırası' }] });
  const s2 = assign({ name: 'Sıra 2', assignments: [{ type: 'is-sirasi', name: 'Sequence', value: 'Tip 2 sırası' }] });
  const s3 = assign({ name: 'Sıra 3', assignments: [{ type: 'is-sirasi', name: 'Sequence', value: 'Tip 3 sırası' }] });
  const rStart = route({ name: 'Başlangıçtan yönlendir', type: 'sira', duration: '2' });
  const cell = (k: number) => {
    const st = station({ name: `Hücre ${k} istasyonu` });
    const p = process({ name: `Hücre ${k} işlemi`, resources: [{ resource: `Hücre ${k}`, quantity: 1 }], delay: 'IslemSuresi' });
    const r = route({ name: `Hücre ${k} çıkışı`, type: 'sira', duration: '2' });
    chain(st, p);
    p.next = r.id;
    return [st, p, r] as const;
  };
  const c1 = cell(1);
  const c2 = cell(2);
  const c3 = cell(3);
  const out = station({ name: 'Çıkış istasyonu' });
  const rec = record({ name: 'Çevrim süresi', type: 'zaman-araligi', value: 'Varis', tallyName: 'Parça çevrim süresi' });
  const d = dispose('Parça çıkışı');
  chain(c, a, dt);
  dt.branches[0].next = s1.id;
  dt.branches[1].next = s2.id;
  dt.elseNext = s3.id;
  [s1, s2, s3].forEach((s) => (s.next = rStart.id));
  chain(out, rec, d);
  const m = model(
    'İş sıralı atölye (Station/Route)',
    'Üç parça tipi, kendi iş sırasına (Sequence) göre hücreler arasında 2 dakikalık taşımayla dolaşır. İşlem süresi iş sırasının her adımında "IslemSuresi" özniteliğine atanır. Taşıma süreleri "Taşıma süresi" olarak raporlanır.',
    [c, a, dt, s1, s2, s3, rStart, ...c1, ...c2, ...c3, out, rec, d],
    [['Hücre 1', 1], ['Hücre 2', 1], ['Hücre 3', 1]],
    { replications: 10, length: 4800, warmup: 480 },
  );
  const step = (st: StationModule, t: string) => ({ station: st.id, assignments: [{ name: 'IslemSuresi', value: t }] });
  m.sequences = [
    { id: rid(), name: 'Tip 1 sırası', steps: [step(c1[0], 'TRIA(6,8,10)'), step(c2[0], 'TRIA(5,8,10)'), step(c3[0], 'TRIA(4,5,8)'), { station: out.id, assignments: [] }] },
    { id: rid(), name: 'Tip 2 sırası', steps: [step(c2[0], 'TRIA(4,6,8)'), step(c1[0], 'TRIA(3,5,7)'), { station: out.id, assignments: [] }] },
    { id: rid(), name: 'Tip 3 sırası', steps: [step(c3[0], 'TRIA(3,4,6)'), step(c1[0], 'TRIA(5,7,9)'), step(c2[0], 'TRIA(4,6,8)'), { station: out.id, assignments: [] }] },
  ];
  return m;
}

/**
 * Montaj için eşleştirme ve sinyal: gövde ve kapak ayrı hatlardan gelip Match ile eşleşir;
 * montajı biten her 5 ürün, bekleyen forklifti (Hold) Signal ile çağırır.
 */
export function holdSignalMatch(): SimModel {
  const cg = create({ name: 'Gövde gelişi', entityType: 'Gövde', interarrival: 'EXPO(4)' });
  const ck = create({ name: 'Kapak gelişi', entityType: 'Kapak', interarrival: 'EXPO(4)' });
  const pk = process({ name: 'Kapak boyama', resources: [{ resource: 'Boyahane', quantity: 1 }], delay: 'TRIA(2,3,3.5)' });
  const mt = match({ name: 'Gövde–kapak eşleştir', inputs: [{ entityType: 'Gövde', next: null }, { entityType: 'Kapak', next: null }] });
  const bt = batch({ name: 'Birleştir', type: 'kalici', size: '2' });
  const ty = assign({ name: 'Ürün oldu', assignments: [{ type: 'varlik-tipi', name: 'Entity.Type', value: 'Ürün' }] });
  const as = process({ name: 'Montaj', resources: [{ resource: 'Montajcı', quantity: 1 }], delay: 'TRIA(2,3,4)' });
  const cnt = assign({ name: 'Paletteki ürün', assignments: [{ type: 'degisken', name: 'Palet', value: 'Palet + 1' }] });
  const full = decide({ name: 'Palet doldu mu?', type: 'kosul', branches: [{ value: 'Palet >= 5', next: null }] });
  const reset = assign({ name: 'Paleti sıfırla', assignments: [{ type: 'degisken', name: 'Palet', value: '0' }] });
  const sg = signal({ name: 'Forklifti çağır', value: '1', limit: '1' });
  const out = dispose('Depoya');
  const cf = create({ name: 'Forklift', entityType: 'Forklift', interarrival: '1', maxArrivals: 2, batchSize: '1' });
  const hd = hold({ name: 'Çağrı bekle', type: 'sinyal', signal: '1' });
  const tr = process({ name: 'Paleti taşı', action: 'delay', delay: 'UNIF(6,10)', allocation: 'Transfer' });
  const rec = record({ name: 'Taşınan palet', type: 'sayac', value: '1', tallyName: 'Taşınan palet' });
  chain(cg, mt);
  chain(ck, pk, mt);
  mt.inputs[0].next = bt.id;
  mt.inputs[1].next = bt.id;
  chain(bt, ty, as, cnt, full);
  full.branches[0].next = reset.id;
  full.elseNext = out.id;
  chain(reset, sg, out);
  chain(cf, hd, tr, rec);
  rec.next = hd.id; // forklift işini bitirince yeniden çağrı bekler
  const m = model(
    'Eşleştirme ve sinyal (Match / Hold / Signal)',
    'Gövde ve boyanmış kapak Match ile eşleşir, Batch ile birleşip monte edilir. Her 5 üründe bir palet dolar ve Signal, Hold\'da bekleyen 2 forklifttan birini çağırır.',
    [cg, ck, pk, mt, bt, ty, as, cnt, full, reset, sg, out, cf, hd, tr, rec],
    [['Boyahane', 1], ['Montajcı', 1]],
    { replications: 10, length: 2400, warmup: 0 },
  );
  m.variables = [{ id: rid(), name: 'Palet', initial: 0 }];
  return m;
}

/** Gün içinde değişen müşteri yoğunluğu: saatlik varış hızları (NSPP), sonlu ufuk (09:00–17:00) */
export function bankDaily(): SimModel {
  const c = create({ name: 'Müşteri gelişi', entityType: 'Müşteri', arrivalType: 'cizelge', schedule: 'Günlük yoğunluk' });
  const p = process({ name: 'Vezne', resources: [{ resource: 'Veznedar', quantity: 1 }], delay: 'EXPO(5)' });
  const d = dispose('Müşteri çıkışı');
  const m = model(
    'Banka şubesi (gün içi yoğunluk)',
    'Şube 09:00–17:00 açık. Saatlik ortalama müşteri sayısı 20, 30, 45, öğle saatinde 60, sonra 45, 30, 25, 20 (Arena Arrival Schedule; varışlar zamana bağlı Poisson süreci). 4 veznedar ortalama 5 dakikada hizmet verir. Öğle saatindeki kuyruk birikmesini kuyruk uzunluğu grafiğinde görün.',
    chain(c, p, d), [['Veznedar', 4]], { replications: 20, length: 480, warmup: 0 },
  );
  m.schedules = [{
    id: rid(), name: 'Günlük yoğunluk', type: 'varis',
    segments: [20, 30, 45, 60, 45, 30, 25, 20].map((r) => ({ capacity: r, duration: 60 })),
  }];
  return m;
}

/**
 * Süpermarket (ders örneği): müşteriler gelir, %60 bayan/aile N(35,7), %40 bay N(25,4) dakika alışveriş yapar
 * (alışveriş sahasında kuyruk yok), sonra iki kasadan sistemdeki müşteri sayısı az olana gider (eşitse rastgele),
 * ödeme UNIF(3,7). `replay` = true: slayttaki rassal sayılarla elle benzetimin aynısı (15 müşteri, tek tekrar).
 */
const seq = (name: string, values: number[]) => values.map((v, k) => `(${name}==${k + 1})*${v}`).join(' + ');

export function supermarket(replay = false): SimModel {
  // Slayttaki elle benzetim verileri (gelişler arası süre, müşteri tipi ve alışveriş süresi, eşitlik ve kasa rassal sayıları)
  const gaps = [2.62, 1.41, 4.93, 1.75, 11.65, 4.12, 7.41, 1.92, 2.26, 0.93, 7.91, 2.44, 13.37, 4.93, 8.17];
  const tip = [2, 1, 1, 1, 1, 1, 2, 1, 2, 1, 1, 2, 2, 1, 1]; // 1 = bayan/aile, 2 = bay
  const shop = [32.28, 25.41, 23.52, 18.06, 35.84, 14.63, 29.36, 24.08, 32.56, 32.55, 45.36, 32, 13.76, 29.54, 23.59];
  const tieRs = [0.43, 0.27, 0.84, 0.48, 0.71, 0.53, 0.49, 0.17];
  const k1Rs = [0.101, 0.648, 0.633, 0.031, 0.379, 0.783, 0.024];
  const k2Rs = [0.711, 0.969, 0.700, 0.466, 0.301, 0.548, 0.890, 0.612];

  const c = create({
    name: 'Müşteri gelişi', entityType: 'Müşteri',
    // Assign N'yi artırdıktan sonra bir sonraki geliş aralığı hesaplanır
    interarrival: replay ? `${seq('N', gaps.slice(1))} + (N>=15)*1000` : 'EXPO(5)',
    firstCreation: replay ? String(gaps[0]) : '0', maxArrivals: 15,
  });
  const info = assign({
    name: 'Müşteri tipi ve alışveriş süresi',
    assignments: replay
      ? [
          { type: 'degisken', name: 'N', value: 'N + 1' },
          { type: 'oznitelik', name: 'No', value: 'N' },
          { type: 'oznitelik', name: 'Tip', value: seq('No', tip) },
          { type: 'oznitelik', name: 'AlisverisSuresi', value: seq('No', shop) },
          { type: 'oznitelik', name: 'Varis', value: 'TNOW' },
        ]
      : [
          { type: 'oznitelik', name: 'Tip', value: 'DISC(0.6,1, 1.0,2)' },
          { type: 'oznitelik', name: 'AlisverisSuresi', value: '(Tip==1)*NORM(35,7) + (Tip==2)*NORM(25,4)' },
          { type: 'oznitelik', name: 'Varis', value: 'TNOW' },
        ],
  });
  const shopP = process({ name: 'Alışveriş', action: 'delay', delay: 'AlisverisSuresi', allocation: 'VA' });
  const n1 = 'NQ(Kasa 1.Queue) + NR(Kasa 1)';
  const n2 = 'NQ(Kasa 2.Queue) + NR(Kasa 2)';
  const choose = decide({ name: 'Kasa seçimi', type: 'kosul', branches: [{ value: `${n1} < ${n2}`, next: null }, { value: `${n1} > ${n2}`, next: null }] });
  const tie = assign({ name: 'Eşitlikte rastgele', assignments: [{ type: 'degisken', name: 'E', value: 'E + 1' }, { type: 'oznitelik', name: 'U', value: replay ? seq('E', tieRs) : 'UNIF(0,1)' }] });
  const tieD = decide({ name: 'Eşitse hangi kasa?', type: 'kosul', branches: [{ value: 'U < 0.5', next: null }] });
  const a1 = assign({ name: 'Kasa 1 süresi', assignments: [{ type: 'degisken', name: 'S1', value: 'S1 + 1' }, { type: 'oznitelik', name: 'Odeme', value: replay ? `3 + 4*(${seq('S1', k1Rs)})` : 'UNIF(3,7)' }] });
  const a2 = assign({ name: 'Kasa 2 süresi', assignments: [{ type: 'degisken', name: 'S2', value: 'S2 + 1' }, { type: 'oznitelik', name: 'Odeme', value: replay ? `3 + 4*(${seq('S2', k2Rs)})` : 'UNIF(3,7)' }] });
  const p1 = process({ name: 'Kasa 1', resources: [{ resource: 'Kasa 1', quantity: 1 }], delay: 'Odeme' });
  const p2 = process({ name: 'Kasa 2', resources: [{ resource: 'Kasa 2', quantity: 1 }], delay: 'Odeme' });
  const rec = record({ name: 'Markette geçen süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Markette geçen süre' });
  const out = dispose('Marketten çıkış');
  chain(c, info, shopP, choose);
  choose.branches[0].next = a1.id;
  choose.branches[1].next = a2.id;
  choose.elseNext = tie.id;
  chain(tie, tieD);
  tieD.branches[0].next = a1.id;
  tieD.elseNext = a2.id;
  chain(a1, p1, rec);
  chain(a2, p2);
  p2.next = rec.id;
  chain(rec, out);
  const m = model(
    replay ? 'Süpermarket — slayttaki rassal sayılarla' : 'Süpermarket (iki kasa)',
    replay
      ? 'Lojistik Modelleme ve Simülasyon, 5. hafta elle benzetim örneği. Gelişler arası süreler, müşteri tipi, alışveriş süreleri ve kasa rassal sayıları slayttaki tablolardan alınmıştır; sonuçlar slayttaki çözüm tablolarıyla karşılaştırılabilir.'
      : '%60 bayan/aile N(35,7), %40 bay N(25,4) dakika alışveriş; iki kasadan sistemdeki müşteri sayısı az olana gidilir (eşitse rastgele), ödeme UNIF(3,7). Gelişler arası süre slaytta verilmediği için EXPO(5) varsayıldı (slayttaki 15 aralığın ortalaması ≈ 5,05 dk).',
    [c, info, shopP, choose, tie, tieD, a1, a2, p1, p2, rec, out],
    [['Kasa 1', 1], ['Kasa 2', 1]],
    replay ? { replications: 1, length: 0, warmup: 0, seed: 1 } : { replications: 30, length: 0, warmup: 0 },
  );
  m.variables = ['N', 'E', 'S1', 'S2'].map((name) => ({ id: rid(), name, initial: 0 }));
  return m;
}

/**
 * Benzin istasyonu (ders örneği): tek pompa. Gelişler arası süre 1/2/3/4 dk (0,30/0,40/0,20/0,10),
 * dolum 2/3/4/5 dk (0,40/0,30/0,20/0,10). Ters dönüşüm: rassal sayı ≤ birikimli olasılık → ilgili değer.
 * `replay`: slayttaki 10 müşteri ve rassal sayılar; benzetim 11:00'de (t = 0) başlar, ilk rassal sayı
 * ilk müşterinin geliş aralığıdır.
 */
const invGap = (r: string) => `(1 + (${r}>0.30) + (${r}>0.70) + (${r}>0.90))`;
const invFill = (r: string) => `(2 + (${r}>0.40) + (${r}>0.70) + (${r}>0.90))`;

export const GAS_ARRIVAL_RN = [0.25, 0.16, 0.41, 0.83, 0.65, 0.92, 0.47, 0.74, 0.99, 0.01];
export const GAS_FILL_RN = [0.36, 0.59, 0.48, 0.21, 0.17, 0.24, 0.35, 0.94, 0.89, 0.30];

export function gasStation(replay = false): SimModel {
  const next = `(${seq('N', GAS_ARRIVAL_RN.slice(1))})`;
  const c = create({
    name: 'Araç gelişi', entityType: 'Araç',
    interarrival: replay ? `${invGap(next)} + (N>=10)*1000` : 'DISC(0.30,1, 0.70,2, 0.90,3, 1.0,4)',
    firstCreation: replay ? invGap(String(GAS_ARRIVAL_RN[0])) : '0', maxArrivals: replay ? 10 : 0,
  });
  const a = assign({
    name: 'Dolum süresi',
    assignments: replay
      ? [
          { type: 'degisken', name: 'N', value: 'N + 1' },
          { type: 'oznitelik', name: 'RS', value: seq('N', GAS_FILL_RN) },
          { type: 'oznitelik', name: 'Dolum', value: invFill('RS') },
        ]
      : [{ type: 'oznitelik', name: 'Dolum', value: 'DISC(0.40,2, 0.70,3, 0.90,4, 1.0,5)' }],
  });
  const p = process({ name: 'Pompa', resources: [{ resource: 'Pompa', quantity: 1 }], delay: 'Dolum' });
  const d = dispose('İstasyondan çıkış');
  const m = model(
    replay ? 'Benzin istasyonu — slayttaki rassal sayılarla' : 'Benzin istasyonu (tek pompa)',
    replay
      ? 'Lojistik Modelleme ve Simülasyon, 5. hafta: tek pompalı benzin istasyonunun 10 müşterilik elle benzetimi. Saat 11:00 = 0. dakika. Rassal sayılar ters dönüşümle değere çevrilir (≤ birikimli olasılık).'
      : 'Tek pompa; gelişler arası 1–4 dk, dolum 2–5 dk kesikli dağılımlarla. 10 saatlik çalışma, 30 tekrar. İkinci pompa kararı için Senaryo karşılaştırma\'da Pompa kapasitesini 2 yapın.',
    chain(c, a, p, d), [['Pompa', 1]],
    replay ? { replications: 1, length: 0, warmup: 0, seed: 1 } : { replications: 30, length: 600, warmup: 0 },
  );
  if (replay) m.variables = [{ id: rid(), name: 'N', initial: 0 }];
  return m;
}

/**
 * Gazete satıcısı (ders örneği, Monte Carlo): her gün bir varlık; haber günü tipi ve talep kesikli dağılımlardan,
 * günlük kâr = 0,50·satış − 0,33·Q − 0,17·(talep − Q)⁺ + 0,05·(Q − talep)⁺ (TL). Q = alınan gazete (değişken).
 * Rassal rakamlar 01–100 (00 = 100); rakam ≤ birikimli olasılık × 100 → ilgili değer.
 */
export const NEWS_TYPE_RD = [94, 77, 49, 45, 43, 32, 49, 100, 16, 24, 31, 14, 41, 61, 85, 8, 15, 97, 52, 78];
export const NEWS_DEMAND_RD = [80, 20, 15, 88, 98, 65, 86, 73, 24, 60, 60, 29, 18, 90, 93, 73, 21, 45, 76, 96];
const NEWS_CUM: Record<1 | 2 | 3, number[]> = {
  1: [3, 8, 23, 43, 78, 93], // iyi
  2: [10, 28, 68, 88, 96, 100], // orta
  3: [44, 66, 82, 94, 100, 100], // kötü
};
const demandExpr = (rd: string) =>
  `40 + 10*(${([1, 2, 3] as const).map((t) => `(Tip==${t})*(${NEWS_CUM[t].map((c) => `(${rd}>${c})`).join(' + ')})`).join(' + ')})`;

export function newsvendor(replay = false): SimModel {
  const c = create({ name: 'Gün', entityType: 'Gün', interarrival: '1', firstCreation: '1', maxArrivals: replay ? 20 : 0 });
  const a = assign({
    name: 'Haber günü, talep ve kâr',
    assignments: [
      ...(replay ? [{ type: 'degisken' as const, name: 'G', value: 'G + 1' }] : []),
      { type: 'oznitelik', name: 'TipRD', value: replay ? seq('G', NEWS_TYPE_RD) : 'UNIF(0,100)' },
      { type: 'oznitelik', name: 'Tip', value: '1 + (TipRD>35) + (TipRD>80)' },
      { type: 'oznitelik', name: 'TalepRD', value: replay ? seq('G', NEWS_DEMAND_RD) : 'UNIF(0,100)' },
      { type: 'oznitelik', name: 'Talep', value: demandExpr('TalepRD') },
      { type: 'oznitelik', name: 'Satis', value: 'MN(Talep, Q)' },
      { type: 'oznitelik', name: 'Kar', value: '0.50*Satis - 0.33*Q - 0.17*MX(Talep - Q, 0) + 0.05*MX(Q - Talep, 0)' },
    ],
  });
  const r1 = record({ name: 'Günlük kâr', type: 'ifade', value: 'Kar', tallyName: 'Günlük kâr (TL)' });
  const r2 = record({ name: 'Toplam kâr', type: 'sayac', value: 'Kar', tallyName: 'Toplam kâr (TL)' });
  const r3 = record({ name: 'Kayıp kâr', type: 'sayac', value: '0.17*MX(Talep - Q, 0)', tallyName: 'Aşırı talepten kayıp kâr (TL)' });
  const r4 = record({ name: 'Iskarta geliri', type: 'sayac', value: '0.05*MX(Q - Talep, 0)', tallyName: 'Iskartadan gelir (TL)' });
  const d = dispose('Gün sonu');
  const m = model(
    replay ? 'Gazete satıcısı — slayttaki rassal rakamlarla' : 'Gazete satıcısı (kaç gazete alınmalı?)',
    replay
      ? 'Lojistik Modelleme ve Simülasyon, 5. hafta: 70 gazete politikasının 20 günlük elle benzetimi. Her gün bir varlıktır; haber günü tipi ve talep slayttaki rassal rakamlardan, kâr formülle hesaplanır.'
      : 'Q (alınan gazete) değişkenine göre günlük kâr; 1.000 gün, 20 tekrar. En iyi Q için Optimizasyon sekmesinde Q değişkenini 40–100, adım 10 seçip "Günlük kâr" ortalamasını en büyükleyin.',
    chain(c, a, r1, r2, r3, r4, d), [],
    replay ? { replications: 1, length: 0, warmup: 0, seed: 1, timeUnit: 'gün' } : { replications: 20, length: 1000, warmup: 0, timeUnit: 'gün' },
  );
  m.variables = [{ id: rid(), name: 'Q', initial: 70 }, ...(replay ? [{ id: rid(), name: 'G', initial: 0 }] : [])];
  return m;
}

/**
 * Kaynak kümesi örneği: bir hücrede yeni ve eski iki makine (Arena Set). Parça önce yeni makineyi dener
 * (tercih sırası); yeni makine işi eskisinin %80'i sürede yapar. Seçilen makine "Makine" özniteliğine yazılır.
 */
export function machineSet(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(4)' });
  const p = process({
    name: 'Hücre 3',
    resources: [{ resource: 'Hücre 3 makineleri', quantity: 1, type: 'kume', rule: 'tercih', saveAttr: 'Makine' }],
    delay: 'TRIA(4,6,8) * (0.8*(Makine == 1) + (Makine == 2))',
  });
  const d = dispose('Parça çıkışı');
  const m = model(
    'Kaynak kümesi: yeni ve eski makine',
    'Hücrede iki makine vardır ve bir kaynak kümesinde (Set) toplanmıştır. Parça boştaki makinelerden birini alır; ikisi de boşsa tercih sırasına göre önce yeni makine seçilir. Seçilen makinenin sırası "Makine" özniteliğine yazılır (1 = yeni, 2 = eski) ve işlem süresi buna göre hesaplanır: yeni makine eskisinin %80\'i sürede çalışır. Seçim kuralını (Sırayla, Rastgele, En az meşgul) değiştirip makinelerin kullanım oranlarını karşılaştırın.',
    chain(c, p, d), [['Yeni makine', 1], ['Eski makine', 1]], { replications: 10, length: 4800, warmup: 480 },
  );
  m.sets = [{ id: rid(), name: 'Hücre 3 makineleri', members: ['Yeni makine', 'Eski makine'] }];
  return m;
}

/** İstatistik modülü, dizi değişken ve sayaç kümesi örneği: üç tip çağrının geldiği çağrı merkezi */
export function callCenterStats(): SimModel {
  const c = create({ name: 'Çağrı gelişi', entityType: 'Çağrı', interarrival: 'EXPO(1.2)' });
  const a = assign({
    name: 'Çağrı tipi',
    assignments: [
      { type: 'oznitelik', name: 'Tip', value: 'DISC(0.5, 1, 0.8, 2, 1, 3)' },
      { type: 'degisken', name: 'Gelen(Tip)', value: 'Gelen(Tip) + 1' },
      { type: 'oznitelik', name: 'Giriş', value: 'TNOW' },
    ],
  });
  const p = process({ name: 'Görüşme', resources: [{ resource: 'Operatör', quantity: 1 }], delay: 'EXPO(Süre(Tip))' });
  const r = record({ name: 'Tipe göre bekleme', type: 'zaman-araligi', value: 'Giriş', tallyName: 'Sistemde süre', index: 'Tip' });
  const r2 = record({ name: 'Tipe göre say', tallyName: 'Tamamlanan', index: 'Tip' });
  const d = dispose('Çağrı bitti');
  const m = model(
    'İstatistikler ve diziler: çağrı merkezi',
    'Üç tip çağrı gelir (%50 bilgi, %30 satış, %20 teknik). Görüşme süresi "Süre" dizisinden okunur: Süre(1)=2, Süre(2)=3, Süre(3)=5 dk. Gelen çağrılar "Gelen(Tip)" dizisinde, tamamlananlar ve sistemde geçen süre tipe göre sayaç/gözlem kümelerinde tutulur. İstatistik modülü kuyruk uzunluğunun zaman ortalamasını, operatörlerin meşgul sayısının dağılımını (frekans) ve tekrar sonunda teknik çağrıların payını (çıktı) raporlar. İstatistik sekmesinde yeni ifadeler deneyin.',
    chain(c, a, p, r, r2, d), [['Operatör', 3]], { replications: 10, length: 2400, warmup: 120 },
  );
  m.variables = [
    { id: rid(), name: 'Gelen', initial: 0, rows: 3 },
    { id: rid(), name: 'Süre', initial: 0, rows: 3, values: [2, 3, 5] },
  ];
  m.statistics = [
    { id: rid(), name: 'Bekleyen çağrı', type: 'zaman', expression: 'NQ(Görüşme.Queue)' },
    {
      id: rid(), name: 'Meşgul operatör', type: 'frekans', expression: 'NR(Operatör)',
      categories: [{ label: '0', lo: 0, hi: 0 }, { label: '1', lo: 1, hi: 1 }, { label: '2', lo: 2, hi: 2 }, { label: '3 (hepsi)', lo: 3, hi: 3 }],
    },
    { id: rid(), name: 'Teknik çağrı payı', type: 'cikti', expression: 'Gelen(3) / MX(1, Gelen(1) + Gelen(2) + Gelen(3))' },
  ];
  return m;
}

/** Taşıyıcı (forklift) ve konveyör örneği */
export function materialHandling(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(6)' });
  const s0 = station({ name: 'Giriş' });
  const rq = request({ name: 'Forklift çağır', transporter: 'Forklift' });
  const tr = transport({ name: 'Hücre 1\'e taşı', transporter: 'Forklift' });
  const s1 = station({ name: 'Hücre 1' });
  const fr = freeT({ name: 'Forklifti bırak', transporter: 'Forklift' });
  const p1 = process({ name: 'Tornalama', resources: [{ resource: 'Torna', quantity: 1 }], delay: 'TRIA(3,4,6)' });
  const ac = access({ name: 'Banda bin', conveyor: 'Bant', cells: '2' });
  const cv = convey({ name: 'Hücre 2\'ye git', conveyor: 'Bant' });
  const s2 = station({ name: 'Hücre 2' });
  const ex = exitC({ name: 'Banttan in', conveyor: 'Bant' });
  const p2 = process({ name: 'Taşlama', resources: [{ resource: 'Taşlama tezgâhı', quantity: 1 }], delay: 'TRIA(3,4.5,6)' });
  const d = dispose('Depo');
  const m = model(
    'Malzeme taşıma: forklift ve konveyör',
    'Parçalar giriş istasyonuna gelir. Bir forklift çağrılır (2 forklift var, 60 m/dk); boş forklift bulunduğu yerden gelir ve parçayı 120 m uzaktaki Hücre 1\'e taşır. Tornalamadan sonra parça 2 hücre kaplayarak 30 m\'lik bantla (10 m/dk, hücre 1 m) Hücre 2\'ye gider, banttan inip taşlanır. Raporda forkliftlerin ve bandın kullanımı, çağırma ve binme kuyrukları görülür. Forklift sayısını 1\'e indirip bekleme süresindeki değişimi inceleyin.',
    chain(c, s0, rq, tr, s1, fr, p1, ac, cv, s2, ex, p2, d), [['Torna', 1], ['Taşlama tezgâhı', 1]], { replications: 10, length: 4800, warmup: 480 },
  );
  m.transporters = [{ id: rid(), name: 'Forklift', units: 2, velocity: 60, home: 'Giriş' }];
  m.distances = [{ id: rid(), from: 'Giriş', to: 'Hücre 1', distance: 120 }, { id: rid(), from: 'Hücre 1', to: 'Hücre 2', distance: 40 }];
  m.conveyors = [{ id: rid(), name: 'Bant', velocity: 10, cellSize: 1, type: 'birikimli', segments: [{ from: 'Hücre 1', to: 'Hücre 2', length: 30 }] }];
  return m;
}

export const SIM_TEMPLATES = [
  { key: 'bos', title: 'Basit model', desc: 'Create → Process → Dispose iskeleti.', build: emptyModel },
  { key: 'atolye', title: 'Tek tezgâhlı atölye', desc: 'İlk ders örneği: tek kaynak, tek kuyruk.', build: singleServerShop },
  { key: 'banka', title: 'Banka (M/M/2)', desc: 'Çok sunuculu kuyruk; teoriyle karşılaştırma.', build: bankMM2 },
  { key: 'market-ders', title: 'Süpermarket (ders örneği)', desc: 'Slayttaki elle benzetim: aynı rassal sayılarla, 15 müşteri, iki kasa.', build: () => supermarket(true) },
  { key: 'market', title: 'Süpermarket (iki kasa)', desc: 'Aynı sistem dağılımlarla: N(35,7)/N(25,4) alışveriş, UNIF(3,7) kasa, 30 tekrar.', build: () => supermarket(false) },
  { key: 'benzin-ders', title: 'Benzin istasyonu (ders örneği)', desc: 'Slayttaki elle benzetim: 10 araç, tek pompa, verilen rassal sayılar.', build: () => gasStation(true) },
  { key: 'benzin', title: 'Benzin istasyonu (tek pompa)', desc: 'Kesikli dağılımlarla 10 saat; ikinci pompa kararı için.', build: () => gasStation(false) },
  { key: 'gazete-ders', title: 'Gazete satıcısı (ders örneği)', desc: 'Slayttaki 20 günlük Monte Carlo benzetimi, 70 gazete.', build: () => newsvendor(true) },
  { key: 'gazete', title: 'Gazete satıcısı (kaç gazete?)', desc: 'Q değişkeniyle günlük kâr; optimizasyonla en iyi miktar.', build: () => newsvendor(false) },
  { key: 'banka-gun', title: 'Banka şubesi (gün içi yoğunluk)', desc: 'Zamana bağlı varış hızı (varış çizelgesi), sonlu ufuk.', build: bankDaily },
  { key: 'kalite', title: 'Kalite kontrol ve yeniden işleme', desc: 'Decide, geri döngü, Assign ve Record.', build: qualityRework },
  { key: 'montaj', title: 'Elektronik montaj', desc: 'İki parça tipi, ortak kaynak, grup varış.', build: electronicAssembly },
  { key: 'paketleme', title: 'Paketleme hattı', desc: 'Batch/Separate, vardiya çizelgesi, makine arızası.', build: packagingLine },
  { key: 'is-sirasi', title: 'İş sıralı atölye', desc: 'Station, Route ve iş sırası (Sequence) ile hücreler arası taşıma.', build: jobShop },
  { key: 'kume', title: 'Kaynak kümesi (yeni ve eski makine)', desc: 'Set ve seçim kuralı; seçilen makine özniteliğe yazılır.', build: machineSet },
  { key: 'istatistik', title: 'İstatistikler ve diziler (çağrı merkezi)', desc: 'Statistic modülü, dizi değişken, sayaç kümesi.', build: callCenterStats },
  { key: 'tasima', title: 'Malzeme taşıma (forklift ve konveyör)', desc: 'Taşıyıcı, mesafe, konveyör; Request/Transport/Free, Access/Convey/Exit.', build: materialHandling },
  { key: 'sinyal', title: 'Eşleştirme ve sinyal', desc: 'Match, Hold (sinyal bekle) ve Signal ile forklift çağırma.', build: holdSignalMatch },
] as const;
