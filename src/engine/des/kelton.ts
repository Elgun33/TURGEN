/**
 * Kelton, Sadowski, Zupick — "Simulation with Arena" kitabındaki örnek modellerin TÜRGEN karşılıkları.
 *
 * Amaç: Arena derslerinde kurulan modellerin TÜRGEN'de de kurulup çalıştırılabildiğini göstermek.
 * Parametreler kitabın ders slaytlarında yayımlanan değerlerdir. Rastgele sayı akışları Arena'dakiyle
 * aynı olmadığından sonuçlar birebir değil, istatistiksel olarak karşılaştırılır.
 *
 * Arena'dan farklar her modelin açıklamasında yazılıdır (ör. arıza kuralı: TÜRGEN şimdilik yalnız Ignore).
 */
import type { SimModel } from './model';
import { assign, chain, create, decide, dispose, process, record, route, station } from './templates';

const rid = () => 'r' + Math.random().toString(36).slice(2, 8);
const sid = () => 's' + Math.random().toString(36).slice(2, 10);

function model(name: string, description: string, modules: SimModel['modules'], resources: [string, number][], run: Partial<SimModel['run']>): SimModel {
  return {
    id: sid(), name, description, modules,
    resources: resources.map(([nm, cap]) => ({ id: rid(), name: nm, capacity: cap, busyCost: 0, idleCost: 0 })),
    variables: [],
    run: { replications: 10, length: 480, warmup: 0, timeUnit: 'dakika', seed: 12345, ...run },
    updatedAt: new Date().toISOString(),
  };
}

/** Model 3-1: Basit işleme sistemi (delme merkezi) — kitabın 2. bölümdeki elle benzetiminin Arena modeli */
export function kelton31(): SimModel {
  const c = create({ name: 'Parça gelişi', entityType: 'Parça', interarrival: 'EXPO(5)' });
  const p = process({ name: 'Delme merkezi', resources: [{ resource: 'Matkap', quantity: 1 }], delay: 'TRIA(1,3,6)' });
  const d = dispose('Parça çıkışı');
  return model(
    'Kelton 3-1: Delme merkezi',
    'Simulation with Arena, Model 3-1. Parçalar ortalama 5 dakikada bir gelir (EXPO(5)), tek matkapta TRIA(1,3,6) dakika işlenir ve çıkar. Kitaptaki gibi 20 dakikalık tek tekrar; uzun dönem sonuçları için tekrar uzunluğunu artırın.',
    chain(c, p, d), [['Matkap', 1]], { replications: 1, length: 20 },
  );
}

/** Model 4-1 ve 4-2'nin ortak yapısı: elektronik montaj ve test sistemi */
function electronicCore(withRoutes = false) {
  const ca = create({ name: 'A parçası gelişi', entityType: 'A parçası', interarrival: 'EXPO(5)' });
  const aa = assign({ name: 'A özniteliklerini ata', assignments: [{ type: 'oznitelik', name: 'MuhurSuresi', value: 'TRIA(1,3,4)' }, { type: 'oznitelik', name: 'Varis', value: 'TNOW' }] });
  const pa = process({ name: 'A hazırlık', resources: [{ resource: 'A hazırlık', quantity: 1 }], delay: 'TRIA(1,4,8)' });
  const cb = create({ name: 'B parçası gelişi', entityType: 'B parçası', interarrival: 'EXPO(30)', batchSize: '4' });
  const ab = assign({ name: 'B özniteliklerini ata', assignments: [{ type: 'oznitelik', name: 'MuhurSuresi', value: 'WEIB(2.5,5.3)' }, { type: 'oznitelik', name: 'Varis', value: 'TNOW' }] });
  const pb = process({ name: 'B hazırlık', resources: [{ resource: 'B hazırlık', quantity: 1 }], delay: 'TRIA(3,5,10)' });
  const seal = process({ name: 'Mühürleme', resources: [{ resource: 'Mühürleyici', quantity: 1 }], delay: 'MuhurSuresi' });
  const dc = decide({ name: 'Mühürleme muayenesi', branches: [{ value: '9', next: null }] });
  const rw = process({ name: 'Yeniden işleme', resources: [{ resource: 'Yeniden işleme', quantity: 1 }], delay: 'EXPO(45)' });
  const dc2 = decide({ name: 'Yeniden işleme muayenesi', branches: [{ value: '20', next: null }] });
  const recShip = record({ name: 'Sevk edilen süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Sevk edilen parça süresi' });
  const recSalv = record({ name: 'Kurtarılan süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Kurtarılan parça süresi' });
  const recScrap = record({ name: 'Hurda süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Hurda parça süresi' });
  const ship = dispose('Sevk edildi');
  const salv = dispose('Kurtarıldı');
  const scrap = dispose('Hurdaya ayrıldı');
  chain(recShip, ship);
  chain(recSalv, salv);
  chain(recScrap, scrap);
  // Kitaptaki gibi: muayeneyi geçemeyen (%9) yeniden işlemeye, kalan sevkiyata;
  // yeniden işlemede %20 başarısız → hurda, kalan kurtarılır.
  dc2.branches = [{ value: '20', next: recScrap.id }];
  dc2.elseNext = recSalv.id;

  if (!withRoutes) {
    chain(ca, aa, pa, seal, dc);
    chain(cb, ab, pb);
    pb.next = seal.id;
    dc.branches = [{ value: '9', next: rw.id }];
    dc.elseNext = recShip.id;
    chain(rw, dc2);
    return [ca, aa, pa, cb, ab, pb, seal, dc, rw, dc2, recShip, ship, recSalv, salv, recScrap, scrap];
  }
  // Model 4-4: her taşıma 2 dakika (Station + Route)
  const rA = route({ name: 'A hazırlığa git', duration: '2' });
  const sA = station({ name: 'A hazırlık istasyonu' });
  const rB = route({ name: 'B hazırlığa git', duration: '2' });
  const sB = station({ name: 'B hazırlık istasyonu' });
  const rAS = route({ name: 'A → mühürleme', duration: '2' });
  const rBS = route({ name: 'B → mühürleme', duration: '2' });
  const sS = station({ name: 'Mühürleme istasyonu' });
  const rSR = route({ name: 'Mühürleme → yeniden işleme', duration: '2' });
  const sR = station({ name: 'Yeniden işleme istasyonu' });
  const rShip = route({ name: 'Sevkiyata git', duration: '2' });
  const sShip = station({ name: 'Sevkiyat istasyonu' });
  const rSalv = route({ name: 'Kurtarılana git', duration: '2' });
  const sSalv = station({ name: 'Kurtarılan istasyonu' });
  const rScrap = route({ name: 'Hurdaya git', duration: '2' });
  const sScrap = station({ name: 'Hurda istasyonu' });
  chain(ca, aa, rA, sA, pa, rAS, sS, seal, dc);
  chain(cb, ab, rB, sB, pb, rBS);
  rBS.destination = sS.id;
  dc.branches = [{ value: '9', next: rSR.id }];
  dc.elseNext = rShip.id;
  chain(rSR, sR, rw, dc2);
  dc2.branches = [{ value: '20', next: rScrap.id }];
  dc2.elseNext = rSalv.id;
  chain(rShip, sShip, recShip);
  chain(rSalv, sSalv, recSalv);
  chain(rScrap, sScrap, recScrap);
  return [ca, aa, rA, sA, pa, rAS, cb, ab, rB, sB, pb, rBS, sS, seal, dc, rSR, sR, rw, dc2, rShip, sShip, recShip, ship, rSalv, sSalv, recSalv, salv, rScrap, sScrap, recScrap, scrap];
}

const RES_41: [string, number][] = [['A hazırlık', 1], ['B hazırlık', 1], ['Mühürleyici', 1], ['Yeniden işleme', 1]];

/** Model 4-1: Elektronik montaj ve test sistemi (temel model) */
export function kelton41(): SimModel {
  return model(
    'Kelton 4-1: Elektronik montaj ve test',
    'Simulation with Arena, Model 4-1. A parçaları EXPO(5), B parçaları 4\'lü gruplar halinde EXPO(30) dakikada bir gelir. Hazırlık: A TRIA(1,4,8), B TRIA(3,5,10). Ortak mühürleyici: A TRIA(1,3,4), B WEIB(2.5,5.3). Muayenede %9 başarısız → yeniden işleme EXPO(45); bunların %80\'i kurtarılır, %20\'si hurda. Dört 8 saatlik vardiya (1.920 dk). Kitaba göre darboğaz yeniden işlemedir.',
    electronicCore(), RES_41, { replications: 10, length: 1920 },
  );
}

/** Model 4-2: Vardiya çizelgesi ve mühürleyici arızası eklenmiş sistem */
export function kelton42(): SimModel {
  const m = model(
    'Kelton 4-2: Çizelge ve arıza',
    'Simulation with Arena, Model 4-2. Model 4-1\'e ek olarak: gün 16 saat (iki vardiya); yeniden işlemede 1. vardiyada 1, 2. vardiyada 2 operatör (çizelge). Mühürleyici ortalama 2 saatte bir arızalanır (EXPO(120)), tamir EXPO(4) dakika sürer. 10 gün (9.600 dk). TÜRGEN farkı: çizelge ve arıza kuralı şimdilik yalnız Ignore; kitaptaki raf (Frequency) analizi henüz yok.',
    electronicCore(), RES_41, { replications: 10, length: 9600 },
  );
  m.schedules = [{ id: rid(), name: 'Yeniden işleme vardiyası', segments: [{ capacity: 1, duration: 480 }, { capacity: 2, duration: 480 }] }];
  m.resources[3].schedule = 'Yeniden işleme vardiyası';
  m.resources[2].failure = { enabled: true, upTime: 'EXPO(120)', downTime: 'EXPO(4)' };
  return m;
}

/** Model 4-4: İstasyonlar arası 2 dakikalık taşıma (Station + Route) */
export function kelton44(): SimModel {
  const m = model(
    'Kelton 4-4: İstasyonlar arası taşıma',
    'Simulation with Arena, Model 4-4. Model 4-2\'nin yapısına istasyonlar ve rotalar eklenir; tüm parça taşımaları 2 dakika sürer (Route Time = 2). Kitaptaki öneri: taşıma süresini EXPO(2) yapıp varlıkların ayrıldığını görün.',
    electronicCore(true), RES_41, { replications: 10, length: 9600 },
  );
  m.schedules = [{ id: rid(), name: 'Yeniden işleme vardiyası', segments: [{ capacity: 1, duration: 480 }, { capacity: 2, duration: 480 }] }];
  m.resources[3].schedule = 'Yeniden işleme vardiyası';
  m.resources[2].failure = { enabled: true, upTime: 'EXPO(120)', downTime: 'EXPO(4)' };
  return m;
}

/** Model 5-1: Basit çağrı merkezi (hat sınırı, üç çağrı tipi, öncelik, durdurma koşulu) */
export function kelton51(): SimModel {
  const c = create({ name: 'Çağrı gelişi', entityType: 'Çağrı', arrivalType: 'cizelge', schedule: 'Çağrı hızı' });
  const a0 = assign({ name: 'Çağrıyı say', assignments: [{ type: 'degisken', name: 'ToplamWIP', value: 'ToplamWIP + 1' }, { type: 'oznitelik', name: 'Varis', value: 'TNOW' }] });
  const rAll = record({ name: 'Gelen çağrı', type: 'sayac', value: '1', tallyName: 'Gelen çağrı' });
  const dLine = decide({ name: 'Boş hat var mı?', type: 'kosul', branches: [{ value: 'NR(Hat) < MR(Hat)', next: null }] });
  const rRej = record({ name: 'Reddedilen çağrı', type: 'sayac', value: '1', tallyName: 'Reddedilen çağrı' });
  const aRej = assign({ name: 'Reddedileni düş', assignments: [{ type: 'degisken', name: 'ToplamWIP', value: 'ToplamWIP - 1' }] });
  const xRej = dispose('Meşgul sinyali');
  const pLine = process({ name: 'Hattı al ve kaydet', action: 'seize-delay', resources: [{ resource: 'Hat', quantity: 1 }], delay: 'UNIF(0.1,0.6)' });
  const dType = decide({ name: 'Çağrı tipi', branches: [{ value: '76', next: null }, { value: '16', next: null }] });
  // Teknik destek: ürün tipi 25/34/41, kayıt UNIF(0.1,0.5), görüşme TRIA(3,6,18)
  const dProd = decide({ name: 'Ürün tipi', branches: [{ value: '25', next: null }, { value: '34', next: null }] });
  const techRec = [1, 2, 3].map((k) => process({ name: `Teknik ${k} kayıt`, action: 'delay', delay: 'UNIF(0.1,0.5)' }));
  const tech = [1, 2, 3].map((k) => process({ name: `Teknik destek ${k}`, resources: [{ resource: `Teknik ${k}`, quantity: 1 }], delay: 'TRIA(3,6,18)' }));
  // Satış: TRIA(4,15,45), öncelik 0; sipariş durumu aktarımı: TRIA(2,3,4), öncelik 1 (aynı kuyruk, düşük değer önce)
  const aSales = assign({ name: 'Satış çağrısı', assignments: [{ type: 'oznitelik', name: 'SatisSuresi', value: 'TRIA(4,15,45)' }, { type: 'oznitelik', name: 'Oncelik', value: '0' }] });
  const pSales = process({ name: 'Satış', resources: [{ resource: 'Satış', quantity: 1 }], delay: 'SatisSuresi', queueRule: 'LVF', rankAttribute: 'Oncelik' });
  const pStatus = process({ name: 'Otomatik sipariş durumu', action: 'delay', delay: 'TRIA(2,3,4)' });
  const dTransfer = decide({ name: 'Satışa aktarılsın mı?', branches: [{ value: '15', next: null }] });
  const aTransfer = assign({ name: 'Sipariş durumu aktarımı', assignments: [{ type: 'oznitelik', name: 'SatisSuresi', value: 'TRIA(2,3,4)' }, { type: 'oznitelik', name: 'Oncelik', value: '1' }] });
  const pFree = process({ name: 'Hattı bırak', action: 'delay-release', resources: [{ resource: 'Hat', quantity: 1 }], delay: '0' });
  const rDone = record({ name: 'Tamamlanan çağrı', type: 'sayac', value: '1', tallyName: 'Tamamlanan çağrı' });
  const rTime = record({ name: 'Sistemde kalma', type: 'zaman-araligi', value: 'Varis', tallyName: 'Tamamlanan çağrı süresi' });
  const aDone = assign({ name: 'Tamamlananı düş', assignments: [{ type: 'degisken', name: 'ToplamWIP', value: 'ToplamWIP - 1' }] });
  const xDone = dispose('Çağrı bitti');

  chain(c, a0, rAll, dLine);
  dLine.branches[0].next = pLine.id;
  dLine.elseNext = rRej.id;
  chain(rRej, aRej, xRej);
  chain(pLine, dType);
  dType.branches = [{ value: '76', next: dProd.id }, { value: '16', next: aSales.id }];
  dType.elseNext = pStatus.id;
  dProd.branches = [{ value: '25', next: techRec[0].id }, { value: '34', next: techRec[1].id }];
  dProd.elseNext = techRec[2].id;
  techRec.forEach((r, k) => { r.next = tech[k].id; tech[k].next = pFree.id; });
  chain(aSales, pSales, pFree);
  chain(pStatus, dTransfer);
  dTransfer.branches = [{ value: '15', next: aTransfer.id }];
  dTransfer.elseNext = pFree.id;
  aTransfer.next = pSales.id;
  chain(pFree, rDone, rTime, aDone, xDone);

  const m = model(
    'Kelton 5-1: Çağrı merkezi',
    'Simulation with Arena, Model 5-1. Çağrılar 08:00–18:00 arası ortalama 0,857 dakikada bir gelir (saatte 70). 26 hat vardır; boş hat yoksa meşgul sinyali alıp ayrılır. %76 teknik destek (ürün 1/2/3: %25/%34/%41; 2, 3, 3 personel; TRIA(3,6,18)), %16 satış (4 personel, TRIA(4,15,45)), %8 otomatik sipariş durumu (TRIA(2,3,4)); bunların %15\'i satışa aktarılır ve satış çağrılarından sonra gelir. 18:00\'den sonra içerideki çağrılar bitince durur (durdurma koşulu). Kitaptaki tek tekrar: 734 gelen, 643 tamamlanan, 91 reddedilen.',
    [c, a0, rAll, dLine, rRej, aRej, xRej, pLine, dType, dProd, ...techRec, ...tech, aSales, pSales, pStatus, dTransfer, aTransfer, pFree, rDone, rTime, aDone, xDone],
    [['Hat', 26], ['Teknik 1', 2], ['Teknik 2', 3], ['Teknik 3', 3], ['Satış', 4]],
    { replications: 10, length: 0, terminate: 'TNOW >= 600 && ToplamWIP == 0' },
  );
  m.variables = [{ id: rid(), name: 'ToplamWIP', initial: 0 }];
  // Saatte 70 çağrı (EXPO(0.857) ile aynı Poisson süreci) 600 dk boyunca, sonra varış yok
  m.schedules = [{ id: rid(), name: 'Çağrı hızı', type: 'varis', segments: [{ capacity: 70, duration: 600 }, { capacity: 0, duration: 6000 }] }];
  return m;
}

export const KELTON_TEMPLATES = [
  { key: 'k31', title: 'Model 3-1: Delme merkezi', desc: 'Bölüm 3 — ilk Arena modeli: Create, Process, Dispose.', build: kelton31 },
  { key: 'k41', title: 'Model 4-1: Elektronik montaj ve test', desc: 'Bölüm 4 — iki parça tipi, Decide, Record, grup varış.', build: kelton41 },
  { key: 'k42', title: 'Model 4-2: Çizelge ve arıza', desc: 'Bölüm 4 — vardiya çizelgesi, mühürleyici arızası, 16 saatlik gün.', build: kelton42 },
  { key: 'k44', title: 'Model 4-4: İstasyonlar ve rotalar', desc: 'Bölüm 4 — Station ve Route ile 2 dakikalık taşıma.', build: kelton44 },
  { key: 'k51', title: 'Model 5-1: Çağrı merkezi', desc: 'Bölüm 5 — hat sınırı, üç çağrı tipi, öncelik, durdurma koşulu.', build: kelton51 },
] as const;
