/**
 * Birbirini dışlayan alternatiflerin karşılaştırılması.
 * Tüm alternatifler ORTAK ekonomik ortamla (enflasyon patikası + MARR) yeniden
 * değerlendirilir. Ömürler farklıysa:
 *   - Yıllık eşdeğer (EAW) yöntemi: tekrarlanabilirlik varsayımıyla doğrudan karşılaştırılır.
 *   - Artımlı analiz: ortak ömür (EKOK) boyunca reel akışlar tekrarlanır.
 */
import { irr, npv } from './cashflow';
import { priceIndex } from './inflation';
import { analyzeProject, Economy, Project, ratePaths } from './project';

export interface AltRow {
  id: string;
  name: string;
  life: number;
  npv: number;
  eaw: number;
  irr: number | null;
  irrWarning?: string;
  investmentPV: number;
  feasible: boolean;
}

export interface IncrementalStep {
  defender: string;
  challenger: string;
  deltaNpv: number;
  deltaIrr: number | null;
  winner: string;
}

export interface CompareResult {
  rows: AltRow[];
  horizon: number;
  horizonNote: string;
  bestByEaw: string | null;
  incremental: IncrementalStep[];
  incrementalWinner: string | null;
  costOnly: boolean;
  notes: string[];
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const lcm = (a: number, b: number) => (a * b) / gcd(a, b);

const DO_NOTHING = 'Hiçbir şey yapmamak';

export function compareAlternatives(projects: Project[], eco: Economy): CompareResult {
  const notes: string[] = [];
  const analyses = projects.map((p) => ({ p, a: analyzeProject({ ...p, economy: eco, financing: { ...p.financing, enabled: false } }) }));
  const costOnly = projects.every((p) => !p.items.some((x) => x.category === 'gelir'));

  const rows: AltRow[] = analyses.map(({ p, a }) => {
    const ir = eco.marrBasis === 'reel' ? a.projectMetrics.irrReal : a.projectMetrics.irrNominal;
    return {
      id: p.id,
      name: p.name,
      life: p.life,
      npv: a.projectMetrics.npv,
      eaw: a.projectMetrics.eaw,
      irr: ir.value,
      irrWarning: ir.warning,
      investmentPV: Math.abs(npv(a.byCategory.yatirim, a.nominalRate)),
      feasible: a.projectMetrics.npv >= 0,
    };
  });

  const bestByEaw = rows.length
    ? rows.reduce((best, r) => (r.eaw > best.eaw ? r : best)).name
    : null;

  // Ortak analiz ufku
  let horizon = analyses.reduce((h, { p }) => lcm(h, Math.max(1, Math.round(p.life))), 1);
  let repeat = true;
  if (horizon > 60) {
    horizon = Math.max(...projects.map((p) => p.life));
    repeat = false;
    notes.push('Ömürlerin EKOK\'u 60 yılı aştığı için artımlı analizde en uzun ömür kullanıldı (tekrar yok).');
  }
  const horizonNote = repeat
    ? `Ortak ömür ${horizon} yıl (ömürlerin EKOK'u); kısa ömürlü alternatifler aynı reel koşullarla yenilenir.`
    : `Analiz ufku ${horizon} yıl.`;

  const idx = priceIndex(eco.inflation, horizon);
  const rp = ratePaths(eco, horizon);
  const baseRate = eco.marrBasis === 'reel' ? rp.real : rp.nominal;
  const extended = analyses.map(({ p, a }) => {
    const real = new Array(horizon + 1).fill(0);
    const life = Math.max(1, Math.round(p.life));
    const cycles = repeat ? horizon / life : 1;
    for (let c = 0; c < cycles; c++) {
      a.project.real.forEach((v, t) => {
        if (c * life + t <= horizon) real[c * life + t] += v;
      });
    }
    const flows = eco.marrBasis === 'reel' ? real : real.map((v, t) => v * idx[t]);
    return { id: p.id, name: p.name, flows, inv: rows.find((r) => r.id === p.id)!.investmentPV };
  });
  extended.sort((x, y) => x.inv - y.inv);

  const incremental: IncrementalStep[] = [];
  let defender = costOnly
    ? extended[0]
    : { id: '_', name: DO_NOTHING, flows: new Array(horizon + 1).fill(0), inv: 0 };
  const challengers = costOnly ? extended.slice(1) : extended;
  for (const ch of challengers) {
    const delta = ch.flows.map((v, t) => v - defender.flows[t]);
    const dNpv = npv(delta, baseRate);
    const dIrr = irr(delta);
    const wins = dNpv >= 0;
    incremental.push({
      defender: defender.name,
      challenger: ch.name,
      deltaNpv: dNpv,
      deltaIrr: dIrr.value,
      winner: wins ? ch.name : defender.name,
    });
    if (wins) defender = ch;
  }
  if (costOnly) {
    notes.push('Alternatiflerde gelir kalemi yok: maliyet karşılaştırması yapıldı, en düşük maliyetli (en yüksek EAW) seçilir.');
  }
  if (eco.marrBasis === 'nominal' && new Set(eco.inflation).size > 1) {
    notes.push('Nominal MARR ve değişken enflasyonla EAW yaklaşık değerdir; reel MARR ile çalışmak önerilir.');
  }

  return {
    rows,
    horizon,
    horizonNote,
    bestByEaw,
    incremental,
    incrementalWinner: incremental.length ? defender.name : null,
    costOnly,
    notes,
  };
}
