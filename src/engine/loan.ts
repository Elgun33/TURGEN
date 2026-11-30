/**
 * Kredi ödeme planı.
 * Türkiye bankacılık uygulamasına uygun olarak KKDF ve BSMV faiz tutarı
 * üzerinden hesaplanır; eşit taksitte taksit, vergili dönemsel oran
 * r·(1+KKDF+BSMV) ile bulunur.
 */
import { irr } from './cashflow';
import { rateAt } from './inflation';

export type LoanMethod = 'esit-taksit' | 'esit-anapara' | 'balon';
export type RateBasis = 'aylik' | 'yillik-nominal' | 'yillik-efektif';
export type GraceType = 'faiz-ode' | 'faiz-ekle';

export interface LoanInput {
  principal: number;
  rate: number;
  rateBasis: RateBasis;
  /** Toplam ödeme sayısı (ödemesiz dönem dahil). */
  termPeriods: number;
  paymentsPerYear: 12 | 4 | 2 | 1;
  method: LoanMethod;
  gracePeriods: number;
  graceType: GraceType;
  /** Faiz üzerinden KKDF oranı (0.15 = %15). */
  kkdf: number;
  /** Faiz üzerinden BSMV oranı. */
  bsmv: number;
  /** Kredi tutarının yüzdesi olarak peşin masraf (dosya, komisyon). */
  feeRate: number;
  /** Sabit peşin masraf (TL). */
  feeFixed: number;
  /** Balon ödemede vade sonunda ödenecek anapara oranı (0..1). */
  balloonRatio: number;
  /** Kredinin para birimi (varsayılan TL). Dövizli kredide tutarlar o para biriminde girilir. */
  currency?: 'TRY' | 'USD' | 'EUR';
}

export interface LoanRow {
  period: number;
  beginBalance: number;
  payment: number;
  interest: number;
  kkdf: number;
  bsmv: number;
  principal: number;
  endBalance: number;
}

export interface LoanResult {
  rows: LoanRow[];
  periodicRate: number;
  fees: number;
  totalPayment: number;
  totalInterest: number;
  totalTax: number;
  /** Masraf ve vergiler dahil efektif yıllık maliyet. */
  effectiveAnnualCost: number | null;
  /** Borçlu açısından nakit akışı (t=0 kullanılan net tutar, sonra ödemeler). */
  borrowerFlows: number[];
}

export function periodicRate(rate: number, basis: RateBasis, m: number): number {
  switch (basis) {
    case 'aylik':
      return m === 12 ? rate : Math.pow(1 + rate, 12 / m) - 1;
    case 'yillik-nominal':
      return rate / m;
    case 'yillik-efektif':
      return Math.pow(1 + rate, 1 / m) - 1;
  }
}

export function buildLoan(input: LoanInput): LoanResult {
  const m = input.paymentsPerYear;
  const r = periodicRate(input.rate, input.rateBasis, m);
  const taxMul = 1 + input.kkdf + input.bsmv;
  const rTax = r * taxMul;
  const N = Math.max(1, Math.round(input.termPeriods));
  const g = Math.min(Math.max(0, Math.round(input.gracePeriods)), N - 1);
  const rows: LoanRow[] = [];
  let bal = input.principal;

  for (let p = 1; p <= g; p++) {
    const interest = bal * r;
    if (input.graceType === 'faiz-ode') {
      rows.push({
        period: p, beginBalance: bal, payment: interest * taxMul, interest,
        kkdf: interest * input.kkdf, bsmv: interest * input.bsmv, principal: 0, endBalance: bal,
      });
    } else {
      rows.push({
        period: p, beginBalance: bal, payment: 0, interest, kkdf: 0, bsmv: 0,
        principal: -interest, endBalance: bal + interest,
      });
      bal += interest;
    }
  }

  const n = N - g;
  const startBal = bal;
  const balloon = input.method === 'balon' ? Math.min(Math.max(input.balloonRatio, 0), 1) * startBal : 0;
  let annuity = 0;
  if (input.method !== 'esit-anapara') {
    if (Math.abs(rTax) < 1e-12) annuity = (startBal - balloon) / n;
    else {
      const v = Math.pow(1 + rTax, -n);
      annuity = ((startBal - balloon * v) * rTax) / (1 - v);
    }
  }

  for (let k = 1; k <= n; k++) {
    const interest = bal * r;
    const kk = interest * input.kkdf;
    const bs = interest * input.bsmv;
    let principal: number;
    if (input.method === 'esit-anapara') principal = startBal / n;
    else principal = annuity - interest - kk - bs;
    if (k === n) principal = bal; // yuvarlama ve balon ödeme kapanışı
    const payment = principal + interest + kk + bs;
    rows.push({
      period: g + k, beginBalance: bal, payment, interest, kkdf: kk, bsmv: bs,
      principal, endBalance: bal - principal,
    });
    bal -= principal;
  }

  const fees = input.principal * input.feeRate + input.feeFixed;
  const borrowerFlows = [input.principal - fees, ...rows.map((x) => -x.payment)];
  const ir = irr(borrowerFlows);
  const totalPayment = rows.reduce((s, x) => s + x.payment, 0);
  const totalInterest = rows.reduce((s, x) => s + x.interest, 0);
  const totalTax = rows.reduce((s, x) => s + x.kkdf + x.bsmv, 0);

  return {
    rows,
    periodicRate: r,
    fees,
    totalPayment,
    totalInterest,
    totalTax,
    effectiveAnnualCost: ir.value === null ? null : Math.pow(1 + ir.value, m) - 1,
    borrowerFlows,
  };
}

/**
 * Ödemelerin bugünkü fiyatlarla (enflasyondan arındırılmış) değeri ve
 * reel efektif yıllık maliyet. Dönem içi fiyat endeksi, ilgili yılın
 * enflasyonunun dönemsel eşdeğeriyle bileşik büyür.
 */
export function loanRealView(loan: LoanResult, m: number, inflationPath: number[]) {
  const deflator = (period: number) => {
    let idx = 1;
    for (let p = 1; p <= period; p++) {
      const year = Math.ceil(p / m);
      idx *= Math.pow(1 + rateAt(inflationPath, year), 1 / m);
    }
    return idx;
  };
  const realFlows = loan.borrowerFlows.map((cf, p) => cf / deflator(p));
  const realTotalPayment = -realFlows.slice(1).reduce((s, x) => s + x, 0);
  const ir = irr(realFlows);
  return {
    realFlows,
    realTotalPayment,
    realEffectiveAnnualCost: ir.value === null ? null : Math.pow(1 + ir.value, m) - 1,
  };
}

export interface LoanTlTotals {
  /** Yıllık TL karşılıkları (ödeme anındaki kurla) */
  payment: number[];
  interest: number[];
  principal: number[];
  /** Kur farkı gideri (+) / geliri (−), VUK yıl sonu değerlemesiyle */
  fxDiff: number[];
  /** Kullanılan net kredi (masraf düşülmüş), TL */
  proceeds0: number;
  feesTl: number;
  /** TL bazında efektif yıllık maliyet (kur artışı dahil) */
  effectiveTlCost: number | null;
}

/**
 * Dövizli kredi: ödeme planı döviz cinsindendir; her ödeme ödeme anındaki kurla TL'ye çevrilir.
 * fxAt(τ): τ yıl sonraki kur (1 birim döviz = ? TL).
 * Kur farkı (yıl sonu değerleme), t. yıl:
 *   KFₜ = Σ (yıl içindeki anapara ödemeleri × (ödeme kuru − kurₜ₋₁)) + yıl sonu bakiye × (kurₜ − kurₜ₋₁)
 * Kredi kapanınca Σ KF = ödenen anaparanın TL karşılığı − kullanılan anapara × kur₀.
 */
export function loanAnnualTotalsFx(loan: LoanResult, m: number, years: number, fxAt: (tau: number) => number): LoanTlTotals {
  const z = () => new Array(years + 1).fill(0);
  const payment = z();
  const interest = z();
  const principal = z();
  const fxDiff = z();
  const fx0 = fxAt(0);
  const endBal: (number | undefined)[] = z().map(() => undefined);
  for (const row of loan.rows) {
    const tau = row.period / m;
    const y = Math.ceil(tau - 1e-12);
    if (y > years) continue;
    const fx = fxAt(tau);
    payment[y] += row.payment * fx;
    interest[y] += (row.interest + row.kkdf + row.bsmv) * fx;
    principal[y] += row.principal * fx;
    fxDiff[y] += row.principal * (fx - fxAt(y - 1));
    endBal[y] = row.endBalance;
  }
  // Yıl sonu bakiyesi: o yılın son ödemesinden sonraki bakiye (ödeme yoksa önceki yılınki)
  let bal = loan.rows[0]?.beginBalance ?? 0;
  for (let y = 1; y <= years; y++) {
    if (endBal[y] !== undefined) bal = endBal[y]!;
    fxDiff[y] += bal * (fxAt(y) - fxAt(y - 1));
  }
  const flowsTl = [loan.borrowerFlows[0] * fx0, ...loan.rows.map((r) => -r.payment * fxAt(r.period / m))];
  const ir = irr(flowsTl);
  return {
    payment, interest, principal, fxDiff,
    proceeds0: loan.borrowerFlows[0] * fx0,
    feesTl: loan.fees * fx0,
    effectiveTlCost: ir.value === null ? null : Math.pow(1 + ir.value, m) - 1,
  };
}

/** Yıllık kur dizisinden (fx[0..n]) yıl içi geometrik ara değerli kur fonksiyonu */
export function fxInterpolator(fx: number[]) {
  return (tau: number) => {
    if (tau <= 0) return fx[0];
    const t = Math.ceil(tau - 1e-12);
    if (t > fx.length - 1) return fx[fx.length - 1];
    return fx[t - 1] * Math.pow(fx[t] / fx[t - 1], tau - (t - 1));
  };
}

/** Dönemsel planı yıllık toplamlara indirger (proje analizine bağlamak için). */
export function loanAnnualTotals(loan: LoanResult, m: number, years: number) {
  const payment = new Array(years + 1).fill(0);
  const interest = new Array(years + 1).fill(0);
  const principal = new Array(years + 1).fill(0);
  for (const row of loan.rows) {
    const y = Math.ceil(row.period / m);
    if (y > years) continue;
    payment[y] += row.payment;
    interest[y] += row.interest + row.kkdf + row.bsmv;
    principal[y] += row.principal;
  }
  return { payment, interest, principal };
}
