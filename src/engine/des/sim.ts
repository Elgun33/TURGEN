/**
 * Kesikli olay benzetim motoru (olay planlama yaklaşımı).
 *
 * Arena ile aynı mantık:
 *   - Varlıklar Create'te doğar, modüller arasında sıfır sürede ilerler, Process'te zaman harcar.
 *   - Seize: tüm kaynaklar aynı anda müsaitse alınır, değilse varlık Process kuyruğuna girer.
 *   - Release: serbest kalan kaynak, o kaynağı bekleyen kuyruklardan öncelik ve kuyruk kuralına göre atanır.
 *   - Isınma (warm-up) sonunda tüm istatistikler sıfırlanır; sistem durumu korunur.
 *   - Her tekrar bağımsız rastgele sayı akışıyla çalışır; tekrarlar arası %95 güven aralığı hesaplanır.
 */
import { compile, Compiled, elemKey, ExprContext, FUNCTION_NAMES, identifiers, parseTarget, STATE_LABEL } from './expr';
import {
  Allocation, BatchModule, DecideModule, HOURS_PER_UNIT, HoldModule, MatchModule, maxCapacity, ProcessModule, queueName, RouteModule, SeparateModule,
  AccessModule, CapRule, ConveyModule, PickStationModule, RemoveModule, SearchModule, ExitModule, FreeModule, MoveModule, RequestModule, SetRule, SignalModule, SimModel, StatisticDef,
  successors, TransportModule,
} from './model';
import { Deque, EventHeap, Summary, summarize, Tally, TimePersistent } from './stats';

/* ───────── Rastgele sayı üreteci ───────── */

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return r === 0 ? 1e-12 : r;
  };
}

/* ───────── Doğrulama ───────── */

/** İfadelerde her zaman kullanılabilen yerleşik adlar (Arena ile aynı) */
export const BUILTIN_NAMES = ['Entity.SerialNumber', 'Entity.CreateTime'];

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

/** Yazım hatası için en yakın tanımlı ad (büyük/küçük harf farkı veya en fazla 2 harf) */
function closestName(name: string, known: Set<string>): string | null {
  let best: string | null = null;
  let bestD = 3;
  for (const k of known) {
    if (k.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')) return k;
    const dd = editDistance(name, k);
    if (dd < bestD) { bestD = dd; best = k; }
  }
  return best;
}

/** Dizi değişkenin boyutları: [satır] veya [satır, sütun]; tekil değişkende undefined */
export function dimsOf(v: { rows?: number; cols?: number }): number[] | undefined {
  if (!v.rows || v.rows < 1) return undefined;
  return v.cols && v.cols >= 1 ? [v.rows, v.cols] : [v.rows];
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateModel(m: SimModel): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Map(m.modules.map((x) => [x.id, x]));
  const resNames = new Map(m.resources.map((r) => [r.name, r]));
  const checked: { where: string; src: string }[] = [];
  const expr = (where: string, src: string) => {
    try {
      compile(src);
      checked.push({ where, src });
    } catch (e) {
      errors.push(`${where}: ifade hatalı — ${(e as Error).message} ("${src}")`);
    }
  };

  if (!m.modules.some((x) => x.kind === 'create')) errors.push('Modelde en az bir Create modülü olmalı.');
  if (!m.modules.some((x) => x.kind === 'dispose')) errors.push('Modelde en az bir Dispose modülü olmalı.');

  const known = new Set<string>([...BUILTIN_NAMES, ...m.variables.map((v) => v.name.trim())]);
  const varNames = new Set<string>();
  for (const v of m.variables) {
    const n = v.name.trim();
    if (!n) errors.push('Adı boş bir değişken var.');
    else if (varNames.has(n)) errors.push(`"${n}" adlı değişken birden fazla tanımlı.`);
    varNames.add(n);
    if (v.rows !== undefined && !(Number.isInteger(v.rows) && v.rows >= 1)) errors.push(`Değişken "${n}": satır sayısı pozitif tamsayı olmalı.`);
    if (v.cols !== undefined && !(Number.isInteger(v.cols) && v.cols >= 1)) errors.push(`Değişken "${n}": sütun sayısı pozitif tamsayı olmalı.`);
    const d = dimsOf(v);
    if (d && (v.values?.length ?? 0) > d.reduce((a, b) => a * b, 1)) warnings.push(`Değişken "${n}": ${v.values!.length} başlangıç değeri girilmiş ama dizide ${d.reduce((a, b) => a * b, 1)} eleman var; fazlası yok sayılır.`);
  }
  // Taşıyıcılar, mesafeler, konveyörler
  const stationNames = new Set(m.modules.filter((x) => x.kind === 'station').map((x) => x.name));
  const tNames = new Set<string>();
  for (const t of m.transporters ?? []) {
    if (!t.name.trim()) errors.push('Adı boş bir taşıyıcı var.');
    if (tNames.has(t.name) || resNames.has(t.name)) errors.push(`"${t.name}" adı birden fazla kaynak/taşıyıcıda kullanılmış.`);
    tNames.add(t.name);
    if (!(Number.isInteger(t.units) && t.units >= 1)) errors.push(`Taşıyıcı "${t.name}": birim sayısı pozitif tamsayı olmalı.`);
    if (!(t.velocity > 0)) errors.push(`Taşıyıcı "${t.name}": hız pozitif olmalı.`);
    if (!stationNames.has(t.home)) errors.push(`Taşıyıcı "${t.name}": başlangıç istasyonu "${t.home}" bir Station modülü değil.`);
  }
  for (const d of m.distances ?? []) {
    [d.from, d.to].forEach((n) => { if (!stationNames.has(n)) errors.push(`Mesafe ${d.from} → ${d.to}: "${n}" bir Station modülü değil.`); });
    if (!(d.distance >= 0)) errors.push(`Mesafe ${d.from} → ${d.to}: mesafe 0 veya pozitif olmalı.`);
  }
  const cNames = new Set<string>();
  for (const c of m.conveyors ?? []) {
    if (!c.name.trim()) errors.push('Adı boş bir konveyör var.');
    if (cNames.has(c.name) || resNames.has(c.name) || tNames.has(c.name)) errors.push(`"${c.name}" adı birden fazla kaynak/taşıyıcı/konveyörde kullanılmış.`);
    cNames.add(c.name);
    if (!(c.velocity > 0)) errors.push(`Konveyör "${c.name}": hız pozitif olmalı.`);
    if (!(c.cellSize > 0)) errors.push(`Konveyör "${c.name}": hücre boyu pozitif olmalı.`);
    if (!c.segments.length) errors.push(`Konveyör "${c.name}": en az bir bölüm olmalı.`);
    c.segments.forEach((sg, k) => {
      [sg.from, sg.to].forEach((n) => { if (!stationNames.has(n)) errors.push(`Konveyör "${c.name}", ${k + 1}. bölüm: "${n}" bir Station modülü değil.`); });
      if (!(sg.length > 0)) errors.push(`Konveyör "${c.name}", ${k + 1}. bölüm: uzunluk pozitif olmalı.`);
      if (k > 0 && c.segments[k - 1].to !== sg.from) errors.push(`Konveyör "${c.name}": ${k + 1}. bölüm "${c.segments[k - 1].to}" istasyonundan başlamalı (bölümler ardışık olmalı).`);
    });
  }
  const statNames = new Set<string>();
  for (const st of m.statistics ?? []) {
    const n = st.name.trim();
    if (!n) errors.push('Adı boş bir istatistik var.');
    else if (statNames.has(n)) errors.push(`"${n}" adlı istatistik birden fazla tanımlı.`);
    statNames.add(n);
    expr(`İstatistik "${n}"`, st.expression);
    (st.categories ?? []).forEach((c, k) => {
      if (!(isFinite(c.lo) && isFinite(c.hi)) || c.hi < c.lo) errors.push(`İstatistik "${n}", ${k + 1}. kategori: alt değer üst değerden büyük olamaz.`);
    });
  }
  for (const st of m.sets ?? []) {
    if (!st.name.trim()) errors.push('Kaynak kümesinin adı boş.');
    st.members.forEach((n) => { if (!resNames.has(n)) errors.push(`Küme "${st.name}": "${n}" adlı kaynak tanımlı değil.`); });
  }
  const names = new Set<string>();
  for (const x of m.modules) {
    if (names.has(x.name)) errors.push(`"${x.name}" adı birden fazla modülde kullanılmış; modül adları benzersiz olmalı.`);
    names.add(x.name);
    const succ = successors(x);
    succ.forEach((s) => {
      if (s === null) errors.push(`${x.name}: çıkış bağlantısı yok.`);
      else if (!ids.has(s)) errors.push(`${x.name}: bağlı olduğu modül bulunamadı.`);
    });
    switch (x.kind) {
      case 'create':
        if (x.arrivalType === 'cizelge') {
          const s = m.schedules?.find((y) => y.name === x.schedule);
          if (!s) errors.push(`${x.name}: varış çizelgesi seçilmeli.`);
          else if (s.type !== 'varis') errors.push(`${x.name}: "${s.name}" bir kapasite çizelgesi; varış çizelgesi seçin.`);
        } else expr(x.name + ' (varışlar arası süre)', x.interarrival);
        expr(x.name + ' (varış başına varlık)', x.batchSize);
        expr(x.name + ' (ilk varış)', x.firstCreation);
        if (!x.entityType.trim()) errors.push(`${x.name}: varlık tipi boş.`);
        break;
      case 'process':
        expr(x.name + ' (süre)', x.delay);
        if (x.action !== 'delay') {
          if (x.resources.length === 0) errors.push(`${x.name}: kaynak seçilmemiş.`);
          for (const u of x.resources) {
            if (u.type === 'kume') {
              const st = (m.sets ?? []).find((y) => y.name === u.resource);
              if (!st) { errors.push(`${x.name}: "${u.resource}" adlı kaynak kümesi tanımlı değil.`); continue; }
              if (st.members.length === 0) { errors.push(`${x.name}: "${st.name}" kümesinde üye yok.`); continue; }
              const caps = st.members.map((n) => resNames.get(n)).filter((r): r is NonNullable<typeof r> => !!r).map((r) => maxCapacity(m, r));
              if (caps.length && u.quantity > Math.max(...caps) && x.action !== 'delay-release') {
                errors.push(`${x.name}: "${st.name}" kümesinden ${u.quantity} adet isteniyor ama hiçbir üyenin kapasitesi bu kadar değil; varlıklar sonsuza kadar bekler.`);
              }
              if (u.saveAttr?.trim()) known.add(u.saveAttr.trim());
              continue;
            }
            const r = resNames.get(u.resource);
            if (!r) errors.push(`${x.name}: "${u.resource}" adlı kaynak tanımlı değil.`);
            else if (u.quantity > maxCapacity(m, r) && x.action !== 'delay-release') {
              errors.push(`${x.name}: ${u.quantity} adet "${r.name}" isteniyor ama kapasite en fazla ${maxCapacity(m, r)}; varlıklar sonsuza kadar bekler.`);
            }
          }
        }
        if ((x.queueRule === 'LVF' || x.queueRule === 'HVF') && !x.rankAttribute.trim()) {
          errors.push(`${x.name}: kuyruk kuralı için öznitelik adı girilmeli.`);
        }
        break;
      case 'decide':
        if (x.branches.length === 0) errors.push(`${x.name}: en az bir dal olmalı.`);
        if (x.type === 'olasilik') {
          let total = 0;
          x.branches.forEach((b) => {
            const v = Number(b.value);
            if (!isFinite(v) || v < 0) errors.push(`${x.name}: olasılık sayısal ve pozitif olmalı ("${b.value}").`);
            else total += v;
          });
          if (total > 100 + 1e-9) errors.push(`${x.name}: olasılıkların toplamı %${total} (en fazla %100).`);
        } else x.branches.forEach((b) => expr(x.name + ' (koşul)', b.value));
        break;
      case 'assign':
        x.assignments.forEach((a) => {
          if (!a.name.trim()) errors.push(`${x.name}: atama adı boş.`);
          if (a.type === 'oznitelik' || a.type === 'degisken') {
            expr(`${x.name} (${a.name})`, a.value);
            parseTarget(a.name).index?.forEach((ix) => expr(`${x.name} (${a.name} indeksi)`, ix));
          }
          if (a.type === 'degisken') {
            const t = parseTarget(a.name);
            const v = m.variables.find((y) => y.name.trim() === t.base);
            if (v && dimsOf(v) && !t.index) errors.push(`${x.name}: "${t.base}" bir dizi; atama için indeks yazın (ör. ${t.base}(1)).`);
            if (v && !dimsOf(v) && t.index) errors.push(`${x.name}: "${t.base}" dizi değil; indeks kullanmak için Değişkenler'de satır sayısı girin.`);
            if (v && dimsOf(v) && t.index && t.index.length !== dimsOf(v)!.length) errors.push(`${x.name}: "${t.base}" ${dimsOf(v)!.length} boyutlu; ${t.index.length} indeks yazılmış.`);
          }
        });
        break;
      case 'record':
        if (x.index?.trim()) expr(x.name + ' (küme indeksi)', x.index);
        if (x.type !== 'zaman-araligi') expr(x.name, x.value);
        else if (!x.value.trim()) errors.push(`${x.name}: zaman aralığı için öznitelik adı girilmeli.`);
        if (!x.tallyName.trim()) errors.push(`${x.name}: istatistik adı boş.`);
        break;
      case 'batch':
        expr(x.name + ' (grup büyüklüğü)', x.size);
        if (x.rule === 'oznitelik' && !x.attribute.trim()) errors.push(`${x.name}: gruplama özniteliği girilmeli.`);
        break;
      case 'separate':
        if (x.type === 'kopyala') expr(x.name + ' (kopya sayısı)', x.copies);
        break;
      case 'hold':
        if (x.type === 'sinyal') {
          expr(x.name + ' (bekleme değeri)', x.signal);
          if (x.limit.trim()) expr(x.name + ' (sınır)', x.limit);
          if (!m.modules.some((s) => s.kind === 'signal')) warnings.push(`${x.name}: modelde Signal modülü yok; varlıklar sonsuza kadar bekler.`);
        } else expr(x.name + ' (koşul)', x.condition);
        break;
      case 'signal':
        expr(x.name + ' (sinyal değeri)', x.value);
        if (x.limit.trim()) expr(x.name + ' (sınır)', x.limit);
        break;
      case 'match': {
        if (x.inputs.length < 2) errors.push(`${x.name}: en az iki giriş olmalı.`);
        const ts = x.inputs.map((i) => i.entityType.trim());
        if (ts.some((t) => !t)) errors.push(`${x.name}: her giriş için varlık tipi girilmeli.`);
        if (new Set(ts).size !== ts.length) errors.push(`${x.name}: girişlerin varlık tipleri farklı olmalı.`);
        if (x.rule === 'oznitelik' && !x.attribute.trim()) errors.push(`${x.name}: eşleştirme özniteliği girilmeli.`);
        break;
      }
      case 'route':
      case 'transport':
      case 'convey':
        if (x.kind === 'route') expr(x.name + ' (taşıma süresi)', x.duration);
        if (x.kind === 'transport' && !tNames.has(x.transporter)) errors.push(`${x.name}: "${x.transporter}" adlı taşıyıcı tanımlı değil.`);
        if (x.kind === 'convey' && !cNames.has(x.conveyor)) errors.push(`${x.name}: "${x.conveyor}" adlı konveyör tanımlı değil.`);
        if (x.type === 'istasyon' && x.destination && ids.get(x.destination)?.kind !== 'station') {
          errors.push(`${x.name}: hedef bir Station modülü olmalı.`);
        }
        if (x.type === 'sira' && !(m.sequences ?? []).length) errors.push(`${x.name}: iş sırasına göre yönlendirme için en az bir iş sırası tanımlanmalı.`);
        break;
      case 'search':
        expr(x.name + ' (arama koşulu)', x.condition);
        if (!x.queue.trim()) errors.push(`${x.name}: aranacak kuyruk girilmeli.`);
        break;
      case 'remove':
        expr(x.name + ' (sıra)', x.rank);
        if (!x.queue.trim()) errors.push(`${x.name}: kuyruk girilmeli.`);
        break;
      case 'pickstation':
        if (x.candidates.length < 2) errors.push(`${x.name}: en az iki aday istasyon olmalı.`);
        x.candidates.forEach((cd, k) => {
          expr(`${x.name} (${k + 1}. aday ifadesi)`, cd.expr);
          if (cd.station && ids.get(cd.station)?.kind !== 'station') errors.push(`${x.name}: ${k + 1}. aday bir Station modülü olmalı.`);
        });
        if (x.transfer === 'route') expr(x.name + ' (taşıma süresi)', x.duration);
        break;
      case 'request':
      case 'free':
        if (!tNames.has(x.transporter)) errors.push(`${x.name}: "${x.transporter}" adlı taşıyıcı tanımlı değil.`);
        break;
      case 'access':
      case 'exit':
        if (!cNames.has(x.conveyor)) errors.push(`${x.name}: "${x.conveyor}" adlı konveyör tanımlı değil.`);
        if (x.kind === 'access') expr(x.name + ' (hücre sayısı)', x.cells);
        break;
    }
    if (x.kind === 'assign') {
      x.assignments.filter((a) => a.type === 'is-sirasi').forEach((a) => {
        if (!(m.sequences ?? []).some((s) => s.name === a.value.trim())) errors.push(`${x.name}: "${a.value}" adlı iş sırası tanımlı değil.`);
      });
    }
  }
  for (const s of m.sequences ?? []) {
    if (!s.steps.length) errors.push(`İş sırası "${s.name}": en az bir adım olmalı.`);
    s.steps.forEach((st, k) => {
      if (ids.get(st.station)?.kind !== 'station') errors.push(`İş sırası "${s.name}", ${k + 1}. adım: istasyon seçilmeli.`);
      st.assignments.forEach((a) => {
        if (!a.name.trim()) errors.push(`İş sırası "${s.name}", ${k + 1}. adım: öznitelik adı boş.`);
        expr(`İş sırası "${s.name}", ${k + 1}. adım (${a.name})`, a.value);
      });
    });
  }
  for (const r of m.resources) {
    if (r.schedule) {
      const s = m.schedules?.find((x) => x.name === r.schedule);
      if (!s) errors.push(`Kaynak "${r.name}": "${r.schedule}" adlı çizelge tanımlı değil.`);
      else if (s.type === 'varis') errors.push(`Kaynak "${r.name}": "${s.name}" bir varış çizelgesi; kapasite çizelgesi seçin.`);
    } else if (r.capacity < 1) errors.push(`Kaynak "${r.name}": kapasite en az 1 olmalı.`);
    if (r.failure?.enabled) {
      expr(`Kaynak "${r.name}" (arızalar arası süre)`, r.failure.upTime);
      expr(`Kaynak "${r.name}" (tamir süresi)`, r.failure.downTime);
    }
  }
  for (const s of m.schedules ?? []) {
    if (s.segments.length === 0) errors.push(`Çizelge "${s.name}": en az bir dilim olmalı.`);
    if (s.segments.some((g) => !(g.duration > 0))) errors.push(`Çizelge "${s.name}": dilim süreleri pozitif olmalı.`);
    if (s.type === 'varis') {
      if (s.segments.some((g) => !(g.capacity >= 0))) errors.push(`Çizelge "${s.name}": varış hızları 0 veya pozitif olmalı.`);
    } else if (s.segments.some((g) => g.capacity < 0 || !Number.isInteger(g.capacity))) {
      errors.push(`Çizelge "${s.name}": kapasiteler 0 veya pozitif tamsayı olmalı.`);
    }
  }
  // Tanımsız adlar: ifadedeki her ad bir değişken, Assign/iş sırası ile atanan bir öznitelik veya yerleşik ad olmalı.
  // (Önceden tanımsız ad sessizce 0 sayılıyordu; yazım hatası fark edilmeden sonucu bozuyordu.)
  m.modules.forEach((x) => {
    if (x.kind === 'assign') x.assignments.forEach((a) => (a.type === 'oznitelik' || a.type === 'degisken') && known.add(parseTarget(a.name).base));
    if (x.kind === 'search') known.add(x.saveVar.trim() || 'J');
  });
  (m.sequences ?? []).forEach((sq) => sq.steps.forEach((st) => st.assignments.forEach((a) => known.add(parseTarget(a.name).base))));
  const reported = new Set<string>();
  for (const { where, src } of checked) {
    for (const name of identifiers(src)) {
      if (known.has(name) || reported.has(where + '|' + name)) continue;
      reported.add(where + '|' + name);
      // Ad(…) biçiminde kullanılmışsa: ya yanlış yazılmış bir fonksiyon ya da tanımsız bir dizi
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^A-Za-z0-9_.ÇĞİÖŞÜçğıöşü])${esc}\\s*\\(`).test(src)) {
        const fn = closestName(name.toUpperCase(), new Set(FUNCTION_NAMES));
        errors.push(`${where}: "${name}(…)" bilinmeyen fonksiyon ya da tanımsız dizi${fn ? ` (bunu mu demek istediniz: ${fn}?)` : ''}. Dizi ise Değişkenler'de satır sayısıyla tanımlayın.`);
        continue;
      }
      const hint = closestName(name, known);
      errors.push(`${where}: "${name}" tanımlı değil. Değişkenler sekmesinde tanımlayın ya da önce bir Assign ile öznitelik olarak atayın${hint ? ` (bunu mu demek istediniz: "${hint}"?)` : ''}.`);
    }
  }
  const attrRef = (where: string, name: string) => {
    const n = name.trim();
    if (n && !known.has(n)) {
      const hint = closestName(n, known);
      warnings.push(`${where}: "${n}" özniteliği hiçbir Assign'da atanmıyor; değeri 0 kabul edilir${hint ? ` (bunu mu demek istediniz: "${hint}"?)` : ''}.`);
    }
  };
  m.modules.forEach((x) => {
    if (x.kind === 'record' && x.type === 'zaman-araligi') attrRef(x.name, x.value);
    if (x.kind === 'process' && (x.queueRule === 'LVF' || x.queueRule === 'HVF')) attrRef(x.name, x.rankAttribute);
    if ((x.kind === 'batch' || x.kind === 'match') && x.rule === 'oznitelik') attrRef(x.name, x.attribute);
  });

  const unlimited = m.modules.some((x) => x.kind === 'create' && x.maxArrivals <= 0);
  const hasTerm = !!m.run.terminate?.trim();
  if (hasTerm) expr('Durdurma koşulu', m.run.terminate!);
  if (m.run.length <= 0 && unlimited && !hasTerm) errors.push('Tekrar uzunluğu veya durdurma koşulu girilmeli (sınırsız varış üreten Create var).');
  if (m.run.length <= 0 && !hasTerm && m.resources.some((r) => r.schedule || r.failure?.enabled)) {
    errors.push('Çizelge veya arıza tanımlı kaynak varken tekrar uzunluğu girilmeli (bu olaylar süresiz tekrar eder).');
  }
  if (m.run.warmup >= m.run.length && m.run.length > 0) errors.push('Isınma süresi tekrar uzunluğundan kısa olmalı.');
  if (m.run.replications < 1) errors.push('Tekrar sayısı en az 1 olmalı.');

  // Erişilebilirlik
  const reach = new Set<string>();
  const stack = m.modules.filter((x) => x.kind === 'create').map((x) => x.id);
  while (stack.length) {
    const id = stack.pop()!;
    if (reach.has(id)) continue;
    reach.add(id);
    const mod = ids.get(id);
    if (mod) successors(mod).forEach((s) => s && stack.push(s));
    // Sıraya göre Route: iş sıralarındaki tüm istasyonlara ulaşabilir
    if (mod && (mod.kind === 'route' || mod.kind === 'transport' || mod.kind === 'convey') && mod.type === 'sira') (m.sequences ?? []).forEach((s) => s.steps.forEach((st) => stack.push(st.station)));
  }
  m.modules.filter((x) => !reach.has(x.id)).forEach((x) => warnings.push(`${x.name}: hiçbir Create modülünden ulaşılamıyor.`));
  m.resources
    .filter((r) => !m.modules.some((x) => x.kind === 'process' && x.action !== 'delay' && x.resources.some((u) =>
      u.type === 'kume' ? (m.sets ?? []).some((st) => st.name === u.resource && st.members.includes(r.name)) : u.resource === r.name)))
    .forEach((r) => warnings.push(`Kaynak "${r.name}" hiçbir Process'te kullanılmıyor.`));
  return { errors, warnings };
}

/* ───────── Çalışma ───────── */

interface Entity {
  serial: number;
  type: string;
  attrs: Record<string, number>;
  created: number;
  times: Record<Allocation, number>;
  seized: Map<number, number>;
  enterQueue: number;
  steps: number;
  /** Geçici Batch temsilcisinin taşıdığı üyeler */
  members?: Entity[];
  /** İş sırası (Sequence) ve sıradaki adım */
  seq?: { name: string; step: number };
  /** Hold'da beklenen sinyal değeri */
  holdVal?: number;
  /** Kümelerden alınmış üyeler: küme adı → kaynak indisleri (sonuncu en son alınan) */
  setHeld?: Map<string, number[]>;
  /** Gecikme olayı jetonu: kesilen (preempt) gecikmenin olayı geçersiz sayılır */
  dtok?: number;
  /** Kaynak alıp gecikmede olan varlık: kesilebilmesi için gereken bilgi */
  active?: { m: ProcessModule; q: QueueState; end: number; start: number; held: [number, number, string | null][] };
  /** Kesilmiş varlığın kalan işlem süresi (yeniden kaynak alınca bu kadar sürer) */
  resume?: number;
  /** En son geçtiği Station modülünün adı (taşıyıcı ve konveyör için konum) */
  station?: string;
  /** Elde tutulan taşıyıcı birimleri: taşıyıcı adı → birim indisi */
  tu?: Map<string, number>;
  /** Bindiği konveyörler: konveyör adı → kapladığı hücre */
  conv?: Map<string, number>;
}

/** Request / Access modüllerinin bekleme kuyruğu */
interface WaitQ {
  mod: RequestModule | AccessModule;
  name: string;
  items: Deque<Entity>;
  len: TimePersistent;
  wait: Tally;
}

interface HoldState {
  mod: HoldModule;
  name: string;
  items: Deque<Entity>;
  len: TimePersistent;
  wait: Tally;
  cond?: Compiled;
}

interface MatchState {
  mod: MatchModule;
  names: string[];
  queues: Deque<Entity>[];
  lens: TimePersistent[];
  waits: Tally[];
}

type Req =
  | { kind: 'r'; idx: number; qty: number }
  | { kind: 's'; set: string; members: number[]; qty: number; rule: SetRule; save: string; ptr: number };

interface QueueState {
  mod: ProcessModule;
  name: string;
  items: Deque<Entity>;
  len: TimePersistent;
  wait: Tally;
  /** Kaynak gereksinimleri: tek kaynak ya da kümeden seçilecek üye */
  reqs: Req[];
}

interface BatchState {
  mod: BatchModule;
  name: string;
  /** Gruplama anahtarı (öznitelik değeri veya tek grup) → bekleyenler */
  groups: Map<number, Entity[]>;
  count: number;
  len: TimePersistent;
  wait: Tally;
}

interface ResState {
  name: string;
  /** Çizelgeye göre planlanan kapasite */
  schedCap: number;
  failed: boolean;
  /** Etkin kapasite = arızalıysa 0, değilse planlanan */
  cap: TimePersistent;
  busy: TimePersistent;
  /** Anlık kullanım (meşgul / kapasite) ve kapasitenin pozitif olduğu süre */
  ratio: TimePersistent;
  capOn: TimePersistent;
  failedTP: TimePersistent;
  seized: number;
  busyCost: number;
  idleCost: number;
  queues: QueueState[];
  /** Bekleyen (Wait) kapasite düşüşleri: meşgul birim cap'e inince çalışır; o zamana kadar yeni alma bu sınırı aşamaz */
  pend: { cap: number; run: () => void }[];
  /** Bu kaynağı tutan ve gecikmede olan (kesilebilir) varlıklar */
  holders: Set<Entity>;
}

interface TypeStats {
  numberIn: number;
  numberOut: number;
  wip: TimePersistent;
  total: Tally;
  times: Record<Allocation, Tally>;
}

export interface Trace {
  /** Kuyruk adı → [zaman, bekleyen sayısı] */
  queues: Record<string, [number, number][]>;
  /** Kaynak adı → [zaman, meşgul birim] */
  resources: Record<string, [number, number][]>;
  wip: [number, number][];
  /**
   * Modül kimliği → [zaman, değer] (animasyon için):
   * Create/Assign/Decide/Record/Dispose: o ana kadar geçen varlık sayısı (kümülatif);
   * Process: o anda işlemde (Delay'de) olan varlık sayısı.
   */
  modules: Record<string, [number, number][]>;
  /** Process / Batch modül kimliği → kuyruk serisi (queues ile aynı dizi) */
  queueByModule: Record<string, [number, number][]>;
  /** Kaynak adı → [zaman, etkin kapasite] (çizelge ve arızalar) */
  capacity: Record<string, [number, number][]>;
  /** İz kaydı sınırına ulaşıldı mı (animasyon bu zamana kadar doğrudur) */
  truncatedAt: number | null;
}

export interface RepResult {
  entities: Record<string, {
    numberIn: number; numberOut: number; wip: number; wipMax: number;
    totalTime: number; totalMax: number; times: Record<Allocation, number>;
  }>;
  queues: Record<string, { waitTime: number; waitMax: number; numberWaiting: number; maxWaiting: number; count: number }>;
  resources: Record<string, {
    /** Anlık kullanım: kapasitenin pozitif olduğu sürede ortalama meşgul/kapasite (Arena Instantaneous Utilization) */
    utilization: number;
    /** Planlı kullanım: ortalama meşgul / ortalama kapasite (Arena Scheduled Utilization) */
    scheduledUtilization: number;
    numberBusy: number;
    numberScheduled: number;
    numberSeized: number;
    /** Arızalı geçen sürenin oranı */
    failedFraction: number;
    busyCost: number;
    idleCost: number;
  }>;
  counters: Record<string, number>;
  tallies: Record<string, { mean: number; min: number; max: number; n: number }>;
  system: { numberOut: number; wip: number; totalTime: number };
  endTime: number;
  events: number;
  /** Negatif çıkıp 0 alınan süre örneklerinin sayısı */
  negativeDurations: number;
  /** İstatistik modülü sonuçları (anahtar → değer) */
  userStats: Record<string, { section: string; stat: string; item: string; unit: StatUnit; value: number }>;
}

const ALLOCS: Allocation[] = ['VA', 'NVA', 'Wait', 'Transfer', 'Other'];

export class SimError extends Error {}

/**
 * Tek tekrar çalıştırır. opts.trace: true → grafikler için seri başına 6.000 nokta;
 * sayı → seri başına en çok o kadar nokta (animasyon için daha ayrıntılı iz).
 */
export function runReplication(model: SimModel, rep: number, opts: { trace?: boolean | number; maxEvents?: number } = {}): { result: RepResult; trace?: Trace } {
  const rand = mulberry32((model.run.seed * 1000003 + rep * 7919 + 17) >>> 0);
  const heap = new EventHeap<() => void>();
  let now = 0;
  let events = 0;
  let serial = 0;
  let afterWarmup = model.run.warmup <= 0;
  const maxEvents = opts.maxEvents ?? 20_000_000;
  const length = model.run.length > 0 ? model.run.length : Infinity;

  const mods = new Map(model.modules.map((x) => [x.id, x]));
  const vars: Record<string, number> = {};
  const arrDims = new Map<string, number[]>();
  for (const v of model.variables) {
    const d = dimsOf(v);
    if (!d) { vars[v.name.trim()] = v.initial; continue; }
    arrDims.set(v.name.trim(), d);
    let k = 0;
    for (let i = 1; i <= d[0]; i++) {
      if (d.length === 1) vars[elemKey(v.name.trim(), [i])] = v.values?.[k++] ?? v.initial;
      else for (let j = 1; j <= d[1]; j++) vars[elemKey(v.name.trim(), [i, j])] = v.values?.[k++] ?? v.initial;
    }
  }
  /** Dizi indeksini doğrular; geçersizse anlaşılır hata verir */
  const checkIdx = (name: string, idx: number[]) => {
    const d = arrDims.get(name);
    if (!d) return;
    if (idx.length !== d.length) throw new SimError(`"${name}" ${d.length} boyutlu bir dizi; ${idx.length} indeksle kullanılmış.`);
    idx.forEach((k, n) => {
      if (k < 1 || k > d[n]) throw new SimError(`"${name}" dizisinin ${n === 0 ? 'satır' : 'sütun'} indeksi ${k}; 1 ile ${d[n]} arasında olmalı.`);
    });
  };
  const schedules = new Map((model.schedules ?? []).map((s) => [s.name, s]));
  const resources: ResState[] = model.resources.map((r) => {
    const s = r.schedule ? schedules.get(r.schedule) : undefined;
    const c0 = s ? s.segments[0]?.capacity ?? 0 : r.capacity;
    return {
      name: r.name, schedCap: c0, failed: false, cap: new TimePersistent(c0, 0), busy: new TimePersistent(0, 0),
      ratio: new TimePersistent(0, 0), capOn: new TimePersistent(c0 > 0 ? 1 : 0, 0), failedTP: new TimePersistent(0, 0),
      seized: 0, busyCost: r.busyCost, idleCost: r.idleCost, queues: [], pend: [], holders: new Set(),
    };
  });
  const resByName = new Map(resources.map((r, k) => [r.name, k]));
  const setMembers = new Map((model.sets ?? []).map((st) => [st.name, st.members.map((n) => resByName.get(n)).filter((k): k is number => k !== undefined)]));
  const batches = new Map<string, BatchState>();
  const queues = new Map<string, QueueState>();
  const queuesByName = new Map<string, QueueState>();
  for (const x of model.modules) {
    if (x.kind !== 'process' || x.action === 'delay' || x.action === 'delay-release') continue;
    const q: QueueState = {
      mod: x, name: queueName(x), items: new Deque<Entity>(), len: new TimePersistent(0, 0), wait: new Tally(),
      reqs: x.resources.map((u): Req => (u.type === 'kume'
        ? { kind: 's', set: u.resource, members: setMembers.get(u.resource) ?? [], qty: u.quantity, rule: u.rule ?? 'tercih', save: u.saveAttr?.trim() ?? '', ptr: -1 }
        : { kind: 'r', idx: resByName.get(u.resource)!, qty: u.quantity })),
    };
    queues.set(x.id, q);
    queuesByName.set(q.name, q);
    queuesByName.set(x.name, q);
    q.reqs.forEach((rq) => (rq.kind === 'r' ? [rq.idx] : rq.members).forEach((idx) => {
      if (!resources[idx].queues.includes(q)) resources[idx].queues.push(q);
    }));
  }
  for (const x of model.modules) {
    if (x.kind !== 'batch') continue;
    batches.set(x.id, { mod: x, name: queueName(x), groups: new Map(), count: 0, len: new TimePersistent(0, 0), wait: new Tally() });
  }
  const holds = new Map<string, HoldState>();
  for (const x of model.modules) {
    if (x.kind !== 'hold') continue;
    holds.set(x.id, {
      mod: x, name: queueName(x), items: new Deque<Entity>(), len: new TimePersistent(0, 0), wait: new Tally(),
      cond: x.type === 'kosul' ? compile(x.condition) : undefined,
    });
  }
  const scanHolds = [...holds.values()].filter((h) => h.mod.type === 'kosul');
  const signalHolds = [...holds.values()].filter((h) => h.mod.type === 'sinyal');
  const matches = new Map<string, MatchState>();
  for (const x of model.modules) {
    if (x.kind !== 'match') continue;
    matches.set(x.id, {
      mod: x, names: x.inputs.map((_, k) => `${x.name}.Queue${k + 1}`), queues: x.inputs.map(() => new Deque<Entity>()),
      lens: x.inputs.map(() => new TimePersistent(0, 0)), waits: x.inputs.map(() => new Tally()),
    });
  }
  const sequences = new Map((model.sequences ?? []).map((s) => [s.name, s]));

  /* Taşıyıcılar ve konveyörler */
  const waitQs = new Map<string, WaitQ>();
  for (const x of model.modules) {
    if (x.kind !== 'request' && x.kind !== 'access') continue;
    waitQs.set(x.id, { mod: x, name: queueName(x), items: new Deque<Entity>(), len: new TimePersistent(0, 0), wait: new Tally() });
  }
  type TState = {
    def: NonNullable<SimModel['transporters']>[number];
    units: { loc: string; busy: boolean }[];
    busy: TimePersistent;
    ptr: number;
    requests: number;
    qs: WaitQ[];
  };
  const transporters = new Map<string, TState>();
  (model.transporters ?? []).forEach((def) => transporters.set(def.name, {
    def, units: Array.from({ length: Math.max(1, def.units) }, () => ({ loc: def.home, busy: false })),
    busy: new TimePersistent(0, 0), ptr: -1, requests: 0,
    qs: [...waitQs.values()].filter((w) => w.mod.kind === 'request' && w.mod.transporter === def.name),
  }));
  const distMap = new Map<string, number>();
  (model.distances ?? []).forEach((d) => {
    distMap.set(d.from.trim() + '\u0000' + d.to.trim(), d.distance);
    if (!distMap.has(d.to.trim() + '\u0000' + d.from.trim())) distMap.set(d.to.trim() + '\u0000' + d.from.trim(), d.distance);
  });
  /** İki istasyon arası mesafe (Distance); tanımlı değilse anlaşılır hata */
  const dist = (a: string, b: string, who: string) => {
    if (a === b) return 0;
    const d = distMap.get(a + '\u0000' + b);
    if (d === undefined) throw new SimError(`${who}: "${a}" ile "${b}" istasyonları arasında mesafe tanımlı değil (Mesafe sayfası).`);
    return d;
  };
  type CState = {
    def: NonNullable<SimModel['conveyors']>[number];
    pos: Map<string, number>;
    total: number;
    loop: boolean;
    cells: number;
    used: TimePersistent;
    /** İstasyon → son binişin zamanı ve hücresi (giriş aralığı için) */
    lastIn: Map<string, { t: number; cells: number }>;
    /** İstasyon → son varışın zamanı ve hücresi (sollama olmasın diye) */
    lastArr: Map<string, { t: number; cells: number }>;
    conveyed: number;
    qs: WaitQ[];
  };
  const conveyors = new Map<string, CState>();
  (model.conveyors ?? []).forEach((def) => {
    const pos = new Map<string, number>();
    let acc = 0;
    def.segments.forEach((sg, k) => {
      if (k === 0) pos.set(sg.from.trim(), 0);
      acc += sg.length;
      if (!pos.has(sg.to.trim())) pos.set(sg.to.trim(), acc);
    });
    const loop = def.segments.length > 0 && def.segments[def.segments.length - 1].to.trim() === def.segments[0].from.trim();
    conveyors.set(def.name, {
      def, pos, total: acc, loop, cells: Math.max(1, Math.floor(acc / Math.max(1e-9, def.cellSize))),
      used: new TimePersistent(0, 0), lastIn: new Map(), lastArr: new Map(), conveyed: 0,
      qs: [...waitQs.values()].filter((w) => w.mod.kind === 'access' && w.mod.conveyor === def.name),
    });
  });
  const types = new Map<string, TypeStats>();
  const typeStats = (t: string) => {
    let s = types.get(t);
    if (!s) {
      s = {
        // İstatistik dönemi ısınma sonunda (yoksa 0'da) başlar
        numberIn: 0, numberOut: 0, wip: new TimePersistent(0, afterWarmup ? Math.max(0, model.run.warmup) : 0), total: new Tally(),
        times: Object.fromEntries(ALLOCS.map((a) => [a, new Tally()])) as Record<Allocation, Tally>,
      };
      types.set(t, s);
    }
    return s;
  };
  model.modules.forEach((x) => x.kind === 'create' && typeStats(x.entityType));
  const sysWip = new TimePersistent(0, 0);
  const sysTotal = new Tally();
  let sysOut = 0;
  const counters: Record<string, number> = {};
  const tallies: Record<string, Tally> = {};
  model.modules.forEach((x) => {
    if (x.kind !== 'record' || x.index?.trim()) return; // kümeler ilk kayıtta oluşur
    if (x.type === 'sayac') counters[x.tallyName] = 0;
    else tallies[x.tallyName] = tallies[x.tallyName] ?? new Tally();
  });

  /* İstatistik modülü: zamana bağlı ifadeler, frekanslar ve çıktılar */
  type UserStat = { def: StatisticDef; c: Compiled; tp?: TimePersistent; cat?: Map<string, number>; curCat?: string; since: number };
  const userStats: UserStat[] = (model.statistics ?? []).map((def) => ({ def, c: compile(def.expression), since: 0 }));
  const statCat = (u: UserStat, v: number): string => {
    const cats = u.def.categories ?? [];
    if (!cats.length) return u.def.expression.trim().toUpperCase().startsWith('STATE') && STATE_LABEL[v] ? STATE_LABEL[v] : String(Number(v.toFixed(6))).replace('.', ',');
    for (const c of cats) {
      if (c.lo === c.hi ? Math.abs(v - c.lo) < 1e-9 : v >= c.lo && v < c.hi) return c.label || `${c.lo}–${c.hi}`;
    }
    return 'Diğer';
  };
  /** Her olaydan sonra çağrılır: zamana bağlı ve frekans istatistiklerini günceller */
  const updateUserStats = () => {
    for (const u of userStats) {
      if (u.def.type === 'cikti') continue;
      const v = evalFor(null, u.c);
      if (u.def.type === 'zaman') {
        if (!u.tp) u.tp = new TimePersistent(v, now);
        else if (v !== u.tp.value) u.tp.set(now, v);
      } else {
        const k = statCat(u, v);
        if (!u.cat) { u.cat = new Map(); u.curCat = k; u.since = now; }
        else if (k !== u.curCat) {
          u.cat.set(u.curCat!, (u.cat.get(u.curCat!) ?? 0) + (now - u.since));
          u.curCat = k;
          u.since = now;
        }
      }
    }
  };

  // İz (grafikler için)
  const trace: Trace | undefined = opts.trace
    ? { queues: {}, resources: {}, wip: [], modules: {}, queueByModule: {}, capacity: {}, truncatedAt: null }
    : undefined;
  const TRACE_MAX = typeof opts.trace === 'number' ? opts.trace : 6000;
  const tracePush = (arr: [number, number][], v: number) => {
    if (arr.length < TRACE_MAX) arr.push([now, v]);
    else if (trace && trace.truncatedAt === null) trace.truncatedAt = now;
  };
  // Modül sayaçları (animasyon): geçen varlık sayısı veya işlemdeki varlık sayısı
  const modCount: Record<string, number> = {};
  const modBump = (id: string, dv: number) => {
    modCount[id] = (modCount[id] ?? 0) + dv;
    if (trace) tracePush(trace.modules[id], modCount[id]);
  };
  if (trace) {
    queues.forEach((q, id) => {
      trace.queues[q.name] = [[0, 0]];
      trace.queueByModule[id] = trace.queues[q.name];
    });
    batches.forEach((b, id) => {
      trace.queues[b.name] = [[0, 0]];
      trace.queueByModule[id] = trace.queues[b.name];
    });
    holds.forEach((h, id) => {
      trace.queues[h.name] = [[0, 0]];
      trace.queueByModule[id] = trace.queues[h.name];
    });
    // Match: grafikte tüm girişlerde bekleyenlerin toplamı
    matches.forEach((s, id) => {
      trace.queues[queueName(s.mod)] = [[0, 0]];
      trace.queueByModule[id] = trace.queues[queueName(s.mod)];
    });
    resources.forEach((r) => {
      trace.resources[r.name] = [[0, 0]];
      trace.capacity[r.name] = [[0, r.cap.value]];
    });
    waitQs.forEach((w, id) => {
      trace.queues[w.name] = [[0, 0]];
      trace.queueByModule[id] = trace.queues[w.name];
    });
    transporters.forEach((t) => {
      trace.resources[t.def.name] = [[0, 0]];
      trace.capacity[t.def.name] = [[0, t.units.length]];
    });
    conveyors.forEach((c) => {
      trace.resources[c.def.name] = [[0, 0]];
      trace.capacity[c.def.name] = [[0, c.cells]];
    });
    model.modules.forEach((m) => (trace.modules[m.id] = [[0, 0]]));
    trace.wip.push([0, 0]);
  }

  /* ── Kaynak durumu: meşgul birim ve etkin kapasite değişimleri ── */
  const effCap = (r: ResState) => (r.failed ? 0 : r.schedCap);
  const refreshRes = (r: ResState) => {
    const c = effCap(r);
    r.cap.set(now, c);
    r.capOn.set(now, c > 0 ? 1 : 0);
    r.ratio.set(now, c > 0 ? Math.min(1, r.busy.value / c) : 0);
    r.failedTP.set(now, r.failed ? 1 : 0);
    if (trace) {
      tracePush(trace.resources[r.name], r.busy.value);
      tracePush(trace.capacity[r.name], c);
    }
  };
  const addBusy = (r: ResState, dv: number) => {
    r.busy.add(now, dv);
    refreshRes(r);
    // Bekleyen (Wait) kapasite düşüşü: meşgul birim yeterince azaldıysa şimdi uygula
    if (dv < 0 && r.pend.length) {
      const ready = r.pend.filter((p) => r.busy.value <= p.cap);
      if (ready.length) {
        r.pend = r.pend.filter((p) => r.busy.value > p.cap);
        ready.forEach((p) => p.run());
      }
    }
  };

  // İfade bağlamı
  let cur: Entity | null = null;
  const ctx: ExprContext = {
    rand,
    now: () => now,
    lookup: (name) => {
      if (cur && name in cur.attrs) return cur.attrs[name];
      if (name in vars) return vars[name];
      if (name === 'Entity.SerialNumber') return cur ? cur.serial : 0;
      if (name === 'Entity.CreateTime') return cur ? cur.created : 0;
      return 0;
    },
    nq: (name) => {
      const q = queuesByName.get(name);
      if (q) return q.items.length;
      for (const b of batches.values()) if (b.name === name || b.mod.name === name) return b.count;
      for (const h of holds.values()) if (h.name === name || h.mod.name === name) return h.items.length;
      for (const w of waitQs.values()) if (w.name === name || w.mod.name === name) return w.items.length;
      for (const s of matches.values()) {
        const k = s.names.indexOf(name);
        if (k >= 0) return s.queues[k].length;
        if (s.mod.name === name || queueName(s.mod) === name) return s.queues.reduce((a, q) => a + q.length, 0);
      }
      return 0;
    },
    nr: (name) => {
      const k = resByName.get(name);
      return k === undefined ? 0 : resources[k].busy.value;
    },
    mr: (name) => {
      const k = resByName.get(name);
      return k === undefined ? 0 : effCap(resources[k]);
    },
    named: (fn, name) => {
      switch (fn) {
        case 'NC': return counters[name] ?? 0;
        case 'TAVG': { const t = tallies[name]; return t && t.n ? t.mean : 0; }
        case 'TNUM': return tallies[name]?.n ?? 0;
        case 'DAVG': { const st = userStats.find((u) => u.def.name.trim() === name); return st?.tp ? st.tp.mean(now) : 0; }
        case 'STATE': {
          const k = resByName.get(name);
          if (k === undefined) return 0;
          const r = resources[k];
          return r.failed ? -4 : effCap(r) <= 0 ? -3 : r.busy.value > 0 ? -2 : -1;
        }
      }
      return 0;
    },
    index: (name, idx) => {
      checkIdx(name, idx);
      return ctx.lookup(elemKey(name, idx));
    },
  };
  /** Atama hedefi: "X" ya da "X(i, j)" → depodaki anahtar */
  const targetKey = (e: Entity | null, raw: string) => {
    const t = parseTarget(raw);
    if (!t.index) return t.base;
    const idx = t.index.map((ix) => Math.round(evalFor(e, compile(ix))));
    checkIdx(t.base, idx);
    return elemKey(t.base, idx);
  };
  const evalFor = (e: Entity | null, c: Compiled) => {
    cur = e;
    const v = c(ctx);
    if (!isFinite(v)) throw new SimError('Bir ifade sonsuz veya tanımsız değer üretti (ör. sıfıra bölme).');
    return v;
  };
  const schedule = (t: number, fn: () => void) => heap.push(t, fn);
  /** Süre ifadesi: negatif değer 0 alınır ve sayılır (raporda uyarı olarak gösterilir) */
  let negativeDurations = 0;
  const duration = (e: Entity | null, c: Compiled) => {
    const v = evalFor(e, c);
    if (v < 0) { negativeDurations++; return 0; }
    return v;
  };

  /* ── Modül davranışları ── */

  /** Varlığı sıfır süreli modüllerden (Assign, Decide, Record) döngüyle geçirir; zaman harcayan modülde durur. */
  const send = (e: Entity, start: string | null): void => {
    let id = start;
    for (;;) {
      if (id === null) throw new SimError('Bağlantısı olmayan bir modül çıkışına ulaşıldı.');
      if (++e.steps > 100000) {
        throw new SimError('Bir varlık zaman ilerlemeden 100.000 modülden geçti: modelde sonsuz döngü var (ör. süresiz bir Decide geri dönüşü).');
      }
      const m = mods.get(id)!;
      if (trace && m.kind !== 'process' && m.kind !== 'route' && m.kind !== 'transport' && m.kind !== 'convey' && m.kind !== 'request'
        && !(m.kind === 'pickstation' && m.transfer === 'route')) modBump(m.id, 1);
      switch (m.kind) {
        case 'assign':
          for (const a of m.assignments) {
            if (a.type === 'is-sirasi') {
              e.seq = { name: a.value.trim(), step: 0 };
            } else if (a.type === 'varlik-tipi') {
              typeStats(e.type).wip.add(now, -1);
              e.type = a.value.trim();
              typeStats(e.type).wip.add(now, 1);
            } else {
              const v = evalFor(e, compile(a.value));
              const key = targetKey(e, a.name);
              if (a.type === 'oznitelik') e.attrs[key] = v;
              else vars[key] = v;
            }
          }
          id = m.next;
          continue;
        case 'decide':
          id = decide(e, m);
          continue;
        case 'record':
          if (afterWarmup) {
            // Sayaç/gözlem kümesi: indeks doluysa istatistik adı "Ad(k)" olur
            const nm = m.index?.trim() ? elemKey(m.tallyName, [Math.round(evalFor(e, compile(m.index)))]) : m.tallyName;
            if (m.type === 'sayac') counters[nm] = (counters[nm] ?? 0) + evalFor(e, compile(m.value));
            else {
              const t = (tallies[nm] = tallies[nm] ?? new Tally());
              if (m.type === 'zaman-araligi') t.add(now - (e.attrs[m.value.trim()] ?? 0));
              else t.add(evalFor(e, compile(m.value)));
            }
          }
          id = m.next;
          continue;
        case 'process':
          return arriveProcess(e, m);
        case 'batch':
          return arriveBatch(e, m);
        case 'separate':
          if (m.type === 'grubu-ayir') {
            if (!e.members) { id = m.next; continue; } // grup değilse olduğu gibi geçer
            return splitBatch(e, m);
          }
          duplicate(e, m);
          id = m.next; // asıl varlık önce devam eder (kopyalar duplicate içinde gönderildi)
          continue;
        case 'hold':
          if (arriveHold(e, m)) { id = m.next; continue; }
          return;
        case 'signal':
          sendSignal(e, m);
          id = m.next;
          continue;
        case 'match':
          return arriveMatch(e, m);
        case 'station':
          e.station = m.name;
          id = m.next;
          continue;
        case 'request':
          return arriveRequest(e, m);
        case 'transport':
          return startTransport(e, m);
        case 'free':
          freeUnit(e, m);
          id = m.next;
          continue;
        case 'access':
          return arriveAccess(e, m);
        case 'convey':
          return startConvey(e, m);
        case 'exit':
          exitConveyor(e, m);
          id = m.next;
          continue;
        case 'search':
          id = search(e, m) ? m.next : m.elseNext;
          continue;
        case 'remove':
          removeFrom(e, m);
          id = m.next;
          continue;
        case 'pickstation': {
          const dest = pickStation(e, m);
          if (m.transfer === 'baglanti') { id = dest; continue; }
          const d = duration(e, compile(m.duration));
          e.times.Transfer += d;
          if (trace) modBump(m.id, 1);
          schedule(now + d, () => {
            e.steps = 0;
            if (trace) modBump(m.id, -1);
            send(e, dest);
          });
          return;
        }
        case 'route':
          return startRoute(e, m);
        case 'dispose':
          return dispose(e);
        case 'create':
          throw new SimError(`"${m.name}" bir Create modülü; varlıklar Create'e gönderilemez.`);
      }
    }
  };

  const decide = (e: Entity, m: DecideModule): string | null => {
    if (m.type === 'olasilik') {
      const u = rand() * 100;
      let acc = 0;
      for (const b of m.branches) {
        acc += Number(b.value);
        if (u < acc) return b.next;
      }
      return m.elseNext;
    }
    for (const b of m.branches) if (evalFor(e, compile(b.value)) !== 0) return b.next;
    return m.elseNext;
  };

  /** Alınabilir birim: bekleyen düşüş varsa yeni alma o sınırı aşamaz */
  const usableCap = (r: ResState) => (r.pend.length ? Math.min(effCap(r), ...r.pend.map((p) => p.cap)) : effCap(r));
  const free = (idx: number, used: Map<number, number>) => usableCap(resources[idx]) - resources[idx].busy.value - (used.get(idx) ?? 0);

  /** Tüm gereksinimler aynı anda karşılanabiliyor mu? (rastgele sayı kullanmaz) */
  const canSeize = (q: QueueState) => {
    const used = new Map<number, number>();
    for (const rq of q.reqs) {
      if (rq.kind === 'r') {
        if (free(rq.idx, used) < rq.qty) return false;
        used.set(rq.idx, (used.get(rq.idx) ?? 0) + rq.qty);
      } else {
        const k = rq.members.find((idx) => free(idx, used) >= rq.qty);
        if (k === undefined) return false;
        used.set(k, (used.get(k) ?? 0) + rq.qty);
      }
    }
    return true;
  };

  /** Kümeden kurala göre üye seçer (canSeize doğruyken çağrılır) */
  const pickMember = (rq: Extract<Req, { kind: 's' }>, used: Map<number, number>): number => {
    const ok = rq.members.map((idx, pos) => ({ idx, pos })).filter((x) => free(x.idx, used) >= rq.qty);
    switch (rq.rule) {
      case 'sirali': {
        const n = rq.members.length;
        for (let s = 1; s <= n; s++) {
          const pos = (rq.ptr + s) % n;
          const hit = ok.find((x) => x.pos === pos);
          if (hit) { rq.ptr = pos; return hit.idx; }
        }
        return ok[0].idx;
      }
      case 'rastgele': return ok[Math.min(ok.length - 1, Math.floor(rand() * ok.length))].idx;
      case 'en-az-mesgul': return ok.reduce((b, x) => (resources[x.idx].busy.value < resources[b.idx].busy.value ? x : b)).idx;
      case 'en-cok-bos': return ok.reduce((b, x) => (free(x.idx, used) > free(b.idx, used) ? x : b)).idx;
      default: return ok[0].idx;
    }
  };

  const seize = (e: Entity, q: QueueState): [number, number, string | null][] => {
    const used = new Map<number, number>();
    const held: [number, number, string | null][] = [];
    for (const rq of q.reqs) {
      const idx = rq.kind === 'r' ? rq.idx : pickMember(rq, used);
      const r = resources[idx];
      held.push([idx, rq.qty, rq.kind === 's' ? rq.set : null]);
      addBusy(r, rq.qty);
      if (afterWarmup) r.seized += rq.qty;
      e.seized.set(idx, (e.seized.get(idx) ?? 0) + rq.qty);
      if (rq.kind === 's') {
        if (!e.setHeld) e.setHeld = new Map();
        const list = e.setHeld.get(rq.set) ?? [];
        list.push(idx);
        e.setHeld.set(rq.set, list);
        if (rq.save) e.attrs[rq.save] = rq.members.indexOf(idx) + 1;
      }
    }
    return held;
  };

  /* ── Batch / Separate ── */

  const newEntity = (src: Entity, members?: Entity[]): Entity => ({
    serial: ++serial, type: src.type, attrs: { ...src.attrs }, created: src.created,
    times: { ...src.times }, seized: new Map(), enterQueue: now, steps: 0, members,
    seq: src.seq ? { ...src.seq } : undefined,
  });

  /* ── Hold / Signal ── */

  const holdLen = (h: HoldState) => {
    h.len.set(now, h.items.length);
    if (trace) tracePush(trace.queues[h.name], h.items.length);
  };
  /** Hold kuyruğundan çıkan varlığın bekleme süresini kaydeder */
  const leaveWait = (e: Entity, w: Tally) => {
    const t = now - e.enterQueue;
    e.times.Wait += t;
    if (afterWarmup) w.add(t);
    e.steps = 0;
  };

  /** Varlık beklemeden geçiyorsa true döner */
  const arriveHold = (e: Entity, m: HoldModule): boolean => {
    const h = holds.get(m.id)!;
    if (m.type === 'kosul' && h.items.length === 0 && evalFor(e, h.cond!) !== 0) {
      if (afterWarmup) h.wait.add(0);
      return true;
    }
    if (m.type === 'sinyal') e.holdVal = evalFor(e, compile(m.signal));
    e.enterQueue = now;
    h.items.push(e);
    holdLen(h);
    return false;
  };

  const sendSignal = (e: Entity, m: SignalModule) => {
    const v = evalFor(e, compile(m.value));
    let rest = m.limit.trim() ? Math.max(0, Math.round(evalFor(e, compile(m.limit)))) : Infinity;
    const released: [Entity, HoldModule][] = [];
    for (const h of signalHolds) {
      if (rest <= 0) break;
      let lim = h.mod.limit.trim() ? Math.max(0, Math.round(evalFor(null, compile(h.mod.limit)))) : Infinity;
      for (let k = 0; k < h.items.length && rest > 0 && lim > 0;) {
        const x = h.items.at(k);
        if (x.holdVal === v) {
          h.items.removeAt(k);
          leaveWait(x, h.wait);
          released.push([x, h.mod]);
          rest--;
          lim--;
        } else k++;
      }
      holdLen(h);
    }
    // Serbest kalanlar, sinyali gönderen varlık yoluna devam ettikten sonra (aynı anda) ilerler
    if (released.length) schedule(now, () => released.forEach(([x, hm]) => send(x, hm.next)));
  };

  /** Koşul bekleyen Hold'lar: koşul doğru oldukça baştaki varlık serbest kalır (her olaydan sonra) */
  const scan = () => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const h of scanHolds) {
        while (h.items.length && evalFor(h.items.at(0), h.cond!) !== 0) {
          const x = h.items.shift()!;
          leaveWait(x, h.wait);
          holdLen(h);
          send(x, h.mod.next);
          changed = true;
        }
      }
    }
  };

  /* ── Match ── */

  const matchLen = (s: MatchState) => {
    s.queues.forEach((q, k) => s.lens[k].set(now, q.length));
    if (trace) tracePush(trace.queues[queueName(s.mod)], s.queues.reduce((a, q) => a + q.length, 0));
  };

  const arriveMatch = (e: Entity, m: MatchModule) => {
    const s = matches.get(m.id)!;
    const k = m.inputs.findIndex((i) => i.entityType.trim() === e.type);
    if (k < 0) throw new SimError(`${m.name}: "${e.type}" tipi varlık için giriş tanımlı değil (girişler: ${m.inputs.map((i) => i.entityType).join(', ')}).`);
    e.enterQueue = now;
    s.queues[k].push(e);
    // Eşleşme: her kuyruktan bir varlık (öznitelikte aynı değer)
    let pick: number[] | null;
    if (m.rule === 'herhangi') pick = s.queues.every((q) => q.length > 0) ? s.queues.map(() => 0) : null;
    else {
      const key = e.attrs[m.attribute.trim()] ?? 0;
      pick = s.queues.map((q) => q.findIndex((x) => (x.attrs[m.attribute.trim()] ?? 0) === key));
      if (pick.some((i) => i < 0)) pick = null;
    }
    if (!pick) return matchLen(s);
    const out = pick.map((i, j) => s.queues[j].removeAt(i));
    matchLen(s);
    out.forEach((x, j) => leaveWait(x, s.waits[j]));
    out.forEach((x, j) => send(x, m.inputs[j].next));
  };

  /* ── Station / Route ── */

  /** Hedef istasyonu belirler: doğrudan bağlantı ya da iş sırasının sonraki adımı */
  const resolveDest = (e: Entity, m: MoveModule): string | null => {
    let dest = m.destination;
    if (m.type === 'sira') {
      const sq = e.seq ? sequences.get(e.seq.name) : undefined;
      if (!sq || !e.seq) throw new SimError(`${m.name}: "${e.type}" varlığına iş sırası atanmamış (Assign → İş sırası).`);
      if (e.seq.step >= sq.steps.length) throw new SimError(`${m.name}: varlık "${sq.name}" iş sırasının son adımını geçti; sıranın sonunda Dispose'a giden bir istasyon olmalı.`);
      const st = sq.steps[e.seq.step++];
      // Adım atamaları, varlık o istasyona yönlendirilirken yapılır (Arena Sequence)
      for (const a of st.assignments) e.attrs[targetKey(e, a.name)] = evalFor(e, compile(a.value));
      dest = st.station;
    }
    return dest;
  };

  const startRoute = (e: Entity, m: RouteModule) => {
    const dest = resolveDest(e, m);
    const d = duration(e, compile(m.duration));
    e.times.Transfer += d;
    if (trace) modBump(m.id, 1);
    schedule(now + d, () => {
      e.steps = 0;
      if (trace) modBump(m.id, -1);
      send(e, dest);
    });
  };

  /* ── Taşıyıcılar: Request / Transport / Free ── */

  const wqLen = (w: WaitQ) => {
    w.len.set(now, w.items.length);
    if (trace) tracePush(trace.queues[w.name], w.items.length);
  };
  const here = (e: Entity, who: string) => {
    if (!e.station) throw new SimError(`${who}: varlık henüz bir istasyondan geçmedi; önce bir Station modülü olmalı (taşıyıcı ve konveyör konumu istasyona göre bulunur).`);
    return e.station;
  };
  const traceT = (t: TState) => { if (trace) tracePush(trace.resources[t.def.name], t.busy.value); };

  /** Boş birim seçimi (kurala göre); yoksa -1 */
  const pickUnit = (t: TState, m: RequestModule, at: string) => {
    const free = t.units.map((u, k) => ({ u, k })).filter((x) => !x.u.busy);
    if (!free.length) return -1;
    switch (m.rule) {
      case 'sirali': {
        const n = t.units.length;
        for (let s = 1; s <= n; s++) {
          const k = (t.ptr + s) % n;
          if (!t.units[k].busy) { t.ptr = k; return k; }
        }
        return free[0].k;
      }
      case 'rastgele': return free[Math.min(free.length - 1, Math.floor(rand() * free.length))].k;
      case 'tercih': return free[0].k;
      default: {
        let best = free[0];
        let bd = dist(best.u.loc, at, m.name);
        for (const x of free.slice(1)) {
          const d = dist(x.u.loc, at, m.name);
          if (d < bd) { best = x; bd = d; }
        }
        return best.k;
      }
    }
  };

  /** Birimi varlığa verir; birim boş olarak varlığın istasyonuna gelir, sonra varlık devam eder */
  const giveUnit = (e: Entity, m: RequestModule, t: TState, k: number): void => {
    const at = here(e, m.name);
    const u = t.units[k];
    u.busy = true;
    t.busy.add(now, 1);
    traceT(t);
    if (afterWarmup) t.requests++;
    if (!e.tu) e.tu = new Map();
    e.tu.set(t.def.name, k);
    if (m.saveAttr.trim()) e.attrs[m.saveAttr.trim()] = k + 1;
    const d = dist(u.loc, at, m.name) / t.def.velocity;
    u.loc = at;
    e.times.Transfer += d;
    if (d <= 0) return send(e, m.next);
    if (trace) modBump(m.id, 1);
    schedule(now + d, () => {
      e.steps = 0;
      if (trace) modBump(m.id, -1);
      send(e, m.next);
    });
  };

  const arriveRequest = (e: Entity, m: RequestModule): void => {
    const t = transporters.get(m.transporter)!;
    const w = waitQs.get(m.id)!;
    if (w.items.length === 0) {
      const k = pickUnit(t, m, here(e, m.name));
      if (k >= 0) {
        if (afterWarmup) w.wait.add(0);
        return giveUnit(e, m, t, k);
      }
    }
    e.enterQueue = now;
    w.items.push(e);
    wqLen(w);
  };

  /** Boşalan birimleri bekleyen isteklere ver (en uzun bekleyen önce) */
  const allocUnits = (t: TState) => {
    for (;;) {
      if (!t.units.some((u) => !u.busy)) return;
      let best: WaitQ | null = null;
      for (const w of t.qs) if (w.items.length && (!best || w.items.at(0).enterQueue < best.items.at(0).enterQueue)) best = w;
      if (!best) return;
      const e = best.items.shift()!;
      wqLen(best);
      const wt = now - e.enterQueue;
      e.times.Wait += wt;
      if (afterWarmup) best.wait.add(wt);
      const m = best.mod as RequestModule;
      giveUnit(e, m, t, pickUnit(t, m, here(e, m.name)));
    }
  };

  const startTransport = (e: Entity, m: TransportModule) => {
    const t = transporters.get(m.transporter)!;
    const k = e.tu?.get(m.transporter);
    if (k === undefined) throw new SimError(`${m.name}: varlık "${m.transporter}" taşıyıcısını almamış; önce Request modülü olmalı.`);
    const from = here(e, m.name);
    const destId = resolveDest(e, m);
    const dm = destId ? mods.get(destId) : undefined;
    if (!dm) throw new SimError(`${m.name}: hedef istasyon yok.`);
    const d = dist(from, dm.name, m.name) / t.def.velocity;
    t.units[k].loc = dm.name;
    e.times.Transfer += d;
    if (trace) modBump(m.id, 1);
    schedule(now + d, () => {
      e.steps = 0;
      if (trace) modBump(m.id, -1);
      send(e, destId);
    });
  };

  const freeUnit = (e: Entity, m: FreeModule) => {
    const t = transporters.get(m.transporter)!;
    const k = e.tu?.get(m.transporter);
    if (k === undefined) return; // almadığı taşıyıcıyı bırakamaz: Arena'daki gibi etkisiz
    e.tu!.delete(m.transporter);
    const u = t.units[k];
    u.busy = false;
    if (e.station) u.loc = e.station;
    t.busy.add(now, -1);
    traceT(t);
    allocUnits(t);
  };

  /* ── Konveyörler: Access / Convey / Exit (yaklaşık birikimli model) ── */

  const convTime = (c: CState, cells: number) => (cells * c.def.cellSize) / c.def.velocity;
  const traceC = (c: CState) => { if (trace) tracePush(trace.resources[c.def.name], c.used.value); };
  const canBoard = (c: CState, at: string, cells: number) => {
    if (c.used.value + cells > c.cells) return { ok: false, retry: Infinity };
    const last = c.lastIn.get(at);
    const ready = last ? last.t + convTime(c, last.cells) : -Infinity;
    return ready <= now + 1e-12 ? { ok: true, retry: 0 } : { ok: false, retry: ready };
  };
  const board = (e: Entity, c: CState, m: AccessModule, cells: number) => {
    const at = here(e, m.name);
    c.used.add(now, cells);
    traceC(c);
    c.lastIn.set(at, { t: now, cells });
    if (!e.conv) e.conv = new Map();
    e.conv.set(c.def.name, cells);
  };
  const retryScheduled = new Set<WaitQ>();
  /** Bekleyen binişleri dener; giriş aralığı dolmamışsa o an yeniden dener */
  const tryBoard = (c: CState) => {
    for (const w of c.qs) {
      const m = w.mod as AccessModule;
      while (w.items.length) {
        const e = w.items.at(0);
        const cells = Math.max(1, Math.round(evalFor(e, compile(m.cells))));
        const r = canBoard(c, here(e, m.name), cells);
        if (!r.ok) {
          if (isFinite(r.retry) && !retryScheduled.has(w)) {
            retryScheduled.add(w);
            schedule(r.retry, () => { retryScheduled.delete(w); tryBoard(c); });
          }
          break;
        }
        w.items.shift();
        wqLen(w);
        const wt = now - e.enterQueue;
        e.times.Wait += wt;
        if (afterWarmup) w.wait.add(wt);
        board(e, c, m, cells);
        send(e, m.next);
      }
    }
  };
  const arriveAccess = (e: Entity, m: AccessModule): void => {
    const c = conveyors.get(m.conveyor)!;
    const w = waitQs.get(m.id)!;
    const cells = Math.max(1, Math.round(evalFor(e, compile(m.cells))));
    if (w.items.length === 0 && canBoard(c, here(e, m.name), cells).ok) {
      if (afterWarmup) w.wait.add(0);
      board(e, c, m, cells);
      return send(e, m.next);
    }
    e.enterQueue = now;
    w.items.push(e);
    wqLen(w);
    tryBoard(c);
  };
  const startConvey = (e: Entity, m: ConveyModule) => {
    const c = conveyors.get(m.conveyor)!;
    const cells = e.conv?.get(m.conveyor);
    if (cells === undefined) throw new SimError(`${m.name}: varlık "${m.conveyor}" konveyörüne binmemiş; önce Access modülü olmalı.`);
    const from = here(e, m.name);
    const destId = resolveDest(e, m);
    const dm = destId ? mods.get(destId) : undefined;
    if (!dm) throw new SimError(`${m.name}: hedef istasyon yok.`);
    const p0 = c.pos.get(from), p1 = c.pos.get(dm.name);
    if (p0 === undefined || p1 === undefined) throw new SimError(`${m.name}: "${p0 === undefined ? from : dm.name}" istasyonu "${c.def.name}" konveyörünün üzerinde değil.`);
    let d = p1 - p0;
    if (d < 0) {
      if (!c.loop) throw new SimError(`${m.name}: "${c.def.name}" konveyörü tek yönlü; "${from}" → "${dm.name}" geri yönde.`);
      d += c.total;
    }
    // Varış: kendi yolculuğu, ama aynı noktaya öndeki varlıktan önce (sollayarak) ulaşamaz
    const prev = c.lastArr.get(dm.name);
    const arr = Math.max(now + d / c.def.velocity, prev ? prev.t + convTime(c, prev.cells) : -Infinity);
    c.lastArr.set(dm.name, { t: arr, cells });
    e.times.Transfer += arr - now;
    if (afterWarmup) c.conveyed++;
    if (trace) modBump(m.id, 1);
    schedule(arr, () => {
      e.steps = 0;
      if (trace) modBump(m.id, -1);
      send(e, destId);
    });
  };
  const exitConveyor = (e: Entity, m: ExitModule) => {
    const c = conveyors.get(m.conveyor)!;
    const cells = e.conv?.get(m.conveyor);
    if (cells === undefined) return;
    e.conv!.delete(m.conveyor);
    c.used.add(now, -cells);
    traceC(c);
    tryBoard(c);
  };

  /* ── Search / Remove / PickStation ── */

  /** Ada göre aranabilir kuyruk: Process, Hold, Request ve Access kuyrukları */
  const findQueue = (name: string, who: string) => {
    const n = name.trim();
    const q = queuesByName.get(n);
    if (q) return { items: q.items, wait: q.wait, upd: () => { q.len.set(now, q.items.length); if (trace) tracePush(trace.queues[q.name], q.items.length); } };
    for (const h of holds.values()) if (h.name === n || h.mod.name === n) return { items: h.items, wait: h.wait, upd: () => holdLen(h) };
    for (const w of waitQs.values()) if (w.name === n || w.mod.name === n) return { items: w.items, wait: w.wait, upd: () => wqLen(w) };
    throw new SimError(`${who}: "${n}" adlı kuyruk bulunamadı (Process, Hold, Request veya Access kuyruğu olmalı).`);
  };
  const search = (e: Entity, m: SearchModule) => {
    const q = findQueue(m.queue, m.name);
    const c = compile(m.condition);
    let found = 0;
    for (let k = 0; k < q.items.length; k++) {
      if (evalFor(q.items.at(k), c) !== 0) { found = k + 1; break; }
    }
    cur = e;
    vars[m.saveVar.trim() || 'J'] = found;
    return found > 0;
  };
  const removeFrom = (e: Entity, m: RemoveModule) => {
    const q = findQueue(m.queue, m.name);
    const k = Math.round(evalFor(e, compile(m.rank)));
    if (k < 1 || k > q.items.length) throw new SimError(`${m.name}: "${m.queue}" kuyruğunda ${k}. sırada varlık yok (kuyrukta ${q.items.length} varlık var).`);
    const x = q.items.removeAt(k - 1);
    q.upd();
    const w = now - x.enterQueue;
    x.times.Wait += w;
    if (afterWarmup) q.wait.add(w);
    x.steps = 0;
    // Çıkarılan varlık, Remove'a gelen varlık yoluna devam ettikten sonra (aynı anda) ilerler
    schedule(now, () => send(x, m.removedNext));
  };
  const pickStation = (e: Entity, m: PickStationModule): string | null => {
    let best = 0;
    let bv = evalFor(e, compile(m.candidates[0].expr));
    for (let k = 1; k < m.candidates.length; k++) {
      const v = evalFor(e, compile(m.candidates[k].expr));
      if (m.rule === 'min' ? v < bv : v > bv) { best = k; bv = v; }
    }
    return m.candidates[best].station;
  };

  const arriveBatch = (e: Entity, m: BatchModule) => {
    const b = batches.get(m.id)!;
    const key = m.rule === 'oznitelik' ? e.attrs[m.attribute.trim()] ?? 0 : 0;
    const group = b.groups.get(key) ?? [];
    e.enterQueue = now;
    group.push(e);
    b.groups.set(key, group);
    b.count++;
    const size = Math.max(1, Math.round(evalFor(e, compile(m.size))));
    if (group.length < size) {
      b.len.set(now, b.count);
      if (trace) tracePush(trace.queues[b.name], b.count);
      return;
    }
    const members = group.splice(0, size);
    if (group.length === 0) b.groups.delete(key);
    b.count -= members.length;
    b.len.set(now, b.count);
    if (trace) tracePush(trace.queues[b.name], b.count);
    for (const x of members) {
      const w = now - x.enterQueue;
      x.times.Wait += w;
      if (afterWarmup) b.wait.add(w);
      typeStats(x.type).wip.add(now, -1);
      sysWip.add(now, -1);
    }
    // Temsilci, son üyenin özniteliklerini taşır (Arena "Last")
    const last = members[members.length - 1];
    const rep = newEntity(last, m.type === 'gecici' ? members : undefined);
    typeStats(rep.type).wip.add(now, 1);
    sysWip.add(now, 1);
    if (trace) tracePush(trace.wip, sysWip.value);
    send(rep, m.next);
  };

  const splitBatch = (rep: Entity, m: SeparateModule) => {
    const members = rep.members!;
    typeStats(rep.type).wip.add(now, -1);
    sysWip.add(now, -1);
    // Grup süresince geçen süre üyelere de yansır (temsilcinin gruplandıktan sonraki süreleri)
    for (const x of members) {
      ALLOCS.forEach((a) => (x.times[a] += rep.times[a] - (members[members.length - 1].times[a] ?? 0)));
      typeStats(x.type).wip.add(now, 1);
      sysWip.add(now, 1);
    }
    if (trace) tracePush(trace.wip, sysWip.value);
    for (const x of members) {
      x.steps = 0;
      send(x, m.next);
    }
  };

  const duplicate = (e: Entity, m: SeparateModule) => {
    const n = Math.max(0, Math.round(evalFor(e, compile(m.copies))));
    const dups: Entity[] = [];
    for (let k = 0; k < n; k++) {
      const d = newEntity(e);
      typeStats(d.type).wip.add(now, 1);
      sysWip.add(now, 1);
      dups.push(d);
    }
    if (trace && n) tracePush(trace.wip, sysWip.value);
    // Kopyalar, asıl varlıktan sonra aynı anda olay olarak devam eder
    if (dups.length) schedule(now, () => dups.forEach((d) => send(d, m.duplicateNext)));
  };

  /* ── Çizelgeler ve arızalar ── */

  const setCapacity = (idx: number, mutate: (r: ResState) => void) => {
    const r = resources[idx];
    const before = effCap(r);
    mutate(r);
    refreshRes(r);
    if (effCap(r) > before) allocate(new Set([idx]));
  };

  /** Kesme (preempt): kaynak meşgul birimi kapasitenin üstündeyse en son başlayan gecikmeleri keser */
  const preemptDown = (idx: number) => {
    const r = resources[idx];
    const touched = new Set<number>();
    while (r.busy.value > effCap(r) && r.holders.size) {
      let x: Entity | null = null;
      r.holders.forEach((h) => { if (!x || h.active!.start >= x.active!.start) x = h; });
      const e = x as unknown as Entity;
      const a = e.active!;
      const rem = Math.max(0, a.end - now);
      e.dtok = (e.dtok ?? 0) + 1; // planlı bitiş olayını geçersiz kıl
      e.times[a.m.allocation] -= rem;
      e.resume = rem;
      modBump(a.m.id, -1);
      // Bu Process'te alınan tüm birimler bırakılır; varlık kalan süresiyle kuyruğun başına döner
      for (const [k, qty, set] of a.held) {
        resources[k].holders.delete(e);
        addBusy(resources[k], -qty);
        e.seized.set(k, (e.seized.get(k) ?? 0) - qty);
        if (set) {
          const list = e.setHeld?.get(set);
          const at = list ? list.lastIndexOf(k) : -1;
          if (at >= 0) list!.splice(at, 1);
        }
        touched.add(k);
      }
      e.active = undefined;
      e.enterQueue = now;
      a.q.items.unshift(e);
      a.q.len.set(now, a.q.items.length);
      if (trace) tracePush(trace.queues[a.q.name], a.q.items.length);
      preemptions++;
    }
    if (touched.size) allocate(touched);
  };
  let preemptions = 0;
  const preemptable = new Set<number>();
  model.resources.forEach((def, idx) => {
    if (def.scheduleRule === 'preempt' || (def.failure?.enabled && def.failure.rule === 'preempt')) preemptable.add(idx);
  });

  /**
   * Kapasite düşüşü kurala göre uygulanır. apply: kaynağı yeni duruma getirir; after: düşüş gerçekleştiğinde
   * (Wait'te gecikmeli olabilir) sonraki olayları planlar — böylece düşüş süresi her durumda tam uygulanır.
   */
  const capChange = (idx: number, rule: CapRule | undefined, newCap: number, apply: (r: ResState) => void, after: () => void) => {
    const r = resources[idx];
    if (rule === 'wait' && r.busy.value > newCap && newCap < effCap(r)) {
      r.pend.push({ cap: newCap, run: () => { setCapacity(idx, apply); after(); } });
      return;
    }
    setCapacity(idx, apply);
    if (rule === 'preempt') preemptDown(idx);
    after();
  };

  model.resources.forEach((def, idx) => {
    const s = def.schedule ? schedules.get(def.schedule) : undefined;
    if (s && s.segments.length) {
      // Dilim k'nın başlangıcı: kapasite uygulanır, dilim süresi sonunda sonraki dilime geçilir
      const enter = (k: number) => schedule(now + s.segments[k].duration, () => {
        const kk = (k + 1) % s.segments.length;
        capChange(idx, def.scheduleRule, s.segments[kk].capacity, (r) => (r.schedCap = s.segments[kk].capacity), () => enter(kk));
      });
      enter(0);
    }
    if (def.failure?.enabled) {
      const up = compile(def.failure.upTime);
      const down = compile(def.failure.downTime);
      const fail = () => {
        capChange(idx, def.failure!.rule, 0, (r) => (r.failed = true), () => {
          schedule(now + duration(null, down), () => {
            setCapacity(idx, (r) => (r.failed = false));
            schedule(now + duration(null, up), fail);
          });
        });
      };
      schedule(duration(null, up), fail);
    }
  });

  const startDelay = (e: Entity, m: ProcessModule, held?: [number, number, string | null][]) => {
    let d: number;
    if (e.resume !== undefined) { d = e.resume; e.resume = undefined; } // kesilen işin kalanı
    else d = duration(e, compile(m.delay));
    e.times[m.allocation] += d;
    modBump(m.id, 1);
    const tok = (e.dtok = (e.dtok ?? 0) + 1);
    if (held && preemptable.size) {
      e.active = { m, q: queues.get(m.id)!, end: now + d, start: now, held };
      held.forEach(([idx]) => preemptable.has(idx) && resources[idx].holders.add(e));
    }
    schedule(now + d, () => {
      if (e.dtok !== tok) return; // gecikme kesildi (preempt)
      if (e.active) {
        e.active.held.forEach(([idx]) => resources[idx].holders.delete(e));
        e.active = undefined;
      }
      e.steps = 0;
      modBump(m.id, -1);
      if (m.action === 'seize-delay-release' || m.action === 'delay-release') release(e, m);
      send(e, m.next);
    });
  };

  const arriveProcess = (e: Entity, m: ProcessModule) => {
    if (m.action === 'delay' || m.action === 'delay-release') return startDelay(e, m);
    const q = queues.get(m.id)!;
    if (q.items.length === 0 && canSeize(q)) {
      const held = seize(e, q);
      if (afterWarmup) q.wait.add(0);
      return startDelay(e, m, held);
    }
    e.enterQueue = now;
    q.items.push(e);
    q.len.set(now, q.items.length);
    if (trace) tracePush(trace.queues[q.name], q.items.length);
  };

  const headIndex = (q: QueueState) => {
    const items = q.items;
    switch (q.mod.queueRule) {
      case 'FIFO':
        return 0;
      case 'LIFO':
        return items.length - 1;
      case 'LVF':
      case 'HVF': {
        const a = q.mod.rankAttribute.trim();
        const sign = q.mod.queueRule === 'LVF' ? 1 : -1;
        let best = 0;
        for (let k = 1; k < items.length; k++) {
          if (sign * ((items.at(k).attrs[a] ?? 0) - (items.at(best).attrs[a] ?? 0)) < 0) best = k;
        }
        return best;
      }
    }
  };

  const release = (e: Entity, m: ProcessModule) => {
    const touched = new Set<number>();
    for (const u of m.resources) {
      let idx: number | undefined;
      if (u.type === 'kume') {
        // Kümeden alınan üye bırakılır (Arena: Specific Member / Last Member)
        const list = e.setHeld?.get(u.resource);
        idx = list?.pop();
        if (idx === undefined) continue;
      } else idx = resByName.get(u.resource)!;
      const held = e.seized.get(idx) ?? 0;
      const qty = Math.min(held, u.quantity);
      if (qty <= 0) continue;
      addBusy(resources[idx], -qty);
      e.seized.set(idx, held - qty);
      touched.add(idx);
    }
    allocate(touched);
  };

  /** Serbest kalan kaynakları bekleyen varlıklara ata: önce Process önceliği, sonra en uzun bekleyen. */
  const allocate = (touched: Set<number>) => {
    for (;;) {
      let best: { q: QueueState; k: number } | null = null;
      const seen = new Set<QueueState>();
      touched.forEach((idx) => resources[idx].queues.forEach((q) => seen.add(q)));
      seen.forEach((q) => {
        if (q.items.length === 0 || !canSeize(q)) return;
        const k = headIndex(q);
        if (
          !best ||
          q.mod.priority < best.q.mod.priority ||
          (q.mod.priority === best.q.mod.priority && q.items.at(k).enterQueue < best.q.items.at(best.k).enterQueue)
        ) best = { q, k };
      });
      if (!best) return;
      const { q, k } = best as { q: QueueState; k: number };
      const e = q.items.removeAt(k);
      q.len.set(now, q.items.length);
      if (trace) tracePush(trace.queues[q.name], q.items.length);
      const w = now - e.enterQueue;
      e.times.Wait += w;
      if (afterWarmup) q.wait.add(w);
      const held = seize(e, q);
      q.reqs.forEach((rq) => (rq.kind === 'r' ? [rq.idx] : rq.members).forEach((idx) => touched.add(idx)));
      startDelay(e, q.mod, held);
    }
  };

  const dispose = (e: Entity) => {
    const s = typeStats(e.type);
    s.wip.add(now, -1);
    sysWip.add(now, -1);
    if (trace) tracePush(trace.wip, sysWip.value);
    // Elde tutulan kaynaklar bırakılmadan çıkılırsa kaynaklar serbest bırakılır (uyarı niteliğinde güvenlik)
    if ([...e.seized.values()].some((q) => q > 0)) {
      const touched = new Set<number>();
      e.seized.forEach((qty, idx) => {
        if (qty > 0) {
          addBusy(resources[idx], -qty);
          touched.add(idx);
        }
      });
      e.seized.clear();
      allocate(touched);
    }
    if (!afterWarmup) return;
    const total = now - e.created;
    s.numberOut++;
    s.total.add(total);
    ALLOCS.forEach((a) => s.times[a].add(e.times[a]));
    sysOut++;
    sysTotal.add(total);
  };

  /* ── Create ── */
  for (const c of model.modules) {
    if (c.kind !== 'create') continue;
    let created = 0;
    const ia = compile(c.interarrival);
    const bs = compile(c.batchSize);
    const arrive = () => {
      let n = Math.max(1, Math.round(evalFor(null, bs)));
      if (c.maxArrivals > 0) n = Math.min(n, c.maxArrivals - created);
      for (let k = 0; k < n; k++) {
        created++;
        const e: Entity = {
          serial: ++serial, type: c.entityType.trim(), attrs: {}, created: now,
          times: { VA: 0, NVA: 0, Wait: 0, Transfer: 0, Other: 0 }, seized: new Map(), enterQueue: now, steps: 0,
        };
        const s = typeStats(e.type);
        if (afterWarmup) s.numberIn++;
        s.wip.add(now, 1);
        sysWip.add(now, 1);
        if (trace) {
          tracePush(trace.wip, sysWip.value);
          modBump(c.id, 1);
        }
        send(e, c.next);
      }
      if (c.maxArrivals <= 0 || created < c.maxArrivals) {
        const t = nextArrival ? nextArrival(now) : now + duration(null, ia);
        if (t < Infinity) schedule(t, arrive);
      }
    };
    /*
     * Varış çizelgesi: dönemsel hızlı Poisson süreci (NSPP), seyreltme (thinning, Lewis–Shedler) yöntemiyle.
     * λ* = en yüksek hız; aday aralıklar Üstel(1/λ*), aday t, λ(t)/λ* olasılıkla kabul edilir.
     */
    let nextArrival: ((from: number) => number) | null = null;
    const sd = c.arrivalType === 'cizelge' ? schedules.get(c.schedule ?? '') : undefined;
    if (sd) {
      const k = HOURS_PER_UNIT[model.run.timeUnit];
      const rates = sd.segments.map((g) => g.capacity * k);
      const cycle = sd.segments.reduce((a, g) => a + g.duration, 0);
      const lmax = Math.max(0, ...rates);
      const rateAt = (t: number) => {
        let x = t % cycle;
        for (let j = 0; j < sd.segments.length; j++) {
          if (x < sd.segments[j].duration) return rates[j];
          x -= sd.segments[j].duration;
        }
        return rates[rates.length - 1];
      };
      nextArrival = (from) => {
        if (lmax <= 0) return Infinity;
        let t = from;
        for (;;) {
          t += -Math.log(rand()) / lmax;
          if (t > length) return Infinity;
          if (rand() * lmax <= rateAt(t)) return t;
        }
      };
    }
    const first = duration(null, compile(c.firstCreation));
    // Çizelgeli varışta ilk varlık "ilk varış" anından sonraki ilk Poisson olayıdır
    const t0 = nextArrival ? nextArrival(first) : first;
    if (t0 < Infinity) schedule(t0, arrive);
  }

  /* ── Isınma ── */
  if (model.run.warmup > 0) {
    schedule(model.run.warmup, () => {
      afterWarmup = true;
      queues.forEach((q) => { q.len.reset(now); q.wait.reset(); });
      batches.forEach((b) => { b.len.reset(now); b.wait.reset(); });
      holds.forEach((h) => { h.len.reset(now); h.wait.reset(); });
      matches.forEach((s) => { s.lens.forEach((l) => l.reset(now)); s.waits.forEach((w) => w.reset()); });
      waitQs.forEach((w) => { w.len.reset(now); w.wait.reset(); });
      transporters.forEach((t) => { t.busy.reset(now); t.requests = 0; });
      conveyors.forEach((c) => { c.used.reset(now); c.conveyed = 0; });
      resources.forEach((r) => {
        [r.busy, r.cap, r.ratio, r.capOn, r.failedTP].forEach((tp) => tp.reset(now));
        r.seized = 0;
      });
      types.forEach((s) => {
        s.wip.reset(now);
        s.total.reset();
        ALLOCS.forEach((a) => s.times[a].reset());
        s.numberIn = 0;
        s.numberOut = 0;
      });
      sysWip.reset(now);
      sysTotal.reset();
      sysOut = 0;
      Object.keys(counters).forEach((k) => (counters[k] = 0));
      Object.values(tallies).forEach((t) => t.reset());
      userStats.forEach((u) => {
        u.tp?.reset(now);
        if (u.cat) { u.cat.clear(); u.since = now; }
      });
    });
  }

  /* ── Ana döngü ── */
  const termCond = model.run.terminate?.trim() ? compile(model.run.terminate) : null;
  let terminated = false;
  if (userStats.length) updateUserStats();
  for (;;) {
    if (heap.peekTime() > length || heap.size === 0) break;
    const ev = heap.pop()!;
    now = ev.t;
    if (++events > maxEvents) throw new SimError(`Olay sayısı ${maxEvents.toLocaleString('tr-TR')} sınırını aştı; tekrar uzunluğunu kısaltın.`);
    ev.v();
    if (scanHolds.length) scan();
    if (userStats.length) updateUserStats();
    if (termCond && evalFor(null, termCond) !== 0) { terminated = true; break; }
  }
  const end = terminated || !isFinite(length) ? now : length;
  now = end;

  const result: RepResult = {
    entities: {},
    queues: {},
    resources: {},
    counters: { ...counters },
    tallies: Object.fromEntries(Object.entries(tallies).map(([k, t]) => [k, { mean: t.mean, min: t.min, max: t.max, n: t.n }])),
    system: { numberOut: sysOut, wip: sysWip.mean(end), totalTime: sysTotal.mean },
    endTime: end,
    events,
    negativeDurations,
    userStats: {},
  };
  const statStart = model.run.warmup > 0 && end > model.run.warmup ? model.run.warmup : 0;
  for (const u of userStats) {
    const nm = u.def.name.trim();
    if (u.def.type === 'cikti') {
      result.userStats[`${nm}|out`] = { section: 'Çıktı (Output)', stat: 'Tekrar sonu değeri', item: nm, unit: 'adet', value: evalFor(null, u.c) };
    } else if (u.def.type === 'zaman' && u.tp) {
      result.userStats[`${nm}|avg`] = { section: 'Zamana bağlı', stat: 'Zaman ortalaması', item: nm, unit: 'adet', value: u.tp.mean(end) };
      result.userStats[`${nm}|min`] = { section: 'Zamana bağlı', stat: 'En küçük', item: nm, unit: 'adet', value: u.tp.min };
      result.userStats[`${nm}|max`] = { section: 'Zamana bağlı', stat: 'En büyük', item: nm, unit: 'adet', value: u.tp.max };
    } else if (u.def.type === 'frekans' && u.cat) {
      u.cat.set(u.curCat!, (u.cat.get(u.curCat!) ?? 0) + (end - u.since));
      const span = end - statStart;
      // Tanımlı kategoriler sırayla (hiç görülmese de %0), sonra görülen diğerleri
      const order = [...(u.def.categories ?? []).map((c) => c.label || `${c.lo}–${c.hi}`), ...u.cat.keys()];
      [...new Set(order)].forEach((k) => {
        result.userStats[`${nm}|f|${k}`] = { section: `Frekans: ${nm}`, stat: 'Zaman yüzdesi', item: k, unit: 'oran', value: span > 0 ? (u.cat!.get(k) ?? 0) / span : 0 };
      });
    }
  }
  types.forEach((s, t) => {
    result.entities[t] = {
      numberIn: s.numberIn, numberOut: s.numberOut, wip: s.wip.mean(end), wipMax: s.wip.max,
      totalTime: s.total.mean, totalMax: s.total.max,
      times: Object.fromEntries(ALLOCS.map((a) => [a, s.times[a].mean])) as Record<Allocation, number>,
    };
  });
  queues.forEach((q) => {
    result.queues[q.name] = { waitTime: q.wait.mean, waitMax: q.wait.max, numberWaiting: q.len.mean(end), maxWaiting: q.len.max, count: q.wait.n };
  });
  batches.forEach((b) => {
    result.queues[b.name] = { waitTime: b.wait.mean, waitMax: b.wait.max, numberWaiting: b.len.mean(end), maxWaiting: b.len.max, count: b.wait.n };
  });
  holds.forEach((h) => {
    result.queues[h.name] = { waitTime: h.wait.mean, waitMax: h.wait.max, numberWaiting: h.len.mean(end), maxWaiting: h.len.max, count: h.wait.n };
  });
  matches.forEach((s) => s.names.forEach((nm, k) => {
    result.queues[nm] = { waitTime: s.waits[k].mean, waitMax: s.waits[k].max, numberWaiting: s.lens[k].mean(end), maxWaiting: s.lens[k].max, count: s.waits[k].n };
  }));
  waitQs.forEach((w) => {
    result.queues[w.name] = { waitTime: w.wait.mean, waitMax: w.wait.max, numberWaiting: w.len.mean(end), maxWaiting: w.len.max, count: w.wait.n };
  });
  transporters.forEach((t) => {
    const nb = t.busy.mean(end);
    result.resources[t.def.name] = {
      utilization: nb / t.units.length, scheduledUtilization: nb / t.units.length, numberBusy: nb, numberScheduled: t.units.length,
      numberSeized: t.requests, failedFraction: 0, busyCost: 0, idleCost: 0,
    };
  });
  conveyors.forEach((c) => {
    const nb = c.used.mean(end);
    result.resources[c.def.name] = {
      utilization: nb / c.cells, scheduledUtilization: nb / c.cells, numberBusy: nb, numberScheduled: c.cells,
      numberSeized: c.conveyed, failedFraction: 0, busyCost: 0, idleCost: 0,
    };
  });
  const span = end - (model.run.warmup > 0 ? model.run.warmup : 0);
  resources.forEach((r) => {
    const nb = r.busy.mean(end);
    const nc = r.cap.mean(end);
    const on = r.capOn.mean(end);
    result.resources[r.name] = {
      utilization: on > 0 ? r.ratio.mean(end) / on : 0,
      scheduledUtilization: nc > 0 ? nb / nc : 0,
      numberBusy: nb, numberScheduled: nc, numberSeized: r.seized, failedFraction: r.failedTP.mean(end),
      busyCost: nb * span * r.busyCost, idleCost: Math.max(0, nc - nb) * span * r.idleCost,
    };
  });
  if (trace) {
    queues.forEach((q) => tracePush(trace.queues[q.name], q.items.length));
    batches.forEach((b) => tracePush(trace.queues[b.name], b.count));
    holds.forEach((h) => tracePush(trace.queues[h.name], h.items.length));
    matches.forEach((s) => tracePush(trace.queues[queueName(s.mod)], s.queues.reduce((a, q) => a + q.length, 0)));
    resources.forEach((r) => {
      tracePush(trace.resources[r.name], r.busy.value);
      tracePush(trace.capacity[r.name], effCap(r));
    });
    tracePush(trace.wip, sysWip.value);
  }
  return { result, trace };
}

/* ───────── Tekrarlar ve rapor ───────── */

export type StatGroup = 'Varlık' | 'Kuyruk' | 'Kaynak' | 'Kullanıcı tanımlı' | 'Sistem';
export type StatUnit = 'zaman' | 'adet' | 'oran' | 'para';

export interface StatRow extends Summary {
  group: StatGroup;
  section: string;
  stat: string;
  item: string;
  unit: StatUnit;
  values: number[];
}

export interface SimRunResult {
  reps: RepResult[];
  rows: StatRow[];
  trace?: Trace;
  totalEvents: number;
  elapsedMs: number;
  /** Çalıştırma sonrası uyarılar (negatif süreler, kararlı olmayan sistem…) */
  warnings: string[];
}

const ALLOC_LABEL: Record<Allocation, string> = {
  VA: 'Katma değerli süre (VA)', NVA: 'Katma değersiz süre (NVA)', Wait: 'Bekleme süresi', Transfer: 'Taşıma süresi', Other: 'Diğer süre',
};

/** "Ad(2)" < "Ad(10)" olacak şekilde doğal sıralama */
const natural = (a: string, b: string) => a.localeCompare(b, 'tr', { numeric: true });

/** onProgress: her tekrar bittiğinde (biten, toplam) ile çağrılır — arka plan çalıştırıcısı ilerleme çubuğu için kullanır */
export function runSimulation(model: SimModel, onProgress?: (done: number, total: number) => void): SimRunResult {
  const v = validateModel(model);
  if (v.errors.length) throw new SimError(v.errors.join('\n'));
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const reps: RepResult[] = [];
  let trace: Trace | undefined;
  for (let r = 0; r < model.run.replications; r++) {
    const out = runReplication(model, r, { trace: r === 0 });
    reps.push(out.result);
    if (r === 0) trace = out.trace;
    onProgress?.(r + 1, model.run.replications);
  }
  const rows: StatRow[] = [];
  const add = (group: StatGroup, section: string, stat: string, item: string, unit: StatUnit, pick: (r: RepResult) => number | undefined) => {
    const values = reps.map((r) => pick(r) ?? NaN);
    if (values.every((x) => !isFinite(x))) return;
    rows.push({ group, section, stat, item, unit, values, ...summarize(values) });
  };
  const first = reps[0];

  add('Sistem', 'Genel', 'Sistemden çıkan varlık', 'Sistem', 'adet', (r) => r.system.numberOut);
  add('Sistem', 'Genel', 'Ortalama sistemde kalma süresi', 'Sistem', 'zaman', (r) => r.system.totalTime);
  add('Sistem', 'Genel', 'Ortalama WIP', 'Sistem', 'adet', (r) => r.system.wip);

  Object.keys(first.entities).forEach((t) => {
    add('Varlık', 'Zaman', 'Toplam süre (sistemde)', t, 'zaman', (r) => r.entities[t]?.totalTime);
    (['VA', 'NVA', 'Wait', 'Transfer', 'Other'] as Allocation[]).forEach((a) => {
      if (reps.some((r) => (r.entities[t]?.times[a] ?? 0) > 0)) add('Varlık', 'Zaman', ALLOC_LABEL[a], t, 'zaman', (r) => r.entities[t]?.times[a]);
    });
    add('Varlık', 'Diğer', 'Giren (Number In)', t, 'adet', (r) => r.entities[t]?.numberIn);
    add('Varlık', 'Diğer', 'Çıkan (Number Out)', t, 'adet', (r) => r.entities[t]?.numberOut);
    add('Varlık', 'Diğer', 'Ortalama WIP', t, 'adet', (r) => r.entities[t]?.wip);
  });
  Object.keys(first.queues).forEach((q) => {
    add('Kuyruk', 'Zaman', 'Bekleme süresi', q, 'zaman', (r) => r.queues[q]?.waitTime);
    add('Kuyruk', 'Zaman', 'En uzun bekleme', q, 'zaman', (r) => r.queues[q]?.waitMax);
    add('Kuyruk', 'Diğer', 'Bekleyen sayısı (ortalama)', q, 'adet', (r) => r.queues[q]?.numberWaiting);
    add('Kuyruk', 'Diğer', 'En fazla bekleyen', q, 'adet', (r) => r.queues[q]?.maxWaiting);
  });
  const isT = new Set((model.transporters ?? []).map((t) => t.name));
  const isC = new Set((model.conveyors ?? []).map((c) => c.name));
  Object.keys(first.resources).forEach((res) => {
    if (isT.has(res) || isC.has(res)) {
      const sec = isT.has(res) ? 'Taşıyıcı (Transporter)' : 'Konveyör (Conveyor)';
      add('Kaynak', sec, 'Anlık kullanım oranı', res, 'oran', (r) => r.resources[res]?.utilization);
      add('Kaynak', sec, isT.has(res) ? 'Meşgul birim (ortalama)' : 'Dolu hücre (ortalama)', res, 'adet', (r) => r.resources[res]?.numberBusy);
      add('Kaynak', sec, isT.has(res) ? 'İstek sayısı' : 'Taşınan varlık', res, 'adet', (r) => r.resources[res]?.numberSeized);
      return;
    }
    add('Kaynak', 'Kullanım', 'Anlık kullanım oranı', res, 'oran', (r) => r.resources[res]?.utilization);
    const def = model.resources.find((x) => x.name === res);
    if (def?.schedule || def?.failure?.enabled) {
      add('Kaynak', 'Kullanım', 'Planlı kullanım oranı', res, 'oran', (r) => r.resources[res]?.scheduledUtilization);
    }
    add('Kaynak', 'Kullanım', 'Meşgul birim (ortalama)', res, 'adet', (r) => r.resources[res]?.numberBusy);
    add('Kaynak', 'Kullanım', 'Planlanan kapasite', res, 'adet', (r) => r.resources[res]?.numberScheduled);
    if (def?.failure?.enabled) {
      add('Kaynak', 'Kullanım', 'Arızalı süre oranı', res, 'oran', (r) => r.resources[res]?.failedFraction);
    }
    add('Kaynak', 'Kullanım', 'Alınma sayısı (Number Seized)', res, 'adet', (r) => r.resources[res]?.numberSeized);
    if (reps.some((r) => (r.resources[res]?.busyCost ?? 0) + (r.resources[res]?.idleCost ?? 0) > 0)) {
      add('Kaynak', 'Maliyet', 'Meşgul maliyeti', res, 'para', (r) => r.resources[res]?.busyCost);
      add('Kaynak', 'Maliyet', 'Boş maliyeti', res, 'para', (r) => r.resources[res]?.idleCost);
    }
  });
  // Kümeler (Ad(k)) her tekrarda farklı elemanlar içerebilir: tüm tekrarlardaki adları birleştir
  const keysOf = (f: (r: RepResult) => Record<string, unknown>) => [...new Set(reps.flatMap((r) => Object.keys(f(r))))].sort(natural);
  keysOf((r) => r.counters).forEach((c) => add('Kullanıcı tanımlı', 'Sayaç', 'Sayaç', c, 'adet', (r) => r.counters[c] ?? 0));
  // Zaman aralığı kayıtları zaman birimiyle, ifade kayıtları birimsiz sayı olarak gösterilir (ör. "Günlük kâr (TL)")
  const tallyUnit = (name: string): StatUnit =>
    model.modules.some((x) => x.kind === 'record' && x.tallyName === name && x.type === 'zaman-araligi') ? 'zaman' : 'adet';
  keysOf((r) => r.tallies).forEach((c) => add('Kullanıcı tanımlı', 'Gözlem (Tally)', 'Ortalama', c, tallyUnit(c.replace(/\(\d+\)$/, '')), (r) => r.tallies[c]?.mean));
  // İstatistik modülü: anahtar sırası modeldeki tanım sırasını korur
  const uKeys = [...new Set(reps.flatMap((r) => Object.keys(r.userStats)))];
  uKeys.forEach((k) => {
    const d = reps.find((r) => r.userStats[k])!.userStats[k];
    // Frekans kategorisi bir tekrarda hiç görülmediyse o tekrarda %0'dır
    add('Kullanıcı tanımlı', d.section, d.stat, d.item, d.unit, (r) => r.userStats[k]?.value ?? (d.unit === 'oran' ? 0 : undefined));
  });

  const warnings: string[] = [];
  const neg = reps.reduce((a, r) => a + r.negativeDurations, 0);
  if (neg > 0) {
    warnings.push(`${neg.toLocaleString('tr-TR')} süre örneği negatif çıktı ve 0 alındı (ör. NORM ile üretilen süreler). Ortalama süre girdiğinizden büyük olabilir; MX(0, …) ile sınırlayın ya da negatif değer vermeyen bir dağılım (TRIA, LOGN, GAMM) kullanın.`);
  }
  // Kısa çalıştırmada (az varlık) yüksek kullanım kararsızlık anlamına gelmez; yalnız yeterince uzun çalıştırmada uyar
  const enoughOut = reps.reduce((a, r) => a + r.system.numberOut, 0) / Math.max(1, reps.length) >= 100;
  rows.filter((r) => enoughOut && r.stat === 'Anlık kullanım oranı' && r.mean >= 0.98).forEach((r) => {
    warnings.push(`"${r.item}" kaynağının kullanım oranı %${(r.mean * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}. Varış hızı hizmet kapasitesine eşit ya da büyükse sistem kararlı değildir: kuyruk sürekli büyür ve sonuçlar tekrar uzunluğuna bağlı olur. Kapasiteyi artırmayı deneyin.`);
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { reps, rows, trace, totalEvents: reps.reduce((a, r) => a + r.events, 0), elapsedMs: t1 - t0, warnings };
}
