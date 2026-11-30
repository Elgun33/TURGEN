/**
 * Rassal sayı ve rassal değer üretimi: LCG / program üreteci / elle girilen sayılar → düzgünlük ve bağımsızlık testleri
 * → ters dönüşümle rassal değer → modelde kullanılacak ifade.
 */
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  chiSquareUniform, inverseTransform, ksUniform, lcg, parseData, programRandoms, runsUpDown, sequenceExpression,
  VARIATE_LABEL, variateFormula, variateMoments, VariateKind, VariateSpec,
} from '../../engine/des';
import { Callout, Field, NumInput, PageHead, Select, Tile } from '../components';
import { fmtNum } from '../format';

type Source = 'lcg' | 'program' | 'elle';

const PRESETS: { label: string; a: number; c: number; m: number; x0: number }[] = [
  { label: 'Banks Örnek 7.1 — a = 17, c = 43, m = 100, X0 = 27', a: 17, c: 43, m: 100, x0: 27 },
  { label: 'Banks Örnek 7.2 — çarpımsal a = 13, c = 0, m = 64, X0 = 1', a: 13, c: 0, m: 64, x0: 1 },
  { label: 'Tam periyot — a = 5, c = 3, m = 16, X0 = 7', a: 5, c: 3, m: 16, x0: 7 },
  { label: 'Lewis–Goodman–Miller — a = 16807, c = 0, m = 2³¹ − 1, X0 = 123457', a: 16807, c: 0, m: 2147483647, x0: 123457 },
];

const DEFAULT_PARAMS: Record<VariateKind, number[]> = {
  unif: [3, 7], expo: [5], tria: [1, 3, 6], norm: [35, 7], weib: [5.3, 2.5], disc: [],
};
const PARAM_NAMES: Record<VariateKind, string[]> = {
  unif: ['a (en küçük)', 'b (en büyük)'], expo: ['Ortalama'], tria: ['a (en küçük)', 'c (tepe)', 'b (en büyük)'],
  norm: ['μ (ortalama)', 'σ (std. sapma)'], weib: ['β (ölçek)', 'α (şekil)'], disc: [],
};

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const SHOW = 40;

export function RngPage() {
  const [source, setSource] = useState<Source>('lcg');
  const [a, setA] = useState(17);
  const [c, setC] = useState(43);
  const [m, setM] = useState(100);
  const [x0, setX0] = useState(27);
  const [seed, setSeed] = useState(2026);
  const [n, setN] = useState(20);
  const [text, setText] = useState('0.44 0.81 0.14 0.05 0.93');
  const [alpha, setAlpha] = useState(0.05);
  const [k, setK] = useState(10);
  const [kind, setKind] = useState<VariateKind>('expo');
  const [params, setParams] = useState<number[]>(DEFAULT_PARAMS.expo);
  const [table, setTable] = useState('0.30 1\n0.70 2\n0.90 3\n1.00 4');
  const [counter, setCounter] = useState('N');

  const gen = useMemo(() => {
    try {
      if (source === 'lcg') {
        const r = lcg(a, c, m, x0, Math.max(1, Math.min(100000, n)));
        return { R: r.R, X: r.X, period: r.period, tail: r.tail, err: '' };
      }
      if (source === 'program') return { R: programRandoms(seed, Math.max(1, Math.min(100000, n))), X: null, period: null, tail: 0, err: '' };
      const R = parseData(text);
      const bad = R.find((r) => !(r >= 0 && r < 1));
      return { R, X: null, period: null, tail: 0, err: bad !== undefined ? `Rassal sayılar [0, 1) aralığında olmalı (${bad}).` : R.length < 2 ? 'En az 2 sayı girin.' : '' };
    } catch (e) {
      return { R: [], X: null, period: null, tail: 0, err: (e as Error).message };
    }
  }, [source, a, c, m, x0, seed, n, text]);

  const R = gen.err ? [] : gen.R;
  const ks = useMemo(() => (R.length >= 2 ? ksUniform(R, alpha) : null), [R, alpha]);
  const chi = useMemo(() => (R.length >= 2 ? chiSquareUniform(R, Math.max(2, k), alpha) : null), [R, k, alpha]);
  const runs = useMemo(() => (R.length >= 3 ? runsUpDown(R, alpha) : null), [R, alpha]);

  const discTable = useMemo(() => table.split(/\n/).map((l) => l.trim().replace(/,/g, '.').split(/[\s;\t]+/).map(Number)).filter((x) => x.length >= 2 && x.every(isFinite))
    .map(([cum, value]) => ({ cum, value })), [table]);
  const spec: VariateSpec = { kind, params, table: discTable };
  const discErr = kind === 'disc' && (discTable.length === 0 || Math.abs(discTable[discTable.length - 1].cum - 1) > 1e-9 || discTable.some((x, i) => i > 0 && x.cum < discTable[i - 1].cum))
    ? 'Birikimli olasılıklar artan olmalı ve son satır 1 olmalı.' : '';
  const Xs = useMemo(() => (discErr ? [] : R.map((r) => inverseTransform(spec, r))), [R, kind, params, discTable, discErr]); // eslint-disable-line react-hooks/exhaustive-deps
  const mom = discErr ? null : variateMoments(spec);
  const xMean = Xs.length ? Xs.reduce((s, x) => s + x, 0) / Xs.length : NaN;
  const xVar = Xs.length > 1 ? Xs.reduce((s, x) => s + (x - xMean) ** 2, 0) / (Xs.length - 1) : NaN;

  const setKindAndParams = (v: VariateKind) => { setKind(v); setParams(DEFAULT_PARAMS[v]); };
  const expr = Xs.length ? sequenceExpression(Xs.slice(0, 200), counter || 'N') : '';
  const verdict = (reject: boolean) => (reject ? 'H0 reddedilir' : 'H0 reddedilmez');

  return (
    <div className="page">
      <PageHead
        title="Rassal sayı ve değer üretimi"
        sub={<>
          Benzetimde her rastlantı iki adımda üretilir: önce <b>rassal sayı</b> (0–1 arası düzgün ve bağımsız), sonra bu sayıdan istenen dağılıma
          <b> rassal değer</b> (ters dönüşüm). Bu sayfada iki adımı da elle izleyebilir, sayıları test edebilir ve sonucu modelde kullanabilirsiniz.
        </>}
      />

      <section className="panel">
        <h2>1. Rassal sayı (R) üretimi</h2>
        <div className="seg tabs">
          {([['lcg', 'Doğrusal eşlik üreteci (LCG)'], ['program', 'Programın üreteci'], ['elle', 'Elle / slayttan gir']] as [Source, string][]).map(([key, l]) => (
            <button key={key} className={source === key ? 'on' : ''} onClick={() => setSource(key)}>{l}</button>
          ))}
        </div>
        {source === 'lcg' && (
          <>
            <p className="muted small">X<sub>i+1</sub> = (a · X<sub>i</sub> + c) mod m,&nbsp; R<sub>i</sub> = X<sub>i</sub> / m. c = 0 ise çarpımsal üreteç. Tam periyot (m) için: c ile m aralarında asal,
              m'nin her asal böleni a − 1'i böler, m 4'e bölünüyorsa a − 1 de 4'e bölünür (Hull–Dobell).</p>
            <div className="grid">
              <Field label="Hazır örnek">
                <select value="" onChange={(e) => { const p = PRESETS[Number(e.target.value)]; if (p) { setA(p.a); setC(p.c); setM(p.m); setX0(p.x0); } }}>
                  <option value="">— seçin —</option>
                  {PRESETS.map((p, i) => <option key={i} value={i}>{p.label}</option>)}
                </select>
              </Field>
              <Field label="a (çarpan)"><NumInput value={a} min={0} onChange={(v) => setA(Math.round(v))} /></Field>
              <Field label="c (artış)"><NumInput value={c} min={0} onChange={(v) => setC(Math.round(v))} /></Field>
              <Field label="m (modül)"><NumInput value={m} min={1} onChange={(v) => setM(Math.max(1, Math.round(v)))} /></Field>
              <Field label="X0 (tohum)"><NumInput value={x0} min={0} onChange={(v) => setX0(Math.round(v))} /></Field>
              <Field label="Kaç sayı (N)"><NumInput value={n} min={1} max={100000} onChange={(v) => setN(Math.round(v))} /></Field>
            </div>
          </>
        )}
        {source === 'program' && (
          <>
            <p className="muted small">Benzetim motorunun kullandığı üreteç (mulberry32, 2³² periyotlu). Modeldeki <b>Çalıştırma ayarları → Rastgele sayı tohumu</b> buradaki tohumun karşılığıdır;
              aynı tohum her zaman aynı diziyi verir. Excel'deki <code>S_SAYI_ÜRET()</code> da aynı işi görür (ama tohumsuzdur, her hesapta değişir).</p>
            <div className="grid">
              <Field label="Tohum"><NumInput value={seed} min={0} onChange={(v) => setSeed(Math.round(Math.abs(v)))} /></Field>
              <Field label="Kaç sayı (N)"><NumInput value={n} min={1} max={100000} onChange={(v) => setN(Math.round(v))} /></Field>
            </div>
          </>
        )}
        {source === 'elle' && (
          <Field label="Rassal sayılar (boşluk, satır veya noktalı virgülle ayırın)" wide>
            <textarea rows={3} className="mono" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
        {gen.err && <Callout tone="bad">{gen.err}</Callout>}
        {!gen.err && R.length > 0 && (
          <>
            <div className="tiles">
              <Tile label="Üretilen sayı" value={fmtNum(R.length, 0)} />
              <Tile label="Ortalama (kuramsal 0,5)" value={fmtNum(R.reduce((s, r) => s + r, 0) / R.length, 4)} />
              {source === 'lcg' && <Tile label="Periyot" value={gen.period === null ? 'çok uzun' : fmtNum(gen.period, 0)}
                sub={gen.period !== null && gen.period < m ? `en fazla ${fmtNum(m, 0)} olabilirdi` : gen.period === m ? 'tam periyot' : undefined}
                tone={gen.period !== null && gen.period < Math.min(m, 1000) ? 'bad' : 'good'} />}
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>i</th>{gen.X && <th>X<sub>i</sub></th>}<th>R<sub>i</sub></th></tr></thead>
                <tbody>
                  {R.slice(0, SHOW).map((r, i) => (
                    <tr key={i}><td>{i + 1}</td>{gen.X && <td>{gen.X[i]}</td>}<td>{fmtNum(r, 4)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {R.length > SHOW && <p className="muted small">İlk {SHOW} sayı gösteriliyor; testler ve değer üretimi tüm {fmtNum(R.length, 0)} sayıyı kullanır.</p>}
          </>
        )}
      </section>

      {R.length >= 2 && (
        <section className="panel">
          <h2>2. Testler: düzgün ve bağımsız mı?</h2>
          <div className="grid">
            <Field label="Anlamlılık düzeyi (α)">
              <Select value={alpha} onChange={setAlpha} options={[{ value: 0.1, label: '0,10' }, { value: 0.05, label: '0,05' }, { value: 0.01, label: '0,01' }]} />
            </Field>
            <Field label="Ki-kare sınıf sayısı (k)" help="Her sınıfta beklenen sayı E = N/k en az 5 olmalı.">
              <NumInput value={k} min={2} max={100} onChange={(v) => setK(Math.round(v))} />
            </Field>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Test</th><th>İstatistik</th><th>Kritik değer</th><th>Karar</th></tr></thead>
              <tbody>
                {ks && (
                  <tr>
                    <td>Kolmogorov–Smirnov (düzgünlük)<div className="muted small">D⁺ = max(i/N − R₍ᵢ₎) = {fmtNum(ks.dPlus, 4)}, D⁻ = max(R₍ᵢ₎ − (i−1)/N) = {fmtNum(ks.dMinus, 4)}</div></td>
                    <td>D = {fmtNum(ks.d, 4)}</td><td>D<sub>α</sub> = {fmtNum(ks.critical, 4)}</td>
                    <td className={ks.reject ? 'neg' : 'pos'}>{verdict(ks.reject)}</td>
                  </tr>
                )}
                {chi && (
                  <tr>
                    <td>Ki-kare (düzgünlük)<div className="muted small">χ² = Σ (O − E)² / E, E = {fmtNum(chi.expected, 2)}, sd = k − 1 = {chi.df}; p = {fmtNum(chi.p, 4)}</div>
                      {chi.expected < 5 && <div className="expr-err">E &lt; 5: sınıf sayısını azaltın ya da daha çok sayı üretin.</div>}</td>
                    <td>χ² = {fmtNum(chi.chi2, 3)}</td><td>χ²<sub>α, {chi.df}</sub> = {fmtNum(chi.critical, 3)}</td>
                    <td className={chi.reject ? 'neg' : 'pos'}>{verdict(chi.reject)}</td>
                  </tr>
                )}
                {runs && (
                  <tr>
                    <td>Yukarı-aşağı dizi testi (bağımsızlık)<div className="muted small">a = {runs.runs} dizi, μ = (2N − 1)/3 = {fmtNum(runs.mean, 3)}, σ² = (16N − 29)/90 = {fmtNum(runs.variance, 3)}
                      {runs.n < 20 && ' · N < 20 için normal yaklaşım kaba kalır'}</div>
                      {runs.signs.length <= 60 && <div className="mono small">{runs.signs}</div>}</td>
                    <td>Z = {fmtNum(runs.z, 3)}</td><td>±z<sub>α/2</sub> = {fmtNum(runs.critical, 3)}</td>
                    <td className={runs.reject ? 'neg' : 'pos'}>{verdict(runs.reject)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {chi && (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={chi.observed.map((o, i) => ({ s: `${fmtNum(i / chi.k, 2)}–${fmtNum((i + 1) / chi.k, 2)}`, o }))}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="s" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={40} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [fmtNum(v, 0), 'Gözlenen']} />
                <Bar isAnimationActive={false} dataKey="o" fill="var(--accent)" opacity={0.75} />
              </BarChart>
            </ResponsiveContainer>
          )}
          <p className="muted small">H0: sayılar U(0,1) dağılımından ve bağımsızdır. "Reddedilmez", sayıların düzgün/bağımsız olduğunu kanıtlamaz; yalnız bu testle aksine kanıt bulunmadığını söyler.</p>
        </section>
      )}

      {R.length >= 1 && (
        <section className="panel">
          <h2>3. Rassal değer (X) üretimi: ters dönüşüm</h2>
          <div className="grid">
            <Field label="Dağılım">
              <Select value={kind} onChange={setKindAndParams} options={(Object.keys(VARIATE_LABEL) as VariateKind[]).map((v) => ({ value: v, label: VARIATE_LABEL[v] }))} />
            </Field>
            {PARAM_NAMES[kind].map((name, i) => (
              <Field key={kind + i} label={name}>
                <NumInput value={params[i]} digits={2} onChange={(v) => setParams(params.map((p, j) => (j === i ? v : p)))} />
              </Field>
            ))}
          </div>
          {kind === 'disc' && (
            <Field label="Tablo: her satırda birikimli olasılık ve değer" wide help="Ör. benzin istasyonu geliş aralığı: 0,30 → 1 dk, 0,70 → 2 dk, 0,90 → 3 dk, 1,00 → 4 dk.">
              <textarea rows={4} className="mono" value={table} onChange={(e) => setTable(e.target.value)} />
            </Field>
          )}
          {discErr && <Callout tone="bad">{discErr}</Callout>}
          {!discErr && (
            <>
              <p className="formula">{variateFormula(spec)}</p>
              {mom && (
                <div className="tiles">
                  <Tile label="Üretilen ortalama" value={fmtNum(xMean, 4)} sub={`kuramsal ${fmtNum(mom.mean, 4)}`} />
                  <Tile label="Üretilen varyans" value={isFinite(xVar) ? fmtNum(xVar, 4) : '—'} sub={`kuramsal ${fmtNum(mom.variance, 4)}`} />
                </div>
              )}
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>i</th><th>R<sub>i</sub></th><th>X<sub>i</sub></th></tr></thead>
                  <tbody>{R.slice(0, SHOW).map((r, i) => <tr key={i}><td>{i + 1}</td><td>{fmtNum(r, 4)}</td><td>{fmtNum(Xs[i], 4)}</td></tr>)}</tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {Xs.length > 0 && !discErr && (
        <section className="panel">
          <h2>4. Modelde kullan</h2>
          <p className="muted small">
            Elle benzetimi programda birebir tekrarlamak için: <b>Değişkenler</b> sekmesinde bir sayaç (ör. N, başlangıç 0) tanımlayın; Assign'da önce
            <code> {counter || 'N'} = {counter || 'N'} + 1</code>, sonra aşağıdaki ifadeyi bir özniteliğe atayın. N. varlık listedeki N. değeri alır
            {Xs.length > 200 ? ' (ilk 200 değer)' : ''}.
          </p>
          <div className="grid">
            <Field label="Sayaç değişkeninin adı"><input value={counter} onChange={(e) => setCounter(e.target.value.replace(/[^\p{L}\p{N}_]/gu, ''))} /></Field>
          </div>
          <textarea className="mono" rows={4} readOnly value={expr} onFocus={(e) => e.currentTarget.select()} />
          <div className="row gap">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(expr)}>İfadeyi kopyala</button>
            <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(Xs.map((x) => fmtNum(x, 4)).join('\n'))}>Değerleri kopyala (Excel'e)</button>
          </div>
          <p className="muted small">Gerçek dağılımla çalışmak için bunun yerine ifade kutusuna doğrudan dağılımı yazın (ör. <code>EXPO(5)</code>); program her varlık için yeni bir R üretip aynı dönüşümü yapar.</p>
        </section>
      )}
    </div>
  );
}
