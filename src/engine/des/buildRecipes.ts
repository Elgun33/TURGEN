/**
 * Eğitimdeki "Sıfırdan kendin kur" adımlarında kullanıcıya yazdırılan ifadeler ve aynı adımlarla kurulan modeller.
 * Ders metni (ui/guide/lessonsBuild.tsx) ifadeleri buradan okur; buildRecipes.test.ts bu modellerin geçerli olduğunu
 * ve dağılımlı hazır şablonlarla / analitik değerlerle uyuştuğunu denetler.
 */
import type { SimModel } from './model';
import { assign, chain, create, decide, dispose, emptyModel, process, record } from './templates';

const nr = (k: 1 | 2) => `NQ(Kasa ${k}.Queue) + NR(Kasa ${k})`;

export const BUILD_EXPR = {
  market: {
    interarrival: 'EXPO(5)',
    tip: 'DISC(0.6,1, 1.0,2)',
    shop: '(Tip==1)*NORM(35,7) + (Tip==2)*NORM(25,4)',
    less: `${nr(1)} < ${nr(2)}`,
    more: `${nr(1)} > ${nr(2)}`,
    u: 'UNIF(0,1)',
    tie: 'U < 0.5',
    pay: 'UNIF(3,7)',
  },
  gas: {
    interarrival: 'DISC(0.30,1, 0.70,2, 0.90,3, 1.0,4)',
    fill: 'DISC(0.40,2, 0.70,3, 0.90,4, 1.0,5)',
  },
  news: {
    tip: 'DISC(0.35,1, 0.80,2, 1.0,3)',
    demand:
      '(Tip==1)*DISC(0.03,40, 0.08,50, 0.23,60, 0.43,70, 0.78,80, 0.93,90, 1.0,100)'
      + ' + (Tip==2)*DISC(0.10,40, 0.28,50, 0.68,60, 0.88,70, 0.96,80, 1.0,90)'
      + ' + (Tip==3)*DISC(0.44,40, 0.66,50, 0.82,60, 0.94,70, 1.0,80)',
    sales: 'MN(Talep, Q)',
    profit: '0.50*Satis - 0.33*Q - 0.17*MX(Talep - Q, 0) + 0.05*MX(Q - Talep, 0)',
  },
} as const;

/** "Basit model" iskeletinden başlayıp ders adımlarını uygular (yalnız id/konum farkı kalır). */
function fromSkeleton(name: string): SimModel {
  const m = emptyModel();
  return { ...m, name };
}

export function buildMarket(): SimModel {
  const x = BUILD_EXPR.market;
  const base = fromSkeleton('Market – kendi modelim');
  const c = create({ name: 'Müşteri gelişi', entityType: 'Müşteri', interarrival: x.interarrival, maxArrivals: 15, firstCreation: '0' });
  const a = assign({ name: 'Müşteri tipi', assignments: [
    { type: 'oznitelik', name: 'Tip', value: x.tip },
    { type: 'oznitelik', name: 'AlisverisSuresi', value: x.shop },
    { type: 'oznitelik', name: 'Varis', value: 'TNOW' },
  ] });
  const shop = process({ name: 'Alışveriş', action: 'delay', delay: 'AlisverisSuresi', allocation: 'VA' });
  const choose = decide({ name: 'Kasa seçimi', type: 'kosul', branches: [{ value: x.less, next: null }, { value: x.more, next: null }] });
  const k1 = process({ name: 'Kasa 1', resources: [{ resource: 'Kasa 1', quantity: 1 }], delay: x.pay });
  const k2 = process({ name: 'Kasa 2', resources: [{ resource: 'Kasa 2', quantity: 1 }], delay: x.pay });
  const tie = assign({ name: 'Eşitlikte rastgele', assignments: [{ type: 'oznitelik', name: 'U', value: x.u }] });
  const tieD = decide({ name: 'Eşitse hangi kasa?', type: 'kosul', branches: [{ value: x.tie, next: k1.id }], elseNext: k2.id });
  const rec = record({ name: 'Markette geçen süre', type: 'zaman-araligi', value: 'Varis', tallyName: 'Markette geçen süre' });
  const out = dispose('Çıkış');
  chain(c, a, shop, choose);
  choose.branches[0].next = k1.id;
  choose.branches[1].next = k2.id;
  choose.elseNext = tie.id;
  tie.next = tieD.id;
  k1.next = rec.id;
  k2.next = rec.id;
  rec.next = out.id;
  return {
    ...base,
    modules: [c, a, shop, choose, k1, k2, tie, tieD, rec, out],
    resources: [{ ...base.resources[0], name: 'Kasa 1' }, { ...base.resources[0], id: base.resources[0].id + '-2', name: 'Kasa 2' }],
    run: { ...base.run, timeUnit: 'dakika', replications: 30, length: 0, warmup: 0 },
  };
}

export function buildGas(): SimModel {
  const x = BUILD_EXPR.gas;
  const base = fromSkeleton('Benzin – kendi modelim');
  const c = create({ name: 'Araç gelişi', entityType: 'Araç', interarrival: x.interarrival, maxArrivals: 0, firstCreation: '0' });
  const a = assign({ name: 'Dolum süresi', assignments: [{ type: 'oznitelik', name: 'Dolum', value: x.fill }] });
  const p = process({ name: 'Pompa', resources: [{ resource: 'Pompa', quantity: 1 }], delay: 'Dolum' });
  const d = dispose('Çıkış');
  return {
    ...base,
    modules: chain(c, a, p, d),
    resources: [{ ...base.resources[0], name: 'Pompa' }],
    run: { ...base.run, timeUnit: 'dakika', replications: 30, length: 600, warmup: 0 },
  };
}

export function buildNews(q = 70): SimModel {
  const x = BUILD_EXPR.news;
  const base = fromSkeleton('Gazete – kendi modelim');
  const c = create({ name: 'Gün', entityType: 'Gün', interarrival: '1', firstCreation: '1', maxArrivals: 0 });
  const a = assign({ name: 'Haber günü, talep ve kâr', assignments: [
    { type: 'oznitelik', name: 'Tip', value: x.tip },
    { type: 'oznitelik', name: 'Talep', value: x.demand },
    { type: 'oznitelik', name: 'Satis', value: x.sales },
    { type: 'oznitelik', name: 'Kar', value: x.profit },
  ] });
  const r1 = record({ name: 'Günlük kâr', type: 'ifade', value: 'Kar', tallyName: 'Günlük kâr (TL)' });
  const r2 = record({ name: 'Toplam kâr', type: 'sayac', value: 'Kar', tallyName: 'Toplam kâr (TL)' });
  const d = dispose('Çıkış');
  return {
    ...base,
    modules: chain(c, a, r1, r2, d),
    resources: [],
    variables: [{ id: 'q', name: 'Q', initial: q }],
    run: { ...base.run, timeUnit: 'gün', replications: 20, length: 1000, warmup: 0 },
  };
}
