import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { computeStocks, CostMethod, CpiTable, parseTransactions, StockTx, TxType } from '../../engine/portfolio';
import type { SaveFn } from '../archive';
import { Callout, Field, Modal, NumInput, PageHead, PctInput, Select, Tile } from '../components';
import { fmtNum, fmtPct, fmtTL, uid } from '../format';
import { exportTablesExcel } from '../report';
import { Defaults, usePersistent } from '../store';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

export interface StockBook {
  txs: StockTx[];
  prices: Record<string, number>;
  targets: Record<string, { target?: number; stop?: number }>;
  method: CostMethod;
  commission: number;
  usdNow: number;
  depositRate: number;
  cpi: CpiTable;
  /** Boşsa bugünün tarihi */
  asOf: string;
}

/** TÜİK TÜFE yıllık değişim (Aralık/Aralık) — kullanıcı doğrulamalı ve güncellemeli */
const DEFAULT_CPI: CpiTable = { 2020: 0.146, 2021: 0.3608, 2022: 0.6427, 2023: 0.6477, 2024: 0.4438, 2025: 0.3089 };

export function useStockBook(d: Defaults) {
  return usePersistent<StockBook>('me.hisse.v1', {
    txs: [], prices: {}, targets: {}, method: 'ortalama', commission: 0.002,
    usdNow: d.doviz.usdTry, depositRate: d.portfoy.mevduatBrutFaiz * (1 - d.portfoy.mevduatStopaj),
    cpi: { ...DEFAULT_CPI, [new Date().getFullYear()]: d.enflasyonPatikasi[0] ?? 0.25 }, asOf: '',
  });
}

const TYPE_LABEL: Record<TxType, string> = { alis: 'Alış', satis: 'Satış', temettu: 'Temettü', bedelsiz: 'Bedelsiz / bölünme' };
const todayISO = () => new Date().toISOString().slice(0, 10);
const signTone = (v: number | null | undefined) => (v === null || v === undefined ? 'neutral' : v >= 0 ? 'good' : 'bad');

export function StockTrackerPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: StockBook; onSave: SaveFn }) {
  const [stored, setStored] = useStockBook(defaults);
  // Arşivden açılan kayıt, çalışma defterini bozmadan ayrı gösterilir
  const [snapshot, setSnapshot] = useState<StockBook | undefined>(initial);
  const book = snapshot ?? stored;
  const setBook = (b: StockBook) => (snapshot ? setSnapshot(b) : setStored(b));
  const [draft, setDraft] = useState<Omit<StockTx, 'id'>>({ date: todayISO(), symbol: '', type: 'alis', quantity: 100, price: 0, fee: 0 });
  const [feeTouched, setFeeTouched] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState('');
  const asOf = book.asOf || todayISO();
  const set = (patch: Partial<StockBook>) => setBook({ ...book, ...patch });

  const r = useMemo(() => computeStocks(book.txs, {
    method: book.method, cpi: book.cpi, today: asOf, prices: book.prices, usdNow: book.usdNow, depositRate: book.depositRate, targets: book.targets,
  }), [book, asOf]);
  const t = r.totals;
  const ok = t.missingPrices.length === 0;
  const open = r.holdings.filter((h) => h.quantity > 1e-9);
  const closed = r.holdings.filter((h) => h.quantity <= 1e-9);
  const autoFee = draft.type === 'alis' || draft.type === 'satis' ? Math.round(draft.quantity * draft.price * book.commission * 100) / 100 : 0;
  const fee = feeTouched ? draft.fee : autoFee;

  const addTx = () => {
    if (!draft.symbol.trim()) { setMsg('Hisse kodu girin.'); return; }
    if ((draft.type === 'alis' || draft.type === 'satis') && (draft.quantity <= 0 || draft.price <= 0)) { setMsg('Adet ve fiyat pozitif olmalı.'); return; }
    setBook({ ...book, txs: [...book.txs, { ...draft, id: uid(), symbol: draft.symbol.trim().toUpperCase(), fee }] });
    setMsg('');
    setFeeTouched(false);
    setDraft({ ...draft, quantity: draft.type === 'temettu' || draft.type === 'bedelsiz' ? 0 : draft.quantity, price: 0 });
  };

  const exportExcel = () => exportTablesExcel(`Hisse portföyü ${asOf}.xlsx`, [
    {
      name: 'Pozisyonlar', columns: ['Hisse', 'Adet', 'Ort. maliyet', 'Toplam maliyet', 'Güncel fiyat', 'Piyasa değeri', 'K/Z', 'K/Z %', 'Reel K/Z', 'Reel K/Z %', 'Gerçekleşen K/Z', 'Temettü', 'Ağırlık'],
      rows: r.holdings.map((h) => [h.symbol, h.quantity, h.avgCost, h.totalCost, h.price, h.marketValue, h.unrealized, h.unrealizedPct, h.realUnrealized, h.realUnrealizedPct, h.realized, h.dividends, h.weight]),
    },
    { name: 'İşlemler', columns: ['Tarih', 'Hisse', 'Tür', 'Adet', 'Fiyat / tutar', 'Masraf', 'USD/TRY'], rows: book.txs.map((x) => [x.date, x.symbol, TYPE_LABEL[x.type], x.quantity, x.price, x.fee, x.usd ?? null]) },
    { name: 'Gerçekleşen', columns: ['Tarih', 'Hisse', 'Adet', 'Satış tutarı', 'Maliyet', 'K/Z', 'Reel K/Z'], rows: r.realized.map((x) => [x.date, x.symbol, x.quantity, x.proceeds, x.cost, x.pnl, x.realPnl]) },
  ]);

  const sorted = [...book.txs].sort((a, b) => b.date.localeCompare(a.date));
  const cpiYears = Object.keys(book.cpi).sort();

  return (
    <div className="page stocks">
      <PageHead
        title="Hisse senedi takibi"
        sub="İşlemlerinizi girin: ortalama maliyet, gerçekleşen ve gerçekleşmemiş kâr–zarar, enflasyondan arındırılmış (reel) sonuç, dolar bazında getiri ve mevduat karşılaştırması."
        actions={
          <>
            <button className="btn ghost" onClick={() => setImportOpen(true)}>İçe aktar (CSV)</button>
            <button className="btn ghost" onClick={exportExcel} disabled={!book.txs.length}>Excel</button>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn" disabled={!book.txs.length} onClick={() => onSave('hisse', `Hisse portföyü ${asOf}`, `Değer ${fmtTL(t.marketValue)} · K/Z ${fmtTL(t.totalPnl)}`, book)}>Arşive kaydet</button>
          </>
        }
      />

      {snapshot && (
        <Callout tone="info" title="Arşiv kaydı görüntüleniyor">
          Buradaki değişiklikler çalışma defterinize yazılmaz.{' '}
          <button className="btn sm" onClick={() => { if (confirm('Çalışma defterinizdeki işlemler bu arşiv kaydıyla değiştirilsin mi?')) { setStored(snapshot); setSnapshot(undefined); } }}>Çalışma defterine yükle</button>{' '}
          <button className="btn ghost sm" onClick={() => setSnapshot(undefined)}>Çalışma defterime dön</button>
        </Callout>
      )}
      {t.missingPrices.length > 0 && (
        <Callout tone="warn" title="Güncel fiyat eksik">
          {t.missingPrices.join(', ')} için aşağıdaki tabloya güncel fiyatı girin. Fiyatı olmayan pozisyon varken piyasa değeri, gerçekleşmemiş K/Z, XIRR ve dolar bazında getiri eksik kalır.
        </Callout>
      )}
      {book.txs.length > 0 && (
        <div className="tiles">
          <Tile label="Piyasa değeri" value={ok ? fmtTL(t.marketValue) : '—'} sub={`Açık pozisyon maliyeti ${fmtTL(t.invested)}`} />
          <Tile label="Gerçekleşmemiş K/Z" value={ok ? fmtTL(t.unrealized) : '—'} tone={ok ? signTone(t.unrealized) : 'neutral'} sub={ok && t.invested > 0 ? fmtPct(t.unrealized / t.invested) : undefined} />
          <Tile label="Gerçekleşen K/Z" value={fmtTL(t.realized)} tone={signTone(t.realized)} sub={`Temettü ${fmtTL(t.dividends)}`} />
          <Tile label="Toplam K/Z" value={ok ? fmtTL(t.totalPnl) : '—'} tone={ok ? signTone(t.totalPnl) : 'neutral'} sub="Gerçekleşmemiş + gerçekleşen + temettü" />
          <Tile label="Reel toplam K/Z" value={ok ? fmtTL(t.realTotalPnl) : '—'} tone={ok ? signTone(t.realTotalPnl) : 'neutral'} sub="Bugünkü TL ile (maliyetler TÜFE ile güncellenmiş)" />
          <Tile label="Yıllık getiri (XIRR)" value={fmtPct(t.xirr)} sub={`Reel ${fmtPct(t.realXirr)} · tarih ağırlıklı`} tone={signTone(t.realXirr)} />
          <Tile label="Dolar bazında" value={t.usdPnlPct === null ? '—' : fmtPct(t.usdPnlPct)} tone={signTone(t.usdPnlPct)}
            sub={!ok ? 'Fiyatlar eksik' : t.usdPnlPct === null ? 'Alışlarda USD/TRY kuru girilmemiş' : `Bugünkü kur ${fmtNum(book.usdNow, 2)}`} />
          <Tile label="Mevduata yatırsaydım" value={fmtTL(t.depositValue)} tone={!ok ? 'neutral' : t.portfolioValueWithCash >= t.depositValue ? 'good' : 'bad'}
            sub={ok ? `Portföy + çekilenler ${fmtTL(t.portfolioValueWithCash)} · fark ${fmtTL(t.portfolioValueWithCash - t.depositValue)}` : 'Karşılaştırma için fiyatları girin'} />
        </div>
      )}
      {r.warnings.map((w) => <Callout key={w} tone="warn">{w}</Callout>)}
      {r.holdings.some((h) => h.alert) && (
        <Callout tone="info" title="Fiyat uyarıları">
          {r.holdings.filter((h) => h.alert).map((h) => `${h.symbol}: ${h.alert === 'hedef' ? 'hedef fiyata ulaştı' : 'zarar-kes seviyesinin altında'} (${fmtNum(h.price, 2)})`).join(' · ')}
        </Callout>
      )}

      <section className="panel">
        <h2>Yeni işlem</h2>
        <div className="tx-form">
          <Field label="Tarih"><input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></Field>
          <Field label="Hisse kodu">
            <input list="symbols" value={draft.symbol} placeholder="ör. THYAO" onChange={(e) => setDraft({ ...draft, symbol: e.target.value.toUpperCase() })} />
            <datalist id="symbols">{r.holdings.map((h) => <option key={h.symbol} value={h.symbol} />)}</datalist>
          </Field>
          <Field label="Tür">
            <Select value={draft.type} onChange={(v) => setDraft({ ...draft, type: v, quantity: v === 'temettu' || v === 'bedelsiz' ? 0 : draft.quantity || 100 })}
              options={(Object.keys(TYPE_LABEL) as TxType[]).map((k) => ({ value: k, label: TYPE_LABEL[k] }))} />
          </Field>
          {(draft.type === 'alis' || draft.type === 'satis') && (
            <>
              <Field label="Adet"><NumInput value={draft.quantity} min={0} digits={0} onChange={(v) => setDraft({ ...draft, quantity: v })} /></Field>
              <Field label="Birim fiyat"><NumInput value={draft.price} min={0} digits={2} suffix="₺" onChange={(v) => setDraft({ ...draft, price: v })} /></Field>
              <Field label="Masraf" help={feeTouched ? 'elle girildi' : `komisyon %${fmtNum(book.commission * 100, 2)} ile`}>
                <NumInput value={fee} min={0} digits={2} suffix="₺" onChange={(v) => { setFeeTouched(true); setDraft({ ...draft, fee: v }); }} />
              </Field>
              <Field label="USD/TRY (isteğe bağlı)"><NumInput value={draft.usd ?? 0} min={0} digits={4} onChange={(v) => setDraft({ ...draft, usd: v > 0 ? v : undefined })} /></Field>
            </>
          )}
          {draft.type === 'temettu' && <Field label="Net temettü tutarı" help="Stopaj kesildikten sonra hesaba geçen"><NumInput value={draft.price} min={0} digits={2} suffix="₺" onChange={(v) => setDraft({ ...draft, price: v })} /></Field>}
          {draft.type === 'bedelsiz' && <Field label="Bedelsiz oranı" help="%100 bedelsiz → adet iki katına çıkar"><PctInput value={draft.price} min={0} onChange={(v) => setDraft({ ...draft, price: v })} /></Field>}
          <button className="btn primary add-tx" onClick={addTx}>+ Ekle</button>
        </div>
        {msg && <span className="expr-err">{msg}</span>}
      </section>

      {open.length > 0 && (
        <>
          <h2>Açık pozisyonlar</h2>
          <div className="table-wrap">
            <table className="data edit">
              <thead>
                <tr>
                  <th>Hisse</th><th>Adet</th><th>Ort. maliyet</th><th>Güncel fiyat</th><th>Piyasa değeri</th><th>K/Z</th><th>K/Z %</th>
                  <th>Reel K/Z %</th><th>$ getiri</th><th>Temettü</th><th>Ağırlık</th><th>Hedef</th><th>Zarar-kes</th>
                </tr>
              </thead>
              <tbody>
                {open.map((h) => (
                  <tr key={h.symbol} className={h.alert === 'hedef' ? 'alert-up' : h.alert === 'zarar-kes' ? 'alert-down' : ''}>
                    <td><b>{h.symbol}</b></td>
                    <td>{fmtNum(h.quantity, 0)}</td>
                    <td>{fmtNum(h.avgCost, 4)}</td>
                    <td><NumInput value={book.prices[h.symbol] ?? 0} min={0} digits={2} width={110} onChange={(v) => set({ prices: { ...book.prices, [h.symbol]: v } })} /></td>
                    <td>{fmtTL(h.marketValue)}</td>
                    <td className={(h.unrealized ?? 0) < 0 ? 'neg' : 'pos'}>{fmtTL(h.unrealized)}</td>
                    <td className={(h.unrealizedPct ?? 0) < 0 ? 'neg' : 'pos'}>{fmtPct(h.unrealizedPct)}</td>
                    <td className={(h.realUnrealizedPct ?? 0) < 0 ? 'neg' : 'pos'}>{fmtPct(h.realUnrealizedPct)}</td>
                    <td>{fmtPct(h.usdPct)}</td>
                    <td>{h.dividends ? fmtTL(h.dividends) : '—'}</td>
                    <td>{fmtPct(h.weight, 1)}</td>
                    <td><NumInput value={book.targets[h.symbol]?.target ?? 0} min={0} digits={2} width={90} onChange={(v) => set({ targets: { ...book.targets, [h.symbol]: { ...book.targets[h.symbol], target: v || undefined } } })} /></td>
                    <td><NumInput value={book.targets[h.symbol]?.stop ?? 0} min={0} digits={2} width={90} onChange={(v) => set({ targets: { ...book.targets, [h.symbol]: { ...book.targets[h.symbol], stop: v || undefined } } })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="two-col">
            <div>
              <h3>Portföy dağılımı</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={Math.max(160, open.length * 34 + 40)}>
                  <BarChart data={open.filter((h) => h.weight !== null).map((h) => ({ name: h.symbol, w: (h.weight ?? 0) * 100 }))} layout="vertical" margin={{ top: 6, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" horizontal={false} />
                    <XAxis type="number" tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={80} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`%${fmtNum(v, 1)}`, 'Ağırlık']} />
                    <Bar isAnimationActive={false} dataKey="w" fill="var(--accent)" radius={3} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <h3>Kâr–zarar (nominal ve reel)</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={Math.max(160, open.length * 34 + 40)}>
                  <BarChart data={open.map((h) => ({ name: h.symbol, nominal: (h.unrealizedPct ?? 0) * 100, reel: (h.realUnrealizedPct ?? 0) * 100 }))} layout="vertical" margin={{ top: 6, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" horizontal={false} />
                    <XAxis type="number" tickFormatter={(v) => `%${fmtNum(v, 0)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={80} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [`%${fmtNum(v, 2)}`, n]} />
                    <Bar isAnimationActive={false} dataKey="nominal" name="Nominal" radius={3}>
                      {open.map((h) => <Cell key={h.symbol} fill={(h.unrealizedPct ?? 0) >= 0 ? 'var(--accent)' : 'var(--bad)'} />)}
                    </Bar>
                    <Bar isAnimationActive={false} dataKey="reel" name="Reel" radius={3}>
                      {open.map((h) => <Cell key={h.symbol} fill={(h.realUnrealizedPct ?? 0) >= 0 ? 'var(--good)' : 'var(--accent-2)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {r.realized.length > 0 && (
        <>
          <h2>Gerçekleşen işlemler</h2>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Tarih</th><th>Hisse</th><th>Adet</th><th>Satış tutarı (net)</th><th>Maliyet</th><th>K/Z</th><th>Reel K/Z</th></tr></thead>
              <tbody>
                {[...r.realized].reverse().map((x, k) => (
                  <tr key={k}><td>{x.date}</td><td>{x.symbol}</td><td>{fmtNum(x.quantity, 0)}</td><td>{fmtTL(x.proceeds)}</td><td>{fmtTL(x.cost)}</td>
                    <td className={x.pnl < 0 ? 'neg' : 'pos'}>{fmtTL(x.pnl)}</td><td className={x.realPnl < 0 ? 'neg' : 'pos'}>{fmtTL(x.realPnl)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {closed.length > 0 && <p className="muted small">Kapanmış pozisyonlar: {closed.map((h) => `${h.symbol} (${fmtTL(h.realized + h.dividends)})`).join(' · ')}</p>}
        </>
      )}

      <h2>İşlem defteri ({book.txs.length})</h2>
      {book.txs.length === 0 ? (
        <Callout>
          Henüz işlem yok. Yukarıdan ekleyin veya aracı kurumunuzun ekstresini <b>İçe aktar (CSV)</b> ile yapıştırın.
        </Callout>
      ) : (
        <div className="table-wrap tall">
          <table className="data">
            <thead><tr><th>Tarih</th><th>Hisse</th><th>Tür</th><th>Adet</th><th>Fiyat / tutar</th><th>Masraf</th><th>USD/TRY</th><th /></tr></thead>
            <tbody>
              {sorted.map((x) => (
                <tr key={x.id}>
                  <td>{x.date}</td><td><b>{x.symbol}</b></td><td>{TYPE_LABEL[x.type]}</td>
                  <td>{x.type === 'alis' || x.type === 'satis' ? fmtNum(x.quantity, 0) : '—'}</td>
                  <td>{x.type === 'bedelsiz' ? fmtPct(x.price, 0) : fmtNum(x.price, x.type === 'temettu' ? 2 : 4)}</td>
                  <td>{fmtNum(x.fee, 2)}</td><td>{x.usd ? fmtNum(x.usd, 4) : '—'}</td>
                  <td><button className="btn icon" title="Sil" onClick={() => { if (confirm(`${x.date} ${x.symbol} ${TYPE_LABEL[x.type]} silinsin mi?`)) set({ txs: book.txs.filter((y) => y.id !== x.id) }); }}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <details className="method stock-settings" open={book.txs.length === 0}>
        <summary>Ayarlar ve varsayımlar</summary>
        <div className="grid">
          <Field label="Maliyet yöntemi" help="Aracı kurumlar genelde ağırlıklı ortalama gösterir.">
            <Select value={book.method} onChange={(v) => set({ method: v })} options={[{ value: 'ortalama', label: 'Ağırlıklı ortalama' }, { value: 'fifo', label: 'FIFO (ilk giren ilk çıkar)' }]} />
          </Field>
          <Field label="Komisyon oranı (masraf önerisi)" help="Komisyon + BSMV toplamı"><PctInput value={book.commission} min={0} onChange={(v) => set({ commission: v })} /></Field>
          <Field label="Bugünkü USD/TRY"><NumInput value={book.usdNow} digits={4} min={0} onChange={(v) => set({ usdNow: v })} /></Field>
          <Field label="Karşılaştırma: net mevduat faizi" help="Stopaj sonrası yıllık"><PctInput value={book.depositRate} onChange={(v) => set({ depositRate: v })} /></Field>
          <Field label="Değerleme tarihi" help="Boş: bugün"><input type="date" value={book.asOf} onChange={(e) => set({ asOf: e.target.value })} /></Field>
        </div>
        <h3>TÜFE (yıllık, Aralık/Aralık)</h3>
        <p className="muted small">Reel kâr–zarar için. Değerleri TÜİK'ten doğrulayın; içinde bulunulan yıl için beklenen oranı girin. Yıl içinde oran günlere eşit (bileşik) dağıtılır.</p>
        <div className="infl-row">
          {cpiYears.map((y) => (
            <div key={y} className="infl-cell">
              <span className="infl-year">{y}</span>
              <PctInput value={book.cpi[y]} width={110} onChange={(v) => set({ cpi: { ...book.cpi, [y]: v } })} />
            </div>
          ))}
          <button className="btn ghost sm" onClick={() => { const last = Number(cpiYears[cpiYears.length - 1] ?? new Date().getFullYear() - 1); set({ cpi: { ...book.cpi, [last + 1]: book.cpi[String(last)] ?? 0.2 } }); }}>+ Yıl</button>
        </div>
        <ul className="small">
          <li><b>Reel K/Z:</b> her alışın maliyeti alış tarihinden değerleme tarihine TÜFE ile taşınır; fiyatınız bu güncellenmiş maliyetin üzerindeyse satın alma gücünüz artmıştır.</li>
          <li><b>XIRR:</b> alış/satış tarihlerini dikkate alan yıllık getiri (Excel XIRR ile aynı); reel XIRR enflasyondan arındırılmış halidir.</li>
          <li><b>Vergi:</b> BIST'te işlem gören hisselerin alım-satım kazancında bireysel yatırımcı için stopaj oranı şu an %0'dır; temettüde stopaj kaynakta kesildiğinden <b>net</b> tutarı girin. Mevzuat değişebilir.</li>
        </ul>
      </details>

      {importOpen && (
        <Modal title="İşlemleri içe aktar" wide onClose={() => setImportOpen(false)}
          actions={<>
            <button className="btn ghost" onClick={() => setImportOpen(false)}>Vazgeç</button>
            <button className="btn primary" onClick={() => {
              const res = parseTransactions(importText, uid);
              if (res.txs.length) setBook({ ...book, txs: [...book.txs, ...res.txs] });
              setMsg(res.errors.length ? `${res.txs.length} işlem eklendi; ${res.errors.length} satır okunamadı.` : `${res.txs.length} işlem eklendi.`);
              setImportOpen(false);
              setImportText('');
            }}>İçe aktar</button>
          </>}>
          <p className="muted small">Her satır: <code>Tarih;Hisse;Tür;Adet;Fiyat;Masraf;USD</code> — tür: Alış, Satış, Temettü, Bedelsiz. Tarih 15.03.2025 veya 2025-03-15. Excel'den sütunları kopyalayıp yapıştırabilirsiniz.</p>
          <textarea className="mono data-area" rows={10} value={importText} onChange={(e) => setImportText(e.target.value)}
            placeholder={'Tarih;Hisse;Tür;Adet;Fiyat;Masraf;USD\n15.03.2025;THYAO;Alış;100;300,50;60,10;36,50\n02.06.2025;THYAO;Temettü;0;850;0'} />
        </Modal>
      )}
    </div>
  );
}
