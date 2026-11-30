import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { analyzeInput, compile, FitResult, InputAnalysis, mulberry32, parseData } from '../../engine/des';
import type { SaveFn } from '../archive';
import { Callout, PageHead, Tile } from '../components';
import { fmtNum } from '../format';
import { exportTablesExcel } from '../report';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };

const SAMPLES = [
  { label: 'Üstel — EXPO(5)', expr: 'EXPO(5)' },
  { label: 'Gamma — GAMM(2, 3)', expr: 'GAMM(2,3)' },
  { label: 'Weibull — WEIB(2.5, 5.3)', expr: 'WEIB(2.5,5.3)' },
  { label: 'Normal — NORM(10, 2)', expr: 'NORM(10,2)' },
  { label: 'Üçgen — TRIA(1, 3, 6)', expr: 'TRIA(1,3,6)' },
  { label: 'Lognormal — LOGN(10, 4)', expr: 'LOGN(10,4)' },
  { label: 'Poisson — POIS(4)', expr: 'POIS(4)' },
];

function generate(expr: string, n: number) {
  const f = compile(expr);
  const ctx = { rand: mulberry32(Date.now() & 0xffffff), now: () => 0, lookup: () => 0, nq: () => 0, nr: () => 0, mr: () => 0 };
  return Array.from({ length: n }, () => f(ctx));
}

const pText = (p: number | null) => (p === null ? '—' : p < 0.005 ? '< 0,005' : p > 0.75 ? '> 0,75' : fmtNum(p, 3));

/** Girdi analizi paneli: sayfa olarak veya ifade alanından açılan pencerede kullanılır. */
export function InputAnalyzerPanel(props: { initialText?: string; onUse?: (expr: string) => void; onTextChange?: (t: string) => void }) {
  const [text, setText] = useState(props.initialText ?? '');
  const [sel, setSel] = useState<string | null>(null);
  const data = useMemo(() => parseData(text), [text]);
  const { res, err } = useMemo((): { res: InputAnalysis | null; err: string } => {
    if (data.length === 0) return { res: null, err: '' };
    try {
      return { res: analyzeInput(data), err: '' };
    } catch (e) {
      return { res: null, err: (e as Error).message };
    }
  }, [data]);
  const fit: FitResult | undefined = res?.fits.find((f) => f.key === sel) ?? res?.fits[0];
  const setT = (t: string) => { setText(t); props.onTextChange?.(t); setSel(null); };

  const chart = useMemo(() => {
    if (!res || !fit) return [];
    return res.bins.map((b, i) => {
      const lo = i === 0 ? -Infinity : b.from;
      const hi = i === res.bins.length - 1 ? Infinity : b.to;
      const p = (hi === Infinity ? 1 : fit.cdf(hi)) - (lo === -Infinity ? 0 : fit.cdf(lo));
      return { x: (b.from + b.to) / 2, gozlenen: b.count, beklenen: p * res.summary.n };
    });
  }, [res, fit]);

  return (
    <div className="input-analyzer">
      <div className="two-col">
        <section className="panel">
          <h3>Veri</h3>
          <p className="muted small">
            Gözlemlerinizi (ör. ölçülen varışlar arası süreler, işlem süreleri) yapıştırın: her satıra bir değer ya da boşluk,
            noktalı virgül, sekme ile ayrılmış. Excel'den kopyalanan sütun doğrudan yapıştırılabilir; ondalık virgül desteklenir.
          </p>
          <textarea className="mono data-area" rows={9} value={text} onChange={(e) => setT(e.target.value)} placeholder={'3,42\n5,10\n1,87\n…'} />
          <div className="row gap wrap">
            <span className="muted small">{data.length} değer okundu</span>
            <span className="spacer" />
            <label className="btn ghost sm file-btn">
              Dosyadan (.txt / .csv)
              <input type="file" accept=".txt,.csv,text/plain" onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) f.text().then(setT);
                e.target.value = '';
              }} />
            </label>
            <select className="sample-sel" value="" onChange={(e) => {
              if (!e.target.value) return;
              setT(generate(e.target.value, 300).map((v) => String(Number(v.toFixed(4))).replace('.', ',')).join('\n'));
            }}>
              <option value="">Örnek veri üret (300)…</option>
              {SAMPLES.map((s) => <option key={s.expr} value={s.expr}>{s.label}</option>)}
            </select>
            {text && <button className="btn ghost sm" onClick={() => setT('')}>Temizle</button>}
          </div>
        </section>
        <section className="panel">
          <h3>Veri özeti</h3>
          {res ? (
            <div className="tiles two">
              <Tile label="Gözlem sayısı" value={String(res.summary.n)} sub={res.summary.n < 50 ? 'Az veri: testler zayıf kalır' : undefined} />
              <Tile label="Ortalama" value={fmtNum(res.summary.mean, 4)} />
              <Tile label="Standart sapma" value={fmtNum(res.summary.sd, 4)} sub={`Değişkenlik katsayısı ${fmtNum(res.summary.sd / Math.abs(res.summary.mean), 3)}`} />
              <Tile label="En küçük / en büyük" value={`${fmtNum(res.summary.min, 3)} / ${fmtNum(res.summary.max, 3)}`} />
              <Tile label="Çarpıklık" value={fmtNum(res.summary.skewness, 3)} sub={Math.abs(res.summary.skewness) < 0.5 ? 'yaklaşık simetrik' : res.summary.skewness > 0 ? 'sağa çarpık' : 'sola çarpık'} />
              <Tile label="Veri tipi" value={res.summary.integer ? 'Tamsayı' : 'Sürekli'} />
            </div>
          ) : err ? <Callout tone="warn">{err}</Callout> : <p className="muted">Veri girildiğinde özet ve uydurma sonuçları burada görünür.</p>}
        </section>
      </div>

      {res && fit && (
        <>
          <div className={'verdict ' + (fit.accepted ? 'good' : 'warn')}>
            <div className="verdict-icon">{fit.accepted ? '✓' : '!'}</div>
            <div>
              <div className="verdict-title">
                {sel ? 'Seçili' : 'En iyi uyum (en küçük kare hata)'}: {fit.name} — <code className="expr-code">{fit.expr}</code>
              </div>
              <ul>
                <li>Ki-kare p = {pText(fit.chiSquare.p)} · Kolmogorov–Smirnov p = {pText(fit.ks.p)} · kare hata = {fmtNum(fit.squareError, 6)}</li>
                <li>{fit.accepted
                  ? 'p-değerleri 0,05\'ten büyük: veri bu dağılımdan gelmiş olabilir (reddedilemez).'
                  : 'En az bir test p < 0,05 veriyor: bu dağılım veriye iyi uymuyor. Diğer adaylara bakın veya veri sayısını artırın.'}</li>
              </ul>
              <div className="row gap no-print">
                {props.onUse && <button className="btn primary sm" onClick={() => props.onUse!(fit.expr)}>Bu ifadeyi modülde kullan</button>}
                <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(fit.expr)}>İfadeyi kopyala</button>
              </div>
            </div>
          </div>

          <h3>Histogram ve uydurulan dağılım</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={chart} margin={{ top: 8, right: 16, left: 4, bottom: 0 }} barCategoryGap={1}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="x" tickFormatter={(v) => fmtNum(v, 1)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={40} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `≈ ${fmtNum(Number(v), 3)}`} formatter={(v: number, n: string) => [fmtNum(v, 1), n]} />
                <Legend />
                <Bar isAnimationActive={false} dataKey="gozlenen" name="Gözlenen frekans" fill="var(--accent)" opacity={0.75} />
                <Line isAnimationActive={false} dataKey="beklenen" name={`Beklenen (${fit.name})`} stroke="var(--accent-2)" strokeWidth={2.5} dot={{ r: 2.5 }} type="monotone" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <h3>Aday dağılımlar</h3>
          <p className="muted small">Kare hataya göre sıralı (Arena'nın Fit All sıralaması). Bir satıra tıklayarak grafikte gösterin.</p>
          <div className="table-wrap">
            <table className="data fits">
              <thead><tr><th>#</th><th>Dağılım</th><th>Arena ifadesi</th><th>Kare hata</th><th>Ki-kare p</th><th>K-S p</th><th>%5 düzeyinde</th>{props.onUse && <th />}</tr></thead>
              <tbody>
                {res.fits.map((f, k) => (
                  <tr key={f.key} className={(f.key === fit.key ? 'best ' : '') + 'clickable'} onClick={() => setSel(f.key)}>
                    <td>{k + 1}</td>
                    <td><b>{f.name}</b></td>
                    <td><code>{f.expr}</code></td>
                    <td>{fmtNum(f.squareError, 6)}</td>
                    <td>{pText(f.chiSquare.p)}</td>
                    <td>{pText(f.ks.p)}</td>
                    <td>{f.accepted ? <span className="ok">✓ uygun</span> : <span className="no">✕ uygun değil</span>}</td>
                    {props.onUse && <td><button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); props.onUse!(f.expr); }}>Kullan</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.skipped.length > 0 && (
            <p className="muted small">Denenmeyenler: {res.skipped.map((s) => `${s.name} (${s.reason})`).join(' · ')}</p>
          )}
          <details className="method">
            <summary>Yöntem</summary>
            <ul>
              <li><b>Parametre kestirimi:</b> Normal, Üstel, Lognormal, Gamma, Weibull için en çok olabilirlik (MLE); Erlang'da k = Gamma şeklinin yuvarlanmışı; Beta momentler yöntemiyle [min, maks] aralığında; Üçgen ve Düzgün veri sınırlarından.</li>
              <li><b>Kare hata:</b> Σ (gözlenen göreli frekans − dağılımın sınıf olasılığı)²; yaklaşık √n eşit genişlikte sınıf.</li>
              <li><b>Ki-kare:</b> beklenen frekansı 5'ten küçük komşu sınıflar birleştirilir; serbestlik derecesi = sınıf − 1 − parametre sayısı.</li>
              <li><b>Kolmogorov–Smirnov:</b> D = maks |Fₙ(x) − F(x)|. Parametreler aynı veriden kestirildiği için p-değeri iyimserdir.</li>
              <li>p ≥ 0,05 "veri bu dağılımdan geliyor" demek değildir; "bu dağılım reddedilemez" demektir. Fiziksel anlamı uygun ve uyumu iyi olan dağılımı seçin.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

export function InputAnalyzerPage({ initial, onSave }: { initial?: { text: string }; onSave: SaveFn }) {
  const [text, setText] = useState(initial?.text ?? '');
  const data = useMemo(() => parseData(text), [text]);
  const best = useMemo(() => {
    try { return data.length >= 5 ? analyzeInput(data).fits[0] : null; } catch { return null; }
  }, [data]);
  return (
    <div className="page">
      <PageHead
        title="Girdi analizi (Input Analyzer)"
        sub="Gerçek sistemden topladığınız verilere en uygun olasılık dağılımını bulur ve benzetim modelinde kullanacağınız Arena ifadesini verir."
        actions={best && (
          <>
            <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>
            <button className="btn ghost" onClick={() => {
              const r = analyzeInput(data);
              exportTablesExcel('Girdi analizi.xlsx', [
                { name: 'Uyum', columns: ['Dağılım', 'İfade', 'Kare hata', 'Ki-kare p', 'K-S p', 'Uygun'],
                  rows: r.fits.map((f) => [f.name, f.expr, f.squareError, f.chiSquare.p, f.ks.p, f.accepted ? 'Evet' : 'Hayır']) },
                { name: 'Veri', columns: ['#', 'Değer'], rows: data.map((v, k) => [k + 1, v]) },
              ]);
            }}>Excel</button>
            <button className="btn" onClick={() => onSave('girdi-analizi', `Girdi analizi (${data.length} veri)`, `${best.name}: ${best.expr}`, { text })}>Arşive kaydet</button>
          </>
        )}
      />
      <InputAnalyzerPanel initialText={text} onTextChange={setText} />
      {!text && (
        <Callout title="Nasıl kullanılır?">
          <ol>
            <li>Sistemden en az 50 gözlem toplayın (ör. kronometreyle 100 müşterinin geliş aralıkları).</li>
            <li>Verileri yapıştırın veya "Örnek veri üret" ile bilinen bir dağılımdan deneme verisi oluşturun.</li>
            <li>En iyi uyan dağılımın ifadesini kopyalayın; model editöründeki ifade alanlarında <b>📊</b> düğmesiyle de doğrudan açabilirsiniz.</li>
          </ol>
        </Callout>
      )}
    </div>
  );
}
