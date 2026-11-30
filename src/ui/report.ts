/**
 * Excel rapor üretimi (exceljs). Nakit akışı sayfası FORMÜLLÜDÜR: fiyat endeksi,
 * net akış, reel akış, iskonto faktörü ve NPV hücreleri Excel'de yeniden
 * hesaplanır; böylece rapor bağımsız olarak denetlenebilir.
 */
import type { Worksheet } from 'exceljs';
import { Project, ProjectAnalysis, rateAt } from '../engine';

const TL = '#,##0 "₺";[Red]-#,##0 "₺"';
const PCT = '0.00%';
const HEAD_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF2F6FDE' } };

async function newWorkbook() {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mühendislik Ekonomisi';
  wb.created = new Date();
  return wb;
}

function header(ws: Worksheet, row: number, values: string[]) {
  const r = ws.getRow(row);
  values.forEach((v, k) => {
    const c = r.getCell(k + 1);
    c.value = v;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  r.height = 30;
}

async function save(wb: Awaited<ReturnType<typeof newWorkbook>>, filename: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[\\/:*?"<>|]/g, '_');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const CAT_LABEL = { yatirim: 'Yatırım', gelir: 'Gelir', gider: 'Gider', kalinti: 'Kalıntı' } as const;

export async function exportProjectExcel(p: Project, a: ProjectAnalysis) {
  const wb = await newWorkbook();
  const eco = p.economy;
  const n = a.project.nominal.length - 1;
  const real = eco.marrBasis === 'reel';
  const taxed = !!a.tax;

  /* ── Nakit akışı (formüllü) ── */
  const cf = wb.addWorksheet('Nakit Akışı', { views: [{ state: 'frozen', ySplit: 1 }] });
  const cols = ['Yıl', 'Enflasyon', 'Fiyat endeksi', 'Yatırım', 'Gelir', 'Gider', 'Kalıntı', 'Amortisman', 'Vergi matrahı', 'Vergi',
    'Net (nominal)', 'Net (reel)', real ? 'Reel iskonto oranı' : 'Nominal iskonto oranı', 'İskonto faktörü', 'Bugünkü değer'];
  header(cf, 1, cols);
  cf.columns.forEach((c, k) => (c.width = k === 0 ? 7 : 16));
  // Formüllerin önceden hesaplanmış sonuçları (Excel açılışta yeniden hesaplar)
  const rates = real ? a.realRate : a.nominalRate;
  const df = [1];
  for (let t = 1; t <= n; t++) df.push(df[t - 1] / (1 + rates[t - 1]));
  const pv = a.project.nominal.map((v, t) => (real ? a.project.real[t] : v) * df[t]);
  for (let t = 0; t <= n; t++) {
    const r = t + 2;
    const row = cf.getRow(r);
    row.getCell(1).value = t;
    row.getCell(2).value = t === 0 ? 0 : rateAt(eco.inflation, t);
    row.getCell(3).value = t === 0 ? 1 : { formula: `C${r - 1}*(1+B${r})`, result: a.priceIndex[t] };
    row.getCell(4).value = a.byCategory.yatirim[t];
    row.getCell(5).value = a.byCategory.gelir[t];
    row.getCell(6).value = a.byCategory.gider[t];
    row.getCell(7).value = a.byCategory.kalinti[t];
    row.getCell(8).value = taxed ? a.tax!.depreciation[t] : 0;
    row.getCell(9).value = taxed ? a.tax!.taxable[t] : 0;
    row.getCell(10).value = taxed ? a.tax!.tax[t] : 0;
    row.getCell(11).value = { formula: `D${r}+E${r}+F${r}+G${r}-J${r}`, result: a.project.nominal[t] };
    row.getCell(12).value = { formula: `K${r}/C${r}`, result: a.project.real[t] };
    row.getCell(13).value = t === 0 ? 0 : rates[t - 1];
    row.getCell(14).value = t === 0 ? 1 : { formula: `N${r - 1}/(1+M${r})`, result: df[t] };
    row.getCell(15).value = { formula: `${real ? 'L' : 'K'}${r}*N${r}`, result: pv[t] };
    [2, 13].forEach((c) => (row.getCell(c).numFmt = PCT));
    row.getCell(3).numFmt = '0.0000';
    row.getCell(14).numFmt = '0.000000';
    [4, 5, 6, 7, 8, 9, 10, 11, 12, 15].forEach((c) => (row.getCell(c).numFmt = TL));
  }
  const last = n + 2;
  const tot = cf.getRow(last + 1);
  tot.getCell(14).value = 'NPV';
  tot.getCell(15).value = { formula: `SUM(O2:O${last})`, result: a.projectMetrics.npv };
  tot.getCell(15).numFmt = TL;
  tot.font = { bold: true };
  const irrRow = cf.getRow(last + 2);
  irrRow.getCell(14).value = real ? 'Reel IRR' : 'Nominal IRR';
  const irrV = (real ? a.projectMetrics.irrReal : a.projectMetrics.irrNominal).value;
  irrRow.getCell(15).value = { formula: `IRR(${real ? 'L' : 'K'}2:${real ? 'L' : 'K'}${last})`, result: irrV ?? undefined };
  irrRow.getCell(15).numFmt = PCT;
  irrRow.font = { bold: true };
  if (taxed) {
    cf.getRow(last + 4).getCell(1).value =
      'Not: Amortisman, matrah ve vergi sütunları programın vergi motorundan (VUK amortismanı, zarar mahsubu) gelen değerlerdir.';
  }

  /* ── Özet ── */
  const s = wb.addWorksheet('Özet');
  s.columns = [{ width: 38 }, { width: 28 }, { width: 50 }];
  s.getCell('A1').value = p.name;
  s.getCell('A1').font = { bold: true, size: 16 };
  s.getCell('A2').value = `Rapor tarihi: ${new Date().toLocaleDateString('tr-TR')}`;
  if (p.description) s.getCell('A3').value = p.description;
  s.getCell('A5').value = a.decision.headline;
  s.getCell('A5').font = { bold: true, size: 13, color: { argb: a.decision.feasible ? 'FF1D8A52' : 'FFC43B3B' } };
  let r = 6;
  for (const reason of a.decision.reasons) s.getCell(`A${r++}`).value = '• ' + reason;
  for (const w of a.decision.warnings) {
    s.getCell(`A${r}`).value = '⚠ ' + w;
    s.getCell(`A${r++}`).font = { color: { argb: 'FFA8690B' } };
  }
  r++;
  header(s, r++, ['Ölçüt', 'Değer', 'Açıklama']);
  const m = a.projectMetrics;
  const kpis: [string, number | string | null, string, string?][] = [
    [taxed ? 'Vergi sonrası NPV' : 'NPV', null, 'Nakit Akışı sayfasındaki formülden', TL],
    ...(taxed ? [['Vergi öncesi NPV', a.preTaxNpv, '', TL] as [string, number, string, string]] : []),
    ['Reel IRR', m.irrReal.value, m.irrReal.warning ?? '', PCT],
    ['Nominal IRR', m.irrNominal.value, m.irrNominal.warning ?? '', PCT],
    ['MIRR', m.mirr, 'Finansman ve yeniden yatırım oranı = MARR', PCT],
    ['Yıllık eşdeğer (EAW)', m.eaw, real ? 'bugünkü fiyatlarla' : 'nominal', TL],
    ['Fayda / maliyet', m.bcRatio, taxed ? 'vergi öncesi' : '', '0.00'],
    ['İskontolu geri ödeme (yıl)', m.paybackDiscounted, m.paybackDiscounted === null ? 'geri ödemiyor' : '', '0.0'],
    ['Basit geri ödeme (yıl, reel)', m.paybackSimple, '', '0.0'],
  ];
  for (const [label, value, note, fmt] of kpis) {
    const row = s.getRow(r++);
    row.getCell(1).value = label;
    row.getCell(2).value = label.includes('NPV') && value === null
      ? { formula: `'Nakit Akışı'!O${last + 1}`, result: m.npv }
      : value ?? '—';
    if (fmt) row.getCell(2).numFmt = fmt;
    row.getCell(3).value = note;
  }
  if (a.equityMetrics) {
    const row = s.getRow(r++);
    row.getCell(1).value = 'Özkaynak (kredili) NPV';
    row.getCell(2).value = a.equityMetrics.npv;
    row.getCell(2).numFmt = TL;
  }
  r++;
  header(s, r++, ['Varsayım', 'Değer', '']);
  const assumptions: [string, string | number, string?][] = [
    ['Analiz süresi (yıl)', p.life],
    ['MARR', eco.marr, PCT],
    ['MARR türü', eco.marrBasis === 'reel' ? 'Reel' : 'Nominal'],
    ...eco.inflation.map((f, k) => [`Enflasyon ${k + 1}. yıl${k === eco.inflation.length - 1 ? ' ve sonrası' : ''}`, f, PCT] as [string, number, string]),
  ];
  if (taxed) {
    assumptions.push(['Vergi oranı', p.tax!.rate, PCT]);
    assumptions.push(['Zarar politikası', p.tax!.lossPolicy === 'hemen' ? 'Hemen mahsup' : `${p.tax!.carryYears} yıl devir`]);
    assumptions.push(['Amortisman endeksleme', p.tax!.indexDepreciation ? 'Evet' : 'Hayır']);
  }
  for (const [label, value, fmt] of assumptions) {
    const row = s.getRow(r++);
    row.getCell(1).value = label;
    row.getCell(2).value = value;
    if (fmt) row.getCell(2).numFmt = fmt;
  }
  r++;
  s.getCell(`A${r}`).value = 'Sonuçlar girilen varsayımlara dayanır; karar destek amaçlıdır, yatırım tavsiyesi değildir.';
  s.getCell(`A${r}`).font = { italic: true, color: { argb: 'FF5D6B7A' } };
  wb.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];

  /* ── Kalemler ── */
  const it = wb.addWorksheet('Kalemler');
  header(it, 1, ['Kalem', 'Tür', 'Tutar (bugünkü fiyat)', 'Zamanlama', 'Başlangıç', 'Bitiş', 'Artış kuralı', 'Amortisman']);
  it.columns.forEach((c, k) => (c.width = k === 0 ? 30 : 18));
  p.items.forEach((x, k) => {
    const row = it.getRow(k + 2);
    row.values = [
      x.name, CAT_LABEL[x.category], x.amount, x.pattern === 'tek' ? 'Tek seferlik' : 'Her yıl', x.startYear,
      x.pattern === 'tek' ? x.startYear : x.endYear,
      x.escalation.kind === 'enflasyon' ? `Enflasyon + %${(x.escalation.realExtra * 100).toFixed(1)}` : `Sabit %${(x.escalation.rate * 100).toFixed(1)}`,
      x.category === 'yatirim' && x.depreciation ? (x.depreciation.method === 'yok' ? 'Yok' : `${x.depreciation.method === 'normal' ? 'Normal' : 'Azalan'}, ${x.depreciation.life} yıl`) : '',
    ];
    row.getCell(3).numFmt = TL;
  });

  /* ── Kredi ── */
  if (a.loan) {
    const cur = p.financing.loan.currency && p.financing.loan.currency !== 'TRY' ? p.financing.loan.currency : null;
    const l = wb.addWorksheet(cur ? `Kredi Planı (${cur})` : 'Kredi Planı', { views: [{ state: 'frozen', ySplit: 1 }] });
    header(l, 1, ['Dönem', 'Dönem başı bakiye', 'Taksit', 'Faiz', 'KKDF', 'BSMV', 'Anapara', 'Kalan bakiye']);
    l.columns.forEach((c) => (c.width = 16));
    a.loan.rows.forEach((x, k) => {
      const row = l.getRow(k + 2);
      row.values = [x.period, x.beginBalance, x.payment, x.interest, x.kkdf, x.bsmv, x.principal, Math.abs(x.endBalance) < 0.005 ? 0 : x.endBalance];
      for (let c = 2; c <= 8; c++) row.getCell(c).numFmt = cur ? `#,##0.00 "${cur}"` : '#,##0.00 "₺"';
    });
  }

  /* ── Teşvikler ── */
  const ia = a.incentiveAnalysis;
  if (ia) {
    const w = wb.addWorksheet('Teşvikler');
    w.columns.forEach((c, k) => (c.width = k === 0 ? 36 : 16));
    header(w, 1, ['Özet', 'Tutar']);
    const sum: [string, number][] = [['Teşviksiz NPV', ia.npvWithout], ['Teşvikli NPV', ia.npvWith], ['Teşviklerin değeri', ia.npvWith - ia.npvWithout],
      ['Vergi indirimi katkı tutarı', ia.flows.contribution], ...ia.parts.map((x) => [`Tek başına katkı: ${x.label}`, x.npv] as [string, number])];
    sum.forEach(([l, v], k) => { const r = w.getRow(k + 2); r.values = [l, v]; r.getCell(2).numFmt = TL; });
    const r0 = sum.length + 3;
    header(w, r0, ['Yıllık teşvik akışları', ...ia.flows.taxSaving.map((_, t) => String(t))]);
    const lines: [string, number[]][] = [
      ['Vergi indirimi tasarrufu', ia.flows.taxSaving], ['Kalan katkı tutarı', ia.flows.contributionLeft], ['KDV ödeme / geri alma', ia.flows.vat],
      ['Ödenen gümrük vergisi', ia.flows.dutyPaid.map((x) => -x)], ['SGK desteği', ia.flows.sgk], ['Hibe', ia.flows.grant],
      ...(ia.interestSupport ? [['Faiz desteği', ia.interestSupport] as [string, number[]]] : []),
    ];
    lines.forEach(([l, arr], k) => {
      const r = w.getRow(r0 + 1 + k);
      r.values = [l, ...arr];
      arr.forEach((_, c) => (r.getCell(c + 2).numFmt = TL));
    });
  }

  /* ── Aylık akış ── */
  const mw = wb.addWorksheet('Aylık Akış', { views: [{ state: 'frozen', ySplit: 1 }] });
  header(mw, 1, ['Ay', 'Yıl', 'Net akış (nominal)', 'Kümülatif']);
  mw.columns.forEach((c) => (c.width = 18));
  a.monthly.flows.forEach((v, m) => {
    const r = mw.getRow(m + 2);
    r.values = [m, Math.ceil(m / 12), v, a.monthly.cumulative[m]];
    r.getCell(3).numFmt = TL;
    r.getCell(4).numFmt = TL;
  });

  await save(wb, `${p.name} - rapor.xlsx`);
}

/** Genel tablo dışa aktarımı (simülasyon sonuçları vb.) */
export async function exportTablesExcel(
  filename: string,
  sheets: { name: string; columns: string[]; rows: (string | number | null)[][]; formats?: (string | undefined)[] }[],
) {
  const wb = await newWorkbook();
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31));
    header(ws, 1, sh.columns);
    ws.columns.forEach((c, k) => (c.width = k === 0 ? 28 : 18));
    sh.rows.forEach((vals, k) => {
      const row = ws.getRow(k + 2);
      row.values = vals.map((v) => (v === null ? '—' : v));
      sh.formats?.forEach((f, c) => f && (row.getCell(c + 1).numFmt = f));
    });
  }
  await save(wb, filename);
}

export const XL = { TL, PCT };
