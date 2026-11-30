/**
 * Kesikli olay benzetim modeli — Arena "Basic Process" panelindeki modüllere karşılık gelir.
 * Akış modülleri `next` alanlarıyla birbirine bağlanır; veri modülleri (kaynak, değişken,
 * varlık tipi) model düzeyinde tanımlanır.
 */

export type TimeUnit = 'saniye' | 'dakika' | 'saat' | 'gün';

export type Allocation = 'VA' | 'NVA' | 'Transfer' | 'Wait' | 'Other';

export interface CreateModule {
  kind: 'create';
  id: string;
  name: string;
  entityType: string;
  /** Varışlar arası süre ifadesi, ör. EXPO(5) */
  interarrival: string;
  /** Her varışta gelen varlık sayısı (ifade) */
  batchSize: string;
  /** Toplam en fazla varış sayısı (0 = sınırsız) */
  maxArrivals: number;
  firstCreation: string;
  /** 'aralik': varışlar arası süre ifadesi; 'cizelge': zamana bağlı varış hızı (Arena Arrival Schedule, NSPP) */
  arrivalType?: 'aralik' | 'cizelge';
  /** Varış çizelgesinin adı ('cizelge' tipinde) */
  schedule?: string;
  next: string | null;
}

export type ProcessAction = 'delay' | 'seize-delay' | 'seize-delay-release' | 'delay-release';

/**
 * Kümeden kaynak seçme kuralı (Arena Selection Rule):
 * sirali = Cyclical, rastgele = Random, tercih = Preferred Order,
 * en-az-mesgul = Smallest Number Busy, en-cok-bos = Largest Remaining Capacity
 */
export type SetRule = 'sirali' | 'rastgele' | 'tercih' | 'en-az-mesgul' | 'en-cok-bos';

export const SET_RULE_LABEL: Record<SetRule, string> = {
  tercih: 'Tercih sırası (Preferred Order)',
  sirali: 'Sırayla (Cyclical)',
  rastgele: 'Rastgele (Random)',
  'en-az-mesgul': 'En az meşgul (Smallest Number Busy)',
  'en-cok-bos': 'En çok boş kapasite (Largest Remaining Capacity)',
};

export interface ResourceUse {
  /** Kaynak adı; type = 'kume' ise küme adı */
  resource: string;
  quantity: number;
  /** Kaynak mı, kaynak kümesi mi (Arena: Resource / Set). Varsayılan kaynak. */
  type?: 'kaynak' | 'kume';
  /** Kümeden seçim kuralı (yalnız küme) */
  rule?: SetRule;
  /** Seçilen üyenin küme içindeki sırası (1'den başlar) bu özniteliğe yazılır (Arena: Save Attribute) */
  saveAttr?: string;
}

/** Kaynak kümesi (Arena Set): üyeleri kaynak adlarıdır; sıra, tercih sırasıdır */
export interface SetDef {
  id: string;
  name: string;
  members: string[];
}

export interface ProcessModule {
  kind: 'process';
  id: string;
  name: string;
  action: ProcessAction;
  priority: 1 | 2 | 3; // Yüksek / Orta / Düşük
  resources: ResourceUse[];
  delay: string;
  allocation: Allocation;
  queueRule: 'FIFO' | 'LIFO' | 'LVF' | 'HVF';
  /** LVF/HVF için öznitelik adı */
  rankAttribute: string;
  next: string | null;
}

export interface DecideBranch {
  /** Olasılık (yüzde) veya koşul ifadesi */
  value: string;
  next: string | null;
}

export interface DecideModule {
  kind: 'decide';
  id: string;
  name: string;
  type: 'olasilik' | 'kosul';
  /** 2 yollu karar: tek dal + "else"; n yollu: birden çok dal + "else" */
  branches: DecideBranch[];
  elseNext: string | null;
}

export interface Assignment {
  /** 'is-sirasi': value = iş sırası (Sequence) adı; varlığın adımı sıfırlanır */
  type: 'oznitelik' | 'degisken' | 'varlik-tipi' | 'is-sirasi';
  name: string;
  value: string;
}

export interface AssignModule {
  kind: 'assign';
  id: string;
  name: string;
  assignments: Assignment[];
  next: string | null;
}

export interface RecordModule {
  kind: 'record';
  id: string;
  name: string;
  type: 'sayac' | 'zaman-araligi' | 'ifade';
  /** sayaç: artış miktarı; zaman aralığı: öznitelik adı; ifade: kaydedilecek ifade */
  value: string;
  /** İstatistiğin rapordaki adı */
  tallyName: string;
  /** Sayaç/gözlem kümesi (Arena Counter Set / Tally Set): doluysa ad "Ad(indeks)" olur */
  index?: string;
  next: string | null;
}

export interface DisposeModule {
  kind: 'dispose';
  id: string;
  name: string;
}

/**
 * Batch (gruplama): varlıklar belirtilen sayıya ulaşınca tek bir temsilci varlıkta birleşir.
 * Geçici grup Separate ile yeniden ayrılabilir; kalıcı grupta üyeler sistemden çıkar.
 * Temsilci, son gelen üyenin özniteliklerini taşır (Arena "Last" kuralı).
 */
export interface BatchModule {
  kind: 'batch';
  id: string;
  name: string;
  type: 'gecici' | 'kalici';
  /** Grup büyüklüğü (ifade) */
  size: string;
  /** 'herhangi': gelen sırayla; 'oznitelik': aynı öznitelik değerine sahip olanlar birlikte */
  rule: 'herhangi' | 'oznitelik';
  attribute: string;
  next: string | null;
}

/**
 * Separate (ayırma): geçici grubu üyelerine ayırır veya varlığın kopyalarını oluşturur.
 * Kopyalamada asıl varlık "next", kopyalar "duplicateNext" çıkışından devam eder.
 */
export interface SeparateModule {
  kind: 'separate';
  id: string;
  name: string;
  type: 'grubu-ayir' | 'kopyala';
  /** Kopya sayısı (ifade) */
  copies: string;
  next: string | null;
  duplicateNext: string | null;
}

/**
 * Hold (bekletme) — Arena Advanced Process:
 *  - 'sinyal' (Wait for Signal): varlık, kendi "bekleme değeri" ile aynı değerde bir Signal gelene kadar bekler.
 *  - 'kosul' (Scan for Condition): koşul doğru olana kadar bekler; koşul her olaydan sonra denetlenir.
 */
export interface HoldModule {
  kind: 'hold';
  id: string;
  name: string;
  type: 'sinyal' | 'kosul';
  /** Bekleme değeri (sinyal kodu) ifadesi; varlık geldiğinde hesaplanır */
  signal: string;
  /** Bir sinyalde bu Hold'dan en fazla kaç varlık çıkar (boş = hepsi) */
  limit: string;
  condition: string;
  next: string | null;
}

/** Signal: belirtilen değerde sinyal gönderir; o değeri bekleyen Hold'lardaki varlıklar serbest kalır */
export interface SignalModule {
  kind: 'signal';
  id: string;
  name: string;
  value: string;
  /** Bu sinyalle toplam en fazla kaç varlık serbest kalır (boş = sınırsız) */
  limit: string;
  next: string | null;
}

/**
 * Match (eşleştirme): her girişte (varlık tipine göre ayrı kuyruk) en az bir varlık olunca
 * birer varlık aynı anda kendi çıkışından devam eder. İsteğe bağlı olarak aynı öznitelik değerine göre eşleşir.
 */
export interface MatchModule {
  kind: 'match';
  id: string;
  name: string;
  inputs: { entityType: string; next: string | null }[];
  rule: 'herhangi' | 'oznitelik';
  attribute: string;
}

/** Station (istasyon): Route ile gelinen yer; varlık sıfır sürede "next" modülüne geçer */
export interface StationModule {
  kind: 'station';
  id: string;
  name: string;
  next: string | null;
}

/**
 * Route (yönlendirme): varlığı taşıma süresi sonunda bir istasyona gönderir (süre "Taşıma" olarak kaydedilir).
 *  - 'istasyon': sabit hedef istasyon
 *  - 'sira': varlığın iş sırasındaki (Sequence) bir sonraki istasyon
 */
export interface RouteModule {
  kind: 'route';
  id: string;
  name: string;
  duration: string;
  type: 'istasyon' | 'sira';
  /** Hedef Station modülünün kimliği ('istasyon' tipinde) */
  destination: string | null;
}

/* ── Malzeme taşıma (Arena Advanced Transfer): taşıyıcılar ve konveyörler ── */

/** Taşıyıcı seçimi: en yakın boş birim, sırayla, rastgele, tercih sırası (1. birim önce) */
export type TransporterRule = 'en-yakin' | 'sirali' | 'rastgele' | 'tercih';
export const TRANSPORTER_RULE_LABEL: Record<TransporterRule, string> = {
  'en-yakin': 'En yakın (Smallest Distance)',
  sirali: 'Sırayla (Cyclical)',
  rastgele: 'Rastgele (Random)',
  tercih: 'Tercih sırası (Preferred Order)',
};

/** Request: varlığın bulunduğu istasyona boş bir taşıyıcı birimi çağırır ve alır */
export interface RequestModule {
  kind: 'request';
  id: string;
  name: string;
  transporter: string;
  rule: TransporterRule;
  /** Alınan birimin numarası (1'den) bu özniteliğe yazılır; boşsa yazılmaz */
  saveAttr: string;
  next: string | null;
}

/** Transport: varlığı aldığı taşıyıcıyla hedef istasyona taşır (süre = mesafe / hız) */
export interface TransportModule {
  kind: 'transport';
  id: string;
  name: string;
  transporter: string;
  type: 'istasyon' | 'sira';
  destination: string | null;
}

/** Free: taşıyıcı birimini bırakır; birim bulunduğu istasyonda boş bekler */
export interface FreeModule {
  kind: 'free';
  id: string;
  name: string;
  transporter: string;
  next: string | null;
}

/** Access: varlık bulunduğu istasyonda konveyöre biner (yer açılana kadar bekler) */
export interface AccessModule {
  kind: 'access';
  id: string;
  name: string;
  conveyor: string;
  /** Kapladığı hücre sayısı */
  cells: string;
  next: string | null;
}

/** Convey: konveyörde hedef istasyona taşır */
export interface ConveyModule {
  kind: 'convey';
  id: string;
  name: string;
  conveyor: string;
  type: 'istasyon' | 'sira';
  destination: string | null;
}

/** Exit: konveyörden iner (yeri boşaltır) */
export interface ExitModule {
  kind: 'exit';
  id: string;
  name: string;
  conveyor: string;
  next: string | null;
}

export interface TransporterDef {
  id: string;
  name: string;
  /** Birim sayısı (ör. 2 forklift) */
  units: number;
  /** Hız: mesafe birimi / temel zaman birimi */
  velocity: number;
  /** Birimlerin başlangıçta beklediği Station modülünün adı */
  home: string;
}

/** İstasyonlar arası mesafe (Arena Distance); tersi tanımlı değilse aynı mesafe kullanılır */
export interface DistanceDef {
  id: string;
  from: string;
  to: string;
  distance: number;
}

export interface ConveyorDef {
  id: string;
  name: string;
  /** Hız: mesafe birimi / temel zaman birimi */
  velocity: number;
  /** Hücre boyu (mesafe birimi) */
  cellSize: number;
  /** Birikimli (accumulating): önde duran varlık yalnız arkadakileri durdurur; birikimsiz: tüm konveyör durur */
  type: 'birikimli' | 'birikimsiz';
  /** Bölümler: istasyon adından istasyon adına uzunluk; ardışık olmalı (A→B, B→C …), son istasyon ilkine dönebilir */
  segments: { from: string; to: string; length: number }[];
}

/** Search: bir kuyrukta koşulu sağlayan ilk varlığı arar; sırasını değişkene yazar (Arena Search) */
export interface SearchModule {
  kind: 'search';
  id: string;
  name: string;
  /** Aranacak kuyruğun adı (ör. "Hücre.Queue") */
  queue: string;
  /** Kuyruktaki her varlık için değerlendirilir (o varlığın öznitelikleriyle) */
  condition: string;
  /** Bulunan sıranın (1'den) yazılacağı değişken; bulunamazsa 0 */
  saveVar: string;
  /** Bulundu */
  next: string | null;
  /** Bulunamadı */
  elseNext: string | null;
}

/** Remove: kuyruktaki belirli sıradaki varlığı çıkarıp başka bir yola gönderir (Arena Remove) */
export interface RemoveModule {
  kind: 'remove';
  id: string;
  name: string;
  queue: string;
  /** Çıkarılacak varlığın kuyruktaki sırası (1'den), ör. J */
  rank: string;
  /** Remove'a gelen varlığın yolu */
  next: string | null;
  /** Kuyruktan çıkarılan varlığın yolu */
  removedNext: string | null;
}

/** PickStation: aday istasyonlar arasından ifadesi en küçük (ya da en büyük) olanı seçer */
export interface PickStationModule {
  kind: 'pickstation';
  id: string;
  name: string;
  rule: 'min' | 'max';
  /** Aday istasyon (Station modülü kimliği) ve karşılaştırma ifadesi, ör. NQ(Hücre A.Queue) + NR(Makine A) */
  candidates: { station: string | null; expr: string }[];
  /** Seçilen istasyona doğrudan bağlantı ya da taşıma süresiyle (Route) gidiş */
  transfer: 'baglanti' | 'route';
  duration: string;
}

export type FlowModule =
  | CreateModule | ProcessModule | DecideModule | AssignModule | RecordModule | DisposeModule | BatchModule | SeparateModule
  | HoldModule | SignalModule | MatchModule | StationModule | RouteModule
  | RequestModule | TransportModule | FreeModule | AccessModule | ConveyModule | ExitModule
  | SearchModule | RemoveModule | PickStationModule;

/** Varlığı başka bir istasyona götüren modüller (çıkışı Station'a bağlanır ya da iş sırasından okunur) */
export type MoveModule = RouteModule | TransportModule | ConveyModule;
export const isMove = (m: FlowModule): m is MoveModule => m.kind === 'route' || m.kind === 'transport' || m.kind === 'convey';

/**
 * İş sırası (Arena Sequence): istasyon listesi ve her adımda yapılacak öznitelik atamaları.
 * Varlığa Assign ile atanır (tip "İş sırası"); her "sıraya göre" Route bir sonraki adıma götürür.
 */
export interface SequenceDef {
  id: string;
  name: string;
  steps: { station: string; assignments: { name: string; value: string }[] }[];
}

/**
 * Kapasite düşüşünde meşgul birimlere ne olacağı (Arena Schedule Rule / Failure Rule):
 *  - ignore: kapasite hemen düşer, işteki varlık işini bitirir (kayıp süre yok sayılır)
 *  - wait: düşüş, işteki varlıklar kaynağı bırakana kadar bekler; düşüş süresi tam uygulanır
 *  - preempt: işteki varlık kesilir, kalan süresiyle kuyruğun önüne döner ve kaynak gelince devam eder
 */
export type CapRule = 'ignore' | 'wait' | 'preempt';
export const CAP_RULE_LABEL: Record<CapRule, string> = {
  ignore: 'Yok say (Ignore)',
  wait: 'Bekle (Wait)',
  preempt: 'Kes (Preempt)',
};

export interface ResourceFailure {
  enabled: boolean;
  /** Arıza başladığında meşgul birimlere uygulanacak kural (varsayılan: ignore) */
  rule?: CapRule;
  /** Arızalar arası çalışma süresi (ifade), ör. EXPO(480) */
  upTime: string;
  /** Tamir süresi (ifade), ör. TRIA(10,20,40) */
  downTime: string;
}

export interface ResourceDef {
  id: string;
  name: string;
  capacity: number;
  /** Arena Resource modülündeki maliyetler (birim zaman başına), raporlama için */
  busyCost: number;
  idleCost: number;
  /** Kapasite çizelgesi adı (vardiya); boşsa sabit kapasite */
  schedule?: string | null;
  /** Çizelgede kapasite düştüğünde uygulanacak kural (varsayılan: ignore) */
  scheduleRule?: CapRule;
  failure?: ResourceFailure;
}

/**
 * Çizelge (Arena Schedule): dilimler sırayla uygulanır ve döngü halinde tekrar eder.
 *  - 'kapasite': capacity = kaynak kapasitesi (tamsayı)
 *  - 'varis': capacity = varış hızı, SAATTE ortalama varış sayısı (Arena'daki gibi)
 */
export interface ScheduleDef {
  id: string;
  name: string;
  type?: 'kapasite' | 'varis';
  segments: { capacity: number; duration: number }[];
}

/** Temel zaman biriminin saat cinsinden karşılığı */
export const HOURS_PER_UNIT: Record<TimeUnit, number> = { saniye: 1 / 3600, dakika: 1 / 60, saat: 1, 'gün': 24 };

export interface VariableDef {
  id: string;
  name: string;
  initial: number;
  /** Dizi değişken: satır sayısı (Arena Rows). Yoksa tekil değişken. */
  rows?: number;
  /** İki boyutlu dizi: sütun sayısı (Arena Columns) */
  cols?: number;
  /** Elemanların başlangıç değerleri (satır satır); eksik olanlar `initial` alır */
  values?: number[];
}

/** İstatistik modülü (Arena Statistic) türleri */
export type StatisticType = 'zaman' | 'cikti' | 'frekans';
export const STATISTIC_LABEL: Record<StatisticType, string> = {
  zaman: 'Zamana bağlı (Time-Persistent)',
  cikti: 'Çıktı (Output)',
  frekans: 'Frekans (Frequency)',
};

export interface FrequencyCategory {
  label: string;
  /** Tek değer kategorisi için lo = hi; aralık için lo ≤ x < hi */
  lo: number;
  hi: number;
}

export interface StatisticDef {
  id: string;
  name: string;
  type: StatisticType;
  /** zaman: ortalaması alınacak ifade; çıktı: tekrar sonunda hesaplanan ifade; frekans: durumu veren ifade */
  expression: string;
  /** Frekans kategorileri; boşsa görülen her farklı değer bir kategori olur */
  categories?: FrequencyCategory[];
}

export interface RunSetup {
  replications: number;
  /** Tekrar uzunluğu (temel zaman biriminde) */
  length: number;
  warmup: number;
  timeUnit: TimeUnit;
  seed: number;
  /**
   * Durdurma koşulu (Arena: Terminating Condition). Her olaydan sonra değerlendirilir; doğru (≠ 0) olunca tekrar biter.
   * Ör. "TNOW >= 600 && ToplamWIP == 0": 600. dakikadan sonra sistemde kimse kalmayınca dur.
   */
  terminate?: string;
}

export interface SimModel {
  id: string;
  name: string;
  description: string;
  modules: FlowModule[];
  resources: ResourceDef[];
  variables: VariableDef[];
  schedules?: ScheduleDef[];
  sequences?: SequenceDef[];
  /** Kaynak kümeleri (Arena Set) */
  sets?: SetDef[];
  /** Taşıyıcılar (Arena Transporter), mesafeler (Distance) ve konveyörler (Conveyor) */
  transporters?: TransporterDef[];
  distances?: DistanceDef[];
  conveyors?: ConveyorDef[];
  /** İstatistik modülü tanımları (Arena Statistic) */
  statistics?: StatisticDef[];
  run: RunSetup;
  /** Akış şemasında modül konumları (sürükle-bırak editör); yoksa otomatik yerleşim */
  layout?: Record<string, { x: number; y: number }>;
  updatedAt: string;
}

export const ACTION_LABEL: Record<ProcessAction, string> = {
  delay: 'Delay (yalnız bekle)',
  'seize-delay': 'Seize Delay (kaynağı al, bekle)',
  'seize-delay-release': 'Seize Delay Release (al, işle, bırak)',
  'delay-release': 'Delay Release (bekle, bırak)',
};

export const KIND_LABEL: Record<FlowModule['kind'], string> = {
  create: 'Create',
  process: 'Process',
  decide: 'Decide',
  assign: 'Assign',
  record: 'Record',
  dispose: 'Dispose',
  batch: 'Batch',
  separate: 'Separate',
  hold: 'Hold',
  signal: 'Signal',
  match: 'Match',
  station: 'Station',
  route: 'Route',
  request: 'Request',
  transport: 'Transport',
  free: 'Free',
  access: 'Access',
  convey: 'Convey',
  exit: 'Exit',
  search: 'Search',
  remove: 'Remove',
  pickstation: 'PickStation',
};

/** Akıştaki doğrudan bağlantılar (sıraya göre Route'un hedefleri çalışma anında belirlenir) */
export function successors(m: FlowModule): (string | null)[] {
  switch (m.kind) {
    case 'dispose':
      return [];
    case 'decide':
      return [...m.branches.map((b) => b.next), m.elseNext];
    case 'separate':
      return m.type === 'kopyala' ? [m.next, m.duplicateNext] : [m.next];
    case 'match':
      return m.inputs.map((i) => i.next);
    case 'route':
    case 'transport':
    case 'convey':
      return m.type === 'istasyon' ? [m.destination] : [];
    case 'search':
      return [m.next, m.elseNext];
    case 'remove':
      return [m.next, m.removedNext];
    case 'pickstation':
      return m.candidates.map((c) => c.station);
    default:
      return [m.next];
  }
}

/** Modülün `target`'a giden tüm bağlantılarını kaldırır (modül silinirken) */
export function clearLinks(m: FlowModule, target: string): FlowModule {
  const c = (v: string | null) => (v === target ? null : v);
  switch (m.kind) {
    case 'dispose':
      return m;
    case 'decide':
      return { ...m, branches: m.branches.map((b) => ({ ...b, next: c(b.next) })), elseNext: c(m.elseNext) };
    case 'separate':
      return { ...m, next: c(m.next), duplicateNext: c(m.duplicateNext) };
    case 'match':
      return { ...m, inputs: m.inputs.map((i) => ({ ...i, next: c(i.next) })) };
    case 'route':
    case 'transport':
    case 'convey':
      return { ...m, destination: c(m.destination) };
    case 'search':
      return { ...m, next: c(m.next), elseNext: c(m.elseNext) };
    case 'remove':
      return { ...m, next: c(m.next), removedNext: c(m.removedNext) };
    case 'pickstation':
      return { ...m, candidates: m.candidates.map((x) => ({ ...x, station: c(x.station) })) };
    default:
      return { ...m, next: c(m.next) };
  }
}

/** Modülün ilk boş çıkışını `target`'a bağlar (yeni modül eklenirken); boş çıkış yoksa aynen döner */
export function linkFirstEmpty(m: FlowModule, target: FlowModule): FlowModule {
  switch (m.kind) {
    case 'dispose':
      return m;
    case 'decide':
      return m.elseNext === null ? { ...m, elseNext: target.id } : m;
    case 'separate':
      return m.next === null ? { ...m, next: target.id } : m.type === 'kopyala' && m.duplicateNext === null ? { ...m, duplicateNext: target.id } : m;
    case 'match': {
      const k = m.inputs.findIndex((i) => i.next === null);
      return k < 0 ? m : { ...m, inputs: m.inputs.map((i, j) => (j === k ? { ...i, next: target.id } : i)) };
    }
    case 'search':
      return m.next === null ? { ...m, next: target.id } : m.elseNext === null ? { ...m, elseNext: target.id } : m;
    case 'remove':
      return m.next === null ? { ...m, next: target.id } : m.removedNext === null ? { ...m, removedNext: target.id } : m;
    case 'pickstation': {
      const k = m.candidates.findIndex((x) => x.station === null);
      return k < 0 || target.kind !== 'station' ? m : { ...m, candidates: m.candidates.map((x, j) => (j === k ? { ...x, station: target.id } : x)) };
    }
    case 'route':
    case 'transport':
    case 'convey':
      return m.type === 'istasyon' && m.destination === null && target.kind === 'station' ? { ...m, destination: target.id } : m;
    default:
      return m.next === null ? { ...m, next: target.id } : m;
  }
}

/** Kapasitenin alabileceği en büyük değer (çizelge varsa dilimlerin en büyüğü) */
export function maxCapacity(m: SimModel, r: ResourceDef): number {
  const s = r.schedule ? m.schedules?.find((x) => x.name === r.schedule) : undefined;
  return s ? Math.max(0, ...s.segments.map((g) => g.capacity)) : r.capacity;
}

/** Arena'daki kuyruk adlandırması: "<Modül adı>.Queue" */
export const queueName = (p: { name: string }) => `${p.name}.Queue`;
