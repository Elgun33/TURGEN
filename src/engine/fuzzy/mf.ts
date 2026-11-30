/**
 * Üyelik fonksiyonları ve bulanık küme işlemleri.
 * Parametre sıraları MATLAB Fuzzy Logic Toolbox ile aynıdır:
 *   trimf [a b c] · trapmf [a b c d] · gaussmf [σ c] · gauss2mf [σ1 c1 σ2 c2]
 *   gbellmf [a b c] · sigmf [a c] · zmf [a b] · smf [a b]
 * Sugeno çıkış fonksiyonları: sabit [c] · dogrusal [p1 … pn r]  (z = p1·x1 + … + pn·xn + r)
 */

export type MfType = 'trimf' | 'trapmf' | 'gaussmf' | 'gauss2mf' | 'gbellmf' | 'sigmf' | 'zmf' | 'smf' | 'sabit' | 'dogrusal';

export interface MembershipFn {
  type: MfType;
  params: number[];
}

export const MF_INFO: Record<MfType, { label: string; params: string[]; sugeno?: boolean }> = {
  trimf: { label: 'Üçgen (trimf)', params: ['a (sol)', 'b (tepe)', 'c (sağ)'] },
  trapmf: { label: 'Yamuk (trapmf)', params: ['a', 'b', 'c', 'd'] },
  gaussmf: { label: 'Gauss (gaussmf)', params: ['σ (yayılım)', 'c (merkez)'] },
  gauss2mf: { label: 'İki taraflı Gauss (gauss2mf)', params: ['σ1', 'c1', 'σ2', 'c2'] },
  gbellmf: { label: 'Çan (gbellmf)', params: ['a (genişlik)', 'b (diklik)', 'c (merkez)'] },
  sigmf: { label: 'Sigmoid (sigmf)', params: ['a (eğim)', 'c (geçiş)'] },
  zmf: { label: 'Z şekilli (zmf)', params: ['a', 'b'] },
  smf: { label: 'S şekilli (smf)', params: ['a', 'b'] },
  sabit: { label: 'Sabit (Sugeno)', params: ['c'], sugeno: true },
  dogrusal: { label: 'Doğrusal (Sugeno)', params: [], sugeno: true },
};

const gauss = (x: number, s: number, c: number) => Math.exp(-((x - c) ** 2) / (2 * s * s));

/** Üyelik derecesi μ(x) ∈ [0, 1] */
export function evalMf(mf: MembershipFn, x: number): number {
  const p = mf.params;
  switch (mf.type) {
    case 'trimf': {
      const [a, b, c] = p;
      if (x < a || x > c) return 0;
      if (x === b) return 1;
      if (x < b) return b === a ? 1 : (x - a) / (b - a);
      return c === b ? 1 : (c - x) / (c - b);
    }
    case 'trapmf': {
      const [a, b, c, d] = p;
      if (x < a || x > d) return 0;
      if (x >= b && x <= c) return 1;
      if (x < b) return b === a ? 1 : (x - a) / (b - a);
      return d === c ? 1 : (d - x) / (d - c);
    }
    case 'gaussmf':
      return gauss(x, p[0], p[1]);
    case 'gauss2mf': {
      const [s1, c1, s2, c2] = p;
      const left = x < c1 ? gauss(x, s1, c1) : 1;
      const right = x > c2 ? gauss(x, s2, c2) : 1;
      return left * right;
    }
    case 'gbellmf': {
      const [a, b, c] = p;
      return 1 / (1 + Math.pow(Math.abs((x - c) / a), 2 * b));
    }
    case 'sigmf':
      return 1 / (1 + Math.exp(-p[0] * (x - p[1])));
    case 'zmf': {
      const [a, b] = p;
      if (x <= a) return 1;
      if (x >= b) return 0;
      const m = (a + b) / 2;
      return x <= m ? 1 - 2 * ((x - a) / (b - a)) ** 2 : 2 * ((x - b) / (b - a)) ** 2;
    }
    case 'smf': {
      const [a, b] = p;
      if (x <= a) return 0;
      if (x >= b) return 1;
      const m = (a + b) / 2;
      return x <= m ? 2 * ((x - a) / (b - a)) ** 2 : 1 - 2 * ((x - b) / (b - a)) ** 2;
    }
    default:
      return 0; // Sugeno çıkış fonksiyonları üyelik değil, değer üretir
  }
}

/** Parametre doğrulama; hata yoksa null */
export function checkMf(mf: MembershipFn, nInputs = 0): string | null {
  const p = mf.params;
  const need = mf.type === 'dogrusal' ? nInputs + 1 : MF_INFO[mf.type].params.length;
  if (p.length !== need) return `${MF_INFO[mf.type].label} ${need} parametre ister.`;
  if (p.some((v) => !isFinite(v))) return 'Parametreler sayı olmalı.';
  switch (mf.type) {
    case 'trimf':
      return p[0] <= p[1] && p[1] <= p[2] ? null : 'a ≤ b ≤ c olmalı.';
    case 'trapmf':
      return p[0] <= p[1] && p[1] <= p[2] && p[2] <= p[3] ? null : 'a ≤ b ≤ c ≤ d olmalı.';
    case 'gaussmf':
      return p[0] > 0 ? null : 'σ pozitif olmalı.';
    case 'gauss2mf':
      return p[0] > 0 && p[2] > 0 ? null : 'σ1 ve σ2 pozitif olmalı.';
    case 'gbellmf':
      return p[0] !== 0 ? null : 'a sıfır olamaz.';
    case 'zmf':
    case 'smf':
      return p[0] < p[1] ? null : 'a < b olmalı.';
    default:
      return null;
  }
}

/** Evrenden eşit aralıklı örnek noktalar (MATLAB varsayılanı 101 nokta) */
export function linspace(a: number, b: number, n: number): number[] {
  if (n < 2) return [a];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/* ───────── Küme işlemleri ───────── */

export type TNorm = 'min' | 'prod';
export type SNorm = 'max' | 'probor';

export const tnorm = (m: TNorm, a: number, b: number) => (m === 'min' ? Math.min(a, b) : a * b);
export const snorm = (m: SNorm | 'sum', a: number, b: number) => (m === 'max' ? Math.max(a, b) : m === 'probor' ? a + b - a * b : a + b);

export interface SetProperties {
  height: number;
  /** Destek: μ > 0 olan bölge [min, maks] (örnek noktalarda) */
  support: [number, number] | null;
  /** Çekirdek: μ = 1 olan bölge */
  core: [number, number] | null;
  /** Kardinalite (alan): ∫ μ(x) dx (yamuk kuralı) */
  area: number;
  /** α-kesim [alt, üst] */
  alphaCut: [number, number] | null;
  normal: boolean;
}

export function setProperties(xs: number[], mu: number[], alpha = 0.5): SetProperties {
  const height = Math.max(0, ...mu);
  const idx = (pred: (v: number) => boolean) => {
    const ks = mu.map((v, k) => (pred(v) ? k : -1)).filter((k) => k >= 0);
    return ks.length ? ([xs[ks[0]], xs[ks[ks.length - 1]]] as [number, number]) : null;
  };
  let area = 0;
  for (let k = 1; k < xs.length; k++) area += ((mu[k] + mu[k - 1]) / 2) * (xs[k] - xs[k - 1]);
  return {
    height,
    support: idx((v) => v > 1e-12),
    core: idx((v) => v >= 1 - 1e-9),
    area,
    alphaCut: idx((v) => v >= alpha - 1e-12),
    normal: height >= 1 - 1e-9,
  };
}
