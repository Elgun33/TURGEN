/**
 * Kamu projeleri — el hesabı. Sosyal iskonto %10, ömür 10 yıl, (A/P,%10,10) = 0,162745.
 *  A: I = 1.000, İB = 50, B = 250, D = 20 → YE maliyet = 162,745 + 50 = 212,745; YE(B − D) = 230 → B/C = 1,0811
 *     değiştirilmiş B/C = (230 − 50) / 162,745 = 1,1060
 *  B: I = 1.500, İB = 60, B = 330, D = 20 → YE maliyet = 244,118 + 60 = 304,118; YE(B − D) = 310 → B/C = 1,0193
 *  Artımsal B − A: ΔB = 80, ΔC = 91,373 → 0,8755 < 1 → A seçilir (en yüksek net YE de A: 17,255 > 5,882)
 */
import { costEffectiveness, DO_NOTHING, evaluatePublic, incrementalBC, PublicAlt } from './publicProject';
import { AP } from './tvm';

const alt = (p: Partial<PublicAlt> & Pick<PublicAlt, 'name'>): PublicAlt => ({
  id: p.name, initialCost: 0, annualOM: 0, annualBenefit: 0, benefitGrowth: 0, annualDisbenefit: 0, salvage: 0, life: 10, effectiveness: 0, ...p,
});
const A = alt({ name: 'A', initialCost: 1000, annualOM: 50, annualBenefit: 250, annualDisbenefit: 20 });
const B = alt({ name: 'B', initialCost: 1500, annualOM: 60, annualBenefit: 330, annualDisbenefit: 20 });
const crf = AP(0.1, 10);

describe('Kamu projeleri B/C', () => {
  it('klasik ve değiştirilmiş B/C', () => {
    const e = evaluatePublic(A, 0.1);
    expect(crf).toBeCloseTo(0.162745, 6);
    expect(e.bcConventional!).toBeCloseTo(230 / (1000 * crf + 50), 10);
    expect(e.bcModified!).toBeCloseTo((230 - 50) / (1000 * crf), 10);
    expect(e.awNet).toBeCloseTo(230 - 1000 * crf - 50, 10);
    // İki oran da aynı kararı verir: NBD > 0 ⇔ oran > 1
    expect(e.npv > 0).toBe(e.bcConventional! > 1);
    expect(e.bcModified! > 1).toBe(e.bcConventional! > 1);
  });
  it('kurtarma değeri ve geometrik artan fayda', () => {
    const e = evaluatePublic(alt({ name: 'G', initialCost: 1000, annualBenefit: 100, benefitGrowth: 0.04, salvage: 200 }), 0.1);
    expect(e.pwBenefit).toBeCloseTo(100 * (1 - (1.04 / 1.1) ** 10) / (0.1 - 0.04), 9);
    expect(e.pwSalvage).toBeCloseTo(200 / 1.1 ** 10, 9);
  });
  it('artımsal analiz: hiçbir şey yapmama → A (1,081) → B reddedilir (0,8755); NBD ile aynı seçim', () => {
    const r = incrementalBC([B, A], 0.1);
    expect(r.steps[0]).toMatchObject({ defender: DO_NOTHING, challenger: 'A', winner: 'A' });
    expect(r.steps[1].ratio!).toBeCloseTo(80 / (500 * crf + 10), 9);
    expect(r.steps[1].winner).toBe('A');
    expect(r.winner).toBe('A');
    expect(r.npvWinner).toBe('A');
  });
  it('hiçbiri B/C ≥ 1 değilse hiçbir şey yapmama seçilir', () => {
    const r = incrementalBC([alt({ name: 'Z', initialCost: 1000, annualBenefit: 100 })], 0.1);
    expect(r.winner).toBe(DO_NOTHING);
    expect(r.npvWinner).toBe(DO_NOTHING);
  });
  it('maliyet etkinlik: baskın olunan elenir, ICER ardışık', () => {
    const rows = costEffectiveness([
      alt({ name: 'X', initialCost: 1000, effectiveness: 10 }),
      alt({ name: 'Y', initialCost: 3000, effectiveness: 30 }),
      alt({ name: 'W', initialCost: 4000, effectiveness: 20 }), // Y'den pahalı ve daha az etkili → baskın olunan
    ], 0.1);
    expect(rows.find((r) => r.name === 'W')!.status).toBe('baskin-olunan');
    const y = rows.find((r) => r.name === 'Y')!;
    expect(y.icer!).toBeCloseTo((2000 * crf) / 20, 9);
  });
});
