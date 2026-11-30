/** Doğrulama merkezindeki tüm örnekler `npm test` ile de çalıştırılır. */
import { runCase, VERIFICATION_CASES } from './verification';

describe('Doğrulama merkezi örnekleri', () => {
  for (const c of VERIFICATION_CASES) {
    it(`${c.module} — ${c.title}`, () => {
      const r = runCase(c);
      const failed = r.checks.filter((x) => !x.pass).map((x) => `${x.label}: beklenen ${x.expected}, bulunan ${x.actual}`);
      expect(r.error).toBeUndefined();
      expect(failed).toEqual([]);
      expect(r.checks.length).toBeGreaterThan(0);
    });
  }
});
