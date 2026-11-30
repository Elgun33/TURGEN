/**
 * Lojistik Modelleme ve Simülasyon, 5. hafta: benzin istasyonu ve gazete satıcısı elle benzetimleri.
 *  Benzin istasyonu (el hesabı; slaytta çözüm tablosu yok): gelişler 1, 2, 4, 7, 9, 13, 15, 18, 22, 23;
 *  dolum 2, 3, 3, 2, 2, 2, 2, 5, 4, 2 → beklemeler 0, 1, 2, 2, 2, 0, 0, 0, 1, 4 (Σ 12), son çıkış 29.
 *  Gazete satıcısı (slayt 25–26): satış geliri 645 TL, kayıp kâr 13,60 TL, ıskarta 5,50 TL, toplam kâr 174,90 TL.
 */
import { runReplication, runSimulation, validateModel } from './sim';
import { gasStation, newsvendor } from './templates';

describe('Benzin istasyonu (ders örneği)', () => {
  const m = gasStation(true);
  const r = runReplication(m, 0).result;
  it('geçerli; 10 araç, son çıkış 29. dakika (11:29)', () => {
    expect(validateModel(m).errors).toEqual([]);
    expect(r.system.numberOut).toBe(10);
    expect(r.endTime).toBeCloseTo(29, 12);
  });
  it('kuyrukta ortalama bekleme 12 / 10 = 1,2 dk', () => {
    expect(r.queues['Pompa.Queue'].waitTime).toBeCloseTo(1.2, 12);
  });
  it('ortalama dolum 2,7 dk; sistemde ortalama süre 3,9 dk', () => {
    expect(r.entities['Araç'].times.VA).toBeCloseTo(2.7, 12);
    expect(r.entities['Araç'].totalTime).toBeCloseTo(3.9, 12);
  });
  it('pompa kullanımı 27 / 29; kuyrukta ortalama araç 12 / 29', () => {
    expect(r.resources['Pompa'].utilization).toBeCloseTo(27 / 29, 12);
    expect(r.queues['Pompa.Queue'].numberWaiting).toBeCloseTo(12 / 29, 12);
  });
  it('dağılımlı sürüm çalışır', () => {
    const d = gasStation(false);
    expect(validateModel(d).errors).toEqual([]);
    expect(runSimulation({ ...d, run: { ...d.run, replications: 3 } }).reps[0].system.numberOut).toBeGreaterThan(0);
  });
});

describe('Gazete satıcısı (ders örneği)', () => {
  const m = newsvendor(true);
  const r = runReplication(m, 0).result;
  it('20 gün; toplam kâr 174,90 TL, kayıp kâr 13,60 TL, ıskarta geliri 5,50 TL', () => {
    expect(validateModel(m).errors).toEqual([]);
    expect(r.tallies['Günlük kâr (TL)'].n).toBe(20);
    expect(r.counters['Toplam kâr (TL)']).toBeCloseTo(174.9, 9);
    expect(r.counters['Aşırı talepten kayıp kâr (TL)']).toBeCloseTo(13.6, 9);
    expect(r.counters['Iskartadan gelir (TL)']).toBeCloseTo(5.5, 9);
  });
  it('en düşük günlük kâr 2,90, en yüksek 11,90 TL', () => {
    expect(r.tallies['Günlük kâr (TL)'].min).toBeCloseTo(2.9, 9);
    expect(r.tallies['Günlük kâr (TL)'].max).toBeCloseTo(11.9, 9);
  });
  it('dağılımlı sürüm: beklenen günlük kâr analitik değere yakın (Q = 70)', () => {
    // Analitik beklenen kâr: Σ_tip P(tip) Σ_talep P(talep|tip) · kâr(talep, 70)
    const pTip = [0.35, 0.45, 0.2];
    const pD = [[0.03, 0.05, 0.15, 0.2, 0.35, 0.15, 0.07], [0.1, 0.18, 0.4, 0.2, 0.08, 0.04, 0], [0.44, 0.22, 0.16, 0.12, 0.06, 0, 0]];
    const kar = (d: number) => 0.5 * Math.min(d, 70) - 0.33 * 70 - 0.17 * Math.max(d - 70, 0) + 0.05 * Math.max(70 - d, 0);
    const exp = pTip.reduce((s, pt, t) => s + pt * pD[t].reduce((a, p, k) => a + p * kar(40 + 10 * k), 0), 0);
    const d = newsvendor(false);
    expect(validateModel(d).errors).toEqual([]);
    const sim = runSimulation(d).rows.find((x) => x.item === 'Günlük kâr (TL)')!;
    expect(Math.abs(sim.mean - exp)).toBeLessThan(0.15);
  });
});
