/**
 * Süpermarket ders örneği (Lojistik Modelleme ve Simülasyon, 5. hafta): slayttaki rassal sayılarla
 * elle benzetimin programda birebir tekrarı. Beklenen değerler slayttaki çözüm tablolarından
 * (kasa çıkış zamanları; slayt iki ondalığa yuvarlar, burada kesin değerler kullanılır).
 */
import { runReplication, runSimulation, validateModel } from './sim';
import { supermarket } from './templates';

const arrivals = [2.62, 1.41, 4.93, 1.75, 11.65, 4.12, 7.41, 1.92, 2.26, 0.93, 7.91, 2.44, 13.37, 4.93, 8.17].reduce<number[]>((a, g) => [...a, (a[a.length - 1] ?? 0) + g], []);
// Slayt 19–20: müşteri no → kasa çıkış zamanı (U(3,7) = 3 + 4·RS, yuvarlamasız)
const exits: Record<number, number> = {
  4: 28.77 + 3.404, 3: 32.48 + 5.592, 1: 32.48 + 5.592 + 5.532, 8: 59.89 + 3.124, 7: 63.25 + 4.516, 9: 70.63 + 6.132, 14: 97.19 + 3.096,
  2: 29.44 + 5.844, 6: 41.11 + 6.876, 5: 58.2 + 5.8, 10: 71.55 + 4.864, 13: 76.48 + 4.204, 12: 81.35 + 5.192, 11: 92.27 + 6.56, 15: 99.41 + 5.448,
};

describe('Süpermarket ders örneği (slayttaki rassal sayılarla)', () => {
  const m = supermarket(true);
  const r = runReplication(m, 0).result;
  it('model geçerli; 15 müşteri, Kasa 1 yedi, Kasa 2 sekiz müşteriye hizmet eder (slayt 19–20)', () => {
    expect(validateModel(m).errors).toEqual([]);
    expect(r.system.numberOut).toBe(15);
    expect(r.resources['Kasa 1'].numberSeized).toBe(7);
    expect(r.resources['Kasa 2'].numberSeized).toBe(8);
  });
  it('son müşteri (15) Kasa 2\'den 104,86\'da çıkar', () => {
    expect(r.endTime).toBeCloseTo(104.858, 9);
  });
  it('yalnız 1 numaralı müşteri Kasa 1\'de bekler: 38,07 − 34,90 = 3,17 dk (7 müşteride ortalama)', () => {
    expect(r.queues['Kasa 1.Queue'].waitTime).toBeCloseTo((32.48 + 5.592 - 34.9) / 7, 9);
    expect(r.queues['Kasa 2.Queue'].waitTime).toBeCloseTo(0, 12);
  });
  it('markette ortalama geçen süre = Σ(çıkış − geliş) / 15', () => {
    const mean = Object.entries(exits).reduce((s, [no, x]) => s + x - arrivals[Number(no) - 1], 0) / 15;
    expect(r.tallies['Markette geçen süre'].mean).toBeCloseTo(mean, 9);
  });
  it('dağılımlı sürüm çalışır (30 tekrar)', () => {
    const d = supermarket(false);
    expect(validateModel(d).errors).toEqual([]);
    expect(runSimulation(d).reps.every((x) => x.system.numberOut === 15)).toBe(true);
  });
});
