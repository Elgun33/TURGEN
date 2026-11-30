/**
 * İstatistik modülü (Arena Statistic), dizi değişkenler, sayaç kümeleri ve yeni ifade fonksiyonları.
 * M/M/1 (λ = 1/4, μ = 1/3, ρ = 0,75): Lq = ρ²/(1−ρ) = 2,25; sunucu boş oranı 1−ρ = 0,25.
 */
import type { SimModel } from './model';
import { runReplication, runSimulation, validateModel } from './sim';
import { checkExpr, parseTarget } from './expr';

function mm1(): SimModel {
  return {
    id: 't', name: 't', description: '', updatedAt: '',
    variables: [],
    modules: [
      { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Müşteri', interarrival: 'EXPO(4)', batchSize: '1', maxArrivals: 0, firstCreation: '0', next: 'r' },
      { kind: 'record', id: 'r', name: 'Say', type: 'sayac', value: '1', tallyName: 'Gelen', next: 'p' },
      { kind: 'process', id: 'p', name: 'Vezne', action: 'seize-delay-release', priority: 2, resources: [{ resource: 'Veznedar', quantity: 1 }], delay: 'EXPO(3)', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
      { kind: 'dispose', id: 'd', name: 'Çıkış' },
    ],
    resources: [{ id: 'a', name: 'Veznedar', capacity: 1, busyCost: 0, idleCost: 0 }],
    statistics: [
      { id: 's1', name: 'Kuyruk uzunluğu', type: 'zaman', expression: 'NQ(Vezne.Queue)' },
      { id: 's2', name: 'Veznedar durumu', type: 'frekans', expression: 'STATE(Veznedar)' },
      { id: 's3', name: 'Toplam gelen', type: 'cikti', expression: 'NC(Gelen)' },
      {
        id: 's4', name: 'Kuyruk sınıfı', type: 'frekans', expression: 'NQ(Vezne.Queue)',
        categories: [{ label: 'Boş', lo: 0, hi: 0 }, { label: '1–4 kişi', lo: 1, hi: 5 }, { label: '5+ kişi', lo: 5, hi: 1e9 }],
      },
    ],
    run: { replications: 5, length: 200000, warmup: 5000, timeUnit: 'dakika', seed: 11 },
  };
}

const row = (r: ReturnType<typeof runSimulation>, stat: string, item: string) => r.rows.find((x) => x.stat === stat && x.item === item);

describe('İstatistik modülü', () => {
  const m = mm1();
  it('model geçerli', () => expect(validateModel(m).errors).toEqual([]));
  const r = runSimulation(m);

  it('zamana bağlı NQ ifadesi kuyruk teorisini (Lq = 2,25) ve yerleşik kuyruk istatistiğini verir', () => {
    const tp = row(r, 'Zaman ortalaması', 'Kuyruk uzunluğu')!.mean;
    const builtin = row(r, 'Bekleyen sayısı (ortalama)', 'Vezne.Queue')!.mean;
    expect(Math.abs(tp - 2.25) / 2.25).toBeLessThan(0.08);
    expect(Math.abs(tp - builtin)).toBeLessThan(1e-9);
    expect(row(r, 'En küçük', 'Kuyruk uzunluğu')!.mean).toBe(0);
  });

  it('STATE frekansı: boş ≈ 1−ρ, meşgul ≈ ρ ve kullanım oranıyla aynı', () => {
    const idle = row(r, 'Zaman yüzdesi', 'Boş (Idle)')!.mean;
    const busy = row(r, 'Zaman yüzdesi', 'Meşgul (Busy)')!.mean;
    expect(idle).toBeCloseTo(0.25, 1);
    expect(idle + busy).toBeCloseTo(1, 9);
    expect(busy).toBeCloseTo(row(r, 'Anlık kullanım oranı', 'Veznedar')!.mean, 9);
  });

  it('frekans kategorileri: yüzdeler toplamı 1, boş kategori P0 + P1 civarı', () => {
    const cats = ['Boş', '1–4 kişi', '5+ kişi'].map((k) => row(r, 'Zaman yüzdesi', k)!.mean);
    expect(cats.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    // M/M/1: P(Lq = 0) = P0 + P1 = (1−ρ)(1+ρ) = 0,4375
    expect(cats[0]).toBeCloseTo(0.4375, 1);
  });

  it('çıktı istatistiği NC(sayaç) tekrar sonunda sayaçla aynıdır', () => {
    const out = row(r, 'Tekrar sonu değeri', 'Toplam gelen')!;
    const cnt = row(r, 'Sayaç', 'Gelen')!;
    expect(out.values).toEqual(cnt.values);
  });

  it('DAVG, TAVG, TNUM ifadelerde kullanılabilir', () => {
    expect(checkExpr('DAVG(Kuyruk uzunluğu) + TAVG(Süre) + TNUM(Süre) + NC(Gelen(2))')).toBeNull();
    expect(checkExpr('STATE(Veznedar) == BUSY_RES')).toBeNull();
  });
});

describe('Dizi değişkenler ve sayaç kümeleri', () => {
  function calls(): SimModel {
    return {
      id: 'k', name: 'k', description: '', updatedAt: '',
      variables: [
        { id: 'v1', name: 'Gelen', initial: 0, rows: 3 },
        { id: 'v2', name: 'Süre', initial: 0, rows: 3, values: [2, 4, 6] },
        { id: 'v3', name: 'Tablo', initial: 0, rows: 2, cols: 2, values: [1, 2, 3, 4] },
      ],
      modules: [
        { kind: 'create', id: 'c', name: 'Arama', entityType: 'Arama', interarrival: 'EXPO(10)', batchSize: '1', maxArrivals: 0, firstCreation: '0', next: 'a' },
        {
          kind: 'assign', id: 'a', name: 'Tip ata', next: 'r',
          assignments: [
            { type: 'oznitelik', name: 'Tip', value: 'DISC(0.2, 1, 0.5, 2, 1, 3)' },
            { type: 'degisken', name: 'Gelen(Tip)', value: 'Gelen(Tip) + 1' },
            { type: 'oznitelik', name: 'Hizmet', value: 'Süre(Tip) + 0*Tablo(2, 1)' },
          ],
        },
        { kind: 'record', id: 'r', name: 'Tipe göre say', type: 'sayac', value: '1', tallyName: 'Arama sayısı', index: 'Tip', next: 'r2' },
        { kind: 'record', id: 'r2', name: 'Tipe göre süre', type: 'ifade', value: 'Hizmet', tallyName: 'Hizmet süresi', index: 'Tip', next: 'd' },
        { kind: 'dispose', id: 'd', name: 'Bitiş' },
      ],
      resources: [],
      statistics: [{ id: 's', name: 'Tip 2 gelen', type: 'cikti', expression: 'Gelen(2)' }],
      run: { replications: 3, length: 100000, warmup: 0, timeUnit: 'dakika', seed: 5 },
    };
  }

  it('atama hedefi çözülür', () => {
    expect(parseTarget('X')).toEqual({ base: 'X' });
    expect(parseTarget('Tablo(i, MX(1, j))')).toEqual({ base: 'Tablo', index: ['i', 'MX(1, j)'] });
  });

  it('dizi elemanı atanır, sayaç kümesi tiplere ayrılır, oranlar DISC ile tutarlı', () => {
    const m = calls();
    expect(validateModel(m).errors).toEqual([]);
    const r = runSimulation(m);
    const c = [1, 2, 3].map((k) => row(r, 'Sayaç', `Arama sayısı(${k})`)!.mean);
    const tot = c[0] + c[1] + c[2];
    expect(c[0] / tot).toBeCloseTo(0.2, 1);
    expect(c[1] / tot).toBeCloseTo(0.3, 1);
    // Dizi değişkeni Record sayacıyla aynı sayıyı tutar
    expect(row(r, 'Tekrar sonu değeri', 'Tip 2 gelen')!.values).toEqual(row(r, 'Sayaç', 'Arama sayısı(2)')!.values);
    // Gözlem kümesi: her tipin süresi başlangıç değerinden gelir
    expect(row(r, 'Ortalama', 'Hizmet süresi(3)')!.mean).toBe(6);
  });

  it('yanlış yazılmış fonksiyon doğrulamada yakalanır ve doğrusu önerilir', () => {
    const m = calls();
    (m.modules[1] as Extract<SimModel['modules'][number], { kind: 'assign' }>).assignments[2].value = 'EXP0(4)';
    const e = validateModel(m).errors.find((x) => x.includes('EXP0'));
    expect(e).toMatch(/bilinmeyen fonksiyon/);
    expect(e).toMatch(/EXPO/);
  });

  it('dizi sınırı aşılırsa anlaşılır hata verir', () => {
    const m = calls();
    (m.modules[1] as Extract<SimModel['modules'][number], { kind: 'assign' }>).assignments[0].value = '4';
    expect(() => runReplication(m, 0)).toThrow(/1 ile 3 arasında/);
  });

  it('doğrulama: dizi indeksiz atanamaz, tekil değişkene indeks yazılamaz, boyut sayısı tutmalı', () => {
    const m = calls();
    const a = m.modules[1] as Extract<SimModel['modules'][number], { kind: 'assign' }>;
    a.assignments[1].name = 'Gelen';
    expect(validateModel(m).errors.some((e) => e.includes('bir dizi'))).toBe(true);
    a.assignments[1].name = 'Tablo(1)';
    expect(validateModel(m).errors.some((e) => e.includes('2 boyutlu'))).toBe(true);
    const m2 = calls();
    m2.variables.push({ id: 'v4', name: 'Tek', initial: 0 });
    (m2.modules[1] as Extract<SimModel['modules'][number], { kind: 'assign' }>).assignments.push({ type: 'degisken', name: 'Tek(1)', value: '1' });
    expect(validateModel(m2).errors.some((e) => e.includes('dizi değil'))).toBe(true);
  });
});
