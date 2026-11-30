/**
 * Yatırım teşvikleri ve yıl içi zamanlama.
 *
 * Teşvikler (Türkiye yatırım teşvik sistemindeki araçların ekonomik etkisi; oranlar belgeye göre kullanıcı tarafından girilir):
 *  - İndirimli kurumlar vergisi: katkı tutarı = yatırıma katkı oranı × indirime konu yatırım. Projenin vergisinden her yıl
 *    (vergi × indirim oranı) kadar, toplam katkı tutarına ulaşana dek tasarruf edilir. Kullanılmayan katkı tutarı istenirse
 *    her yıl enflasyonla (yeniden değerleme oranı yaklaşımı) güncellenir.
 *  - KDV istisnası: istisna yoksa yatırım malı KDV'si alım yılında ödenir ve `iade süresi` yıl sonra indirim/iade yoluyla
 *    nominal olarak geri alınır; aradaki fark paranın zaman değeri kaybıdır. İstisna varsa bu akışlar oluşmaz.
 *  - Gümrük vergisi muafiyeti: muafiyet yoksa ithal edilen yatırım malı için gümrük vergisi ödenir ve varlığın maliyetine eklenir
 *    (amortismana tabi olur).
 *  - Faiz desteği: kredi faizinin belirli bir oranı ilk N yıl, toplam tavana kadar devletçe karşılanır (özkaynak akışına girer;
 *    vergi dışı varsayılır).
 *  - SGK işveren hissesi desteği: yıllık tutar (bugünkü fiyatlarla) ilk N yıl; gider azalışı olduğundan vergi matrahını artırır.
 *  - Hibe: belirtilen yılda nominal TL; isteğe bağlı olarak vergiye tabi.
 *
 * Yıl içi zamanlama (yıllık tekrarlayan kalemler için; tek seferlik kalemler ve vergi yıl sonunda kalır):
 *  - 'yil-sonu': tüm akışlar yıl sonunda (klasik varsayım)
 *  - 'yil-ortasi': yıl ortasında → yıl sonu eşdeğeri = tutar × (1 + rₜ)^0,5
 *  - 'aylik': 12 eşit aylık parça → yıl sonu eşdeğeri = tutar × (1/12) Σₘ (1 + rₜ)^((12 − m)/12)
 */
export interface Incentives {
  enabled: boolean;
  taxReduction: {
    enabled: boolean;
    /** Yatırıma katkı oranı (ör. 0,40) */
    contributionRate: number;
    /** Vergi indirim oranı (ör. 0,60 → hesaplanan verginin %60'ı ödenmez; %25 kurumlar vergisi %10'a iner) */
    reductionRate: number;
    /** Kullanılmayan katkı tutarı enflasyonla güncellensin mi */
    indexed: boolean;
  };
  vat: {
    /** KDV etkisi hesaba katılsın mı (kapalıysa tutarlar KDV hariç kabul edilir) */
    enabled: boolean;
    rate: number;
    /** İstisna yoksa ödenen KDV'nin geri alınma süresi (yıl) */
    recoveryYears: number;
    exempt: boolean;
  };
  customs: {
    enabled: boolean;
    /** Yatırımın ithal makine payı */
    importShare: number;
    dutyRate: number;
    exempt: boolean;
  };
  interestSupport: {
    enabled: boolean;
    /** Faizin devletçe karşılanan oranı */
    share: number;
    years: number;
    /** Toplam destek tavanı (nominal TL, 0 = tavansız) */
    cap: number;
  };
  sgk: {
    enabled: boolean;
    /** Yıllık destek tutarı (bugünkü fiyatlarla) */
    annualAmount: number;
    years: number;
  };
  grant: {
    enabled: boolean;
    /** Nominal TL */
    amount: number;
    year: number;
    taxable: boolean;
  };
}

export type Timing = 'yil-sonu' | 'yil-ortasi' | 'aylik';

export type IncentiveKey = 'vergi' | 'kdv' | 'gumruk' | 'faiz' | 'sgk' | 'hibe';

export const INCENTIVE_LABEL: Record<IncentiveKey, string> = {
  vergi: 'İndirimli kurumlar vergisi',
  kdv: 'KDV istisnası',
  gumruk: 'Gümrük vergisi muafiyeti',
  faiz: 'Faiz desteği',
  sgk: 'SGK işveren hissesi desteği',
  hibe: 'Hibe',
};

export function defaultIncentives(): Incentives {
  return {
    enabled: true,
    taxReduction: { enabled: true, contributionRate: 0.3, reductionRate: 0.6, indexed: true },
    vat: { enabled: true, rate: 0.2, recoveryYears: 2, exempt: true },
    customs: { enabled: false, importShare: 0.5, dutyRate: 0.02, exempt: true },
    interestSupport: { enabled: false, share: 0.25, years: 3, cap: 0 },
    sgk: { enabled: false, annualAmount: 0, years: 5 },
    grant: { enabled: false, amount: 0, year: 1, taxable: false },
  };
}

/** Teşviksiz karşılaştırma durumu: maliyetler (KDV, gümrük) yerinde, destekler kapalı */
export function withoutIncentives(inc: Incentives): Incentives {
  return {
    ...inc,
    taxReduction: { ...inc.taxReduction, enabled: false },
    vat: { ...inc.vat, exempt: false },
    customs: { ...inc.customs, exempt: false },
    interestSupport: { ...inc.interestSupport, enabled: false },
    sgk: { ...inc.sgk, enabled: false },
    grant: { ...inc.grant, enabled: false },
  };
}

/** Teşviksiz durumdan yalnız bir teşviki açar (her teşvikin ayrı katkısı için) */
export function onlyIncentive(inc: Incentives, key: IncentiveKey): Incentives {
  const base = withoutIncentives(inc);
  switch (key) {
    case 'vergi': return { ...base, taxReduction: inc.taxReduction };
    case 'kdv': return { ...base, vat: inc.vat };
    case 'gumruk': return { ...base, customs: inc.customs };
    case 'faiz': return { ...base, interestSupport: inc.interestSupport };
    case 'sgk': return { ...base, sgk: inc.sgk };
    case 'hibe': return { ...base, grant: inc.grant };
  }
}

/** Bu teşvikte etkin bir fayda var mı (rapor için) */
export function activeIncentives(inc: Incentives): IncentiveKey[] {
  const out: IncentiveKey[] = [];
  if (inc.taxReduction.enabled && inc.taxReduction.contributionRate > 0 && inc.taxReduction.reductionRate > 0) out.push('vergi');
  if (inc.vat.enabled && inc.vat.exempt && inc.vat.rate > 0) out.push('kdv');
  if (inc.customs.enabled && inc.customs.exempt && inc.customs.dutyRate > 0 && inc.customs.importShare > 0) out.push('gumruk');
  if (inc.interestSupport.enabled && inc.interestSupport.share > 0) out.push('faiz');
  if (inc.sgk.enabled && inc.sgk.annualAmount > 0) out.push('sgk');
  if (inc.grant.enabled && inc.grant.amount > 0) out.push('hibe');
  return out;
}

/**
 * İndirimli kurumlar vergisi: vergi dizisinden tasarrufu düşer.
 * tasarrufₜ = min(kalan katkıₜ, max(0, vergiₜ) × indirim oranı); kalan katkı endekslenecekse her yıl (1 + enflasyonₜ) ile büyür.
 * Katkı tutarı, yatırımın başladığı yıldan itibaren kullanılabilir.
 */
export function applyTaxReduction(
  tax: number[], contribution: number, firstYear: number, reductionRate: number, indexed: boolean, inflation: (t: number) => number,
) {
  const saving = tax.map(() => 0);
  const remaining = tax.map(() => 0);
  let rem = 0;
  tax.forEach((x, t) => {
    if (t === firstYear) rem = contribution;
    else if (t > firstYear && indexed) rem *= 1 + inflation(t);
    if (t >= firstYear) {
      const s = Math.min(rem, Math.max(0, x) * reductionRate);
      saving[t] = s;
      rem -= s;
    }
    remaining[t] = rem;
  });
  return { taxAfter: tax.map((x, t) => x - saving[t]), saving, remaining };
}

/** Yıl içi zamanlama çarpanı: yıllık tutarın yıl sonu eşdeğeri (r: o yılın nominal iskonto oranı) */
export function timingFactor(timing: Timing | undefined, r: number): number {
  if (!timing || timing === 'yil-sonu') return 1;
  if (timing === 'yil-ortasi') return Math.sqrt(1 + r);
  let s = 0;
  for (let m = 1; m <= 12; m++) s += Math.pow(1 + r, (12 - m) / 12);
  return s / 12;
}
