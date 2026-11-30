import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ErrorBar, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SimModel, SimRunResult, StatGroup, StatRow } from '../../engine/des';
import { Callout, Tile } from '../components';
import { fmtNum, fmtPct, fmtTL } from '../format';
import { theoryFor } from './theory';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
const SERIES = ['var(--accent)', 'var(--accent-2)', '#7a5af5', 'var(--good)', 'var(--bad)', '#0e9aa7'];

export const unitLabel: Record<SimModel['run']['timeUnit'], string> = { saniye: 'sn', dakika: 'dk', saat: 'sa', gün: 'gün' };

export function fmtStat(r: Pick<StatRow, 'unit'>, v: number | null | undefined, tu: string) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  if (r.unit === 'oran') return fmtPct(v, 2);
  if (r.unit === 'para') return fmtTL(v);
  if (r.unit === 'zaman') return `${fmtNum(v, 3)} ${tu}`;
  return fmtNum(v, Math.abs(v) >= 100 ? 1 : 3);
}

const GROUPS: StatGroup[] = ['Sistem', 'Varlık', 'Kuyruk', 'Kaynak', 'Kullanıcı tanımlı'];
const GROUP_EN: Record<StatGroup, string> = { Sistem: 'System', Varlık: 'Entity', Kuyruk: 'Queue', Kaynak: 'Resource', 'Kullanıcı tanımlı': 'User Specified' };

export function DesReport({ model, res }: { model: SimModel; res: SimRunResult }) {
  const tu = unitLabel[model.run.timeUnit];
  const [showReps, setShowReps] = useState(false);
  const get = (stat: string, item: string) => res.rows.find((r) => r.stat === stat && r.item === item);
  const sysOut = get('Sistemden çıkan varlık', 'Sistem');
  const sysW = get('Ortalama sistemde kalma süresi', 'Sistem');
  const sysL = get('Ortalama WIP', 'Sistem');
  const theory = useMemo(() => theoryFor(model), [model]);
  const n = model.run.replications;

  // Kullanım %0–100 aralığındadır: güven aralığı bu sınırı aşmasın (önceden eksen "%100.0018…" gösteriyordu)
  const utilData = res.rows.filter((r) => r.stat === 'Anlık kullanım oranı').map((r) => {
    const v = Math.min(100, Math.max(0, r.mean * 100));
    const hw = (r.halfWidth ?? 0) * 100;
    return { name: r.item, v, hw: [Math.min(hw, v), Math.min(hw, 100 - v)] };
  });
  const waitData = res.rows.filter((r) => r.stat === 'Bekleme süresi' && r.group === 'Kuyruk').map((r) => ({ name: r.item.replace(/\.Queue$/, ''), v: r.mean, hw: r.halfWidth ?? 0 }));

  const traceQ = useMemo(() => {
    if (!res.trace) return [];
    const names = Object.keys(res.trace.queues);
    // Basamak grafiği için tüm değişim anlarını birleştir
    const pts: Record<string, number>[] = [];
    names.forEach((nm, k) => res.trace!.queues[nm].forEach(([t, v]) => pts.push({ t, ['q' + k]: v })));
    pts.sort((a, b) => a.t - b.t);
    const last: Record<string, number> = {};
    return pts.map((p) => {
      Object.assign(last, p);
      return { ...last };
    }).filter((_, k, arr) => arr.length < 3000 || k % Math.ceil(arr.length / 3000) === 0);
  }, [res.trace]);
  const qNames = res.trace ? Object.keys(res.trace.queues) : [];

  const warnings = res.warnings ?? [];
  return (
    <div className="des-report">
      {warnings.length > 0 && (
        <Callout tone="warn" title="Dikkat">
          <ul className="warn-list">{warnings.map((w, k) => <li key={k}>{w}</li>)}</ul>
        </Callout>
      )}
      <div className="tiles">
        <Tile label="Sistemden çıkan varlık" value={fmtStat({ unit: 'adet' }, sysOut?.mean, tu)} sub={sysOut?.halfWidth != null ? `± ${fmtNum(sysOut.halfWidth, 1)} (%95)` : 'tekrar ortalaması'} />
        <Tile label="Ortalama sistemde kalma" value={fmtStat({ unit: 'zaman' }, sysW?.mean, tu)} sub={sysW?.halfWidth != null ? `± ${fmtNum(sysW.halfWidth, 3)} ${tu}` : undefined} />
        <Tile label="Ortalama WIP (sistemdeki varlık)" value={fmtStat({ unit: 'adet' }, sysL?.mean, tu)} sub={sysL?.halfWidth != null ? `± ${fmtNum(sysL.halfWidth, 3)}` : undefined} />
        <Tile label="Çalışma" value={`${n} tekrar`} sub={`${res.totalEvents.toLocaleString('tr-TR')} olay · ${fmtNum(res.elapsedMs / 1000, 2)} sn`} />
      </div>

      {theory && model.run.warmup <= 0 && (
        <Callout tone="info" title="Teoriyle karşılaştırırken">
          Bu çalıştırmada ısınma süresi yok: sistem boş başlıyor ve tekrar uzunluğu sınırlı. Kuyruk teorisi ise sonsuz uzunlukta kararlı
          durumu varsayar; bu yüzden aşağıdaki farklar büyük çıkabilir. Kararlı durumla karşılaştırmak için Çalıştırma ayarlarında tekrar
          uzunluğunu artırın (ör. 100.000) ve ısınma süresi verin (ör. uzunluğun %5'i).
        </Callout>
      )}
      {theory && (
        <TheoryBox theory={theory} tu={tu} res={res} />
      )}

      <div className="two-col">
        {utilData.length > 0 && (
          <div>
            <h3>Kaynak kullanım oranları</h3>
            <div className="chart">
              <ResponsiveContainer width="100%" height={Math.max(160, utilData.length * 44 + 50)}>
                <BarChart data={utilData} layout="vertical" margin={{ top: 6, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke="var(--grid)" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} allowDataOverflow ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `%${Math.round(v)}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`%${fmtNum(v, 1)}`, 'Kullanım']} />
                  <Bar isAnimationActive={false} dataKey="v" fill="var(--accent)" radius={3}>
                    {n > 1 && <ErrorBar dataKey="hw" width={6} stroke="var(--text)" direction="x" />}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        {waitData.length > 0 && (
          <div>
            <h3>Ortalama kuyrukta bekleme ({tu})</h3>
            <div className="chart">
              <ResponsiveContainer width="100%" height={Math.max(160, waitData.length * 44 + 50)}>
                <BarChart data={waitData} layout="vertical" margin={{ top: 6, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke="var(--grid)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${fmtNum(v, 3)} ${tu}`, 'Bekleme']} />
                  <Bar isAnimationActive={false} dataKey="v" fill="var(--accent-2)" radius={3}>
                    {n > 1 && <ErrorBar dataKey="hw" width={6} stroke="var(--text)" direction="x" />}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
      {n > 1 && <p className="muted small">Çubuklardaki hata çizgileri %95 güven aralığıdır (yarı genişlik).</p>}

      {qNames.length > 0 && traceQ.length > 1 && (
        <>
          <h3>Kuyruk uzunluğu — 1. tekrar</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={traceQ} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} tickFormatter={(v) => fmtNum(v, 0)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={36} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `t = ${fmtNum(Number(v), 2)} ${tu}`} />
                <Legend />
                {qNames.map((nm, k) => (
                  <Line isAnimationActive={false} key={nm} type="stepAfter" dataKey={'q' + k} name={nm} stroke={SERIES[k % SERIES.length]} dot={false} strokeWidth={1.5} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <h2>Kategori özeti (Category Overview)</h2>
      <p className="muted small">
        Değerler {n} tekrarın ortalamasıdır. <b>Yarı genişlik</b> (Half Width), gerçek ortalamanın %95 olasılıkla
        içinde bulunduğu ± aralıktır; tek tekrarda hesaplanamaz. <b>En küçük / en büyük ortalama</b>, tekrar ortalamalarının uç değerleridir.
      </p>
      {GROUPS.map((g) => {
        const rows = res.rows.filter((r) => r.group === g);
        if (!rows.length) return null;
        return (
          <div key={g} className="report-group">
            <h3>{g} <span className="muted small">({GROUP_EN[g]})</span></h3>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>İstatistik</th><th>Öğe</th><th>Ortalama</th><th>Yarı genişlik</th><th>En küçük ort.</th><th>En büyük ort.</th></tr></thead>
                <tbody>
                  {rows.map((r, k) => (
                    <tr key={k}>
                      <td>{r.section !== 'Genel' && <span className="muted small">{r.section} · </span>}{r.stat}</td>
                      <td>{r.item}</td>
                      <td><b>{fmtStat(r, r.mean, tu)}</b></td>
                      <td>{r.halfWidth === null ? <span className="muted">(yetersiz)</span> : fmtStat(r, r.halfWidth, tu)}</td>
                      <td>{fmtStat(r, r.min, tu)}</td>
                      <td>{fmtStat(r, r.max, tu)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      <label className="toggle no-print">
        <input type="checkbox" checked={showReps} onChange={(e) => setShowReps(e.target.checked)} />
        <span>Tekrar bazında değerleri göster</span>
      </label>
      {showReps && (
        <div className="table-wrap tall">
          <table className="data">
            <thead>
              <tr><th>İstatistik</th><th>Öğe</th>{res.reps.map((_, k) => <th key={k}>T{k + 1}</th>)}</tr>
            </thead>
            <tbody>
              {res.rows.map((r, k) => (
                <tr key={k}><td>{r.stat}</td><td>{r.item}</td>{r.values.map((v, j) => <td key={j}>{fmtStat(r, v, tu)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {model.run.warmup <= 0 && (
        <Callout tone="info">
          Isınma süresi 0. Sistem boş başladığı için ilk dönem istatistikleri aşağı çekebilir; kararlı durum (uzun dönem) analizinde
          "Çalıştırma ayarları"ndan ısınma süresi girmeniz önerilir.
        </Callout>
      )}
    </div>
  );
}

function TheoryBox({ theory, tu, res }: { theory: NonNullable<ReturnType<typeof theoryFor>>; tu: string; res: SimRunResult }) {
  const m = theory.metrics;
  const sim = (stat: string, item: string) => res.rows.find((r) => r.stat === stat && r.item === item);
  const rows: { label: string; th: number; s?: StatRow; unit: 'zaman' | 'adet' | 'oran' }[] = [
    { label: 'Kuyrukta ortalama bekleme (Wq)', th: m.Wq, s: sim('Bekleme süresi', theory.queue), unit: 'zaman' },
    { label: 'Kuyrukta ortalama varlık (Lq)', th: m.Lq, s: sim('Bekleyen sayısı (ortalama)', theory.queue), unit: 'adet' },
    { label: 'Sistemde ortalama süre (W)', th: m.W, s: sim('Ortalama sistemde kalma süresi', 'Sistem'), unit: 'zaman' },
    { label: 'Sistemde ortalama varlık (L)', th: m.L, s: sim('Ortalama WIP', 'Sistem'), unit: 'adet' },
    { label: 'Kaynak kullanımı (ρ)', th: m.rho, s: sim('Anlık kullanım oranı', theory.resource), unit: 'oran' },
  ];
  return (
    <div className="theory-box">
      <h3>Kuyruk teorisiyle karşılaştırma — {m.model}</h3>
      {!m.stable ? (
        <Callout tone="warn">{m.note} Benzetimde kuyruk tekrar uzunluğu boyunca büyümeye devam eder.</Callout>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Ölçü</th><th>Teorik (kararlı durum)</th><th>Benzetim</th><th>%95 aralık</th><th>Fark</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const s = r.s;
                  const inCi = s && s.halfWidth !== null && Math.abs(s.mean - r.th) <= s.halfWidth;
                  return (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td>{fmtStat({ unit: r.unit }, r.th, tu)}</td>
                      <td><b>{s ? fmtStat({ unit: r.unit }, s.mean, tu) : '—'}</b></td>
                      <td>{s && s.halfWidth !== null ? `${fmtStat({ unit: r.unit }, s.mean - s.halfWidth, tu)} – ${fmtStat({ unit: r.unit }, s.mean + s.halfWidth, tu)}` : '—'}</td>
                      <td className={inCi ? '' : 'warn-text'}>{s ? `${fmtPct((s.mean - r.th) / r.th, 1)}${inCi ? ' ✓' : ''}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {theory.exact ? 'Kesin analitik çözüm.' : 'Varış veya hizmet üstel olmadığı için Allen–Cunneen yaklaşımı kullanıldı; küçük farklar beklenir.'}{' '}
            ✓ işareti teorik değerin benzetimin %95 güven aralığında olduğunu gösterir. Farklar büyükse tekrar uzunluğunu
            ve ısınma süresini artırın: teori sonsuz uzunlukta kararlı durumu varsayar.
          </p>
        </>
      )}
    </div>
  );
}
