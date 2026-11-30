/**
 * Veri dosyası: programın tüm kayıtları (projeler, modeller, arşiv, ayarlar, hisse defteri …) tek, okunabilir bir JSON dosyasında.
 *
 *  - Çalışma kopyası tarayıcıda (localStorage, "me." ile başlayan anahtarlar) durur; her değişiklikten ~1,5 sn sonra dosyaya da yazılır.
 *  - Dosyanın yeri kullanıcı tarafından bir kez seçilir (File System Access API: Chrome, Edge). Seçilen dosyanın "tutamacı"
 *    IndexedDB'de saklanır; tarayıcı güvenlik gereği her oturumda tek tıklık izin ister.
 *  - Açılışta dosya ile tarayıcıdaki veri karşılaştırılır; farklıysa kullanıcı hangisinin geçerli olacağını seçer.
 *  - Desteklemeyen tarayıcılarda (Firefox) aynı biçimde elle dışa/içe aktarma yapılır.
 */
import { useEffect, useState } from 'react';

export const DATA_FORMAT = 'muhendislik-ekonomisi-verileri';
const PREFIX = 'me.';
/** Tarayıcıdaki verinin son değişme zamanı (dosyayla karşılaştırma için; dosyaya yazılmaz) */
const K_STAMP = 'me-meta.degisti';
const DEBOUNCE_MS = 1500;

export interface DataSnapshot {
  format: typeof DATA_FORMAT;
  version: 1;
  savedAt: string;
  /** İnsan için özet: kayıt sayıları */
  summary: Record<string, number>;
  data: Record<string, unknown>;
}

const LABELS: Record<string, string> = {
  'me.projeler.v1': 'Yatırım projeleri',
  'me.benzetim.v1': 'Benzetim modelleri',
  'me.bulanik.v1': 'Bulanık sistemler',
  'me.cka.v1': 'Karar problemleri',
  'me.arsiv.v1': 'Arşiv kayıtları',
  'me.hisse.v1': 'Hisse işlemleri',
  'me.varsayilanlar.v1': 'Ayarlar',
};
export const keyLabel = (k: string) => LABELS[k] ?? k;

/* ───────── Anlık görüntü ───────── */

function countOf(key: string, v: unknown): number {
  if (Array.isArray(v)) return v.length;
  if (key === 'me.hisse.v1' && v && typeof v === 'object' && Array.isArray((v as { txs?: unknown[] }).txs)) return (v as { txs: unknown[] }).txs.length;
  return v === undefined || v === null ? 0 : 1;
}

export function snapshot(): DataSnapshot {
  const data: Record<string, unknown> = {};
  try {
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k)!;
      if (!key.startsWith(PREFIX)) continue;
      try { data[key] = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* bozuk kayıt atlanır */ }
    }
  } catch { /* depolama kapalı */ }
  const summary: Record<string, number> = {};
  Object.keys(data).sort().forEach((k) => (summary[keyLabel(k)] = countOf(k, data[k])));
  return { format: DATA_FORMAT, version: 1, savedAt: new Date().toISOString(), summary, data };
}

export function parseSnapshot(text: string): DataSnapshot {
  let o: unknown;
  try { o = JSON.parse(text); } catch { throw new Error('Dosya geçerli bir JSON değil.'); }
  const s = o as Partial<DataSnapshot>;
  if (!s || s.format !== DATA_FORMAT || typeof s.data !== 'object' || !s.data) {
    throw new Error('Bu dosya Mühendislik Ekonomisi veri dosyası değil.');
  }
  return s as DataSnapshot;
}

/** Dosyadaki verileri tarayıcıya yükler ve sayfayı yeniden açar (tüm modüller yeni veriyle başlar). */
export function applySnapshot(s: DataSnapshot) {
  const old: string[] = [];
  for (let k = 0; k < localStorage.length; k++) {
    const key = localStorage.key(k)!;
    if (key.startsWith(PREFIX)) old.push(key);
  }
  old.forEach((k) => localStorage.removeItem(k));
  Object.entries(s.data).forEach(([k, v]) => k.startsWith(PREFIX) && localStorage.setItem(k, JSON.stringify(v)));
  localStorage.setItem(K_STAMP, s.savedAt);
  location.reload();
}

/** Karşılaştırma: zaman damgası hariç veri aynı mı */
const sameData = (a: DataSnapshot, b: DataSnapshot) => JSON.stringify(sortKeys(a.data)) === JSON.stringify(sortKeys(b.data));
function sortKeys(o: Record<string, unknown>) {
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
}

/* ───────── Dosya tutamacının saklanması (IndexedDB) ───────── */

type Handle = FileSystemFileHandle & {
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
};

function idb<T>(fn: (st: IDBObjectStore) => IDBRequest<T> | void, mode: IDBTransactionMode = 'readonly'): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('me-veri-dosyasi', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('h');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('h', mode);
      const req = fn(tx.objectStore('h'));
      tx.oncomplete = () => resolve(req ? (req.result as T) : undefined);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const loadHandle = () => idb<Handle>((s) => s.get('dosya')).catch(() => undefined);
const storeHandle = (h: Handle | null) => idb((s) => { if (h) s.put(h, 'dosya'); else s.delete('dosya'); }, 'readwrite');

/* ───────── Durum (modül düzeyinde, tüm bileşenler paylaşır) ───────── */

export type FileStatus =
  | 'desteklenmiyor' // tarayıcı dosyaya doğrudan yazamıyor
  | 'yok' // dosya seçilmemiş
  | 'izin' // dosya seçili, bu oturum için izin gerekli
  | 'bagli' // otomatik kayıt açık
  | 'cakisma' // dosya ile tarayıcıdaki veri farklı; kullanıcı seçecek
  | 'hata';

export interface DataFileState {
  status: FileStatus;
  fileName: string | null;
  lastWrite: string | null;
  pending: boolean;
  error: string | null;
  /** Çakışmada dosyadaki veri */
  fileSnapshot: DataSnapshot | null;
}

export const supported = typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'indexedDB' in window;

let state: DataFileState = { status: supported ? 'yok' : 'desteklenmiyor', fileName: null, lastWrite: null, pending: false, error: null, fileSnapshot: null };
let handle: Handle | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(s: DataFileState) => void>();

function setState(patch: Partial<DataFileState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

async function writeNow() {
  if (!handle || state.status !== 'bagli') return;
  try {
    const snap = snapshot();
    const w = await handle.createWritable();
    await w.write(JSON.stringify(snap, null, 2));
    await w.close();
    setState({ lastWrite: snap.savedAt, pending: false, error: null });
  } catch (e) {
    setState({ status: 'hata', pending: false, error: `Dosyaya yazılamadı: ${(e as Error).message}` });
  }
}

/** store.ts her kayıtta çağırır */
export function notifyChange() {
  try { localStorage.setItem(K_STAMP, new Date().toISOString()); } catch { /* yok */ }
  if (state.status !== 'bagli') return;
  setState({ pending: true });
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void writeNow(); }, DEBOUNCE_MS);
}

/** Bağlantı: dosyayı oku; tarayıcıdakiyle aynıysa ya da dosya boşsa bağlan, farklıysa çakışma göster. */
async function connect(h: Handle) {
  handle = h;
  const file = await h.getFile();
  const text = (await file.text()).trim();
  setState({ fileName: file.name, error: null });
  if (!text) {
    setState({ status: 'bagli' });
    return writeNow();
  }
  const fileSnap = parseSnapshot(text);
  const local = snapshot();
  if (sameData(fileSnap, local)) return setState({ status: 'bagli', lastWrite: fileSnap.savedAt, fileSnapshot: null });
  // Ayarlar dışında kayıt yoksa tarayıcı "boş" sayılır
  const localEmpty = Object.entries(local.data).every(([k, v]) => k === 'me.varsayilanlar.v1' || countOf(k, v) === 0);
  if (localEmpty) return applySnapshot(fileSnap); // yeni tarayıcı: dosyadaki veri doğrudan yüklenir
  setState({ status: 'cakisma', fileSnapshot: fileSnap });
}

async function guard(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return; // kullanıcı pencereyi kapattı
    setState({ status: 'hata', error: (e as Error).message });
  }
}

const pickerTypes = [{ description: 'Mühendislik Ekonomisi veri dosyası', accept: { 'application/json': ['.json'] } }];

export const dataFile = {
  /** Yeni veri dosyası oluştur (tarayıcıdaki mevcut veriler yazılır) */
  createNew: () => guard(async () => {
    const h = (await (window as unknown as { showSaveFilePicker: (o: object) => Promise<Handle> }).showSaveFilePicker({
      suggestedName: 'muhendislik-verileri.json', types: pickerTypes, startIn: 'documents',
    }));
    await storeHandle(h);
    handle = h;
    setState({ status: 'bagli', fileName: h.name, fileSnapshot: null });
    await writeNow();
  }),
  /** Var olan veri dosyasını seç (ör. başka bilgisayardan kopyalanan) */
  openExisting: () => guard(async () => {
    const [h] = await (window as unknown as { showOpenFilePicker: (o: object) => Promise<Handle[]> }).showOpenFilePicker({ types: pickerTypes, multiple: false });
    const perm = await h.requestPermission?.({ mode: 'readwrite' });
    if (perm && perm !== 'granted') throw new Error('Dosyaya yazma izni verilmedi.');
    await storeHandle(h);
    await connect(h);
  }),
  /** Bu oturum için izin ver (kullanıcı tıklamasıyla çağrılmalı) */
  grant: () => guard(async () => {
    if (!handle) return;
    const perm = await handle.requestPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error('İzin verilmedi; veriler yalnız tarayıcıda tutuluyor.');
    await connect(handle);
  }),
  /** Çakışma: dosyadaki veriyi kullan */
  useFile: () => { if (state.fileSnapshot) applySnapshot(state.fileSnapshot); },
  /** Çakışma: tarayıcıdaki veriyle dosyanın üzerine yaz */
  useBrowser: () => guard(async () => { setState({ status: 'bagli', fileSnapshot: null }); await writeNow(); }),
  /** Dosya bağlantısını kaldır (dosya silinmez) */
  disconnect: () => guard(async () => {
    await storeHandle(null);
    handle = null;
    setState({ status: 'yok', fileName: null, lastWrite: null, fileSnapshot: null, error: null });
  }),
  saveNow: () => writeNow(),
};

/** Açılışta kayıtlı dosyayı bul ve izin durumunu öğren */
async function init() {
  if (!supported) return;
  const h = await loadHandle();
  if (!h) return;
  handle = h;
  setState({ fileName: h.name });
  const perm = await h.queryPermission?.({ mode: 'readwrite' });
  if (perm === 'granted') await guard(() => connect(h));
  else setState({ status: 'izin' });
}
if (typeof window !== 'undefined') void init();

export function useDataFile() {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}
