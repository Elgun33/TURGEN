import { useMemo, useState } from 'react';
import { chain, create, dispose, ggc, mg1, mm1k, mmc, process, QueueMetrics, SimModel } from '../../engine/des';
import { Callout, Field, NumInput, PageHead, Select, Tile } from '../components';
import { fmtNum, fmtPct } from '../format';

type Kind = 'mmc' | 'mg1' | 'md1' | 'mm1k' | 'ggc';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'mmc', label: 'M/M/c — üstel varış ve hizmet, c sunucu' },
  { value: 'mg1', label: 'M/G/1 — genel hizmet süresi (Pollaczek–Khinchine)' },
  { value: 'md1', label: 'M/D/1 — sabit hizmet süresi' },
  { value: 'mm1k', label: 'M/M/1/K — sonlu kapasiteli sistem' },
  { value: 'ggc', label: 'G/G/c — genel (Allen–Cunneen yaklaşımı)' },
];

export function QueueCalcPage({ onBuildModel }: { onBuildModel: (m: SimModel) => void }) {
  const [kind, setKind] = useState<Kind>('mmc');
  const [ia, setIa] = useState(3);
  const [st, setSt] = useState(5);
  const [c, setC] = useState(2);
  const [sd, setSd] = useState(2);
  const [K, setK] = useState(10);
  const [ca2, setCa2] = useState(1);
  const [cs2, setCs2] = useState(0.5);
  const lambda = 1 / ia;
  const mu = 1 / st;

  const r: QueueMetrics = useMemo(() => {
    switch (kind) {
      case 'mmc': return mmc(lambda, mu, c);
      case 'mg1': return mg1(lambda, st, sd);
      case 'md1': return mg1(lambda, st, 0);
      case 'mm1k': return mm1k(lambda, mu, K);
      case 'ggc': return ggc(lambda, mu, c, ca2, cs2);
    }
  }, [kind, lambda, mu, c, st, sd, K, ca2, cs2]);

  const servers = kind === 'mmc' || kind === 'ggc' ? c : 1;
  const canBuild = kind === 'mmc' || kind === 'md1' || kind === 'mg1';

  const build = () => {
    const service = kind === 'mmc' ? `EXPO(${st})` : kind === 'md1' ? `${st}` : `NORM(${st},${sd})`;
    const cr = create({ name: 'Geliş', entityType: 'Müşteri', interarrival: `EXPO(${ia})` });
    const p = process({ name: 'Hizmet', resources: [{ resource: 'Sunucu', quantity: 1 }], delay: service });
    const d = dispose('Çıkış');
    const len = Math.max(10000, Math.round(ia * 20000));
    onBuildModel({
      id: 's' + Math.random().toString(36).slice(2, 10),
      name: `${r.model} benzetimi`,
      description: `Kuyruk teorisi sekmesinden oluşturuldu: ortalama varışlar arası ${ia}, ortalama hizmet ${st}, ${servers} sunucu.`,
      modules: chain(cr, p, d),
      resources: [{ id: 'r1', name: 'Sunucu', capacity: servers, busyCost: 0, idleCost: 0 }],
      variables: [],
      run: { replications: 10, length: len, warmup: Math.round(len / 10), timeUnit: 'dakika', seed: 12345 },
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="page">
      <PageHead
        title="Kuyruk teorisi"
        sub="Analitik formüllerle kararlı durum performansı. Benzetim sonuçlarınızı doğrulamak ve sezgi kazanmak için kullanın."
      />
      <div className="two-col">
        <section className="panel">
          <Field label="Model">
            <Select value={kind} onChange={setKind} options={KINDS} />
          </Field>
          <div className="grid">
            <Field label="Ortalama varışlar arası süre (1/λ)" help={`λ = ${fmtNum(lambda, 4)} varlık / zaman birimi`}>
              <NumInput value={ia} digits={3} min={0.0001} onChange={setIa} />
            </Field>
            <Field label="Ortalama hizmet süresi (1/μ)" help={`μ = ${fmtNum(mu, 4)} / zaman birimi (sunucu başına)`}>
              <NumInput value={st} digits={3} min={0.0001} onChange={setSt} />
            </Field>
            {(kind === 'mmc' || kind === 'ggc') && <Field label="Sunucu sayısı (c)"><NumInput value={c} min={1} max={200} onChange={(v) => setC(Math.max(1, Math.round(v)))} /></Field>}
            {kind === 'mg1' && <Field label="Hizmet süresi std. sapması (σ)"><NumInput value={sd} digits={3} min={0} onChange={setSd} /></Field>}
            {kind === 'mm1k' && <Field label="Sistem kapasitesi (K)"><NumInput value={K} min={1} max={1000} onChange={(v) => setK(Math.max(1, Math.round(v)))} /></Field>}
            {kind === 'ggc' && (
              <>
                <Field label="Varış değişkenlik katsayısı² (ca²)" help="Üstel = 1, sabit = 0"><NumInput value={ca2} digits={3} min={0} onChange={setCa2} /></Field>
                <Field label="Hizmet değişkenlik katsayısı² (cs²)" help="Üstel = 1, sabit = 0"><NumInput value={cs2} digits={3} min={0} onChange={setCs2} /></Field>
              </>
            )}
          </div>
          {canBuild && (
            <button className="btn" onClick={build}>Bu sistemi benzetim modeli olarak kur →</button>
          )}
        </section>
        <section className="panel">
          <h2>{r.model}</h2>
          {!r.stable ? <Callout tone="bad">{r.note}</Callout> : (
            <>
              <div className="tiles two">
                <Tile label="Kullanım oranı (ρ)" value={fmtPct(r.rho, 2)} tone={r.rho > 0.9 ? 'bad' : 'neutral'} />
                <Tile label="Bekleme olasılığı" value={fmtPct(r.Pwait, 2)} sub="Gelen varlığın beklemesi" />
                <Tile label="Kuyrukta bekleme (Wq)" value={fmtNum(r.Wq, 4)} sub="zaman birimi" />
                <Tile label="Sistemde süre (W)" value={fmtNum(r.W, 4)} sub="zaman birimi" />
                <Tile label="Kuyruktaki varlık (Lq)" value={fmtNum(r.Lq, 4)} />
                <Tile label="Sistemdeki varlık (L)" value={fmtNum(r.L, 4)} />
                <Tile label="Sistemin boş olma olasılığı (P0)" value={fmtPct(r.P0, 2)} />
                {r.Pblock !== undefined && <Tile label="Geri çevrilme olasılığı" value={fmtPct(r.Pblock, 2)} sub={`λ etkin = ${fmtNum(r.lambdaEff, 4)}`} />}
              </div>
              {r.note && <p className="muted small">{r.note}</p>}
            </>
          )}
        </section>
      </div>
      <details className="method" open>
        <summary>Formüller</summary>
        <ul>
          <li><b>Little yasası:</b> L = λW, Lq = λWq, W = Wq + 1/μ</li>
          <li><b>M/M/1:</b> ρ = λ/μ, Lq = ρ²/(1−ρ), Wq = ρ/(μ−λ)</li>
          <li><b>M/M/c (Erlang C):</b> a = λ/μ, ρ = a/c, P0 = [Σₙ₌₀ᶜ⁻¹ aⁿ/n! + aᶜ/(c!(1−ρ))]⁻¹, Pbekle = aᶜP0/(c!(1−ρ)), Lq = Pbekle·ρ/(1−ρ)</li>
          <li><b>M/G/1 (Pollaczek–Khinchine):</b> Lq = (λ²σ² + ρ²) / 2(1−ρ); M/D/1 için σ = 0</li>
          <li><b>M/M/1/K:</b> Pₙ = ρⁿ(1−ρ)/(1−ρᴷ⁺¹), λetkin = λ(1−P_K)</li>
          <li><b>G/G/c (Allen–Cunneen):</b> Wq ≈ Wq(M/M/c) · (ca² + cs²)/2</li>
        </ul>
      </details>
    </div>
  );
}
