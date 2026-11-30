import { useEffect, useMemo, useState } from 'react';
import { CashItem, DEFAULT_DEPRECIATION, LoanInput, normalizeProject, Project, TaxSettings } from '../engine';
import bundled from '../data/defaults.json';
import { uid } from './format';
import { notifyChange } from './datafile';

export type Defaults = typeof bundled;

const K_PROJECTS = 'me.projeler.v1';
const K_DEFAULTS = 'me.varsayilanlar.v1';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    const raw = JSON.stringify(value);
    if (localStorage.getItem(key) === raw) return; // değişiklik yok (ör. sayfa ilk açılışı)
    localStorage.setItem(key, raw);
    notifyChange(); // veri dosyası bağlıysa kısa süre sonra dosyaya da yazılır
  } catch {
    /* depolama kapalıysa yalnızca oturum içinde çalışır */
  }
}

export function usePersistent<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => load(key, fallback));
  useEffect(() => save(key, value), [key, value]);
  return [value, setValue] as const;
}

/** Eski sürümde kaydedilmiş varsayılanlara yeni alanları ekler. */
export function mergeDefaults(d: Partial<Defaults> | null | undefined): Defaults {
  return {
    ...bundled,
    ...(d ?? {}),
    kredi: { ...bundled.kredi, ...(d?.kredi ?? {}) },
    vergi: { ...bundled.vergi, ...(d?.vergi ?? {}) },
    portfoy: { ...bundled.portfoy, ...(d?.portfoy ?? {}) },
    doviz: { ...bundled.doviz, ...(d?.doviz ?? {}) },
  };
}

export function useProjects() {
  const [list, setList] = usePersistent<Project[]>(K_PROJECTS, []);
  const normalized = useMemo(() => list.map(normalizeProject), [list]);
  return [normalized, setList] as const;
}

export function useDefaults() {
  const [d, setD] = usePersistent<Defaults>(K_DEFAULTS, bundled);
  const merged = useMemo(() => mergeDefaults(d), [d]);
  return [merged, setD] as const;
}

export const bundledDefaults = bundled;

export function defaultTax(d: Defaults, enabled = false): TaxSettings {
  return {
    enabled,
    rate: d.vergi.kurumlarVergisi,
    lossPolicy: 'hemen',
    carryYears: d.vergi.zararDevirYili,
    indexDepreciation: d.vergi.amortismanEndeksle,
  };
}

export function defaultLoan(d: Defaults, principal = 0): LoanInput {
  return {
    principal,
    rate: d.kredi.aylikFaiz,
    rateBasis: 'aylik',
    termPeriods: 36,
    paymentsPerYear: 12,
    method: 'esit-taksit',
    gracePeriods: 0,
    graceType: 'faiz-ode',
    kkdf: d.kredi.ticariKkdf,
    bsmv: d.kredi.ticariBsmv,
    feeRate: d.kredi.dosyaMasrafiOrani,
    feeFixed: 0,
    balloonRatio: 0.3,
  };
}

export function newItem(partial: Partial<CashItem> = {}): CashItem {
  const it: CashItem = {
    id: uid(),
    name: '',
    category: 'gider',
    pattern: 'yillik',
    amount: 0,
    startYear: 1,
    endYear: 10,
    escalation: { kind: 'enflasyon', realExtra: 0 },
    ...partial,
  };
  if (it.category === 'yatirim' && !it.depreciation) it.depreciation = { ...DEFAULT_DEPRECIATION };
  return it;
}

export type TemplateKey = 'bos' | 'makine' | 'insaat';

export const TEMPLATES: Record<TemplateKey, { title: string; desc: string }> = {
  bos: { title: 'Boş analiz', desc: 'Kalemleri kendiniz girin.' },
  makine: { title: 'Makine / ekipman alımı', desc: 'Yatırım, işletme gideri, tasarruf/gelir ve hurda değeri.' },
  insaat: { title: 'İnşaat / tesis yatırımı', desc: 'Yatırımın birkaç yıla yayıldığı, gelirin sonra başladığı proje.' },
};

export function newProject(d: Defaults, tpl: TemplateKey = 'bos'): Project {
  const base: Project = {
    id: uid(),
    name: 'Yeni yatırım analizi',
    description: '',
    life: 10,
    economy: {
      inflation: [...d.enflasyonPatikasi],
      marrBasis: d.marrEsasi as 'reel' | 'nominal',
      marr: d.marr,
    },
    items: [],
    financing: { enabled: false, loan: defaultLoan(d) },
    tax: defaultTax(d, tpl !== 'bos'),
    updatedAt: new Date().toISOString(),
  };
  if (tpl === 'makine') {
    base.name = 'CNC tezgâhı alımı';
    base.life = 8;
    base.items = [
      newItem({ name: 'Makine bedeli + kurulum', category: 'yatirim', pattern: 'tek', amount: 6_000_000, startYear: 0, endYear: 0,
        depreciation: { method: 'normal', life: 10 } }),
      newItem({ name: 'Ek kâr / tasarruf', category: 'gelir', amount: 1_800_000, startYear: 1, endYear: 8 }),
      newItem({ name: 'Bakım + enerji', category: 'gider', amount: 350_000, startYear: 1, endYear: 8, escalation: { kind: 'enflasyon', realExtra: 0.02 } }),
      newItem({ name: 'Hurda / ikinci el değeri', category: 'kalinti', pattern: 'tek', amount: 900_000, startYear: 8, endYear: 8 }),
    ];
    base.financing.loan = defaultLoan(d, 3_000_000);
  } else if (tpl === 'insaat') {
    base.name = 'Depo binası inşaatı';
    base.life = 20;
    base.items = [
      newItem({ name: 'Arsa', category: 'yatirim', pattern: 'tek', amount: 8_000_000, startYear: 0, endYear: 0,
        depreciation: { method: 'yok', life: 1 } }),
      newItem({ name: 'İnşaat (1. yıl)', category: 'yatirim', pattern: 'tek', amount: 12_000_000, startYear: 1, endYear: 1,
        depreciation: { method: 'normal', life: 50 } }),
      newItem({ name: 'Kira geliri', category: 'gelir', amount: 3_000_000, startYear: 2, endYear: 20 }),
      newItem({ name: 'Bakım, sigorta, emlak vergisi', category: 'gider', amount: 450_000, startYear: 2, endYear: 20 }),
      newItem({ name: 'Arsa + bina kalıntı değeri', category: 'kalinti', pattern: 'tek', amount: 14_000_000, startYear: 20, endYear: 20 }),
    ];
  }
  return base;
}

export function downloadJSON(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function pickJSON<T>(): Promise<T> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return reject(new Error('Dosya seçilmedi'));
      f.text().then((t) => resolve(JSON.parse(t) as T)).catch(reject);
    };
    input.click();
  });
}
