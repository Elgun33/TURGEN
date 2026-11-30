const tl0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const tl2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmtTL(v: number | null | undefined, decimals = false): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  if (Math.abs(v) < (decimals ? 0.005 : 0.5)) v = 0; // "-0 ₺" görünmesin
  return (decimals ? tl2 : tl0).format(v) + ' ₺';
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return v.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  const s = (Math.abs(v) * 100).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // Türkçe yazım: −%5,00 (sıfıra yuvarlanan negatiflerde işaret gösterilmez)
  return (v < 0 && Number(s.replace(/\./g, '').replace(',', '.')) !== 0 ? '−%' : '%') + s;
}

export function fmtYears(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'Geri ödemiyor';
  return `${fmtNum(v, 1)} yıl`;
}

/** "1.234.567,89" veya "1234567.89" biçimlerini sayıya çevirir. */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s|₺|%/g, '');
  if (t === '' || t === '-') return null;
  let norm = t;
  if (t.includes(',')) norm = t.replace(/\./g, '').replace(',', '.');
  // Türkçe binlik ayırıcı: "1.500" veya "2.500.000" → binlik kabul edilir
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) norm = t.replace(/\./g, '');
  const v = Number(norm);
  return isFinite(v) ? v : null;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
