/**
 * Kelton "Simulation with Arena" kitabındaki örnek modellerin TÜRGEN'de kurulup çalıştığını ve
 * kitapta bildirilen sonuçlarla istatistiksel olarak uyumlu olduğunu denetler.
 */
import { KELTON_TEMPLATES, kelton41, kelton42, kelton51 } from './kelton';
import { runSimulation, validateModel } from './sim';

const mean = (rows: ReturnType<typeof runSimulation>['rows'], stat: string, item: string) => rows.find((r) => r.stat === stat && r.item === item)!.mean;

describe('Kelton örnek modelleri', () => {
  it('hepsi hatasız doğrulanır ve çalışır', () => {
    for (const t of KELTON_TEMPLATES) {
      const m = t.build();
      expect(validateModel(m).errors).toEqual([]);
      const r = runSimulation({ ...m, run: { ...m.run, replications: 2 } });
      expect(r.rows.length).toBeGreaterThan(3);
    }
  });

  it('Model 4-1: darboğaz yeniden işlemedir (kitap)', () => {
    const rows = runSimulation(kelton41()).rows;
    const u = (n: string) => mean(rows, 'Anlık kullanım oranı', n);
    expect(u('Yeniden işleme')).toBeGreaterThan(u('Mühürleyici'));
    expect(mean(rows, 'Bekleme süresi', 'Yeniden işleme.Queue')).toBeGreaterThan(mean(rows, 'Bekleme süresi', 'Mühürleme.Queue'));
  });

  it('Model 4-2: arıza mühürleyiciyi sıkıştırır, ikinci vardiya yeniden işlemeyi rahatlatır (kitap)', () => {
    const r1 = runSimulation({ ...kelton41(), run: { ...kelton41().run, length: 9600 } }).rows;
    const r2 = runSimulation(kelton42()).rows;
    expect(mean(r2, 'Bekleme süresi', 'Mühürleme.Queue')).toBeGreaterThan(mean(r1, 'Bekleme süresi', 'Mühürleme.Queue'));
    expect(mean(r2, 'Bekleme süresi', 'Yeniden işleme.Queue')).toBeLessThan(mean(r1, 'Bekleme süresi', 'Yeniden işleme.Queue'));
  });

  it('Model 5-1: gelen, tamamlanan ve reddedilen çağrılar kitapla uyumlu; durdurma koşulu çalışır', () => {
    const r = runSimulation(kelton51());
    const c = (n: string) => mean(r.rows, 'Sayaç', n);
    // Saatte 70 çağrı × 10 saat ≈ 700 (kitabın tek tekrarı 734)
    expect(c('Gelen çağrı')).toBeGreaterThan(670);
    expect(c('Gelen çağrı')).toBeLessThan(740);
    // Reddedilme oranı kitapta yaklaşık %12–13
    const pct = (100 * c('Reddedilen çağrı')) / c('Gelen çağrı');
    expect(pct).toBeGreaterThan(8);
    expect(pct).toBeLessThan(18);
    expect(c('Gelen çağrı')).toBeCloseTo(c('Tamamlanan çağrı') + c('Reddedilen çağrı'), 6);
    // 18:00'den sonra içerideki çağrılar bitince durur
    for (const rep of r.reps) {
      expect(rep.endTime).toBeGreaterThan(600);
      expect(rep.endTime).toBeLessThan(720);
    }
  });
});

describe('Durdurma koşulu', () => {
  it('koşul doğru olunca tekrar biter ve uzunluk 0 kabul edilir', () => {
    const m = kelton51();
    expect(validateModel({ ...m, run: { ...m.run, terminate: '' } }).errors.some((e) => e.includes('durdurma koşulu'))).toBe(true);
    expect(validateModel(m).errors).toEqual([]);
  });
});
