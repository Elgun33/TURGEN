import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ahp, CriterionType, crispTfn, fuzzyAhp, fuzzyTopsis, RATING_SCALE, saatyToTfn, SAATY_LABELS, TFN, topsis, WEIGHT_SCALE,
} from '../../engine/fuzzy';
import type { SaveFn } from '../archive';
import { Callout, Field, NumInput, PageHead, Select, Tile } from '../components';
import { fmtNum, fmtPct, uid } from '../format';
import { exportTablesExcel } from '../report';
import { downloadJSON, pickJSON, usePersistent } from '../store';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 };
/** Maliyet ölçütlerinde puan ölçeğinin büyüklük karşılıkları (aynı üçgen sayılar) */
const MAGNITUDE = ['Çok düşük', 'Düşük', 'Orta-düşük', 'Orta', 'Orta-yüksek', 'Yüksek', 'Çok yüksek'];

export interface McdmProblem {
  id: string;
  name: string;
  description: string;
  criteria: { id: string; name: string; type: CriterionType }[];
  alternatives: { id: string; name: string }[];
  weighting: 'ahp' | 'bulanik-ahp' | 'dogrudan' | 'sozel';
  /** Tam karşılıklı Saaty matrisi */
  pairwise: number[][];
  direct: number[];
  lingWeights: string[];
  ranking: 'topsis' | 'bulanik-topsis';
  values: number[][];
  ratings: string[][];
  updatedAt: string;
}

export function useMcdmProblems() {
  return usePersistent<McdmProblem[]>('me.cka.v1', []);
}

function problem(name: string, description: string, criteria: [string, CriterionType][], alts: string[], pairUpper: number[][], values: number[][], ratings: string[][]): McdmProblem {
  const n = criteria.length;
  const pairwise = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : i < j ? pairUpper[i][j] : 1 / pairUpper[j][i])));
  return {
    id: uid(), name, description,
    criteria: criteria.map(([nm, type]) => ({ id: uid(), name: nm, type })),
    alternatives: alts.map((nm) => ({ id: uid(), name: nm })),
    weighting: 'bulanik-ahp', pairwise, direct: Array(n).fill(1 / n), lingWeights: Array(n).fill('O'),
    ranking: 'bulanik-topsis', values, ratings, updatedAt: new Date().toISOString(),
  };
}

const TEMPLATES = [
  {
    key: 'tedarikci', title: 'Tedarikçi seçimi', desc: '4 ölçüt (fiyat, kalite, teslim, servis), 3 tedarikçi.',
    build: () => problem(
      'Tedarikçi seçimi',
      'Fiyat ve teslim süresi maliyet (küçük iyi), kalite ve servis fayda (büyük iyi) ölçütleridir. Ağırlıklar bulanık AHP ile, sıralama bulanık TOPSIS ile bulunur.',
      [['Fiyat (₺/birim)', 'maliyet'], ['Kalite', 'fayda'], ['Teslim süresi (gün)', 'maliyet'], ['Satış sonrası servis', 'fayda']],
      ['Tedarikçi A', 'Tedarikçi B', 'Tedarikçi C'],
      [[1, 1 / 3, 2, 3], [0, 1, 4, 5], [0, 0, 1, 2], [0, 0, 0, 1]],
      [[120, 8, 10, 7], [100, 6, 7, 8], [140, 9, 14, 6]],
      // Fiyat ve teslim (maliyet) büyüklük olarak: B en ucuz/hızlı (Düşük), C en pahalı/yavaş (Yüksek)
      [['O', 'I', 'O', 'OI'], ['Z', 'O', 'Z', 'I'], ['I', 'CI', 'I', 'O']],
    ),
  },
  {
    key: 'makine', title: 'Makine seçimi', desc: 'Ekonomik ve teknik ölçütlerle 3 makine.',
    build: () => problem(
      'Makine seçimi',
      'Mühendislik ekonomisi modülünden gelen NPV ve geri ödeme süresi ile teknik ölçütler birlikte değerlendirilir.',
      [['NPV (bin ₺)', 'fayda'], ['Geri ödeme (yıl)', 'maliyet'], ['Arıza oranı (%)', 'maliyet'], ['Esneklik', 'fayda'], ['Enerji tüketimi', 'maliyet']],
      ['Makine X', 'Makine Y', 'Makine Z'],
      [[1, 3, 2, 5, 4], [0, 1, 1, 3, 2], [0, 0, 1, 3, 2], [0, 0, 0, 1, 1 / 2], [0, 0, 0, 0, 1]],
      [[2650, 5.3, 4, 7, 60], [3100, 6.1, 6, 5, 75], [1900, 4.2, 3, 8, 50]],
      // NPV ve esneklik fayda; geri ödeme, arıza oranı ve enerji maliyet (büyüklük olarak)
      [['I', 'O', 'OZ', 'OI', 'O'], ['CI', 'OI', 'OI', 'O', 'I'], ['O', 'OZ', 'Z', 'I', 'OZ']],
    ),
  },
] as const;

/* ───────── Liste ───────── */

export function McdmPage(props: { problems: McdmProblem[]; setProblems: (p: McdmProblem[]) => void; openId: string | null; setOpenId: (id: string | null) => void; onSave: SaveFn }) {
  const { problems, setProblems } = props;
  const open = problems.find((p) => p.id === props.openId);
  if (open) {
    return (
      <McdmEditor key={open.id} p={open} onBack={() => props.setOpenId(null)} onSave={props.onSave}
        onChange={(np) => setProblems(problems.map((x) => (x.id === np.id ? { ...np, updatedAt: new Date().toISOString() } : x)))} />
    );
  }
  return (
    <div className="page">
      <PageHead
        title="Bulanık çok ölçütlü karar verme"
        sub={<>Birden çok ölçüte göre alternatifleri sıralayın: ölçüt ağırlıkları <b>AHP / bulanık AHP</b> ile, sıralama <b>TOPSIS / bulanık TOPSIS</b> ile bulunur.</>}
      />
      <h2>Yeni problem</h2>
      <div className="cards">
        {TEMPLATES.map((t) => (
          <button key={t.key} className="card new" onClick={() => { const p = t.build(); setProblems([p, ...problems]); props.setOpenId(p.id); }}>
            <div className="card-title">+ {t.title}</div>
            <div className="muted small">{t.desc}</div>
          </button>
        ))}
        <button className="card new" onClick={() => {
          const p = problem('Yeni karar problemi', '', [['Ölçüt 1', 'fayda'], ['Ölçüt 2', 'fayda'], ['Ölçüt 3', 'maliyet']], ['Alternatif 1', 'Alternatif 2', 'Alternatif 3'],
            [[1, 1, 1], [0, 1, 1], [0, 0, 1]], [[1, 1, 1], [1, 1, 1], [1, 1, 1]], [['O', 'O', 'O'], ['O', 'O', 'O'], ['O', 'O', 'O']]);
          setProblems([p, ...problems]);
          props.setOpenId(p.id);
        }}>
          <div className="card-title">+ Boş problem</div>
          <div className="muted small">3 ölçüt, 3 alternatif.</div>
        </button>
      </div>
      <div className="row gap between">
        <h2>Problemlerim ({problems.length})</h2>
        <button className="btn ghost sm" onClick={() => pickJSON<McdmProblem>().then((p) => p && Array.isArray(p.criteria) && setProblems([{ ...p, id: uid() }, ...problems])).catch(() => {})}>Dosyadan yükle</button>
      </div>
      {problems.length === 0 && <Callout>Henüz problem yok. "Tedarikçi seçimi" klasik bir bulanık AHP–TOPSIS örneğidir.</Callout>}
      <div className="cards">
        {problems.map((p) => (
          <div key={p.id} className="card">
            <button className="card-main" onClick={() => props.setOpenId(p.id)}>
              <div className="card-title">{p.name}</div>
              <div className="muted small">{p.criteria.length} ölçüt · {p.alternatives.length} alternatif · {p.weighting === 'bulanik-ahp' ? 'Bulanık AHP' : p.weighting === 'ahp' ? 'AHP' : 'Doğrudan ağırlık'} + {p.ranking === 'bulanik-topsis' ? 'Bulanık TOPSIS' : 'TOPSIS'}</div>
            </button>
            <div className="card-actions">
              <button className="btn ghost sm" onClick={() => downloadJSON(`${p.name}.json`, p)}>Dosyaya</button>
              <button className="btn ghost sm" onClick={() => setProblems([{ ...structuredClone(p), id: uid(), name: p.name + ' (kopya)' }, ...problems])}>Kopyala</button>
              <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${p.name}" silinsin mi?`)) setProblems(problems.filter((x) => x.id !== p.id)); }}>Sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────── Hesap ───────── */

function computeAll(p: McdmProblem) {
  const types = p.criteria.map((c) => c.type);
  let crispW: number[];
  let fuzzyW: TFN[];
  let ahpRes: ReturnType<typeof ahp> | null = null;
  let fahpRes: ReturnType<typeof fuzzyAhp> | null = null;
  if (p.weighting === 'ahp') {
    ahpRes = ahp(p.pairwise);
    crispW = ahpRes.weights;
    fuzzyW = crispW.map(crispTfn);
  } else if (p.weighting === 'bulanik-ahp') {
    fahpRes = fuzzyAhp(p.pairwise.map((row) => row.map(saatyToTfn)));
    ahpRes = fahpRes.crisp;
    crispW = fahpRes.weights;
    fuzzyW = fahpRes.fuzzyWeights;
  } else if (p.weighting === 'sozel') {
    fuzzyW = p.lingWeights.map((k) => WEIGHT_SCALE.find((w) => w.key === k)?.tfn ?? [0.3, 0.5, 0.7]);
    const def = fuzzyW.map(([l, m, u]) => (l + m + u) / 3);
    const s = def.reduce((a, b) => a + b, 0) || 1;
    crispW = def.map((x) => x / s);
  } else {
    const s = p.direct.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    crispW = p.direct.map((x) => Math.max(0, x) / s);
    fuzzyW = crispW.map(crispTfn);
  }
  const crispRank = topsis(p.values, crispW, types);
  const ratings: TFN[][] = p.ratings.map((row) => row.map((k) => RATING_SCALE.find((r) => r.key === k)?.tfn ?? [3, 5, 7]));
  const fuzzyRank = fuzzyTopsis(ratings, fuzzyW, types);
  return { crispW, fuzzyW, ahpRes, fahpRes, crispRank, fuzzyRank };
}

/* ───────── Editör ───────── */

const SAATY_OPTIONS = [9, 8, 7, 6, 5, 4, 3, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 6, 1 / 7, 1 / 8, 1 / 9];
const saatyText = (v: number) => (v >= 1 ? String(Math.round(v)) : `1/${Math.round(1 / v)}`);

function McdmEditor({ p, onChange, onBack, onSave }: { p: McdmProblem; onChange: (p: McdmProblem) => void; onBack: () => void; onSave: SaveFn }) {
  const [step, setStep] = useState<'olcutler' | 'agirlik' | 'degerlendirme' | 'sonuc'>('olcutler');
  const r = useMemo(() => computeAll(p), [p]);
  const n = p.criteria.length;
  const rank = p.ranking === 'topsis' ? r.crispRank : r.fuzzyRank;
  const best = rank.rank.indexOf(1);

  const addCriterion = () => onChange({
    ...p,
    criteria: [...p.criteria, { id: uid(), name: `Ölçüt ${n + 1}`, type: 'fayda' }],
    pairwise: [...p.pairwise.map((row) => [...row, 1]), [...Array(n).fill(1), 1]],
    direct: [...p.direct, 1 / (n + 1)],
    lingWeights: [...p.lingWeights, 'O'],
    values: p.values.map((row) => [...row, 1]),
    ratings: p.ratings.map((row) => [...row, 'O']),
  });
  const removeCriterion = (j: number) => onChange({
    ...p,
    criteria: p.criteria.filter((_, k) => k !== j),
    pairwise: p.pairwise.filter((_, k) => k !== j).map((row) => row.filter((_, k) => k !== j)),
    direct: p.direct.filter((_, k) => k !== j),
    lingWeights: p.lingWeights.filter((_, k) => k !== j),
    values: p.values.map((row) => row.filter((_, k) => k !== j)),
    ratings: p.ratings.map((row) => row.filter((_, k) => k !== j)),
  });
  const addAlt = () => onChange({ ...p, alternatives: [...p.alternatives, { id: uid(), name: `Alternatif ${p.alternatives.length + 1}` }], values: [...p.values, Array(n).fill(1)], ratings: [...p.ratings, Array(n).fill('O')] });
  const removeAlt = (i: number) => onChange({ ...p, alternatives: p.alternatives.filter((_, k) => k !== i), values: p.values.filter((_, k) => k !== i), ratings: p.ratings.filter((_, k) => k !== i) });
  const setPair = (i: number, j: number, v: number) => onChange({
    ...p, pairwise: p.pairwise.map((row, a) => row.map((x, b) => (a === i && b === j ? v : a === j && b === i ? 1 / v : x))),
  });

  const exportExcel = () => exportTablesExcel(`${p.name} - karar.xlsx`, [
    {
      name: 'Ağırlıklar', columns: ['Ölçüt', 'Tür', 'Ağırlık', 'Bulanık l', 'Bulanık m', 'Bulanık u'],
      rows: p.criteria.map((c, j) => [c.name, c.type, r.crispW[j], r.fuzzyW[j][0], r.fuzzyW[j][1], r.fuzzyW[j][2]]),
    },
    {
      name: 'Sıralama', columns: ['Alternatif', 'Yakınlık katsayısı', 'd+', 'd-', 'Sıra'],
      rows: p.alternatives.map((a, i) => [a.name, rank.closeness[i], rank.dPlus[i], rank.dMinus[i], rank.rank[i]]),
    },
    ...(p.weighting === 'ahp' || p.weighting === 'bulanik-ahp'
      ? [{ name: 'İkili karşılaştırma', columns: ['', ...p.criteria.map((c) => c.name)], rows: p.criteria.map((c, i) => [c.name, ...p.pairwise[i]]) }]
      : []),
  ]);

  return (
    <div className="page mcdm">
      <div className="editor-head">
        <button className="btn ghost sm no-print" onClick={onBack}>← Problemler</button>
        <input className="title-input" value={p.name} onChange={(e) => onChange({ ...p, name: e.target.value })} aria-label="Problem adı" />
        <span className="spacer" />
        <div className="row gap no-print">
          {step === 'sonuc' && <button className="btn ghost" onClick={() => window.print()}>PDF rapor</button>}
          <button className="btn ghost" onClick={exportExcel}>Excel</button>
          <button className="btn" onClick={() => onSave('karar', p.name, `En iyi: ${p.alternatives[best]?.name ?? '—'} (C = ${fmtNum(rank.closeness[best], 3)})`, p)}>Arşive kaydet</button>
        </div>
      </div>
      <ol className="stepper">
        {([['olcutler', 'Ölçütler ve alternatifler'], ['agirlik', 'Ölçüt ağırlıkları'], ['degerlendirme', 'Değerlendirme'], ['sonuc', 'Sonuç']] as const).map(([k, l], i) => (
          <li key={k} className={step === k ? 'active' : ''}>
            <button onClick={() => setStep(k)}><span className="step-no">{i + 1}</span><span className="step-label">{l}</span></button>
          </li>
        ))}
      </ol>

      {step === 'olcutler' && (
        <div className="two-col">
          <section className="panel">
            <h2>Ölçütler</h2>
            <p className="muted small">Fayda: büyük değer iyi (kalite, NPV). Maliyet: küçük değer iyi (fiyat, süre, risk).</p>
            {p.criteria.map((c, j) => (
              <div key={c.id} className="row gap list-row">
                <input value={c.name} onChange={(e) => onChange({ ...p, criteria: p.criteria.map((x, k) => (k === j ? { ...x, name: e.target.value } : x)) })} />
                <Select value={c.type} onChange={(v) => onChange({ ...p, criteria: p.criteria.map((x, k) => (k === j ? { ...x, type: v } : x)) })}
                  options={[{ value: 'fayda', label: 'Fayda ↑' }, { value: 'maliyet', label: 'Maliyet ↓' }]} />
                <button className="btn icon" disabled={n <= 2} onClick={() => removeCriterion(j)}>✕</button>
              </div>
            ))}
            <button className="btn ghost sm" onClick={addCriterion}>+ Ölçüt ekle</button>
          </section>
          <section className="panel">
            <h2>Alternatifler</h2>
            {p.alternatives.map((a, i) => (
              <div key={a.id} className="row gap list-row">
                <input value={a.name} onChange={(e) => onChange({ ...p, alternatives: p.alternatives.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} />
                <button className="btn icon" disabled={p.alternatives.length <= 2} onClick={() => removeAlt(i)}>✕</button>
              </div>
            ))}
            <button className="btn ghost sm" onClick={addAlt}>+ Alternatif ekle</button>
            <Field label="Açıklama" wide><textarea rows={3} value={p.description} onChange={(e) => onChange({ ...p, description: e.target.value })} /></Field>
          </section>
        </div>
      )}

      {step === 'agirlik' && (
        <>
          <section className="panel">
            <Field label="Ağırlıklandırma yöntemi">
              <Select value={p.weighting} onChange={(v) => onChange({ ...p, weighting: v })} options={[
                { value: 'bulanik-ahp', label: 'Bulanık AHP (Buckley) — ikili karşılaştırma, belirsizlik payıyla' },
                { value: 'ahp', label: 'AHP (Saaty) — ikili karşılaştırma' },
                { value: 'sozel', label: 'Sözel önem (Chen) — her ölçüte doğrudan "yüksek/orta…"' },
                { value: 'dogrudan', label: 'Doğrudan sayısal ağırlık' },
              ]} />
            </Field>
          </section>
          {(p.weighting === 'ahp' || p.weighting === 'bulanik-ahp') && (
            <section className="panel">
              <h2>İkili karşılaştırmalar</h2>
              <p className="muted small">Her satırda soldaki ölçüt sağdakine göre ne kadar önemli? (1 = eşit, 9 = kesinlikle daha önemli; ters yönde 1/3, 1/5…)</p>
              <div className="pairs">
                {p.criteria.flatMap((ci, i) => p.criteria.slice(i + 1).map((cj, dj) => {
                  const j = i + 1 + dj;
                  const v = p.pairwise[i][j];
                  return (
                    <div key={`${i}-${j}`} className="pair-row">
                      <span className={'pair-name' + (v > 1 ? ' strong' : '')}>{ci.name}</span>
                      <select value={saatyText(v)} onChange={(e) => {
                        const t = e.target.value;
                        setPair(i, j, t.startsWith('1/') ? 1 / Number(t.slice(2)) : Number(t));
                      }}>
                        {SAATY_OPTIONS.map((o) => (
                          <option key={saatyText(o)} value={saatyText(o)}>
                            {saatyText(o)} — {o === 1 ? 'eşit' : o > 1 ? `soldaki: ${SAATY_LABELS[Math.round(o)].toLowerCase()}` : `sağdaki: ${SAATY_LABELS[Math.round(1 / o)].toLowerCase()}`}
                          </option>
                        ))}
                      </select>
                      <span className={'pair-name' + (v < 1 ? ' strong' : '')}>{cj.name}</span>
                    </div>
                  );
                }))}
              </div>
              {r.ahpRes && (
                <div className={'verdict ' + (r.ahpRes.consistent ? 'good' : 'bad')} style={{ marginTop: 12 }}>
                  <div className="verdict-icon">{r.ahpRes.consistent ? '✓' : '!'}</div>
                  <div>
                    <div className="verdict-title">Tutarlılık oranı CR = {r.ahpRes.cr === null ? '— (n ≤ 2)' : fmtNum(r.ahpRes.cr, 4)} {r.ahpRes.consistent ? '(< 0,10: tutarlı)' : '(≥ 0,10: tutarsız)'}</div>
                    <ul>
                      <li>λmax = {fmtNum(r.ahpRes.lambdaMax, 4)}, CI = {fmtNum(r.ahpRes.ci, 4)}, RI({n}) = {fmtNum(r.ahpRes.ri, 2)}{p.weighting === 'bulanik-ahp' ? ' (orta değer matrisinden)' : ''}</li>
                      {!r.ahpRes.consistent && <li>Karşılaştırmalarınız birbiriyle çelişiyor (ör. A &gt; B, B &gt; C ama C &gt; A). Bazı değerleri gözden geçirin.</li>}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}
          {p.weighting === 'sozel' && (
            <section className="panel">
              <h2>Sözel önem dereceleri</h2>
              <div className="grid">
                {p.criteria.map((c, j) => (
                  <Field key={c.id} label={c.name}>
                    <Select value={p.lingWeights[j]} onChange={(v) => onChange({ ...p, lingWeights: p.lingWeights.map((x, k) => (k === j ? v : x)) })}
                      options={WEIGHT_SCALE.map((w) => ({ value: w.key, label: `${w.label} (${w.tfn.join(', ')})` }))} />
                  </Field>
                ))}
              </div>
            </section>
          )}
          {p.weighting === 'dogrudan' && (
            <section className="panel">
              <h2>Sayısal ağırlıklar</h2>
              <p className="muted small">Herhangi bir ölçekte girin; toplam 1 olacak şekilde normalleştirilir.</p>
              <div className="grid">
                {p.criteria.map((c, j) => (
                  <Field key={c.id} label={c.name} help={`Normalleştirilmiş: ${fmtPct(r.crispW[j], 1)}`}>
                    <NumInput value={p.direct[j]} digits={3} min={0} onChange={(v) => onChange({ ...p, direct: p.direct.map((x, k) => (k === j ? v : x)) })} />
                  </Field>
                ))}
              </div>
            </section>
          )}
          <WeightsTable p={p} r={r} />
        </>
      )}

      {step === 'degerlendirme' && (
        <section className="panel">
          <Field label="Sıralama yöntemi">
            <Select value={p.ranking} onChange={(v) => onChange({ ...p, ranking: v })} options={[
              { value: 'bulanik-topsis', label: 'Bulanık TOPSIS (Chen 2000) — sözel puanlar' },
              { value: 'topsis', label: 'TOPSIS — sayısal değerler' },
            ]} />
          </Field>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data edit">
              <thead>
                <tr><th>Alternatif</th>{p.criteria.map((c) => <th key={c.id}>{c.name} <span className="muted small">{c.type === 'fayda' ? '↑' : '↓'}</span></th>)}</tr>
              </thead>
              <tbody>
                {p.alternatives.map((a, i) => (
                  <tr key={a.id}>
                    <td><b>{a.name}</b></td>
                    {p.criteria.map((c, j) => (
                      <td key={c.id}>
                        {p.ranking === 'topsis'
                          ? <NumInput value={p.values[i][j]} digits={2} width={110} onChange={(v) => onChange({ ...p, values: p.values.map((row, a2) => (a2 === i ? row.map((x, b) => (b === j ? v : x)) : row)) })} />
                          : (
                            <select value={p.ratings[i][j]} onChange={(e) => onChange({ ...p, ratings: p.ratings.map((row, a2) => (a2 === i ? row.map((x, b) => (b === j ? e.target.value : x)) : row)) })}>
                              {RATING_SCALE.map((s, k) => <option key={s.key} value={s.key}>{c.type === 'maliyet' ? MAGNITUDE[k] : s.label}</option>)}
                            </select>
                          )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.ranking === 'bulanik-topsis' && (
            <p className="muted small">
              Fayda ölçütlerinde puan: {RATING_SCALE.map((s) => `${s.label} (${s.tfn.join(', ')})`).join(' · ')}.
              Maliyet ölçütlerinde aynı sayılar büyüklüğü ifade eder ({MAGNITUDE.join(', ')}); örneğin fiyat için "Yüksek" seçin,
              program küçük değeri tercih edilen olarak değerlendirir.
            </p>
          )}
        </section>
      )}

      {step === 'sonuc' && (
        <>
          <div className="verdict good">
            <div className="verdict-icon">★</div>
            <div>
              <div className="verdict-title">En iyi alternatif: {p.alternatives[best]?.name} (yakınlık katsayısı {fmtNum(rank.closeness[best], 4)})</div>
              <ul>
                <li>Yöntem: {p.weighting === 'bulanik-ahp' ? 'Bulanık AHP' : p.weighting === 'ahp' ? 'AHP' : p.weighting === 'sozel' ? 'Sözel önem' : 'Doğrudan ağırlık'} + {p.ranking === 'bulanik-topsis' ? 'Bulanık TOPSIS' : 'TOPSIS'}</li>
                <li>Yakınlık katsayısı 1'e ne kadar yakınsa alternatif ideal çözüme o kadar yakın, en kötü çözüme o kadar uzaktır.</li>
                {p.ranking === 'bulanik-topsis' && <li>Bulanık TOPSIS'te ideal nokta (1, 1, 1) olduğundan katsayılar genellikle 0,5'in altında çıkar; karşılaştırmada önemli olan sıralamadır.</li>}
                {r.ahpRes && !r.ahpRes.consistent && <li className="warn-text">Uyarı: ikili karşılaştırmalar tutarsız (CR ≥ 0,10); sonuçlar güvenilir değil.</li>}
              </ul>
            </div>
          </div>
          <div className="two-col">
            <div>
              <h3>Sıralama</h3>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Sıra</th><th>Alternatif</th><th>Yakınlık (C)</th><th>d⁺ (ideale uzaklık)</th><th>d⁻ (en kötüye uzaklık)</th></tr></thead>
                  <tbody>
                    {p.alternatives.map((a, i) => ({ a, i })).sort((x, y) => rank.rank[x.i] - rank.rank[y.i]).map(({ a, i }) => (
                      <tr key={a.id} className={rank.rank[i] === 1 ? 'best' : ''}>
                        <td><b>{rank.rank[i]}</b></td><td>{a.name}</td><td><b>{fmtNum(rank.closeness[i], 4)}</b></td><td>{fmtNum(rank.dPlus[i], 4)}</td><td>{fmtNum(rank.dMinus[i], 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h3>Yakınlık katsayıları</h3>
              <div className="chart">
                <ResponsiveContainer width="100%" height={Math.max(180, p.alternatives.length * 44 + 40)}>
                  <BarChart data={p.alternatives.map((a, i) => ({ name: a.name, c: rank.closeness[i] }))} layout="vertical" margin={{ top: 6, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--grid)" horizontal={false} />
                    <XAxis type="number" domain={[0, 1]} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={120} tick={{ fill: 'var(--text)', fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [fmtNum(v, 4), 'C']} />
                    <Bar isAnimationActive={false} dataKey="c" radius={3}>
                      {p.alternatives.map((_, i) => <Cell key={i} fill={rank.rank[i] === 1 ? 'var(--good)' : 'var(--accent)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <WeightsTable p={p} r={r} />
          <details className="method">
            <summary>Yöntem ve formüller</summary>
            <ul>
              <li><b>AHP:</b> ağırlıklar ikili karşılaştırma matrisinin en büyük özdeğerine ait özvektördür; CR = [(λmax − n)/(n − 1)] / RI(n).</li>
              <li><b>Bulanık AHP (Buckley):</b> Saaty değerleri üçgen bulanık sayılara çevrilir (3 → (2, 3, 4)); bulanık geometrik ortalama r̃ᵢ, w̃ᵢ = r̃ᵢ ⊗ (Σr̃)⁻¹, ağırlık = (l + m + u)/3 normalleştirilmiş.</li>
              <li><b>TOPSIS:</b> vektör normalleştirme, ağırlıklandırma, ideal (A⁺) ve ideal olmayan (A⁻) çözüme Öklid uzaklıkları, C = d⁻/(d⁺ + d⁻).</li>
              <li><b>Bulanık TOPSIS (Chen 2000):</b> fayda r̃ = x̃/u*, maliyet r̃ = l⁻/x̃; ṽ = r̃ ⊗ w̃; FPIS = (1, 1, 1), FNIS = (0, 0, 0); köşe uzaklığı d = √(⅓Σ(aₖ − bₖ)²).</li>
            </ul>
          </details>
        </>
      )}

      <div className="step-nav no-print">
        {step !== 'olcutler' && <button className="btn ghost" onClick={() => setStep(step === 'sonuc' ? 'degerlendirme' : step === 'degerlendirme' ? 'agirlik' : 'olcutler')}>← Geri</button>}
        <span className="spacer" />
        {step !== 'sonuc' && <button className="btn primary" onClick={() => setStep(step === 'olcutler' ? 'agirlik' : step === 'agirlik' ? 'degerlendirme' : 'sonuc')}>{step === 'degerlendirme' ? 'Sonucu gör →' : 'İleri →'}</button>}
      </div>
    </div>
  );
}

function WeightsTable({ p, r }: { p: McdmProblem; r: ReturnType<typeof computeAll> }) {
  const fuzzy = p.weighting === 'bulanik-ahp' || p.weighting === 'sozel';
  return (
    <section className="panel" style={{ marginTop: 14 }}>
      <h3>Ölçüt ağırlıkları</h3>
      <div className="tiles">
        {p.criteria.map((c, j) => (
          <Tile key={c.id} label={`${c.name} ${c.type === 'fayda' ? '↑' : '↓'}`} value={fmtPct(r.crispW[j], 1)}
            sub={fuzzy ? `Bulanık: (${r.fuzzyW[j].map((x) => fmtNum(x, 3)).join(' ; ')})` : undefined} />
        ))}
      </div>
    </section>
  );
}
