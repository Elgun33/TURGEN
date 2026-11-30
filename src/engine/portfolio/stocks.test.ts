/**
 * Hisse takibi ve geçmiş veri istatistikleri testleri.
 * Ortalama maliyet ve FIFO el hesapları, bedelsiz, reel kâr–zarar, Excel XIRR belge örneği,
 * mevduat karşılaştırması, dolar bazında getiri, CSV okuma; geçmiş fiyat istatistikleri.
 */
import { computeStocks, parseTransactions, StockTx, xirr, parseDate, inflationFactor } from './stocks';
import { historyStats, parsePriceTable } from './history';

let n = 0;
const tx = (p: Omit<StockTx, 'id'>): StockTx => ({ id: String(++n), ...p });
const opts = { method: 'ortalama' as const, cpi: { 2024: 0, 2025: 0 }, today: '2025-06-01', prices: {}, depositRate: 0 };

describe('Maliyet yöntemleri', () => {
  const txs = [
    tx({ date: '2025-01-02', symbol: 'ABC', type: 'alis', quantity: 100, price: 10, fee: 10 }),
    tx({ date: '2025-02-03', symbol: 'ABC', type: 'alis', quantity: 100, price: 20, fee: 0 }),
    tx({ date: '2025-03-03', symbol: 'ABC', type: 'satis', quantity: 50, price: 30, fee: 5 }),
  ];
  it('ağırlıklı ortalama: ort. 15,05; satış K/Z = 1.495 − 50 × 15,05 = 742,5', () => {
    const r = computeStocks(txs, { ...opts, prices: { ABC: 25 } });
    const h = r.holdings[0];
    expect(h.quantity).toBe(150);
    expect(h.avgCost).toBeCloseTo(15.05, 12);
    expect(h.realized).toBeCloseTo(742.5, 9);
    expect(h.unrealized!).toBeCloseTo(150 * 25 - 150 * 15.05, 9);
  });
  it('FIFO: satış ilk partiden → K/Z = 1.495 − 505 = 990; kalan ort. (505 + 2.000)/150', () => {
    const r = computeStocks(txs, { ...opts, method: 'fifo', prices: { ABC: 25 } });
    expect(r.holdings[0].realized).toBeCloseTo(990, 9);
    expect(r.holdings[0].avgCost).toBeCloseTo(2505 / 150, 9);
  });
  it('bedelsiz %100: adet iki katı, birim maliyet yarısı, toplam maliyet aynı', () => {
    const r = computeStocks([
      tx({ date: '2025-01-02', symbol: 'X', type: 'alis', quantity: 100, price: 20, fee: 0 }),
      tx({ date: '2025-02-02', symbol: 'X', type: 'bedelsiz', quantity: 0, price: 1, fee: 0 }),
    ], opts);
    expect(r.holdings[0].quantity).toBe(200);
    expect(r.holdings[0].avgCost).toBeCloseTo(10, 12);
    expect(r.holdings[0].totalCost).toBeCloseTo(2000, 12);
  });
  it('fazla satış uyarısı', () => {
    const r = computeStocks([tx({ date: '2025-01-02', symbol: 'Y', type: 'alis', quantity: 10, price: 1, fee: 0 }), tx({ date: '2025-01-03', symbol: 'Y', type: 'satis', quantity: 20, price: 1, fee: 0 })], opts);
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.holdings[0].quantity).toBe(0);
  });
});

describe('Reel kâr–zarar ve karşılaştırmalar', () => {
  it('yıllık enflasyon %100, fiyat 1 yılda iki katı → nominal +100, reel 0', () => {
    const r = computeStocks([tx({ date: '2024-01-01', symbol: 'Z', type: 'alis', quantity: 1, price: 100, fee: 0 })],
      { ...opts, cpi: { 2024: 1 }, today: '2025-01-01', prices: { Z: 200 } });
    expect(r.holdings[0].unrealized).toBeCloseTo(100, 9);
    expect(r.holdings[0].realUnrealized).toBeCloseTo(0, 9);
    expect(inflationFactor({ 2024: 1 }, parseDate('2024-01-01'), parseDate('2025-01-01'))).toBeCloseTo(2, 12);
  });
  it('Excel XIRR belge örneği → 0,373362535', () => {
    const r = xirr([
      { date: parseDate('2008-01-01'), amount: -10000 }, { date: parseDate('2008-03-01'), amount: 2750 },
      { date: parseDate('2008-10-30'), amount: 4250 }, { date: parseDate('2009-02-15'), amount: 3250 }, { date: parseDate('2009-04-01'), amount: 2750 },
    ]);
    expect(r!).toBeCloseTo(0.373362535, 7);
  });
  it('mevduat karşılaştırması: 1.000 ₺, %10, 365 gün → 1.100', () => {
    const r = computeStocks([tx({ date: '2024-06-01', symbol: 'A', type: 'alis', quantity: 10, price: 100, fee: 0 })],
      { ...opts, today: '2025-06-01', prices: { A: 100 }, depositRate: 0.1 });
    expect(r.totals.depositValue).toBeCloseTo(1100, 6);
  });
  it('temettü toplam getiriye eklenir', () => {
    const r = computeStocks([
      tx({ date: '2025-01-02', symbol: 'D', type: 'alis', quantity: 10, price: 100, fee: 0 }),
      tx({ date: '2025-04-02', symbol: 'D', type: 'temettu', quantity: 0, price: 50, fee: 0 }),
    ], { ...opts, prices: { D: 110 } });
    expect(r.totals.totalPnl).toBeCloseTo(100 + 50, 9);
  });
  it('dolar bazında: 10 × 100 ₺ @ 25 = 40 $; bugün 150 ₺ @ 30 = 50 $ → +%25', () => {
    const r = computeStocks([tx({ date: '2025-01-02', symbol: 'U', type: 'alis', quantity: 10, price: 100, fee: 0, usd: 25 })], { ...opts, prices: { U: 150 }, usdNow: 30 });
    expect(r.holdings[0].usdPct).toBeCloseTo(0.25, 12);
  });
  it('hedef ve zarar-kes uyarısı', () => {
    const base = [tx({ date: '2025-01-02', symbol: 'H', type: 'alis', quantity: 1, price: 100, fee: 0 })];
    expect(computeStocks(base, { ...opts, prices: { H: 130 }, targets: { H: { target: 125, stop: 90 } } }).holdings[0].alert).toBe('hedef');
    expect(computeStocks(base, { ...opts, prices: { H: 85 }, targets: { H: { target: 125, stop: 90 } } }).holdings[0].alert).toBe('zarar-kes');
  });
  it('fiyatı eksik açık pozisyon varken XIRR hesaplanmaz', () => {
    const r = computeStocks([tx({ date: '2025-01-02', symbol: 'M', type: 'alis', quantity: 1, price: 100, fee: 0 })], { ...opts, prices: { M: 0 } });
    expect(r.totals.missingPrices).toEqual(['M']);
    expect(r.totals.xirr).toBeNull();
  });
  it('CSV okuma: Türkçe tarih ve ondalık', () => {
    const r = parseTransactions('Tarih;Hisse;Tür;Adet;Fiyat;Masraf\n15.03.2025;thyao;Alış;100;300,50;15\n2025-04-01;THYAO;temettü;0;250;0', () => 'x');
    expect(r.errors).toEqual([]);
    expect(r.txs[0]).toMatchObject({ date: '2025-03-15', symbol: 'THYAO', type: 'alis', quantity: 100, price: 300.5, fee: 15 });
    expect(r.txs[1].type).toBe('temettu');
  });
});

describe('Geçmiş fiyat istatistikleri', () => {
  it('aylık %1 sabit artış: yıllık getiri 1,01¹² − 1, oynaklık 0, aylık sıklık', () => {
    const lines = ['Tarih;A'];
    for (let k = 0; k <= 12; k++) lines.push(`2024-${String(k + 1).padStart(2, '0')}-01;${(100 * 1.01 ** k).toFixed(10)}`.replace('2024-13', '2025-01'));
    const s = historyStats(parsePriceTable(lines.join('\n')).series);
    expect(s.periodsPerYear).toBe(12);
    expect(s.assets[0].annualMean).toBeCloseTo(1.01 ** 12 - 1, 8);
    expect(s.assets[0].annualVol).toBeCloseTo(0, 8);
  });
  it('korelasyon: aynı yönde 1, ters yönde −1; en büyük düşüş', () => {
    const t = 'Tarih;A;B;C\n2025-01-01;100;100;100\n2025-01-02;110;110;90\n2025-01-03;99;99;101\n2025-01-06;120;120;80\n2025-01-07;100;100;96';
    const s = historyStats(parsePriceTable(t).series);
    expect(s.correlation[0][1]).toBeCloseTo(1, 10);
    expect(s.correlation[0][2]).toBeLessThan(-0.9);
    expect(s.assets[0].maxDrawdown).toBeCloseTo((120 - 100) / 120, 10);
    expect(s.periodsPerYear).toBe(252);
  });
});
