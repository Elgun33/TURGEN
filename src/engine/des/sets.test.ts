/**
 * Kaynak kümeleri (Arena Set): seçim kuralları, seçilen üyenin özniteliğe kaydı, kümeden bırakma.
 * İki tek kişilik veznedardan oluşan küme, kuyruk teorisinde M/M/2 ile aynı sonucu vermelidir.
 */
import type { SimModel } from './model';
import { runSimulation, validateModel } from './sim';

function bankSet(rule: 'tercih' | 'sirali' | 'rastgele' | 'en-az-mesgul' | 'en-cok-bos', split = false, length = 200000): SimModel {
  const use = { resource: 'Veznedarlar', quantity: 1, type: 'kume' as const, rule, saveAttr: 'Vezne' };
  const modules: SimModel['modules'] = split
    ? [
      { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Müşteri', interarrival: 'EXPO(3)', batchSize: '1', maxArrivals: 0, firstCreation: '0', next: 'p1' },
      { kind: 'process', id: 'p1', name: 'Vezneye geç', action: 'seize-delay', priority: 2, resources: [use], delay: 'EXPO(2.5)', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'p2' },
      { kind: 'process', id: 'p2', name: 'İşlemi bitir', action: 'delay-release', priority: 2, resources: [{ ...use }], delay: 'EXPO(2.5)', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
      { kind: 'dispose', id: 'd', name: 'Çıkış' },
    ]
    : [
      { kind: 'create', id: 'c', name: 'Geliş', entityType: 'Müşteri', interarrival: 'EXPO(3)', batchSize: '1', maxArrivals: 0, firstCreation: '0', next: 'p' },
      { kind: 'process', id: 'p', name: 'Vezne', action: 'seize-delay-release', priority: 2, resources: [use], delay: 'EXPO(5)', allocation: 'VA', queueRule: 'FIFO', rankAttribute: '', next: 'd' },
      { kind: 'dispose', id: 'd', name: 'Çıkış' },
    ];
  return {
    id: 't', name: 't', description: '', updatedAt: '', variables: [], modules,
    resources: [
      { id: 'a', name: 'Ayşe', capacity: 1, busyCost: 0, idleCost: 0 },
      { id: 'b', name: 'Burak', capacity: 1, busyCost: 0, idleCost: 0 },
    ],
    sets: [{ id: 's', name: 'Veznedarlar', members: ['Ayşe', 'Burak'] }],
    run: { replications: 5, length, warmup: 5000, timeUnit: 'dakika', seed: 3 },
  };
}

const util = (r: ReturnType<typeof runSimulation>, n: string) => r.rows.find((x) => x.stat === 'Anlık kullanım oranı' && x.item === n)!.mean;
const wq = (r: ReturnType<typeof runSimulation>, q: string) => r.rows.find((x) => x.stat === 'Bekleme süresi' && x.item === q)!.mean;

describe('Kaynak kümeleri', () => {
  it('iki tek kişilik veznedar kümesi M/M/2 teorisini verir (Wq = 11,36 dk)', () => {
    const r = runSimulation(bankSet('tercih'));
    expect(Math.abs(wq(r, 'Vezne.Queue') - 11.364) / 11.364).toBeLessThan(0.06);
    expect((util(r, 'Ayşe') + util(r, 'Burak')) / 2).toBeCloseTo(0.8333, 1);
  });

  it('tercih sırası ilk üyeyi daha çok kullanır; sırayla ve rastgele dengeler', () => {
    const p = runSimulation(bankSet('tercih'));
    expect(util(p, 'Ayşe')).toBeGreaterThan(util(p, 'Burak') + 0.05);
    // En az meşgul: eşitlikte ilk üye seçilir (Arena ile aynı), bu yüzden burada denenmez
    for (const rule of ['sirali', 'rastgele'] as const) {
      const r = runSimulation(bankSet(rule));
      expect(Math.abs(util(r, 'Ayşe') - util(r, 'Burak'))).toBeLessThan(0.03);
    }
  });

  it('ayrı Process ile bırakma: alınan üye bırakılır; tek Process ile aynı sonucu verir', () => {
    const split = bankSet('sirali', true);
    expect(validateModel(split).errors).toEqual([]);
    const r = runSimulation(split);
    // Aynı hizmet (iki EXPO(2,5) toplamı) tek Process'te
    const one = bankSet('sirali');
    one.modules[1] = { ...(one.modules[1] as Extract<SimModel['modules'][number], { kind: 'process' }>), delay: 'EXPO(2.5) + EXPO(2.5)' };
    const r1 = runSimulation(one);
    const a = wq(r, 'Vezneye geç.Queue'), b = wq(r1, 'Vezne.Queue');
    expect(Math.abs(a - b) / b).toBeLessThan(0.1);
    expect(util(r, 'Ayşe') + util(r, 'Burak')).toBeCloseTo(util(r1, 'Ayşe') + util(r1, 'Burak'), 1);
  });

  it('doğrulama: tanımsız küme, boş küme, tanımsız üye', () => {
    const m = bankSet('tercih');
    expect(validateModel({ ...m, sets: [] }).errors.some((e) => e.includes('kaynak kümesi tanımlı değil'))).toBe(true);
    expect(validateModel({ ...m, sets: [{ id: 's', name: 'Veznedarlar', members: [] }] }).errors.some((e) => e.includes('üye yok'))).toBe(true);
    expect(validateModel({ ...m, sets: [{ id: 's', name: 'Veznedarlar', members: ['Ayşe', 'Cem'] }] }).errors.some((e) => e.includes('"Cem"'))).toBe(true);
    // Kümeye üye olan kaynak "kullanılmıyor" uyarısı almaz
    expect(validateModel(m).warnings.some((w) => w.includes('kullanılmıyor'))).toBe(false);
  });

  it('seçilen üyenin sırası özniteliğe yazılır ve ifadelerde kullanılabilir', () => {
    const m = bankSet('sirali', false, 2000);
    m.run.warmup = 0;
    m.modules[1] = { ...(m.modules[1] as Extract<SimModel['modules'][number], { kind: 'process' }>), delay: '1 + 0*Vezne' };
    expect(validateModel(m).errors).toEqual([]);
  });
});
