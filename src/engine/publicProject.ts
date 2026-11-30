/**
 * Kamu projeleri: fayda–maliyet (B/C) ve maliyet etkinlik analizi.
 *
 * Tüm tutarlar sabit (bugünkü) fiyatlarla, iskonto oranı reel sosyal iskonto oranıdır.
 *  BD(fayda) = Σₜ B·(1+g)^(t−1) / (1+i)^t   (g: faydanın yıllık reel artışı)
 *  Klasik B/C      = BD(B − D) / [I − BD(S) + BD(İB)]
 *  Değiştirilmiş B/C = [BD(B − D) − BD(İB)] / [I − BD(S)]
 *  Net bugünkü değer = BD(B − D) − I + BD(S) − BD(İB)        (iki oran da NBD ≥ 0 ⇔ oran ≥ 1 kararını verir)
 *  Yıllık eşdeğer (YE) = BD × (A/P, i, n) — farklı ömürlü seçenekler YE ile karşılaştırılır (tekrarlanabilirlik varsayımı).
 *
 * Birbirini dışlayan seçenekler (artımsal analiz): seçenekler YE maliyetine göre sıralanır; savunan (önce "hiçbir şey yapma")
 * ile meydan okuyan arasında ΔB/ΔC = Δ YE(B − D) / Δ YE(maliyet) ≥ 1 ise meydan okuyan seçilir.
 * Sonuç, en yüksek net YE'li seçenekle aynı olmalıdır (kontrol).
 *
 * Maliyet etkinlik: parasal olmayan etki (ör. önlenen kaza/yıl) için ortalama oran = YE(maliyet) / etki;
 * artımsal oran (ICER) = Δ maliyet / Δ etki, etkiye göre sıralı ve baskın olunan (daha pahalı ve daha az etkili) seçenekler elenerek.
 */
import { AP } from './tvm';

export interface PublicAlt {
  id: string;
  name: string;
  initialCost: number;
  annualOM: number;
  annualBenefit: number;
  /** Faydanın yıllık reel artışı (geometrik) */
  benefitGrowth: number;
  annualDisbenefit: number;
  salvage: number;
  life: number;
  /** Parasal olmayan etki (yıllık birim; 0 = yok) */
  effectiveness: number;
}

export interface PublicEval {
  id: string;
  name: string;
  pwBenefit: number;
  pwDisbenefit: number;
  pwOM: number;
  pwSalvage: number;
  /** BD(maliyet) = I − BD(S) + BD(İB) */
  pwCost: number;
  npv: number;
  bcConventional: number | null;
  bcModified: number | null;
  /** Dezavantajlar maliyete eklenerek: BD(B) / [maliyet + BD(D)] */
  bcDisbenefitAsCost: number | null;
  awCost: number;
  awNetBenefit: number;
  awNet: number;
  /** Ortalama maliyet etkinlik oranı (YE maliyet / etki) */
  cer: number | null;
}

const pwSeries = (a: number, g: number, i: number, n: number) => {
  let s = 0;
  for (let t = 1; t <= n; t++) s += (a * Math.pow(1 + g, t - 1)) / Math.pow(1 + i, t);
  return s;
};

export function evaluatePublic(a: PublicAlt, i: number): PublicEval {
  const n = Math.max(1, Math.round(a.life));
  const pwBenefit = pwSeries(a.annualBenefit, a.benefitGrowth, i, n);
  const pwDisbenefit = pwSeries(a.annualDisbenefit, 0, i, n);
  const pwOM = pwSeries(a.annualOM, 0, i, n);
  const pwSalvage = a.salvage / Math.pow(1 + i, n);
  const pwCost = a.initialCost - pwSalvage + pwOM;
  const net = pwBenefit - pwDisbenefit;
  const crf = AP(i, n);
  const ratio = (num: number, den: number) => (den > 0 ? num / den : null);
  return {
    id: a.id, name: a.name, pwBenefit, pwDisbenefit, pwOM, pwSalvage, pwCost,
    npv: net - pwCost,
    bcConventional: ratio(net, pwCost),
    bcModified: ratio(net - pwOM, a.initialCost - pwSalvage),
    bcDisbenefitAsCost: ratio(pwBenefit, pwCost + pwDisbenefit),
    awCost: pwCost * crf,
    awNetBenefit: net * crf,
    awNet: (net - pwCost) * crf,
    cer: a.effectiveness > 0 ? (pwCost * crf) / a.effectiveness : null,
  };
}

export interface BcStep {
  defender: string;
  challenger: string;
  dB: number;
  dC: number;
  ratio: number | null;
  winner: string;
}

export const DO_NOTHING = 'Hiçbir şey yapmama';

export function incrementalBC(alts: PublicAlt[], i: number, allowDoNothing = true) {
  const evals = alts.map((a) => evaluatePublic(a, i));
  const sorted = [...evals].sort((x, y) => x.awCost - y.awCost || y.awNetBenefit - x.awNetBenefit);
  const steps: BcStep[] = [];
  let def: { name: string; awCost: number; awNetBenefit: number } | null = allowDoNothing ? { name: DO_NOTHING, awCost: 0, awNetBenefit: 0 } : null;
  for (const ch of sorted) {
    if (!def) { def = ch; continue; }
    const dB = ch.awNetBenefit - def.awNetBenefit;
    const dC = ch.awCost - def.awCost;
    // Maliyet farkı yoksa (veya negatifse) faydası büyük olan seçilir
    const ratio = dC > 1e-9 ? dB / dC : null;
    const wins = dC > 1e-9 ? dB / dC >= 1 : dB > 0;
    steps.push({ defender: def.name, challenger: ch.name, dB, dC, ratio, winner: wins ? ch.name : def.name });
    if (wins) def = ch;
  }
  const bestNpv = evals.reduce<PublicEval | null>((b, e) => (!b || e.awNet > b.awNet ? e : b), null);
  const npvWinner = allowDoNothing && bestNpv && bestNpv.awNet < 0 ? DO_NOTHING : bestNpv?.name ?? DO_NOTHING;
  return { evals, steps, winner: def?.name ?? DO_NOTHING, npvWinner };
}

export interface CeRow { name: string; awCost: number; effect: number; cer: number; icer: number | null; status: 'etkin' | 'baskin-olunan' }

/** Maliyet etkinlik: etkiye göre sıralar, baskın olunanları eler, ardışık ICER hesaplar */
export function costEffectiveness(alts: PublicAlt[], i: number): CeRow[] {
  const rows = alts.filter((a) => a.effectiveness > 0).map((a) => {
    const e = evaluatePublic(a, i);
    return { name: a.name, awCost: e.awCost, effect: a.effectiveness, cer: e.awCost / a.effectiveness, icer: null as number | null, status: 'etkin' as CeRow['status'] };
  }).sort((x, y) => x.effect - y.effect || x.awCost - y.awCost);
  // Kesin baskınlık: daha az ya da eşit etkili ama daha pahalı olan seçenek elenir
  rows.forEach((r) => {
    if (rows.some((o) => o !== r && o.effect >= r.effect && o.awCost < r.awCost)) r.status = 'baskin-olunan';
  });
  let prev: CeRow | null = null;
  for (const r of rows) {
    if (r.status !== 'etkin') continue;
    r.icer = !prev ? r.cer : r.effect > prev.effect ? (r.awCost - prev.awCost) / (r.effect - prev.effect) : null;
    prev = r;
  }
  return rows;
}
