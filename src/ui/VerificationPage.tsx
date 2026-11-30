import { useMemo, useState } from 'react';
import type { SimModel } from '../engine/des';
import type { Project } from '../engine';
import { CaseResult, Check, runCase, VERIFICATION_CASES, VerificationCase } from '../engine/verification';
import { APP_VERSION } from './archive';
import { Callout, PageHead } from './components';
import { fmtNum, fmtPct, fmtTL } from './format';
import { exportTablesExcel } from './report';

function fmt(c: Pick<Check, 'format'>, v: number) {
  if (!isFinite(v)) return '—';
  switch (c.format) {
    case 'tl': return fmtTL(v, true);
    case 'pct': return fmtPct(v, 4);
    case 'sure': return `${fmtNum(v, 4)} dk`;
    default: return fmtNum(v, Math.abs(v) >= 100 ? 2 : 6);
  }
}

function tolText(c: Check) {
  if (c.tolKind === 'rel') return `±%${fmtNum(c.tol * 100, 0)}`;
  if (c.tol === 0) return 'tam eşit';
  return `± ${c.format === 'pct' ? fmtPct(c.tol, 4) : fmtNum(c.tol, c.tol < 0.001 ? 9 : 4)}`;
}

export function VerificationPage(props: { onOpenProject: (p: Project) => void; onOpenSimModel: (m: SimModel) => void }) {
  const [results, setResults] = useState<Record<string, CaseResult>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [ranAt, setRanAt] = useState<Date | null>(null);
  const groups = useMemo(() => {
    const g = new Map<string, VerificationCase[]>();
    VERIFICATION_CASES.forEach((c) => g.set(c.module, [...(g.get(c.module) ?? []), c]));
    return [...g.entries()];
  }, []);

  const done = Object.values(results);
  const passed = done.filter((r) => r.pass).length;
  const checks = done.reduce((a, r) => a + r.checks.length, 0);
  const checksPassed = done.reduce((a, r) => a + r.checks.filter((x) => x.pass).length, 0);
  const allDone = done.length === VERIFICATION_CASES.length;

  const runAll = async () => {
    const out: Record<string, CaseResult> = {};
    for (const c of VERIFICATION_CASES) {
      setRunning(c.id);
      await new Promise((r) => setTimeout(r, 15)); // ekranın güncellenmesine izin ver
      out[c.id] = runCase(c);
      setResults({ ...out });
    }
    setRunning(null);
    setRanAt(new Date());
  };
  const runOne = async (c: VerificationCase) => {
    setRunning(c.id);
    await new Promise((r) => setTimeout(r, 15));
    setResults((prev) => ({ ...prev, [c.id]: runCase(c) }));
    setRunning(null);
  };

  const exportExcel = () =>
    exportTablesExcel(`Doğrulama raporu ${new Date().toISOString().slice(0, 10)}.xlsx`, [
      {
        name: 'Özet',
        columns: ['Bilgi', 'Değer'],
        rows: [
          ['Program sürümü', APP_VERSION],
          ['Çalıştırma zamanı', (ranAt ?? new Date()).toLocaleString('tr-TR')],
          ['Geçen örnek', `${passed} / ${VERIFICATION_CASES.length}`],
          ['Geçen kontrol', `${checksPassed} / ${checks}`],
        ],
      },
      {
        name: 'Kontroller',
        columns: ['Modül', 'Örnek', 'Ölçü', 'Beklenen', 'Bulunan', 'Fark', 'Tolerans', 'Sonuç', 'Beklenen değerin kaynağı', 'Girdiler'],
        rows: VERIFICATION_CASES.flatMap((c) =>
          (results[c.id]?.checks ?? []).map((x) => [
            c.module, c.title, x.label, x.expected, x.actual, x.actual - x.expected, tolText(x), x.pass ? 'GEÇTİ' : 'KALDI', c.source, c.inputs,
          ]),
        ),
        formats: [undefined, undefined, undefined, '0.000000', '0.000000', '0.000000000'],
      },
    ]);

  return (
    <div className="page verification">
      <PageHead
        title="Doğrulama merkezi"
        sub={<>
          Programın hesaplarını, sonucu <b>bağımsız bir kaynaktan</b> bilinen örneklerle denetler: Excel fonksiyon belgeleri,
          ders kitabı faktör tabloları, elle hesap ve kuyruk teorisi formülleri. Beklenen değerler programın kendisinden değil bu kaynaklardan gelir.
        </>}
        actions={
          <>
            {allDone && <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>}
            {allDone && <button className="btn ghost" onClick={exportExcel}>Excel</button>}
            <button className="btn primary" onClick={runAll} disabled={running !== null}>
              {running ? 'Çalışıyor…' : done.length ? '▶ Tümünü yeniden çalıştır' : '▶ Tümünü çalıştır'}
            </button>
          </>
        }
      />

      {done.length > 0 && (
        <div className={'verdict ' + (passed === done.length ? 'good' : 'bad')}>
          <div className="verdict-icon">{passed === done.length ? '✓' : '✕'}</div>
          <div>
            <div className="verdict-title">
              {done.length} örnekten {passed} tanesi geçti · {checks} kontrolden {checksPassed} tanesi geçti
              {!allDone && ` (${VERIFICATION_CASES.length - done.length} örnek bekliyor)`}
            </div>
            <ul>
              {ranAt && <li>Çalıştırma: {ranAt.toLocaleString('tr-TR')} · program sürümü {APP_VERSION}</li>}
              <li>Her kontrol, bulunan değerin beklenen değere tolerans içinde eşit olmasını ister. Kesin hesaplarda tolerans kuruş/milyonda bir düzeyindedir.</li>
              <li><b>İstatistiksel</b> etiketli benzetim örnekleri rastgele sayıya dayanır; teorik değere %2–10 tolerans tanınır.</li>
            </ul>
          </div>
        </div>
      )}
      {done.length === 0 && (
        <Callout>
          "Tümünü çalıştır" düğmesine basın; {VERIFICATION_CASES.length} örnek birkaç saniyede tamamlanır.
          Aynı örnekler geliştirme sırasında <code>npm test</code> ile de otomatik çalışır.
        </Callout>
      )}

      {groups.map(([module, cases]) => (
        <section key={module} className="v-group">
          <h2>{module}</h2>
          {cases.map((c) => {
            const r = results[c.id];
            return (
              <div key={c.id} className={'v-case' + (r ? (r.pass ? ' pass' : ' fail') : '')}>
                <div className="v-head">
                  <span className={'v-badge' + (r ? (r.pass ? ' pass' : ' fail') : '')}>
                    {running === c.id ? '…' : r ? (r.pass ? '✓ Geçti' : '✕ Kaldı') : 'Bekliyor'}
                  </span>
                  <h3>{c.title}</h3>
                  {c.stochastic && <span className="v-tag">istatistiksel</span>}
                  <span className="spacer" />
                  <div className="row gap no-print">
                    {c.project && <button className="btn ghost sm" onClick={() => props.onOpenProject(c.project!())}>Programda aç</button>}
                    {c.simModel && <button className="btn ghost sm" onClick={() => props.onOpenSimModel(c.simModel!())}>Modeli aç</button>}
                    <button className="btn ghost sm" onClick={() => runOne(c)} disabled={running !== null}>Çalıştır</button>
                  </div>
                </div>
                <div className="v-meta">
                  <div><span className="muted small">Girdiler:</span> {c.inputs}</div>
                  <div><span className="muted small">Beklenen değerin kaynağı:</span> {c.source}</div>
                </div>
                {r?.error && <Callout tone="bad">Hata: {r.error}</Callout>}
                {r && r.checks.length > 0 && (
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>Ölçü</th><th>Beklenen</th><th>Bulunan</th><th>Fark</th><th>Tolerans</th><th>Sonuç</th></tr></thead>
                      <tbody>
                        {r.checks.map((x) => (
                          <tr key={x.label} className={x.pass ? '' : 'v-row-fail'}>
                            <td>{x.label}</td>
                            <td>{fmt(x, x.expected)}</td>
                            <td><b>{fmt(x, x.actual)}</b></td>
                            <td>{x.tolKind === 'rel' && x.expected !== 0 ? fmtPct((x.actual - x.expected) / x.expected, 2) : fmtNum(x.actual - x.expected, 6)}</td>
                            <td className="muted">{tolText(x)}</td>
                            <td>{x.pass ? <span className="ok">✓</span> : <span className="no">✕</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
