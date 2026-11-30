/**
 * Değiştirme (yenileme) analizi — reel (bugünkü fiyatlı) vergi öncesi bazda.
 *
 * Savunan (mevcut varlık) ve rakip (yeni varlık) için:
 *   MV_k : k. yıl sonu piyasa (ikinci el) değeri, MV_0 = bugünkü değer / alış fiyatı
 *   OM_k : k. yılın işletme + bakım gideri
 *
 * k yıl elde tutmanın eşdeğer yıllık maliyeti (EUAC):
 *   EUAC(n) = [MV_0 − MV_n·(P/F,i,n) + Σ OM_k·(P/F,i,k)] · (A/P,i,n)
 * Ekonomik hizmet ömrü (ESL): EUAC'ı en küçük yapan n.
 *
 * Savunanın marjinal maliyeti (bir yıl daha tutmanın maliyeti):
 *   MC_k = MV_{k−1}·(1+i) − MV_k + OM_k
 *
 * Karar: Savunanın gelecek yılki marjinal maliyeti rakibin minimum EUAC'ından
 * büyükse şimdi değiştir; değilse marjinal maliyetin rakibi aştığı yıla kadar tut.
 */
import { AP, PF } from './tvm';

export interface AssetProfile {
  /** MV[0..N] — MV[0] bugünkü piyasa değeri (savunan) ya da alış fiyatı (rakip) */
  marketValue: number[];
  /** OM[1..N] — OM[0] kullanılmaz */
  om: number[];
}

export interface EuacRow {
  year: number;
  marketValue: number;
  om: number;
  capitalRecovery: number;
  omEquivalent: number;
  euac: number;
  marginalCost: number;
}

export interface EslResult {
  rows: EuacRow[];
  eslYears: number;
  minEuac: number;
}

export interface ParametricAsset {
  /** Bugünkü piyasa değeri / alış fiyatı */
  value: number;
  /** Değerlendirilecek en uzun ömür */
  maxLife: number;
  /** Piyasa değerinin yıllık reel azalma oranı */
  valueDecline: number;
  /** İlk yıl işletme+bakım gideri */
  omFirst: number;
  /** İşletme gideri yıllık reel artış oranı (yaşlanma) */
  omGrowth: number;
}

export function profileFromParams(a: ParametricAsset): AssetProfile {
  const N = Math.max(1, Math.round(a.maxLife));
  const marketValue = [a.value];
  const om = [0];
  for (let k = 1; k <= N; k++) {
    marketValue.push(a.value * Math.pow(1 - a.valueDecline, k));
    om.push(a.omFirst * Math.pow(1 + a.omGrowth, k - 1));
  }
  return { marketValue, om };
}

export function economicServiceLife(profile: AssetProfile, i: number): EslResult {
  const N = profile.marketValue.length - 1;
  const rows: EuacRow[] = [];
  let pvOm = 0;
  let best = { n: 1, euac: Infinity };
  for (let n = 1; n <= N; n++) {
    const mv0 = profile.marketValue[0];
    const mvn = profile.marketValue[n];
    pvOm += (profile.om[n] ?? 0) * PF(i, n);
    const capitalRecovery = (mv0 - mvn * PF(i, n)) * AP(i, n);
    const omEquivalent = pvOm * AP(i, n);
    const euac = capitalRecovery + omEquivalent;
    const marginalCost = profile.marketValue[n - 1] * (1 + i) - mvn + (profile.om[n] ?? 0);
    rows.push({ year: n, marketValue: mvn, om: profile.om[n] ?? 0, capitalRecovery, omEquivalent, euac, marginalCost });
    if (euac < best.euac - 1e-9) best = { n, euac };
  }
  return { rows, eslYears: best.n, minEuac: best.euac };
}

export interface ReplacementResult {
  defender: EslResult;
  challenger: EslResult;
  /** 0 = şimdi değiştir; k = k yıl sonra değiştir; null = savunanın kalan ömrü boyunca tut */
  replaceAfterYears: number | null;
  method: 'marjinal' | 'esl';
  headline: string;
  reasons: string[];
}

export function replacementDecision(defender: AssetProfile, challenger: AssetProfile, i: number): ReplacementResult {
  const d = economicServiceLife(defender, i);
  const c = economicServiceLife(challenger, i);
  const reasons: string[] = [];
  const fmt = (x: number) => x.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' TL';

  reasons.push(`Rakibin ekonomik ömrü ${c.eslYears} yıl, en düşük yıllık eşdeğer maliyeti ${fmt(c.minEuac)}.`);
  reasons.push(`Savunanın ekonomik ömrü ${d.eslYears} yıl, en düşük yıllık eşdeğer maliyeti ${fmt(d.minEuac)}.`);

  const mc = d.rows.map((r) => r.marginalCost);
  const nonDecreasing = mc.every((v, k) => k === 0 || v >= mc[k - 1] - 1e-9);
  let replaceAfterYears: number | null;
  let method: 'marjinal' | 'esl';

  if (nonDecreasing) {
    method = 'marjinal';
    const k = mc.findIndex((v) => v > c.minEuac);
    replaceAfterYears = k === -1 ? null : k;
    reasons.push(
      `Savunanın bir yıl daha tutulmasının marjinal maliyeti ${fmt(mc[0])}; ` +
        (mc[0] > c.minEuac ? 'bu, rakibin yıllık maliyetinden yüksek.' : 'bu, rakibin yıllık maliyetinden düşük.'),
    );
  } else {
    method = 'esl';
    replaceAfterYears = d.minEuac > c.minEuac ? 0 : d.eslYears;
    reasons.push('Savunanın marjinal maliyetleri düzenli artmadığından ekonomik ömür (ESL) karşılaştırması kullanıldı.');
  }

  const headline =
    replaceAfterYears === 0
      ? 'Mevcut varlığı ŞİMDİ değiştirin.'
      : replaceAfterYears === null
        ? 'Mevcut varlığı değerlendirilen süre boyunca tutun.'
        : `Mevcut varlığı ${replaceAfterYears} yıl daha tutun, sonra değiştirin.`;
  return { defender: d, challenger: c, replaceAfterYears, method, headline, reasons };
}
