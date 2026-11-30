import { usePersistent } from './store';
import { uid } from './format';

export type ArchiveModule =
  | 'proje' | 'kirala-al' | 'degistirme' | 'kredi' | 'karsilastirma'
  | 'duyarlilik' | 'senaryo' | 'montecarlo' | 'benzetim' | 'girdi-analizi' | 'surec-analizi' | 'bulanik'
  | 'mevduat' | 'tahvil' | 'yatirim-karsilastir' | 'portfoy-risk' | 'karar' | 'basabas' | 'butce' | 'hisse' | 'optimizasyon' | 'kamu';

export const MODULE_INFO: Record<ArchiveModule, { label: string; group: 'ekonomi' | 'simulasyon' | 'bulanik' | 'portfoy' }> = {
  mevduat: { label: 'Mevduat', group: 'portfoy' },
  tahvil: { label: 'Tahvil / bono', group: 'portfoy' },
  'yatirim-karsilastir': { label: 'Yatırım karşılaştırma', group: 'portfoy' },
  'portfoy-risk': { label: 'Portföy riski', group: 'portfoy' },
  hisse: { label: 'Hisse senedi takibi', group: 'portfoy' },
  bulanik: { label: 'Bulanık çıkarım sistemi', group: 'bulanik' },
  karar: { label: 'Çok ölçütlü karar (AHP/TOPSIS)', group: 'bulanik' },
  basabas: { label: 'Başabaş analizi', group: 'ekonomi' },
  butce: { label: 'Bütçe kısıtlı proje seçimi', group: 'ekonomi' },
  kamu: { label: 'Kamu projesi fayda–maliyet', group: 'ekonomi' },
  proje: { label: 'Yatırım analizi', group: 'ekonomi' },
  'kirala-al': { label: 'Kirala mı, al mı?', group: 'ekonomi' },
  degistirme: { label: 'Değiştirme analizi', group: 'ekonomi' },
  kredi: { label: 'Kredi', group: 'ekonomi' },
  karsilastirma: { label: 'Alternatif karşılaştırma', group: 'ekonomi' },
  duyarlilik: { label: 'Duyarlılık analizi', group: 'simulasyon' },
  senaryo: { label: 'Senaryo analizi', group: 'simulasyon' },
  montecarlo: { label: 'Monte Carlo', group: 'simulasyon' },
  benzetim: { label: 'Benzetim modeli', group: 'simulasyon' },
  'girdi-analizi': { label: 'Girdi analizi', group: 'simulasyon' },
  'surec-analizi': { label: 'Benzetim senaryoları', group: 'simulasyon' },
  optimizasyon: { label: 'Benzetim optimizasyonu', group: 'simulasyon' },
};

export interface ArchiveEntry {
  id: string;
  module: ArchiveModule;
  title: string;
  note: string;
  /** Kayıt anındaki ana sonuç (ör. "NPV 1.003.900 ₺ · fizibl") */
  summary: string;
  createdAt: string;
  appVersion: string;
  /** Modülün girdi durumu; açıldığında aynen geri yüklenir */
  data: unknown;
}

export const APP_VERSION = '3.0';
const K_ARCHIVE = 'me.arsiv.v1';

export function useArchive() {
  const [entries, setEntries] = usePersistent<ArchiveEntry[]>(K_ARCHIVE, []);
  const add = (e: Omit<ArchiveEntry, 'id' | 'createdAt' | 'appVersion'>) => {
    const entry: ArchiveEntry = { ...e, id: uid(), createdAt: new Date().toISOString(), appVersion: APP_VERSION };
    // Girdiler kayıt anında dondurulur (sonraki düzenlemeler arşivi etkilemez)
    entry.data = JSON.parse(JSON.stringify(e.data));
    setEntries([entry, ...entries]);
    return entry;
  };
  const update = (id: string, patch: Partial<Pick<ArchiveEntry, 'title' | 'note'>>) =>
    setEntries(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const remove = (id: string) => setEntries(entries.filter((e) => e.id !== id));
  const importMany = (list: ArchiveEntry[]) => {
    const known = new Set(entries.map((e) => e.id));
    const fresh = list.filter((e) => e && e.module && e.data !== undefined).map((e) => (known.has(e.id) ? { ...e, id: uid() } : e));
    setEntries([...fresh, ...entries]);
    return fresh.length;
  };
  return { entries, add, update, remove, importMany };
}

export type ArchiveApi = ReturnType<typeof useArchive>;

/** Arşiv çağrısı: modül sayfalarına geçirilen "arşive kaydet" fonksiyonu. */
export type SaveFn = (module: ArchiveModule, defaultTitle: string, summary: string, data: unknown) => void;

export function storageUsageKB(): number {
  try {
    let total = 0;
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k)!;
      total += (localStorage.getItem(key)?.length ?? 0) + key.length;
    }
    return Math.round((total * 2) / 1024);
  } catch {
    return 0;
  }
}
