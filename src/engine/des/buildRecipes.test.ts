/** Eğitimdeki "Sıfırdan kendin kur" tarifleri: adımlar uygulanınca geçerli ve doğru sonuç veren model çıkmalı. */
import { buildGas, buildMarket, buildNews } from './buildRecipes';
import { runSimulation, validateModel } from './sim';
import { gasStation, supermarket } from './templates';

const mean = (m: Parameters<typeof runSimulation>[0], item: string, stat?: string) =>
  runSimulation(m).rows.find((x) => x.item === item && (!stat || x.stat === stat))!;

describe('Sıfırdan kurulum tarifleri', () => {
  it('süpermarket: geçerli; markette geçen süre hazır dağılımlı şablonla örtüşür', () => {
    const m = buildMarket();
    expect(validateModel(m).errors).toEqual([]);
    const a = mean(m, 'Markette geçen süre');
    const b = mean(supermarket(false), 'Markette geçen süre');
    expect(a.values.length).toBe(30);
    expect(Math.abs(a.mean - b.mean)).toBeLessThan((a.halfWidth ?? 0) + (b.halfWidth ?? 0));
    // Alışveriş ≈ 0,6·35 + 0,4·25 = 31 dk, ödeme ≈ 5 dk → en az ~36 dk
    expect(a.mean).toBeGreaterThan(34);
    expect(a.mean).toBeLessThan(42);
  });

  it('benzin istasyonu: geçerli; hazır dağılımlı şablonla aynı sonuç', () => {
    const m = buildGas();
    expect(validateModel(m).errors).toEqual([]);
    const a = mean(m, 'Pompa', 'Anlık kullanım oranı');
    const b = mean(gasStation(false), 'Pompa', 'Anlık kullanım oranı');
    expect(Math.abs(a.mean - b.mean)).toBeLessThan((a.halfWidth ?? 0) + (b.halfWidth ?? 0));
    // E[dolum] = 3,0 > E[aralık] = 2,1: tek pompa aşırı yüklü, neredeyse hep meşgul
    expect(a.mean).toBeGreaterThan(0.95);
  });

  it('gazete satıcısı: DISC ile yazılan talep analitik beklenen kâra yakın (Q = 70)', () => {
    const pTip = [0.35, 0.45, 0.2];
    const pD = [[0.03, 0.05, 0.15, 0.2, 0.35, 0.15, 0.07], [0.1, 0.18, 0.4, 0.2, 0.08, 0.04, 0], [0.44, 0.22, 0.16, 0.12, 0.06, 0, 0]];
    const kar = (d: number) => 0.5 * Math.min(d, 70) - 0.33 * 70 - 0.17 * Math.max(d - 70, 0) + 0.05 * Math.max(70 - d, 0);
    const exp = pTip.reduce((s, pt, t) => s + pt * pD[t].reduce((a, p, k) => a + p * kar(40 + 10 * k), 0), 0);
    const m = buildNews();
    expect(validateModel(m).errors).toEqual([]);
    expect(Math.abs(mean(m, 'Günlük kâr (TL)').mean - exp)).toBeLessThan(0.15);
  });
});
