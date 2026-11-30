/**
 * Bulanık çıkarım sistemi (FIS): Mamdani ve Sugeno.
 *
 * Adımlar (MATLAB evalfis ile aynı):
 *  1. Bulanıklaştırma: her girişin terimlere üyelik dereceleri
 *  2. Kural ateşleme: öncül derecelerinin VE (min/prod) ya da VEYA (max/probor) ile birleşimi × kural ağırlığı
 *  3. Çıkarım (Mamdani): sonuç kümesi ateşleme derecesiyle kesilir (min) veya ölçeklenir (prod)
 *  4. Birleştirme (Mamdani): kural çıkışları max / sum / probor ile toplanır
 *  5. Durulaştırma: ağırlık merkezi, açıortay, maksimumların ortalaması / en küçüğü / en büyüğü
 *     Sugeno: ağırlıklı ortalama Σ wᵢzᵢ / Σ wᵢ veya ağırlıklı toplam Σ wᵢzᵢ
 * Çıkış evreni varsayılan 101 noktada örneklenir (MATLAB varsayılanı).
 */
import { evalMf, linspace, MembershipFn, snorm, SNorm, tnorm, TNorm } from './mf';

export interface FuzzyTerm {
  id: string;
  name: string;
  mf: MembershipFn;
}

export interface FuzzyVar {
  id: string;
  name: string;
  range: [number, number];
  terms: FuzzyTerm[];
}

export interface Clause {
  varId: string;
  /** null = "önemsiz" (kuralda bu değişken yok) */
  termId: string | null;
  not: boolean;
}

export interface FuzzyRule {
  id: string;
  antecedents: Clause[];
  connective: 'and' | 'or';
  consequents: Clause[];
  weight: number;
}

export type Defuzz = 'centroid' | 'bisector' | 'mom' | 'som' | 'lom' | 'wtaver' | 'wtsum';

export interface Fis {
  id: string;
  name: string;
  description: string;
  type: 'mamdani' | 'sugeno';
  inputs: FuzzyVar[];
  outputs: FuzzyVar[];
  rules: FuzzyRule[];
  andMethod: TNorm;
  orMethod: SNorm;
  implication: TNorm;
  aggregation: SNorm | 'sum';
  defuzz: Defuzz;
  points: number;
  updatedAt: string;
}

export const DEFUZZ_LABEL: Record<Defuzz, string> = {
  centroid: 'Ağırlık merkezi (centroid)',
  bisector: 'Açıortay (bisector)',
  mom: 'Maksimumların ortalaması (MOM)',
  som: 'En küçük maksimum (SOM)',
  lom: 'En büyük maksimum (LOM)',
  wtaver: 'Ağırlıklı ortalama (wtaver)',
  wtsum: 'Ağırlıklı toplam (wtsum)',
};

export interface RuleFiring {
  ruleId: string;
  /** Her öncülün derecesi (önemsizler null) */
  degrees: (number | null)[];
  /** Ağırlık uygulanmış ateşleme derecesi */
  strength: number;
}

export interface OutputResult {
  varId: string;
  crisp: number;
  /** Mamdani: birleştirilmiş çıkış kümesi */
  xs?: number[];
  aggregated?: number[];
  /** Mamdani: her kuralın kesilmiş çıkış kümesi (grafik için) */
  ruleSets?: number[][];
  /** Sugeno: her kuralın çıkış değeri zᵢ */
  ruleValues?: (number | null)[];
  /** Hiçbir kural ateşlenmediyse */
  noFiring: boolean;
}

export interface FisResult {
  inputs: number[];
  fuzzified: number[][];
  firing: RuleFiring[];
  outputs: OutputResult[];
}

export function defuzzify(xs: number[], mu: number[], method: Defuzz): number {
  const total = mu.reduce((a, b) => a + b, 0);
  if (total <= 0) return (xs[0] + xs[xs.length - 1]) / 2;
  switch (method) {
    case 'bisector': {
      let acc = 0;
      for (let k = 0; k < xs.length; k++) {
        acc += mu[k];
        if (acc >= total / 2) return xs[k];
      }
      return xs[xs.length - 1];
    }
    case 'mom':
    case 'som':
    case 'lom': {
      const max = Math.max(...mu);
      const at = xs.filter((_, k) => Math.abs(mu[k] - max) < 1e-12);
      if (method === 'som') return at[0];
      if (method === 'lom') return at[at.length - 1];
      return at.reduce((a, b) => a + b, 0) / at.length;
    }
    default:
      return xs.reduce((a, x, k) => a + x * mu[k], 0) / total;
  }
}

const clamp = (v: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, v));

export function evaluateFis(fis: Fis, inputValues: number[]): FisResult {
  const x = fis.inputs.map((v, i) => clamp(inputValues[i] ?? (v.range[0] + v.range[1]) / 2, v.range));
  const fuzzified = fis.inputs.map((v, i) => v.terms.map((t) => evalMf(t.mf, x[i])));
  const termIndex = (v: FuzzyVar, id: string | null) => (id === null ? -1 : v.terms.findIndex((t) => t.id === id));

  const firing: RuleFiring[] = fis.rules.map((r) => {
    const degrees = fis.inputs.map((v, i) => {
      const c = r.antecedents.find((a) => a.varId === v.id);
      const k = c ? termIndex(v, c.termId) : -1;
      if (!c || k < 0) return null;
      const d = fuzzified[i][k];
      return c.not ? 1 - d : d;
    });
    const used = degrees.filter((d): d is number => d !== null);
    let s = used.length ? used[0] : 0;
    for (let k = 1; k < used.length; k++) s = r.connective === 'and' ? tnorm(fis.andMethod, s, used[k]) : snorm(fis.orMethod, s, used[k]);
    return { ruleId: r.id, degrees, strength: s * r.weight };
  });

  const outputs: OutputResult[] = fis.outputs.map((ov) => {
    if (fis.type === 'sugeno') {
      let num = 0;
      let den = 0;
      const ruleValues = fis.rules.map((r, ri) => {
        const c = r.consequents.find((q) => q.varId === ov.id);
        const term = c && c.termId ? ov.terms.find((t) => t.id === c.termId) : undefined;
        if (!term) return null;
        const p = term.mf.params;
        const z = term.mf.type === 'dogrusal' ? x.reduce((a, xi, i) => a + (p[i] ?? 0) * xi, 0) + (p[x.length] ?? 0) : p[0] ?? 0;
        const w = firing[ri].strength;
        num += w * z;
        den += w;
        return z;
      });
      const noFiring = den <= 0;
      const crisp = fis.defuzz === 'wtsum' ? num : noFiring ? (ov.range[0] + ov.range[1]) / 2 : num / den;
      return { varId: ov.id, crisp, ruleValues, noFiring };
    }
    const xs = linspace(ov.range[0], ov.range[1], Math.max(11, Math.round(fis.points)));
    const ruleSets = fis.rules.map((r, ri) => {
      const c = r.consequents.find((q) => q.varId === ov.id);
      const term = c && c.termId ? ov.terms.find((t) => t.id === c.termId) : undefined;
      if (!term) return xs.map(() => 0);
      const w = firing[ri].strength;
      return xs.map((y) => {
        const m = evalMf(term.mf, y);
        return tnorm(fis.implication, w, c!.not ? 1 - m : m);
      });
    });
    const aggregated = xs.map((_, k) => {
      let a = 0;
      ruleSets.forEach((s, ri) => (a = ri === 0 ? s[k] : snorm(fis.aggregation, a, s[k])));
      return a;
    });
    const noFiring = aggregated.every((v) => v <= 0);
    return { varId: ov.id, crisp: defuzzify(xs, aggregated, fis.defuzz), xs, aggregated, ruleSets, noFiring };
  });

  return { inputs: x, fuzzified, firing, outputs };
}

/** Kontrol yüzeyi: iki giriş ızgarada değişir, diğerleri sabit tutulur. */
export function controlSurface(fis: Fis, ix: number, iy: number, outIdx: number, fixed: number[], n = 25) {
  const vx = fis.inputs[ix];
  const vy = fis.inputs[iy];
  const xs = linspace(vx.range[0], vx.range[1], n);
  const ys = linspace(vy.range[0], vy.range[1], n);
  const z = ys.map((y) =>
    xs.map((x) => {
      const inp = [...fixed];
      inp[ix] = x;
      inp[iy] = y;
      return evaluateFis(fis, inp).outputs[outIdx].crisp;
    }),
  );
  return { xs, ys, z };
}

/** Tek girişli sistemlerde giriş–çıkış eğrisi */
export function responseCurve(fis: Fis, ix: number, outIdx: number, fixed: number[], n = 101) {
  const v = fis.inputs[ix];
  const xs = linspace(v.range[0], v.range[1], n);
  return xs.map((x) => {
    const inp = [...fixed];
    inp[ix] = x;
    return { x, y: evaluateFis(fis, inp).outputs[outIdx].crisp };
  });
}

/** Kuralı dilsel olarak yazar: "EĞER servis iyi VE yemek NOT kötü İSE bahşiş orta" */
export function ruleText(fis: Fis, r: FuzzyRule): string {
  const part = (vars: FuzzyVar[], cs: Clause[], join: string) =>
    cs
      .map((c) => {
        const v = vars.find((x) => x.id === c.varId);
        const t = v?.terms.find((x) => x.id === c.termId);
        return v && t ? `${v.name} ${c.not ? 'DEĞİL ' : ''}${t.name}` : null;
      })
      .filter(Boolean)
      .join(join);
  const ifs = part(fis.inputs, r.antecedents, r.connective === 'and' ? ' VE ' : ' VEYA ');
  const thens = part(fis.outputs, r.consequents, ', ');
  return `EĞER ${ifs || '—'} İSE ${thens || '—'}${r.weight !== 1 ? ` (ağırlık ${r.weight})` : ''}`;
}

export function validateFis(fis: Fis): string[] {
  const errors: string[] = [];
  if (fis.inputs.length === 0) errors.push('En az bir giriş değişkeni gerekli.');
  if (fis.outputs.length === 0) errors.push('En az bir çıkış değişkeni gerekli.');
  [...fis.inputs, ...fis.outputs].forEach((v) => {
    if (!(v.range[0] < v.range[1])) errors.push(`${v.name}: aralık alt sınırı üst sınırdan küçük olmalı.`);
    if (v.terms.length === 0) errors.push(`${v.name}: en az bir terim (üyelik fonksiyonu) gerekli.`);
  });
  if (fis.rules.length === 0) errors.push('Kural tabanı boş.');
  fis.rules.forEach((r, k) => {
    if (!r.antecedents.some((c) => c.termId)) errors.push(`Kural ${k + 1}: EĞER kısmı boş.`);
    if (!r.consequents.some((c) => c.termId)) errors.push(`Kural ${k + 1}: İSE kısmı boş.`);
    if (!(r.weight >= 0 && r.weight <= 1)) errors.push(`Kural ${k + 1}: ağırlık 0–1 arasında olmalı.`);
  });
  return errors;
}
