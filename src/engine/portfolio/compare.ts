/**
 * Yatırım araçlarının karşılaştırması: aynı tutar ve süre için vade sonu değer,
 * yıllık nominal ve reel getiri. Beklentiler kullanıcı girdisidir; sonuç bir senaryodur, tahmin değildir.
 */
import { annualized, Bond, bondHoldingValue, depositReturn } from './fixedIncome';

export interface CompareInput {
  amount: number;
  years: number;
  inflation: number[];
  deposit: { rate: number; termDays: number; withholding: number; enabled: boolean };
  bond: { couponRate: number; freq: 1 | 2 | 4; yield: number; couponTax: number; enabled: boolean };
  gold: { annualChange: number; spread: number; sigma: number; enabled: boolean };
  fx: { name: string; annualChange: number; spread: number; sigma: number; enabled: boolean };
  equity: { name: string; annualReturn: number; dividendYield: number; dividendTax: number; sigma: number; cost: number; enabled: boolean };
}

export interface CompareRow {
  key: string;
  name: string;
  finalValue: number;
  gain: number;
  nominalAnnual: number;
  realAnnual: number;
  realFinalValue: number;
  /** Yıllık oynaklık (risk göstergesi); sabit getirililerde 0 kabul edilir */
  sigma: number;
  note: string;
}

export function compareInvestments(inp: CompareInput): CompareRow[] {
  const rows: CompareRow[] = [];
  const A = inp.amount;
  const Y = inp.years;
  const push = (key: string, name: string, finalValue: number, sigma: number, note: string) => {
    const a = annualized(finalValue / A, Y, inp.inflation);
    rows.push({ key, name, finalValue, gain: finalValue - A, nominalAnnual: a.nominal, realAnnual: a.real, realFinalValue: finalValue / a.priceIndex, sigma, note });
  };

  if (inp.deposit.enabled) {
    const d = depositReturn({ principal: A, rate: inp.deposit.rate, termDays: inp.deposit.termDays, withholding: inp.deposit.withholding, horizonDays: Math.round(Y * 365), compound: true }, inp.inflation);
    // Süre vade katına yuvarlandıysa kalan farkı aynı net efektif oranla tamamla
    const fv = d.finalValue * Math.pow(1 + d.effectiveAnnual, Y - d.years);
    push('mevduat', 'Mevduat', fv, 0, `${inp.deposit.termDays} gün vadeli, bileşik yenileme, stopaj %${(inp.deposit.withholding * 100).toFixed(1)}`);
  }
  if (inp.bond.enabled) {
    const b: Bond = { face: 100, couponRate: inp.bond.couponRate, freq: inp.bond.freq, years: Y };
    // Kuponlar mevduat net efektif oranıyla yeniden yatırılır
    const reinvest = inp.deposit.enabled
      ? Math.pow(1 + (inp.deposit.rate * (1 - inp.deposit.withholding) * inp.deposit.termDays) / 365, 365 / inp.deposit.termDays) - 1
      : inp.bond.yield;
    const h = bondHoldingValue(b, inp.bond.yield, reinvest, inp.bond.couponTax);
    push('tahvil', 'Tahvil (vadeye kadar)', (A / h.price) * h.futureValue, 0, `Kupon %${(inp.bond.couponRate * 100).toFixed(1)}, getiri %${(inp.bond.yield * 100).toFixed(2)}; kuponlar mevduat oranıyla değerlendirilir`);
  }
  if (inp.gold.enabled) {
    const fv = A * (1 - inp.gold.spread) * Math.pow(1 + inp.gold.annualChange, Y);
    push('altin', 'Altın', fv, inp.gold.sigma, `Yıllık TL fiyat artışı %${(inp.gold.annualChange * 100).toFixed(1)}, alış-satış makası %${(inp.gold.spread * 100).toFixed(1)}`);
  }
  if (inp.fx.enabled) {
    const fv = A * (1 - inp.fx.spread) * Math.pow(1 + inp.fx.annualChange, Y);
    push('doviz', inp.fx.name || 'Döviz', fv, inp.fx.sigma, `Yıllık kur artışı %${(inp.fx.annualChange * 100).toFixed(1)}, makas %${(inp.fx.spread * 100).toFixed(1)}`);
  }
  if (inp.equity.enabled) {
    // Temettüler net olarak yeniden yatırılır
    const g = (1 + inp.equity.annualReturn) * (1 + inp.equity.dividendYield * (1 - inp.equity.dividendTax)) - 1;
    const fv = A * (1 - inp.equity.cost) * Math.pow(1 + g, Y);
    push('hisse', inp.equity.name || 'Hisse / fon', fv, inp.equity.sigma, `Beklenen fiyat getirisi %${(inp.equity.annualReturn * 100).toFixed(1)}, temettü %${(inp.equity.dividendYield * 100).toFixed(1)}`);
  }
  return rows.sort((a, b) => b.finalValue - a.finalValue);
}
