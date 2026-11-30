/**
 * Hisse senedi takibi: işlem defterinden pozisyonlar, ortalama maliyet, gerçekleşen/gerçekleşmemiş
 * kâr–zarar, enflasyondan arındırılmış (reel) kâr–zarar, dolar bazında getiri, XIRR ve mevduat karşılaştırması.
 *
 * Maliyet yöntemleri:
 *   - Ağırlıklı ortalama: alışta toplam maliyet += adet·fiyat + masraf; ortalama = toplam maliyet / adet;
 *     satışta gerçekleşen K/Z = adet·fiyat − masraf − adet·ortalama
 *   - FIFO: satışta önce en eski alış partilerinden düşülür
 * Reel maliyet: her alış partisinin maliyeti, alış tarihinden bugüne TÜFE endeksiyle güncellenir.
 * Bedelsiz sermaye artırımı (bölünme): oran r ise adet × (1 + r), maliyet değişmez (birim maliyet düşer).
 * XIRR: Σ CFᵢ / (1 + r)^((tᵢ − t₀)/365) = 0 (Excel XIRR ile aynı tanım).
 */

export type TxType = 'alis' | 'satis' | 'temettu' | 'bedelsiz';
export type CostMethod = 'ortalama' | 'fifo';

export interface StockTx {
  id: string;
  /** YYYY-AA-GG */
  date: string;
  symbol: string;
  type: TxType;
  /** Alış/satış adedi; bedelsizde kullanılmaz */
  quantity: number;
  /** Alış/satış birim fiyatı; temettüde toplam net temettü tutarı (₺); bedelsizde oran (1 = %100) */
  price: number;
  /** Komisyon + BSMV vb. toplam masraf (₺) */
  fee: number;
  /** İşlem günü USD/TRY kuru (isteğe bağlı; dolar bazında getiri için) */
  usd?: number;
}

/** Takvim yılı → yıllık TÜFE değişimi (Aralık/Aralık); yıl içinde günlük bileşik dağıtılır */
export type CpiTable = Record<string, number>;

export const DAY_MS = 86400000;

export function parseDate(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function toISODate(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

const CPI_BASE_YEAR = 1990;

/**
 * TÜFE endeksi (1 Ocak 1990 = 1). Tabloda olmayan yıllar için: önceki yıllarda tablonun ilk oranı,
 * sonraki yıllarda son bilinen oran kullanılır. Yıl içinde oran günlük bileşik dağıtılır.
 */
export function cpiIndex(cpi: CpiTable, date: number): number {
  const years = Object.keys(cpi).map(Number).sort((a, b) => a - b);
  const rateOf = (y: number) => {
    if (cpi[String(y)] !== undefined) return cpi[String(y)];
    const prev = years.filter((x) => x <= y);
    return prev.length ? cpi[String(prev[prev.length - 1])] : years.length ? cpi[String(years[0])] : 0;
  };
  const Y = new Date(date).getUTCFullYear();
  let idx = 1;
  for (let y = CPI_BASE_YEAR; y < Y; y++) idx *= 1 + rateOf(y);
  const yStart = Date.UTC(Y, 0, 1);
  const yEnd = Date.UTC(Y + 1, 0, 1);
  return idx * Math.pow(1 + rateOf(Y), (date - yStart) / (yEnd - yStart));
}

/** Tarihten bugüne enflasyon çarpanı */
export const inflationFactor = (cpi: CpiTable, from: number, to: number) => cpiIndex(cpi, to) / cpiIndex(cpi, from);

/* ───────── XIRR ───────── */

export function xirr(flows: { date: number; amount: number }[]): number | null {
  if (flows.length < 2) return null;
  const t0 = Math.min(...flows.map((f) => f.date));
  const f = (r: number) => flows.reduce((s, c) => s + c.amount / Math.pow(1 + r, (c.date - t0) / (365 * DAY_MS)), 0);
  let lo = -0.9999;
  let hi = 100;
  let flo = f(lo);
  const fhi = f(hi);
  if (!isFinite(flo) || Math.sign(flo) === Math.sign(fhi)) return null;
  for (let k = 0; k < 300; k++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  return (lo + hi) / 2;
}

/* ───────── Pozisyonlar ───────── */

interface Lot { qty: number; unitCost: number; date: number; realFactorBase: number; usd?: number }

export interface Realized {
  date: string;
  symbol: string;
  quantity: number;
  proceeds: number;
  cost: number;
  pnl: number;
  realPnl: number;
}

export interface Holding {
  symbol: string;
  quantity: number;
  avgCost: number;
  totalCost: number;
  /** Bugünkü fiyatlarla (TÜFE ile güncellenmiş) maliyet */
  realCost: number;
  price: number | null;
  marketValue: number | null;
  unrealized: number | null;
  unrealizedPct: number | null;
  realUnrealized: number | null;
  realUnrealizedPct: number | null;
  realized: number;
  realRealized: number;
  dividends: number;
  totalReturn: number | null;
  /** Dolar bazında: maliyet $ ve güncel değer $ (kur girilmişse) */
  costUsd: number | null;
  valueUsd: number | null;
  usdPct: number | null;
  weight: number | null;
  /** Hedef ve zarar-kes durumu */
  alert: 'hedef' | 'zarar-kes' | null;
}

export interface StockSummary {
  holdings: Holding[];
  realized: Realized[];
  totals: {
    invested: number;
    marketValue: number;
    unrealized: number;
    realized: number;
    dividends: number;
    totalPnl: number;
    realTotalPnl: number;
    xirr: number | null;
    /** Aynı nakit akışları mevduatta değerlendirilseydi bugünkü değer vs portföyün değeri */
    depositValue: number;
    portfolioValueWithCash: number;
    realXirr: number | null;
    usdPnlPct: number | null;
    /** Güncel fiyatı girilmemiş açık pozisyonlar */
    missingPrices: string[];
  };
  warnings: string[];
}

export interface StockOptions {
  method: CostMethod;
  cpi: CpiTable;
  today: string;
  prices: Record<string, number>;
  /** Bugünkü USD/TRY kuru */
  usdNow?: number;
  /** Mevduat karşılaştırması için yıllık net (stopaj sonrası) efektif faiz */
  depositRate: number;
  targets?: Record<string, { target?: number; stop?: number }>;
}

export function computeStocks(txsIn: StockTx[], o: StockOptions): StockSummary {
  const txs = [...txsIn].sort((a, b) => parseDate(a.date) - parseDate(b.date) || (a.type === 'satis' ? 1 : 0) - (b.type === 'satis' ? 1 : 0));
  const today = parseDate(o.today);
  const factor = (d: number) => inflationFactor(o.cpi, d, today);
  const warnings: string[] = [];
  const lots = new Map<string, Lot[]>();
  const state = new Map<string, { realized: number; realRealized: number; dividends: number }>();
  const realized: Realized[] = [];
  const flows: { date: number; amount: number }[] = [];
  const realFlows: { date: number; amount: number }[] = [];
  const st = (s: string) => {
    if (!state.has(s)) state.set(s, { realized: 0, realRealized: 0, dividends: 0 });
    return state.get(s)!;
  };

  for (const tx of txs) {
    const sym = tx.symbol.trim().toUpperCase();
    const d = parseDate(tx.date);
    const L = lots.get(sym) ?? [];
    lots.set(sym, L);
    const s = st(sym);
    if (tx.type === 'alis') {
      const cost = tx.quantity * tx.price + tx.fee;
      L.push({ qty: tx.quantity, unitCost: cost / tx.quantity, date: d, realFactorBase: factor(d), usd: tx.usd });
      flows.push({ date: d, amount: -cost });
      realFlows.push({ date: d, amount: -cost * factor(d) });
    } else if (tx.type === 'satis') {
      const have = L.reduce((a, l) => a + l.qty, 0);
      let q = tx.quantity;
      if (q > have + 1e-9) {
        warnings.push(`${tx.date} ${sym}: eldeki ${have} adetten fazla (${q}) satış; fazlası yok sayıldı.`);
        q = have;
      }
      const proceeds = (q / tx.quantity) * (tx.quantity * tx.price - tx.fee);
      let cost = 0;
      let realCost = 0;
      if (o.method === 'ortalama') {
        const totalQty = have;
        const totalCost = L.reduce((a, l) => a + l.qty * l.unitCost, 0);
        const totalReal = L.reduce((a, l) => a + l.qty * l.unitCost * l.realFactorBase, 0);
        const share = totalQty > 0 ? q / totalQty : 0;
        cost = totalCost * share;
        realCost = totalReal * share;
        L.forEach((l) => (l.qty *= 1 - share));
      } else {
        let rest = q;
        for (const l of L) {
          if (rest <= 0) break;
          const take = Math.min(l.qty, rest);
          cost += take * l.unitCost;
          realCost += take * l.unitCost * l.realFactorBase;
          l.qty -= take;
          rest -= take;
        }
      }
      for (let k = L.length - 1; k >= 0; k--) if (L[k].qty <= 1e-9) L.splice(k, 1);
      const pnl = proceeds - cost;
      const realPnl = proceeds * factor(d) - realCost;
      s.realized += pnl;
      s.realRealized += realPnl;
      realized.push({ date: tx.date, symbol: sym, quantity: q, proceeds, cost, pnl, realPnl });
      flows.push({ date: d, amount: proceeds });
      realFlows.push({ date: d, amount: proceeds * factor(d) });
    } else if (tx.type === 'temettu') {
      s.dividends += tx.price;
      s.realRealized += tx.price * factor(d);
      flows.push({ date: d, amount: tx.price });
      realFlows.push({ date: d, amount: tx.price * factor(d) });
    } else if (tx.type === 'bedelsiz') {
      // Adet (1 + oran) katına çıkar, toplam maliyet aynı kalır
      L.forEach((l) => {
        l.qty *= 1 + tx.price;
        l.unitCost /= 1 + tx.price;
      });
    }
  }

  const symbols = [...new Set([...lots.keys(), ...state.keys()])].sort();
  let totalMV = 0;
  const holdings: Holding[] = symbols.map((sym) => {
    const L = lots.get(sym) ?? [];
    const s = st(sym);
    const quantity = L.reduce((a, l) => a + l.qty, 0);
    const totalCost = L.reduce((a, l) => a + l.qty * l.unitCost, 0);
    const realCost = L.reduce((a, l) => a + l.qty * l.unitCost * l.realFactorBase, 0);
    const price = o.prices[sym] > 0 ? o.prices[sym] : null;
    const mv = price !== null ? price * quantity : null;
    if (mv !== null) totalMV += mv;
    const usdLots = L.filter((l) => l.usd && l.usd > 0);
    const costUsd = usdLots.length === L.length && L.length > 0 ? L.reduce((a, l) => a + (l.qty * l.unitCost) / l.usd!, 0) : null;
    const valueUsd = mv !== null && o.usdNow ? mv / o.usdNow : null;
    const t = o.targets?.[sym];
    const alert = price === null ? null : t?.target && price >= t.target ? 'hedef' : t?.stop && price <= t.stop ? 'zarar-kes' : null;
    return {
      symbol: sym, quantity, avgCost: quantity > 0 ? totalCost / quantity : 0, totalCost, realCost, price,
      marketValue: mv,
      unrealized: mv !== null ? mv - totalCost : null,
      unrealizedPct: mv !== null && totalCost > 0 ? mv / totalCost - 1 : null,
      realUnrealized: mv !== null ? mv - realCost : null,
      realUnrealizedPct: mv !== null && realCost > 0 ? mv / realCost - 1 : null,
      realized: s.realized, realRealized: s.realRealized, dividends: s.dividends,
      totalReturn: mv !== null ? mv - totalCost + s.realized + s.dividends : null,
      costUsd, valueUsd, usdPct: costUsd && valueUsd ? valueUsd / costUsd - 1 : null,
      weight: null, alert,
    };
  });
  holdings.forEach((h) => (h.weight = h.marketValue !== null && totalMV > 0 ? h.marketValue / totalMV : null));

  const sum = (f: (h: Holding) => number | null) => holdings.reduce((a, h) => a + (f(h) ?? 0), 0);
  const invested = sum((h) => h.totalCost);
  const unrealized = sum((h) => h.unrealized);
  const realizedSum = sum((h) => h.realized);
  const dividends = sum((h) => h.dividends);
  const realUnreal = sum((h) => h.realUnrealized);
  const realReal = sum((h) => h.realRealized);

  // Açık pozisyonlardan birinin fiyatı yoksa portföy düzeyindeki getiri ölçüleri hesaplanmaz
  const missingPrices = holdings.filter((h) => h.quantity > 1e-9 && h.price === null).map((h) => h.symbol);
  const complete = missingPrices.length === 0;
  const terminal = { date: today, amount: totalMV };
  const x = complete && (totalMV > 0 || flows.some((f) => f.amount > 0)) ? xirr([...flows, terminal]) : null;
  const rx = complete && (totalMV > 0 || realFlows.some((f) => f.amount > 0)) ? xirr([...realFlows, terminal]) : null;
  // Mevduat karşılaştırması: tüm yatırımlar ve çekişler aynı net faizle bugüne taşınır
  const grow = (amount: number, d: number) => amount * Math.pow(1 + o.depositRate, (today - d) / (365 * DAY_MS));
  const depositValue = flows.reduce((a, f) => a + grow(-f.amount, f.date), 0);
  const allUsd = holdings.every((h) => h.quantity === 0 || h.costUsd !== null) && holdings.some((h) => h.costUsd);
  const usdCost = sum((h) => h.costUsd);
  const usdValue = sum((h) => h.valueUsd);

  return {
    holdings,
    realized,
    totals: {
      invested, marketValue: totalMV, unrealized, realized: realizedSum, dividends,
      totalPnl: unrealized + realizedSum + dividends,
      realTotalPnl: realUnreal + realReal,
      xirr: x,
      realXirr: rx,
      depositValue,
      portfolioValueWithCash: totalMV + flows.filter((f) => f.amount > 0).reduce((a, f) => a + grow(f.amount, f.date), 0),
      usdPnlPct: complete && allUsd && usdCost > 0 ? usdValue / usdCost - 1 : null,
      missingPrices,
    },
    warnings,
  };
}

/** CSV/metin içe aktarma: Tarih;Hisse;Tür;Adet;Fiyat;Masraf;USD (başlık satırı isteğe bağlı) */
export function parseTransactions(text: string, makeId: () => string): { txs: StockTx[]; errors: string[] } {
  const txs: StockTx[] = [];
  const errors: string[] = [];
  const typeMap: Record<string, TxType> = {
    alis: 'alis', alış: 'alis', al: 'alis', buy: 'alis', a: 'alis',
    satis: 'satis', satış: 'satis', sat: 'satis', sell: 'satis', s: 'satis',
    temettu: 'temettu', temettü: 'temettu', dividend: 'temettu', t: 'temettu',
    bedelsiz: 'bedelsiz', bolunme: 'bedelsiz', bölünme: 'bedelsiz', split: 'bedelsiz',
  };
  const num = (s: string | undefined) => {
    if (!s) return 0;
    const t = s.trim().replace(/\s/g, '');
    const norm = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    return Number(norm);
  };
  text.split(/\r?\n/).forEach((line, k) => {
    if (!line.trim()) return;
    const c = line.split(/[;\t]/).map((x) => x.trim());
    if (k === 0 && /tarih|date/i.test(c[0])) return;
    let date = c[0];
    const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(date);
    if (m) date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const type = typeMap[(c[2] ?? '').toLocaleLowerCase('tr-TR')];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !c[1] || !type) {
      errors.push(`Satır ${k + 1}: "${line}" okunamadı (Tarih;Hisse;Tür;Adet;Fiyat;Masraf;USD).`);
      return;
    }
    txs.push({ id: makeId(), date, symbol: c[1].toUpperCase(), type, quantity: num(c[3]), price: num(c[4]), fee: num(c[5]), usd: c[6] ? num(c[6]) : undefined });
  });
  return { txs, errors };
}
