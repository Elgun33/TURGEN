/**
 * Arena tarzı ifade dili: ayrıştırıcı + derleyici.
 *
 * Desteklenen sözdizimi:
 *   sayılar, + − * / ^ (veya **), parantez, tekli eksi
 *   karşılaştırma: == = <> != < > <= >=  ve .EQ. .NE. .LT. .GT. .LE. .GE.
 *   mantıksal: && || ve .AND. .OR.  (doğru = 1, yanlış = 0)
 *   dağılımlar: EXPO(ort) NORM(ort,ss) TRIA(min,tepe,maks) UNIF(min,maks) ERLA(ort,k)
 *               GAMM(ölçek,şekil) LOGN(ort,ss) WEIB(ölçek,şekil) BETA(a,b) POIS(ort)
 *               DISC(kümOlas1,değer1, kümOlas2,değer2, …)  — son bağımsız değişken (akış no) yok sayılır
 *   matematik: MN MX ABS SQRT EXP LN LOG10 INT AINT ANINT MOD
 *   sistem: TNOW, NQ(kuyruk adı), NR(kaynak adı), MR(kaynak adı), NC(sayaç adı),
 *           STATE(kaynak adı) → IDLE_RES / BUSY_RES / INACTIVE_RES / FAILED_RES,
 *           TAVG(gözlem adı), TNUM(gözlem adı), DAVG(istatistik adı)
 *   diziler: Ad(i) veya Ad(i, j) — dizi değişken ya da dizi öznitelik (1'den başlar)
 *   tanımlayıcılar: varlık öznitelikleri ve model değişkenleri (önce öznitelik aranır)
 *
 * İfade bir kez derlenir, çalıştırma sırasında hızlıca tekrar tekrar değerlendirilir.
 */

export interface ExprContext {
  rand: () => number;
  now: () => number;
  /** Öznitelik veya değişken değeri */
  lookup: (name: string) => number;
  nq: (queueName: string) => number;
  nr: (resourceName: string) => number;
  mr: (resourceName: string) => number;
  /** NC, STATE, TAVG, TNUM, DAVG gibi ad alan diğer sistem fonksiyonları */
  named?: (fn: string, name: string) => number;
  /** Dizi elemanı: Ad(i) / Ad(i, j). Yoksa "Ad(i)" anahtarıyla lookup çağrılır. */
  index?: (name: string, idx: number[]) => number;
}

/** Dizi elemanının değişken/öznitelik deposundaki anahtarı: "Ad(2)" veya "Ad(2,3)" */
export const elemKey = (name: string, idx: number[]) => `${name}(${idx.join(',')})`;

/** Arena kaynak durumu sabitleri (STATE fonksiyonunun dönüş değerleri) */
export const STATE_CONSTS: Record<string, number> = { IDLE_RES: -1, BUSY_RES: -2, INACTIVE_RES: -3, FAILED_RES: -4 };
export const STATE_LABEL: Record<number, string> = { [-1]: 'Boş (Idle)', [-2]: 'Meşgul (Busy)', [-3]: 'Devre dışı (Inactive)', [-4]: 'Arızalı (Failed)' };

export type Compiled = (ctx: ExprContext) => number;

export class ExprError extends Error {}

/* ───────── Dağılım örnekleyicileri ───────── */

export function sExpo(mean: number, u: () => number) {
  return -mean * Math.log(1 - u());
}

export function sNorm(mean: number, sd: number, u: () => number) {
  let u1 = u();
  while (u1 <= 1e-300) u1 = u();
  return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u());
}

export function sTria(a: number, c: number, b: number, u: () => number) {
  if (b <= a) return a;
  const x = u();
  const fc = (c - a) / (b - a);
  return x < fc ? a + Math.sqrt(x * (b - a) * (c - a)) : b - Math.sqrt((1 - x) * (b - a) * (b - c));
}

/** Marsaglia–Tsang gamma örnekleyicisi; ölçek θ, şekil k (ortalama kθ). */
export function sGamma(scale: number, shape: number, u: () => number): number {
  if (shape < 1) return sGamma(scale, shape + 1, u) * Math.pow(u(), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do {
      x = sNorm(0, 1, u);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const w = u();
    if (w < 1 - 0.0331 * x ** 4 || Math.log(w) < 0.5 * x * x + d * (1 - v + Math.log(v))) return scale * d * v;
  }
}

export function sPois(mean: number, u: () => number) {
  if (mean <= 0) return 0;
  if (mean > 60) return Math.max(0, Math.round(sNorm(mean, Math.sqrt(mean), u)));
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= u();
  } while (p > L);
  return k - 1;
}

/** Arena LOGN(ortalama, std) — parametreler log-normal değişkenin kendi ortalama ve std'sidir. */
export function sLogn(mean: number, sd: number, u: () => number) {
  const s2 = Math.log(1 + (sd * sd) / (mean * mean));
  const mu = Math.log(mean) - s2 / 2;
  return Math.exp(sNorm(mu, Math.sqrt(s2), u));
}

/* ───────── Sözcük çözümleyici ───────── */

type Tok =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'raw'; v: string }; // NQ(...) gibi ad bağımsız değişkenleri

const ID_START = /[A-Za-zÇĞİÖŞÜçğıöşü_]/;
const ID_PART = /[A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]/;
const NAME_FUNCS = new Set(['NQ', 'NR', 'MR', 'NC', 'STATE', 'TAVG', 'TNUM', 'DAVG']);
const DOT_OPS: Record<string, string> = {
  '.EQ.': '==', '.NE.': '<>', '.LT.': '<', '.GT.': '>', '.LE.': '<=', '.GE.': '>=', '.AND.': '&&', '.OR.': '||',
};

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '.' && /[A-Za-z]/.test(src[i + 1] ?? '')) {
      const m = /^\.(EQ|NE|LT|GT|LE|GE|AND|OR)\./i.exec(src.slice(i));
      if (m) { out.push({ t: 'op', v: DOT_OPS[m[0].toUpperCase()] }); i += m[0].length; continue; }
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ExprError(`Geçersiz sayı: "${src.slice(i, i + 8)}"`);
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (ID_START.test(ch)) {
      let j = i + 1;
      while (j < src.length && ID_PART.test(src[j])) {
        // "X.AND.Y" gibi durumlarda nokta operatörü tanımlayıcıyı bitirir
        if (src[j] === '.' && /^\.(EQ|NE|LT|GT|LE|GE|AND|OR)\./i.test(src.slice(j))) break;
        j++;
      }
      // Sondaki nokta tanımlayıcıya ait değildir (ör. "X.AND." durumunda)
      while (src[j - 1] === '.') j--;
      const name = src.slice(i, j);
      out.push({ t: 'id', v: name });
      i = j;
      if (NAME_FUNCS.has(name.toUpperCase())) {
        while (/\s/.test(src[i] ?? '')) i++;
        if (src[i] !== '(') throw new ExprError(`${name} sonrasında "(" bekleniyor`);
        // İç içe parantezlere izin ver: NC(Arama(2))
        let close = -1;
        for (let d = 0, j = i; j < src.length; j++) {
          if (src[j] === '(') d++;
          else if (src[j] === ')' && --d === 0) { close = j; break; }
        }
        if (close < 0) throw new ExprError(`${name}( için kapanış parantezi yok`);
        out.push({ t: 'raw', v: src.slice(i + 1, close).trim() });
        i = close + 1;
      }
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['**', '<=', '>=', '<>', '!=', '==', '&&', '||'].includes(two)) {
      out.push({ t: 'op', v: two === '**' ? '^' : two === '!=' ? '<>' : two });
      i += 2;
      continue;
    }
    if ('+-*/^(),<>='.includes(ch)) {
      out.push({ t: 'op', v: ch === '=' ? '==' : ch });
      i++;
      continue;
    }
    throw new ExprError(`Beklenmeyen karakter: "${ch}"`);
  }
  return out;
}

/* ───────── Ayrıştırıcı → derlenmiş fonksiyon ───────── */

const FUNCS: Record<string, { min: number; max: number; f: (a: number[], c: ExprContext) => number }> = {
  EXPO: { min: 1, max: 2, f: (a, c) => sExpo(a[0], c.rand) },
  NORM: { min: 2, max: 3, f: (a, c) => sNorm(a[0], a[1], c.rand) },
  TRIA: { min: 3, max: 4, f: (a, c) => sTria(a[0], a[1], a[2], c.rand) },
  UNIF: { min: 2, max: 3, f: (a, c) => a[0] + (a[1] - a[0]) * c.rand() },
  ERLA: { min: 2, max: 3, f: (a, c) => { let s = 0; for (let k = 0; k < Math.round(a[1]); k++) s += sExpo(a[0], c.rand); return s; } },
  GAMM: { min: 2, max: 3, f: (a, c) => sGamma(a[0], a[1], c.rand) },
  LOGN: { min: 2, max: 3, f: (a, c) => sLogn(a[0], a[1], c.rand) },
  WEIB: { min: 2, max: 3, f: (a, c) => a[0] * Math.pow(-Math.log(1 - c.rand()), 1 / a[1]) },
  BETA: { min: 2, max: 3, f: (a, c) => { const x = sGamma(1, a[0], c.rand); const y = sGamma(1, a[1], c.rand); return x / (x + y); } },
  POIS: { min: 1, max: 2, f: (a, c) => sPois(a[0], c.rand) },
  DISC: {
    min: 2, max: 99,
    f: (a, c) => {
      const x = c.rand();
      for (let k = 0; k + 1 < a.length; k += 2) if (x <= a[k]) return a[k + 1];
      return a[a.length - (a.length % 2 === 0 ? 1 : 2)];
    },
  },
  MN: { min: 1, max: 99, f: (a) => Math.min(...a) },
  MX: { min: 1, max: 99, f: (a) => Math.max(...a) },
  ABS: { min: 1, max: 1, f: (a) => Math.abs(a[0]) },
  SQRT: { min: 1, max: 1, f: (a) => Math.sqrt(a[0]) },
  EXP: { min: 1, max: 1, f: (a) => Math.exp(a[0]) },
  LN: { min: 1, max: 1, f: (a) => Math.log(a[0]) },
  LOG10: { min: 1, max: 1, f: (a) => Math.log10(a[0]) },
  INT: { min: 1, max: 1, f: (a) => Math.trunc(a[0]) },
  AINT: { min: 1, max: 1, f: (a) => Math.trunc(a[0]) },
  ANINT: { min: 1, max: 1, f: (a) => Math.round(a[0]) },
  MOD: { min: 2, max: 2, f: (a) => a[0] - a[1] * Math.trunc(a[0] / a[1]) },
};

/** İfade dilindeki tüm fonksiyon adları (yazım hatası önerileri için) */
export const FUNCTION_NAMES = [...Object.keys(FUNCS), ...NAME_FUNCS];

export const DISTRIBUTION_NAMES = ['EXPO', 'NORM', 'TRIA', 'UNIF', 'ERLA', 'GAMM', 'LOGN', 'WEIB', 'BETA', 'POIS', 'DISC'];

const CMP: Record<string, (a: number, b: number) => boolean> = {
  '==': (a, b) => Math.abs(a - b) < 1e-12, '<>': (a, b) => Math.abs(a - b) >= 1e-12,
  '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b,
};

class Parser {
  private i = 0;
  constructor(private toks: Tok[]) {}
  private peek() { return this.toks[this.i]; }
  private isOp(v: string) { const t = this.peek(); return t && t.t === 'op' && t.v === v; }
  private expectOp(v: string) {
    if (!this.isOp(v)) throw new ExprError(`"${v}" bekleniyor`);
    this.i++;
  }
  parse(): Compiled {
    if (this.toks.length === 0) throw new ExprError('İfade boş');
    const e = this.or();
    if (this.i < this.toks.length) throw new ExprError('İfadenin sonunda fazladan öğe var');
    return e;
  }
  private or(): Compiled {
    let l = this.and();
    while (this.isOp('||')) { this.i++; const a = l, b = this.and(); l = (c) => (a(c) !== 0 || b(c) !== 0 ? 1 : 0); }
    return l;
  }
  private and(): Compiled {
    let l = this.cmp();
    while (this.isOp('&&')) { this.i++; const a = l, b = this.cmp(); l = (c) => (a(c) !== 0 && b(c) !== 0 ? 1 : 0); }
    return l;
  }
  private cmp(): Compiled {
    const l = this.add();
    const t = this.peek();
    if (t && t.t === 'op' && CMP[t.v]) {
      this.i++;
      const r = this.add();
      const f = CMP[t.v];
      return (c) => (f(l(c), r(c)) ? 1 : 0);
    }
    return l;
  }
  private add(): Compiled {
    let l = this.mul();
    for (;;) {
      if (this.isOp('+')) { this.i++; const a = l, b = this.mul(); l = (c) => a(c) + b(c); }
      else if (this.isOp('-')) { this.i++; const a = l, b = this.mul(); l = (c) => a(c) - b(c); }
      else return l;
    }
  }
  private mul(): Compiled {
    let l = this.unary();
    for (;;) {
      if (this.isOp('*')) { this.i++; const a = l, b = this.unary(); l = (c) => a(c) * b(c); }
      else if (this.isOp('/')) { this.i++; const a = l, b = this.unary(); l = (c) => a(c) / b(c); }
      else return l;
    }
  }
  // Matematik kuralı: üs alma tekli eksiden önce (−2^2 = −4), sağdan birleşir (2^3^2 = 2^9)
  private unary(): Compiled {
    if (this.isOp('-')) { this.i++; const a = this.unary(); return (c) => -a(c); }
    if (this.isOp('+')) { this.i++; return this.unary(); }
    return this.pow();
  }
  private pow(): Compiled {
    const base = this.primary();
    if (this.isOp('^')) { this.i++; const e = this.unary(); return (c) => Math.pow(base(c), e(c)); }
    return base;
  }
  private primary(): Compiled {
    const t = this.peek();
    if (!t) throw new ExprError('İfade eksik');
    if (t.t === 'num') { this.i++; const v = t.v; return () => v; }
    if (t.t === 'op' && t.v === '(') { this.i++; const e = this.or(); this.expectOp(')'); return e; }
    if (t.t === 'id') {
      this.i++;
      const up = t.v.toUpperCase();
      if (NAME_FUNCS.has(up)) {
        const raw = this.toks[this.i++];
        const name = raw && raw.t === 'raw' ? raw.v : '';
        if (up === 'NQ') return (c) => c.nq(name);
        if (up === 'NR') return (c) => c.nr(name);
        if (up === 'MR') return (c) => c.mr(name);
        return (c) => (c.named ? c.named(up, name) : 0);
      }
      if (this.isOp('(')) {
        const fn = FUNCS[up];
        if (!fn) {
          // Fonksiyon değilse dizi elemanı: Ad(i) / Ad(i, j)
          this.i++;
          const idx: Compiled[] = [this.or()];
          while (this.isOp(',')) { this.i++; idx.push(this.or()); }
          this.expectOp(')');
          if (idx.length > 2) throw new ExprError(`${t.v}: diziler en çok iki boyutlu olabilir`);
          const name = t.v;
          return (c) => {
            const k = idx.map((f) => Math.round(f(c)));
            return c.index ? c.index(name, k) : c.lookup(elemKey(name, k));
          };
        }
        this.i++;
        const args: Compiled[] = [];
        if (!this.isOp(')')) {
          args.push(this.or());
          while (this.isOp(',')) { this.i++; args.push(this.or()); }
        }
        this.expectOp(')');
        if (args.length < fn.min || args.length > fn.max) {
          throw new ExprError(`${up} fonksiyonu ${fn.min === fn.max ? fn.min : `${fn.min}–${fn.max}`} bağımsız değişken alır`);
        }
        // Dağılımlarda son fazladan bağımsız değişken Arena'daki akış (stream) numarasıdır; yok sayılır.
        const used = DISTRIBUTION_NAMES.includes(up) && up !== 'DISC' ? args.slice(0, fn.min) : args;
        const f = fn.f;
        return (c) => f(used.map((a) => a(c)), c);
      }
      if (up === 'TNOW') return (c) => c.now();
      if (up in STATE_CONSTS) { const v = STATE_CONSTS[up]; return () => v; }
      const name = t.v;
      return (c) => c.lookup(name);
    }
    throw new ExprError(`Beklenmeyen öğe: "${t.v}"`);
  }
}

const cache = new Map<string, Compiled>();

export function compile(src: string): Compiled {
  const key = src.trim();
  const hit = cache.get(key);
  if (hit) return hit;
  const c = new Parser(tokenize(key)).parse();
  cache.set(key, c);
  return c;
}

/** İfade geçerliyse null, değilse hata mesajı döner. */
export function checkExpr(src: string): string | null {
  try {
    compile(src);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Atama hedefini çözer: "X" → { base: "X" }, "X(i, j)" → { base: "X", index: ["i", "j"] }.
 * Dizi elemanına atama için (Assign, iş sırası adımı).
 */
export function parseTarget(src: string): { base: string; index?: string[] } {
  const s = src.trim();
  const m = /^([^()]+?)\s*\((.*)\)$/.exec(s);
  if (!m) return { base: s };
  const parts: string[] = [];
  let d = 0, from = 0;
  const body = m[2];
  for (let j = 0; j < body.length; j++) {
    if (body[j] === '(') d++;
    else if (body[j] === ')') d--;
    else if (body[j] === ',' && d === 0) { parts.push(body.slice(from, j)); from = j + 1; }
  }
  parts.push(body.slice(from));
  return { base: m[1].trim(), index: parts.map((x) => x.trim()) };
}

/** İfadede geçen tanımlayıcılar (öznitelik/değişken adları). */
export function identifiers(src: string): string[] {
  try {
    return tokenize(src)
      .filter((t): t is { t: 'id'; v: string } => t.t === 'id')
      .map((t) => t.v)
      .filter((n) => !FUNCS[n.toUpperCase()] && !NAME_FUNCS.has(n.toUpperCase()) && n.toUpperCase() !== 'TNOW' && !(n.toUpperCase() in STATE_CONSTS));
  } catch {
    return [];
  }
}
