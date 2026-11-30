import { useMemo, useState } from 'react';
import { CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AssetProfile, cumulative, discountFactors, Economy, LeaseBuyInput, leaseVsBuy, ParametricAsset,
  profileFromParams, ratePaths, replacementDecision,
} from '../engine';
import type { SaveFn } from './archive';
import { Callout, Field, InflationEditor, NumInput, PageHead, PctInput, Select, Tile } from './components';
import { fmtPct, fmtTL } from './format';
import { LoanForm } from './LoanForm';
import { Defaults, defaultLoan, defaultTax } from './store';
import { DepreciationFields, TaxForm } from './TaxForm';

const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn` :
  Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B` : String(Math.round(v));

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

function EconomyFields({ eco, onChange, taxed }: { eco: Economy; onChange: (e: Economy) => void; taxed?: boolean }) {
  return (
    <>
      <InflationEditor value={eco.inflation} onChange={(v) => onChange({ ...eco, inflation: v })} />
      <div className="grid">
        <Field label="MARR türü">
          <Select value={eco.marrBasis} onChange={(v) => onChange({ ...eco, marrBasis: v })}
            options={[{ value: 'reel', label: 'Reel' }, { value: 'nominal', label: 'Nominal' }]} />
        </Field>
        <Field label={taxed ? 'MARR (vergi sonrası)' : 'MARR'} help="Paranızın alternatif getirisi (fırsat maliyeti).">
          <PctInput value={eco.marr} onChange={(v) => onChange({ ...eco, marr: v })} />
        </Field>
      </div>
    </>
  );
}

/* ───────────── Kirala mı, al mı? ───────────── */

export function LeaseBuyPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: LeaseBuyInput; onSave: SaveFn }) {
  const [inp, setInp] = useState<LeaseBuyInput>(() => initial ?? ({
    years: 5,
    economy: { inflation: [...defaults.enflasyonPatikasi], marrBasis: defaults.marrEsasi as 'reel' | 'nominal', marr: defaults.marr },
    tax: defaultTax(defaults, true),
    buy: {
      price: 2_500_000,
      depreciation: { method: 'normal', life: 5 },
      salvage: 1_000_000,
      maintenance: 120_000,
      financing: { enabled: false, loan: defaultLoan(defaults, 1_500_000) },
    },
    lease: { annualRent: 60_000 * 12, escalation: { kind: 'enflasyon', realExtra: 0 }, advance: true, deposit: 120_000, maintenanceIncluded: true },
  } satisfies LeaseBuyInput));
  const res = useMemo(() => {
    try { return leaseVsBuy(inp); } catch { return null; }
  }, [inp]);
  const setBuy = (patch: Partial<LeaseBuyInput['buy']>) => setInp({ ...inp, buy: { ...inp.buy, ...patch } });
  const setLease = (patch: Partial<LeaseBuyInput['lease']>) => setInp({ ...inp, lease: { ...inp.lease, ...patch } });

  const chart = useMemo(() => {
    if (!res) return [];
    const n = Math.max(res.buy.flows.nominal.length, res.lease.flows.nominal.length) - 1;
    const rp = ratePaths(inp.economy, n);
    const rate = inp.economy.marrBasis === 'reel' ? rp.real : rp.nominal;
    const df = discountFactors(n, rate);
    const base = (s: { real: number[]; nominal: number[] }) => (inp.economy.marrBasis === 'reel' ? s.real : s.nominal);
    const cb = cumulative(base(res.buy.flows).map((v, t) => -v * df[t]));
    const cl = cumulative(base(res.lease.flows).map((v, t) => -v * df[t]));
    return Array.from({ length: n + 1 }, (_, t) => ({ yil: t, al: cb[t] ?? cb[cb.length - 1], kirala: cl[t] ?? cl[cl.length - 1] }));
  }, [res, inp.economy]);

  return (
    <div className="page">
      <PageHead
        title="Kirala mı, satın al mı?"
        sub="Araç, makine, ekipman veya gayrimenkul için iki seçeneğin bugünkü toplam maliyetini karşılaştırın."
        actions={res && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn" onClick={() => onSave('kirala-al', `Kirala/al · ${fmtTL(inp.buy.price)}`,
              `${res.winner === 'kirala' ? 'Kirala' : 'Satın al'} · fark ${fmtTL(res.advantage)}`, inp)}>
              Arşive kaydet
            </button>
          </>
        )}
      />

      <div className="two-col">
        <section className="panel">
          <h2>Genel</h2>
          <div className="grid">
            <Field label="Kim için?">
              <Select value={inp.tax.enabled ? 'firma' : 'birey'} onChange={(v) => setInp({ ...inp, tax: { ...inp.tax, enabled: v === 'firma' } })}
                options={[{ value: 'firma', label: 'Firma (vergi etkili)' }, { value: 'birey', label: 'Birey (vergi etkisi yok)' }]} />
            </Field>
            <Field label="Kullanım süresi">
              <NumInput value={inp.years} onChange={(v) => setInp({ ...inp, years: Math.max(1, Math.min(40, Math.round(v))) })} suffix="yıl" min={1} max={40} />
            </Field>
          </div>
          <h3>Ekonomik ortam</h3>
          <EconomyFields eco={inp.economy} onChange={(e) => setInp({ ...inp, economy: e })} taxed={inp.tax.enabled} />
          {inp.tax.enabled && (
            <>
              <h3>Vergi</h3>
              <TaxForm value={inp.tax} onChange={(t) => setInp({ ...inp, tax: t })} />
            </>
          )}
        </section>

        <div className="stack">
          <section className="panel">
            <h2>Satın alma</h2>
            <div className="grid">
              <Field label="Satın alma bedeli"><NumInput value={inp.buy.price} onChange={(v) => setBuy({ price: v })} suffix="₺" min={0} /></Field>
              <Field label="Süre sonunda ikinci el değeri" help="Bugünkü fiyatlarla; enflasyonla taşınır.">
                <NumInput value={inp.buy.salvage} onChange={(v) => setBuy({ salvage: v })} suffix="₺" min={0} />
              </Field>
              <Field label="Yıllık bakım + sigorta" help="Bugünkü fiyatlarla.">
                <NumInput value={inp.buy.maintenance} onChange={(v) => setBuy({ maintenance: v })} suffix="₺" min={0} />
              </Field>
              {inp.tax.enabled && <DepreciationFields value={inp.buy.depreciation} onChange={(d) => setBuy({ depreciation: d })} cost={inp.buy.price} />}
            </div>
            <label className="toggle">
              <input type="checkbox" checked={inp.buy.financing.enabled}
                onChange={(e) => setBuy({ financing: { ...inp.buy.financing, enabled: e.target.checked } })} />
              <span>Krediyle satın alınacak</span>
            </label>
            {inp.buy.financing.enabled && (
              <LoanForm value={inp.buy.financing.loan} defaults={defaults}
                onChange={(loan) => setBuy({ financing: { ...inp.buy.financing, loan } })} />
            )}
          </section>

          <section className="panel">
            <h2>Kiralama</h2>
            <div className="grid">
              <Field label="Aylık kira (ilk yıl)">
                <NumInput value={inp.lease.annualRent / 12} onChange={(v) => setLease({ annualRent: v * 12 })} suffix="₺" min={0} />
              </Field>
              <Field label="Kira artışı">
                <Select
                  value={inp.lease.escalation.kind}
                  onChange={(k) => setLease({ escalation: k === 'enflasyon' ? { kind: 'enflasyon', realExtra: 0 } : { kind: 'sabit-oran', rate: 0 } })}
                  options={[{ value: 'enflasyon', label: 'Enflasyona (TÜFE) endeksli' }, { value: 'sabit-oran', label: 'Sabit oranlı / sabit TL' }]}
                />
              </Field>
              {inp.lease.escalation.kind === 'sabit-oran' && (
                <Field label="Yıllık kira artışı">
                  <PctInput value={inp.lease.escalation.rate} onChange={(v) => setLease({ escalation: { kind: 'sabit-oran', rate: v } })} />
                </Field>
              )}
              <Field label="Ödeme zamanı">
                <Select value={inp.lease.advance ? 'pesin' : 'sonra'} onChange={(v) => setLease({ advance: v === 'pesin' })}
                  options={[{ value: 'pesin', label: 'Peşin (dönem başında)' }, { value: 'sonra', label: 'Dönem sonunda' }]} />
              </Field>
              <Field label="Depozito / teminat" help="Süre sonunda aynı TL tutarla iade edilir.">
                <NumInput value={inp.lease.deposit} onChange={(v) => setLease({ deposit: v })} suffix="₺" min={0} />
              </Field>
            </div>
            <label className="toggle">
              <input type="checkbox" checked={inp.lease.maintenanceIncluded} onChange={(e) => setLease({ maintenanceIncluded: e.target.checked })} />
              <span>Bakım ve sigorta kiraya dahil</span>
            </label>
          </section>
        </div>
      </div>

      {res && (
        <>
          <h2>Sonuç</h2>
          <div className="verdict good">
            <div className="verdict-icon">★</div>
            <div>
              <div className="verdict-title">{res.winner === 'kirala' ? 'KİRALAMAK' : 'SATIN ALMAK'} daha avantajlı</div>
              <ul>{res.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          </div>
          <div className="tiles">
            <Tile label="Satın almanın bugünkü maliyeti" value={fmtTL(-res.buy.metrics.npv)} tone={res.winner === 'satin-al' ? 'good' : 'neutral'} />
            <Tile label="Kiralamanın bugünkü maliyeti" value={fmtTL(-res.lease.metrics.npv)} tone={res.winner === 'kirala' ? 'good' : 'neutral'} />
            <Tile label="Satın alma: yıllık eşdeğer maliyet" value={fmtTL(-res.buy.metrics.eaw)} sub={inp.economy.marrBasis === 'reel' ? 'bugünkü fiyatlarla' : 'nominal'} />
            <Tile label="Kiralama: yıllık eşdeğer maliyet" value={fmtTL(-res.lease.metrics.eaw)} sub={inp.economy.marrBasis === 'reel' ? 'bugünkü fiyatlarla' : 'nominal'} />
            <Tile label="Başabaş aylık kira" value={res.breakEvenRent !== null ? fmtTL(res.breakEvenRent / 12) : '—'}
              sub={`Teklif: ${fmtTL(inp.lease.annualRent / 12)} / ay`} tone={res.breakEvenRent !== null && inp.lease.annualRent < res.breakEvenRent ? 'good' : 'bad'} />
          </div>

          <h3>İskontolu kümülatif maliyet</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={chart} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="yil" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={64} />
                <Tooltip formatter={(v: number, name: string) => [fmtTL(v), name]} labelFormatter={(l) => `${l}. yıl`} contentStyle={tooltipStyle} />
                <Legend />
                <Line isAnimationActive={false} dataKey="al" name="Satın al" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
                <Line isAnimationActive={false} dataKey="kirala" name="Kirala" stroke="var(--accent-2)" strokeWidth={2.5} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <h3>Yıllık nakit akışları (vergi sonrası, cari fiyatlarla)</h3>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Yıl</th><th>Satın al</th><th>Kirala</th><th>Fark (kirala − al)</th></tr></thead>
              <tbody>
                {res.buy.flows.nominal.map((_, t) => {
                  const b = res.buy.flows.nominal[t] ?? 0;
                  const l = res.lease.flows.nominal[t] ?? 0;
                  return (
                    <tr key={t}>
                      <td>{t}</td>
                      <td className={b < 0 ? 'neg' : ''}>{fmtTL(b)}</td>
                      <td className={l < 0 ? 'neg' : ''}>{fmtTL(l)}</td>
                      <td>{fmtTL(l - b)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Callout>
            Kira ödemeleri yıllık toplamlar halinde modellenir; "peşin" seçildiğinde her yılın kirası yıl başında ödenir.
            Aylık ödemelerin yıl içine yayılması gerçek maliyeti çok az düşürür.
          </Callout>
        </>
      )}
    </div>
  );
}

/* ───────────── Değiştirme analizi ───────────── */

function AssetFields(props: { title: string; value: ParametricAsset; onChange: (v: ParametricAsset) => void; isDefender?: boolean }) {
  const { value: a, onChange } = props;
  const set = (patch: Partial<ParametricAsset>) => onChange({ ...a, ...patch });
  return (
    <section className="panel">
      <h2>{props.title}</h2>
      <div className="grid">
        <Field label={props.isDefender ? 'Bugünkü piyasa (satış) değeri' : 'Satın alma bedeli'}
          help={props.isDefender ? 'Eldeki varlığı bugün satsanız alacağınız tutar — tutmanın fırsat maliyeti.' : undefined}>
          <NumInput value={a.value} onChange={(v) => set({ value: v })} suffix="₺" min={0} />
        </Field>
        <Field label={props.isDefender ? 'Kalan en uzun kullanım' : 'En uzun kullanım ömrü'}>
          <NumInput value={a.maxLife} onChange={(v) => set({ maxLife: Math.max(1, Math.min(40, Math.round(v))) })} suffix="yıl" min={1} max={40} />
        </Field>
        <Field label="Piyasa değerindeki yıllık reel düşüş">
          <PctInput value={a.valueDecline} onChange={(v) => set({ valueDecline: Math.min(1, Math.max(0, v)) })} min={0} />
        </Field>
        <Field label="İlk yıl işletme + bakım gideri" help="Bugünkü fiyatlarla.">
          <NumInput value={a.omFirst} onChange={(v) => set({ omFirst: v })} suffix="₺" min={0} />
        </Field>
        <Field label="İşletme giderinin yıllık reel artışı" help="Yaşlanmaya bağlı artış.">
          <PctInput value={a.omGrowth} onChange={(v) => set({ omGrowth: v })} />
        </Field>
      </div>
    </section>
  );
}

function ProfileTable({ profile, onChange }: { profile: AssetProfile; onChange: (p: AssetProfile) => void }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>Yıl</th><th>Yıl sonu piyasa değeri</th><th>İşletme + bakım gideri</th></tr></thead>
        <tbody>
          {profile.marketValue.map((mv, k) => (
            <tr key={k}>
              <td>{k}</td>
              <td><NumInput value={mv} min={0} onChange={(v) => onChange({ ...profile, marketValue: profile.marketValue.map((x, j) => (j === k ? v : x)) })} /></td>
              <td>{k === 0 ? '—' : <NumInput value={profile.om[k]} min={0} onChange={(v) => onChange({ ...profile, om: profile.om.map((x, j) => (j === k ? v : x)) })} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface ReplacementState {
  marr: number;
  def: ParametricAsset;
  ch: ParametricAsset;
  tableMode: boolean;
  defTable: AssetProfile;
  chTable: AssetProfile;
}

export function ReplacementPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: ReplacementState; onSave: SaveFn }) {
  const [marr, setMarr] = useState(initial?.marr ?? defaults.marr);
  const [def, setDef] = useState<ParametricAsset>(initial?.def ?? { value: 400_000, maxLife: 6, valueDecline: 0.2, omFirst: 450_000, omGrowth: 0.15 });
  const [ch, setCh] = useState<ParametricAsset>(initial?.ch ?? { value: 3_000_000, maxLife: 12, valueDecline: 0.15, omFirst: 150_000, omGrowth: 0.1 });
  const [tableMode, setTableMode] = useState(initial?.tableMode ?? false);
  const [defTable, setDefTable] = useState<AssetProfile>(() => initial?.defTable ?? profileFromParams(def));
  const [chTable, setChTable] = useState<AssetProfile>(() => initial?.chTable ?? profileFromParams(ch));

  const defProfile = tableMode ? defTable : profileFromParams(def);
  const chProfile = tableMode ? chTable : profileFromParams(ch);
  const res = useMemo(() => replacementDecision(defProfile, chProfile, marr), [defProfile, chProfile, marr]);

  const chart = Array.from({ length: Math.max(res.defender.rows.length, res.challenger.rows.length) }, (_, k) => ({
    yil: k + 1,
    savunan: res.defender.rows[k]?.euac,
    marjinal: res.defender.rows[k]?.marginalCost,
    rakip: res.challenger.rows[k]?.euac,
  }));

  return (
    <div className="page">
      <PageHead
        title="Değiştirme analizi"
        sub={<>
          Mevcut varlığı (savunan) tutmaya devam mı etmeli, yoksa yenisiyle (rakip) mi değiştirmeli? Hesaplar
          <b> bugünkü fiyatlarla (reel)</b> ve vergi öncesi yapılır; MARR reel olmalıdır.
        </>}
        actions={
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn" onClick={() => onSave('degistirme', 'Değiştirme analizi', res.headline,
              { marr, def, ch, tableMode, defTable, chTable } satisfies ReplacementState)}>
              Arşive kaydet
            </button>
          </>
        }
      />
      <div className="row gap wrap">
        <Field label="Reel MARR"><PctInput value={marr} onChange={setMarr} width={140} /></Field>
        <label className="toggle">
          <input type="checkbox" checked={tableMode} onChange={(e) => {
            if (e.target.checked) { setDefTable(profileFromParams(def)); setChTable(profileFromParams(ch)); }
            setTableMode(e.target.checked);
          }} />
          <span>Değerleri yıl yıl tabloda gir (gerçek ikinci el fiyatları ve bakım kayıtları için)</span>
        </label>
      </div>

      {!tableMode ? (
        <div className="two-col">
          <AssetFields title="Savunan (mevcut varlık)" value={def} onChange={setDef} isDefender />
          <AssetFields title="Rakip (yeni varlık)" value={ch} onChange={setCh} />
        </div>
      ) : (
        <div className="two-col">
          <section className="panel"><h2>Savunan (mevcut varlık)</h2><ProfileTable profile={defTable} onChange={setDefTable} /></section>
          <section className="panel"><h2>Rakip (yeni varlık)</h2><ProfileTable profile={chTable} onChange={setChTable} /></section>
        </div>
      )}

      <h2>Sonuç</h2>
      <div className={'verdict ' + (res.replaceAfterYears === 0 ? 'bad' : 'good')}>
        <div className="verdict-icon">{res.replaceAfterYears === 0 ? '⟳' : '✓'}</div>
        <div>
          <div className="verdict-title">{res.headline}</div>
          <ul>{res.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      </div>
      <Callout>Karar her yıl güncel piyasa değeri ve bakım maliyetleriyle yeniden değerlendirilmelidir.</Callout>
      <div className="tiles">
        <Tile label="Rakibin ekonomik ömrü" value={`${res.challenger.eslYears} yıl`} sub={`EUAC ${fmtTL(res.challenger.minEuac)}`} />
        <Tile label="Savunanın ekonomik ömrü" value={`${res.defender.eslYears} yıl`} sub={`EUAC ${fmtTL(res.defender.minEuac)}`} />
        <Tile label="Savunanı 1 yıl daha tutmanın maliyeti" value={fmtTL(res.defender.rows[0]?.marginalCost)}
          tone={res.defender.rows[0]?.marginalCost > res.challenger.minEuac ? 'bad' : 'good'} />
        <Tile label="Karar yöntemi" value={res.method === 'marjinal' ? 'Marjinal maliyet' : 'Ekonomik ömür'} sub={`Reel MARR ${fmtPct(marr)}`} />
      </div>

      <h3>Yıllık eşdeğer maliyet (EUAC) eğrileri</h3>
      <div className="chart">
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chart} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="yil" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
            <YAxis tickFormatter={compact} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={64} />
            <Tooltip formatter={(v: number, name: string) => [fmtTL(v), name]} labelFormatter={(l) => `${l} yıl tutulursa`} contentStyle={tooltipStyle} />
            <Legend />
            <Line isAnimationActive={false} dataKey="rakip" name="Rakip EUAC" stroke="var(--accent)" strokeWidth={2.5} dot />
            <Line isAnimationActive={false} dataKey="savunan" name="Savunan EUAC" stroke="var(--accent-2)" strokeWidth={2.5} dot />
            <Line isAnimationActive={false} dataKey="marjinal" name="Savunan marjinal maliyet" stroke="var(--bad)" strokeDasharray="5 4" strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="two-col">
        {[{ t: 'Savunan', r: res.defender }, { t: 'Rakip', r: res.challenger }].map(({ t, r }) => (
          <div key={t}>
            <h3>{t}: elde tutma süresine göre maliyet</h3>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>n</th><th>Sermaye geri kazanımı</th><th>İşletme eşdeğeri</th><th>EUAC</th><th>Marjinal</th></tr></thead>
                <tbody>
                  {r.rows.map((row) => (
                    <tr key={row.year} className={row.year === r.eslYears ? 'best' : ''}>
                      <td>{row.year}</td>
                      <td>{fmtTL(row.capitalRecovery)}</td>
                      <td>{fmtTL(row.omEquivalent)}</td>
                      <td><b>{fmtTL(row.euac)}</b></td>
                      <td>{fmtTL(row.marginalCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
      <details className="method">
        <summary>Hesaplama yöntemi</summary>
        <ul>
          <li><b>EUAC(n)</b> = [MV₀ − MVₙ·(P/F,i,n) + Σ OMₖ·(P/F,i,k)] · (A/P,i,n)</li>
          <li><b>Ekonomik hizmet ömrü:</b> EUAC'ı en küçük yapan n.</li>
          <li><b>Marjinal maliyet</b> (k. yıl tutmanın maliyeti) = MVₖ₋₁·(1+i) − MVₖ + OMₖ</li>
          <li>Savunanın marjinal maliyeti, rakibin en düşük EUAC'ını aştığı yıl değiştirilir. Savunan için bugünkü
            piyasa değeri yatırım kabul edilir (satmamanın fırsat maliyeti); geçmişte ödenen fiyat <b>batık maliyettir</b> ve dikkate alınmaz.</li>
        </ul>
      </details>
    </div>
  );
}
