import { DataFileSettings } from './DataFilePanel';
import { useMemo, useState } from 'react';
import { analyzeProject, buildLoan, compareAlternatives, Economy, LoanInput, loanRealView, Project, ProjectAnalysis } from '../engine';
import type { SaveFn } from './archive';
import { Callout, Field, InflationEditor, NumInput, PageHead, PctInput, Select, Tile } from './components';
import { fmtPct, fmtTL } from './format';
import { LoanForm } from './LoanForm';
import { Defaults, defaultLoan, downloadJSON, pickJSON, TEMPLATES, TemplateKey, bundledDefaults } from './store';

/* ───────────── Projeler ───────────── */

export function ProjectsPage(props: {
  projects: Project[];
  onOpen: (id: string) => void;
  onCreate: (tpl: TemplateKey) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onImport: (p: Project[]) => void;
  onSave: SaveFn;
}) {
  const { projects } = props;
  const summaries = useMemo(
    () => projects.map((p) => {
      try { return analyzeProject(p); } catch { return null; }
    }),
    [projects],
  );
  return (
    <div className="page">
      <h1>Yatırım analizleri</h1>
      <p className="muted">
        Yeni bir analiz başlatın ya da çalışma projelerinizden birini açın. Çalışma projeleri otomatik kaydedilir;
        bir sürümü kalıcı olarak saklamak için <b>Arşive kaydet</b>'i kullanın.
      </p>

      <h2>Yeni analiz</h2>
      <div className="cards">
        {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
          <button key={k} className="card new" onClick={() => props.onCreate(k)}>
            <div className="card-title">+ {TEMPLATES[k].title}</div>
            <div className="muted small">{TEMPLATES[k].desc}</div>
          </button>
        ))}
      </div>

      <div className="row gap between">
        <h2>Çalışma projeleri ({projects.length})</h2>
        <div className="row gap">
          <button className="btn ghost sm" onClick={() => pickJSON<Project | Project[]>().then((d) => props.onImport(Array.isArray(d) ? d : [d])).catch(() => {})}>
            Dosyadan yükle
          </button>
          {projects.length > 0 && (
            <button className="btn ghost sm" onClick={() => downloadJSON('yatirim-projeleri.json', projects)}>Tümünü dışa aktar</button>
          )}
        </div>
      </div>
      {projects.length === 0 && <Callout>Henüz kayıtlı proje yok.</Callout>}
      <div className="cards">
        {projects.map((p, k) => {
          const a = summaries[k];
          return (
            <div key={p.id} className="card">
              <button className="card-main" onClick={() => props.onOpen(p.id)}>
                <div className="card-title">{p.name}</div>
                <div className="muted small">{p.life} yıl · {p.items.length} kalem · {new Date(p.updatedAt).toLocaleDateString('tr-TR')}</div>
                {a && (
                  <div className={'badge ' + (a.decision.feasible ? 'good' : 'bad')}>
                    {a.decision.feasible ? 'Fizibl' : 'Fizibl değil'} · NPV {fmtTL(a.projectMetrics.npv)}
                  </div>
                )}
              </button>
              <div className="card-actions">
                <button className="btn ghost sm" onClick={() => props.onSave('proje', p.name, a ? projectSummary(a) : '', p)}>Arşive kaydet</button>
                <button className="btn ghost sm" onClick={() => downloadJSON(`${p.name}.json`, p)}>Dosyaya</button>
                <button className="btn ghost sm" onClick={() => props.onDuplicate(p.id)}>Kopyala</button>
                <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${p.name}" silinsin mi?`)) props.onDelete(p.id); }}>Sil</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────── Kredi hesaplayıcı ───────────── */

export function projectSummary(a: ProjectAnalysis) {
  return `NPV ${fmtTL(a.projectMetrics.npv)} · ${a.decision.feasible ? 'fizibl' : 'fizibl değil'}`;
}

export interface LoanState { loan: LoanInput; infl: number[] }

export function LoanPage({ defaults, initial, onSave }: { defaults: Defaults; initial?: LoanState; onSave: SaveFn }) {
  const [loan, setLoan] = useState<LoanInput>(() => initial?.loan ?? { ...defaultLoan(defaults, 1_000_000), termPeriods: 24 });
  const [infl, setInfl] = useState<number[]>(() => initial?.infl ?? [...defaults.enflasyonPatikasi]);
  const res = useMemo(() => buildLoan(loan), [loan]);
  const real = useMemo(() => loanRealView(res, loan.paymentsPerYear, infl), [res, loan.paymentsPerYear, infl]);
  const first = res.rows.find((r) => r.payment > 0);

  return (
    <div className="page">
      <PageHead
        title="Kredi hesaplayıcı"
        actions={
          <button className="btn" onClick={() => onSave('kredi', `Kredi ${fmtTL(loan.principal)} · ${loan.termPeriods} taksit`,
            `Taksit ${fmtTL(first?.payment ?? 0)} · efektif ${fmtPct(res.effectiveAnnualCost)}`, { loan, infl } satisfies LoanState)}>
            Arşive kaydet
          </button>
        }
      />
      <div className="two-col">
        <section className="panel">
          <h2>Kredi koşulları</h2>
          <LoanForm value={loan} onChange={setLoan} defaults={defaults} />
          <h3>Enflasyon beklentisi</h3>
          <p className="muted small">Kredinin gerçek (reel) maliyetini hesaplamak için.</p>
          <InflationEditor value={infl} onChange={setInfl} />
        </section>
        <section className="panel">
          <h2>Özet</h2>
          <div className="tiles two">
            <Tile label={loan.method === 'esit-taksit' ? 'Taksit' : 'İlk taksit'} value={fmtTL(first?.payment ?? 0, true)} />
            <Tile label="Toplam geri ödeme" value={fmtTL(res.totalPayment)} />
            <Tile label="Toplam faiz" value={fmtTL(res.totalInterest)} />
            <Tile label="KKDF + BSMV" value={fmtTL(res.totalTax)} />
            <Tile label="Efektif yıllık maliyet" value={fmtPct(res.effectiveAnnualCost)} sub="Masraf ve vergiler dahil" tone="neutral" />
            <Tile label="Reel yıllık maliyet" value={fmtPct(real.realEffectiveAnnualCost)} sub="Enflasyondan arındırılmış"
              tone={(real.realEffectiveAnnualCost ?? 0) <= 0 ? 'good' : 'bad'} />
            <Tile label="Ödemelerin bugünkü fiyatla toplamı" value={fmtTL(real.realTotalPayment)} sub={`Nominal: ${fmtTL(res.totalPayment)}`} />
            <Tile label="Peşin masraf" value={fmtTL(res.fees)} />
          </div>
          <Callout>
            Reel maliyet negatifse, beklenen enflasyon kredi maliyetinden yüksektir: borç reel olarak eriyor demektir.
            Bu sonuç tamamen girdiğiniz enflasyon beklentisine bağlıdır.
          </Callout>
        </section>
      </div>

      <h2>Ödeme planı</h2>
      <div className="row gap">
        <button className="btn ghost sm" onClick={() => downloadJSON('kredi-plani.json', { kosullar: loan, plan: res.rows })}>Planı JSON indir</button>
      </div>
      <div className="table-wrap tall">
        <table className="data">
          <thead>
            <tr><th>Dönem</th><th>Dönem başı bakiye</th><th>Taksit</th><th>Faiz</th><th>KKDF</th><th>BSMV</th><th>Anapara</th><th>Kalan bakiye</th></tr>
          </thead>
          <tbody>
            {res.rows.map((r) => (
              <tr key={r.period}>
                <td>{r.period}</td>
                <td>{fmtTL(r.beginBalance, true)}</td>
                <td><b>{fmtTL(r.payment, true)}</b></td>
                <td>{fmtTL(r.interest, true)}</td>
                <td>{fmtTL(r.kkdf, true)}</td>
                <td>{fmtTL(r.bsmv, true)}</td>
                <td>{fmtTL(r.principal, true)}</td>
                <td>{fmtTL(Math.abs(r.endBalance) < 0.005 ? 0 : r.endBalance, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ───────────── Alternatif karşılaştırma ───────────── */

export interface CompareState { projects: Project[]; selected: string[]; economy: Economy }

export function ComparePage({ projects: workspace, defaults, initial, onSave }: {
  projects: Project[]; defaults: Defaults; initial?: CompareState; onSave: SaveFn;
}) {
  // Arşivden açıldıysa kayıt anındaki alternatifler kullanılır
  const projects = initial?.projects ?? workspace;
  const [selected, setSelected] = useState<string[]>(() => initial?.selected ?? projects.slice(0, 2).map((p) => p.id));
  const [eco, setEco] = useState<Economy>(() => initial?.economy ?? {
    inflation: [...defaults.enflasyonPatikasi],
    marrBasis: defaults.marrEsasi as 'reel' | 'nominal',
    marr: defaults.marr,
  });
  const chosen = useMemo(() => projects.filter((p) => selected.includes(p.id)), [projects, selected]);
  const res = useMemo(() => (chosen.length >= 2 ? compareAlternatives(chosen, eco) : null), [chosen, eco]);

  return (
    <div className="page">
      <PageHead
        title="Alternatif karşılaştırma"
        sub={<>
          Birbirinin yerine geçen (aynı anda yalnızca biri seçilebilecek) seçenekleri karşılaştırın: örneğin A makinesi mi B makinesi mi?
          Tüm alternatifler aşağıdaki <b>ortak ekonomik ortamla</b> yeniden hesaplanır.
        </>}
        actions={res && (
          <button className="btn" onClick={() => onSave('karsilastirma', chosen.map((p) => p.name).join(' / '),
            `Öneri: ${res.incrementalWinner ?? res.bestByEaw}`, { projects: chosen, selected, economy: eco } satisfies CompareState)}>
            Arşive kaydet
          </button>
        )}
      />
      {initial && <Callout tone="info">Arşivden açıldı: alternatifler kayıt anındaki halleriyle gösteriliyor.</Callout>}
      {projects.length < 2 && <Callout tone="warn">Karşılaştırma için en az iki kayıtlı proje gerekir.</Callout>}

      <div className="two-col">
        <section className="panel">
          <h2>Alternatifler</h2>
          {projects.map((p) => (
            <label key={p.id} className="toggle">
              <input type="checkbox" checked={selected.includes(p.id)}
                onChange={(e) => setSelected(e.target.checked ? [...selected, p.id] : selected.filter((x) => x !== p.id))} />
              <span>{p.name} <span className="muted small">({p.life} yıl)</span></span>
            </label>
          ))}
        </section>
        <section className="panel">
          <h2>Ortak ekonomik ortam</h2>
          <InflationEditor value={eco.inflation} onChange={(v) => setEco({ ...eco, inflation: v })} />
          <div className="grid">
            <Field label="MARR türü">
              <Select value={eco.marrBasis} onChange={(v) => setEco({ ...eco, marrBasis: v })}
                options={[{ value: 'reel', label: 'Reel' }, { value: 'nominal', label: 'Nominal' }]} />
            </Field>
            <Field label="MARR"><PctInput value={eco.marr} onChange={(v) => setEco({ ...eco, marr: v })} /></Field>
          </div>
        </section>
      </div>

      {res && (
        <>
          <h2>Sonuç</h2>
          <div className="verdict good">
            <div className="verdict-icon">★</div>
            <div>
              <div className="verdict-title">Önerilen alternatif: {res.incrementalWinner ?? res.bestByEaw}</div>
              <ul>
                <li>Yıllık eşdeğer (EAW) yöntemine göre en iyi: <b>{res.bestByEaw}</b></li>
                <li>Artımlı analize göre en iyi: <b>{res.incrementalWinner}</b></li>
                <li>{res.horizonNote}</li>
                {res.incrementalWinner === 'Hiçbir şey yapmamak' && <li>Hiçbir alternatif MARR'ı karşılamıyor.</li>}
              </ul>
            </div>
          </div>
          {res.notes.map((n) => <Callout key={n} tone="info">{n}</Callout>)}
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Alternatif</th><th>Ömür</th><th>NPV (kendi ömrü)</th><th>EAW</th><th>IRR ({eco.marrBasis})</th><th>Yatırım BD</th><th>Tek başına</th></tr></thead>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.id} className={r.name === res.bestByEaw ? 'best' : ''}>
                    <td><b>{r.name}</b></td>
                    <td>{r.life} yıl</td>
                    <td>{fmtTL(r.npv)}</td>
                    <td><b>{fmtTL(r.eaw)}</b></td>
                    <td title={r.irrWarning}>{fmtPct(r.irr)}{r.irrWarning ? ' ⚠' : ''}</td>
                    <td>{fmtTL(r.investmentPV)}</td>
                    <td>{r.feasible ? '✓ kabul' : '✕ ret'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Artımlı analiz adımları</h3>
          <p className="muted small">Alternatifler yatırım büyüklüğüne göre sıralanır; her adımda ek yatırımın MARR'ı karşılayıp karşılamadığına bakılır.</p>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Savunan</th><th>Rakip</th><th>Δ NPV</th><th>Δ IRR</th><th>Kazanan</th></tr></thead>
              <tbody>
                {res.incremental.map((s, k) => (
                  <tr key={k}>
                    <td>{s.defender}</td><td>{s.challenger}</td>
                    <td className={s.deltaNpv < 0 ? 'neg' : ''}>{fmtTL(s.deltaNpv)}</td>
                    <td>{fmtPct(s.deltaIrr)}</td>
                    <td><b>{s.winner}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────── Varsayılanlar ───────────── */

export function SettingsPage({ defaults, setDefaults }: { defaults: Defaults; setDefaults: (d: Defaults) => void }) {
  const d = defaults;
  const setK = (patch: Partial<Defaults['kredi']>) => setDefaults({ ...d, kredi: { ...d.kredi, ...patch } });
  return (
    <div className="page narrow">
      <h1>Ayarlar ve varsayılan değerler</h1>
      <DataFileSettings />
      <Callout tone="warn" title={`Varsayılan değerlerin son güncellemesi: ${d.guncellemeTarihi}`}>{d.not}</Callout>
      <section className="panel">
        <h2>Enflasyon patikası</h2>
        <InflationEditor value={d.enflasyonPatikasi} onChange={(v) => setDefaults({ ...d, enflasyonPatikasi: v })} />
        <h2>MARR</h2>
        <div className="grid">
          <Field label="Tür">
            <Select value={d.marrEsasi as 'reel' | 'nominal'} onChange={(v) => setDefaults({ ...d, marrEsasi: v })}
              options={[{ value: 'reel', label: 'Reel' }, { value: 'nominal', label: 'Nominal' }]} />
          </Field>
          <Field label="Oran"><PctInput value={d.marr} onChange={(v) => setDefaults({ ...d, marr: v })} /></Field>
        </div>
        <h2>Kredi</h2>
        <div className="grid">
          <Field label="Örnek aylık faiz"><PctInput value={d.kredi.aylikFaiz} onChange={(v) => setK({ aylikFaiz: v })} /></Field>
          <Field label="Dosya masrafı oranı"><PctInput value={d.kredi.dosyaMasrafiOrani} onChange={(v) => setK({ dosyaMasrafiOrani: v })} /></Field>
          <Field label="Ticari KKDF"><PctInput value={d.kredi.ticariKkdf} onChange={(v) => setK({ ticariKkdf: v })} /></Field>
          <Field label="Ticari BSMV"><PctInput value={d.kredi.ticariBsmv} onChange={(v) => setK({ ticariBsmv: v })} /></Field>
          <Field label="Bireysel KKDF"><PctInput value={d.kredi.bireyselKkdf} onChange={(v) => setK({ bireyselKkdf: v })} /></Field>
          <Field label="Bireysel BSMV"><PctInput value={d.kredi.bireyselBsmv} onChange={(v) => setK({ bireyselBsmv: v })} /></Field>
        </div>
        <h2>Vergi</h2>
        <div className="grid">
          <Field label="Kurumlar vergisi oranı">
            <PctInput value={d.vergi.kurumlarVergisi} onChange={(v) => setDefaults({ ...d, vergi: { ...d.vergi, kurumlarVergisi: v } })} />
          </Field>
          <Field label="Zarar devir süresi (yıl)">
            <NumInput value={d.vergi.zararDevirYili} onChange={(v) => setDefaults({ ...d, vergi: { ...d.vergi, zararDevirYili: Math.round(v) } })} min={1} max={20} />
          </Field>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={d.vergi.amortismanEndeksle}
            onChange={(e) => setDefaults({ ...d, vergi: { ...d.vergi, amortismanEndeksle: e.target.checked } })} />
          <span>Yeni projelerde amortisman enflasyona endekslensin</span>
        </label>
        <h2>Döviz</h2>
        <p className="muted small">Dövizli kalem içeren yeni projelerde başlangıç kuru ve yabancı enflasyon olarak kullanılır.</p>
        <div className="grid">
          <Field label="USD/TRY kuru"><NumInput value={d.doviz.usdTry} digits={4} min={0} onChange={(v) => setDefaults({ ...d, doviz: { ...d.doviz, usdTry: v } })} /></Field>
          <Field label="EUR/TRY kuru"><NumInput value={d.doviz.eurTry} digits={4} min={0} onChange={(v) => setDefaults({ ...d, doviz: { ...d.doviz, eurTry: v } })} /></Field>
          <Field label="ABD enflasyonu"><PctInput value={d.doviz.abdEnflasyon} onChange={(v) => setDefaults({ ...d, doviz: { ...d.doviz, abdEnflasyon: v } })} /></Field>
          <Field label="Euro Bölgesi enflasyonu"><PctInput value={d.doviz.euroEnflasyon} onChange={(v) => setDefaults({ ...d, doviz: { ...d.doviz, euroEnflasyon: v } })} /></Field>
        </div>
        <h2>Portföy</h2>
        <p className="muted small">Stopaj oranları vadeye, yatırımcı tipine ve döneme göre değişir; güncel mevzuattan kontrol edin.</p>
        <div className="grid">
          {([
            ['mevduatBrutFaiz', 'Mevduat brüt faizi (yıllık)'],
            ['mevduatStopaj', 'Mevduat stopajı'],
            ['tahvilGetirisi', 'Tahvil getirisi (yıllık)'],
            ['tahvilKuponStopaj', 'Tahvil kupon stopajı'],
            ['temettuStopaj', 'Temettü stopajı'],
            ['altinMakas', 'Altın alış-satış makası'],
            ['dovizMakas', 'Döviz alış-satış makası'],
          ] as [keyof Defaults['portfoy'], string][]).map(([k, label]) => (
            <Field key={k} label={label}>
              <PctInput value={d.portfoy[k]} onChange={(v) => setDefaults({ ...d, portfoy: { ...d.portfoy, [k]: v } })} />
            </Field>
          ))}
        </div>
        <div className="row gap wrap">
          <button className="btn" onClick={() => setDefaults({ ...d, guncellemeTarihi: new Date().toISOString().slice(0, 10), not: 'Kullanıcı tarafından güncellendi.' })}>
            Bugün güncellendi olarak işaretle
          </button>
          <button className="btn ghost" onClick={() => downloadJSON('defaults.json', d)}>Dışa aktar</button>
          <button className="btn ghost" onClick={() => pickJSON<Defaults>().then(setDefaults).catch(() => {})}>Dosyadan yükle</button>
          <button className="btn ghost danger" onClick={() => setDefaults(bundledDefaults)}>Program varsayılanlarına dön</button>
        </div>
      </section>
    </div>
  );
}
