import { useEffect, useState } from 'react';
import { LeaseBuyInput, normalizeProject, Project } from './engine';
import { ArchiveEntry, ArchiveModule, MODULE_INFO, useArchive } from './ui/archive';
import { uid } from './ui/format';
import { ArchivePage, HomePage, ModuleKey, SaveDialog } from './ui/home';
import { ComparePage, CompareState, LoanPage, LoanState, ProjectsPage, SettingsPage } from './ui/pages';
import { LeaseBuyPage, ReplacementPage, ReplacementState } from './ui/pages2';
import { BreakEvenPage, BreakEvenState, RationingPage, RationingState } from './ui/pages3';
import { ProjectEditor } from './ui/ProjectEditor';
import { PublicProjectPage, PublicState } from './ui/PublicProjectPage';
import { McState, MonteCarloPage, ScenarioPage, ScenState, SensitivityPage, SensState, SimPage } from './ui/simulation';
import { newProject, useDefaults, usePersistent, useProjects } from './ui/store';
import { ArenaWorkspace, NavTarget } from './ui/arena/Workspace';
import { Splash } from './ui/arena/Splash';
import type { SimModel } from './engine/des';
import { DesPage, useSimModels } from './ui/des/DesPage';
import { QueueCalcPage } from './ui/des/QueueCalc';
import { RngPage } from './ui/des/RngPage';
import { VerificationPage } from './ui/VerificationPage';
import { InputAnalyzerPage } from './ui/des/InputAnalyzer';
import { ProcessAnalyzerPage, ProcessAnalyzerState } from './ui/des/ProcessAnalyzer';
import { OptimizerPage, OptimizerState } from './ui/des/Optimizer';
import type { Fis } from './engine/fuzzy';
import { FuzzyPage, FuzzySetsPage, useFuzzySystems } from './ui/fuzzy/FuzzyPage';
import { McdmPage, McdmProblem, useMcdmProblems } from './ui/fuzzy/McdmPage';
import type { CompareInput } from './engine/portfolio';
import {
  BondPage, BondState, DepositPage, DepositState, InvestComparePage, PortfolioRiskPage, RiskState,
} from './ui/portfolio/PortfolioPages';
import { StockBook, StockTrackerPage } from './ui/portfolio/StockTracker';
import { DataFileBanner, DataFileChip } from './ui/DataFilePanel';
import { GuideAction, GuidePage } from './ui/guide/GuidePage';
import { SIM_TEMPLATES } from './engine/des';

type EkoPage = 'projeler' | 'kirala-al' | 'degistirme' | 'kredi' | 'karsilastirma' | 'basabas' | 'butce' | 'kamu';

const EKO_NAV: { key: EkoPage; label: string }[] = [
  { key: 'projeler', label: 'Yatırım analizi' },
  { key: 'kirala-al', label: 'Kirala mı, al mı?' },
  { key: 'degistirme', label: 'Değiştirme' },
  { key: 'kredi', label: 'Kredi' },
  { key: 'karsilastirma', label: 'Karşılaştırma' },
  { key: 'basabas', label: 'Başabaş' },
  { key: 'butce', label: 'Bütçe kısıtlı seçim' },
  { key: 'kamu', label: 'Kamu projeleri' },
];

type SimTab = SimPage | 'benzetim' | 'rassal' | 'kuyruk' | 'girdi-analizi' | 'surec-analizi' | 'optimizasyon';

const SIM_NAV: { key: SimTab; label: string; group: string }[] = [
  { key: 'benzetim', label: 'Model (Arena tarzı)', group: 'Benzetim' },
  { key: 'rassal', label: 'Rassal sayı üretimi', group: 'Benzetim' },
  { key: 'girdi-analizi', label: 'Girdi analizi', group: 'Benzetim' },
  { key: 'surec-analizi', label: 'Senaryo karşılaştırma', group: 'Benzetim' },
  { key: 'optimizasyon', label: 'Optimizasyon', group: 'Benzetim' },
  { key: 'kuyruk', label: 'Kuyruk teorisi', group: 'Benzetim' },
  { key: 'duyarlilik', label: 'Duyarlılık', group: 'Yatırım riski' },
  { key: 'senaryo', label: 'Senaryo', group: 'Yatırım riski' },
  { key: 'montecarlo', label: 'Monte Carlo', group: 'Yatırım riski' },
];

type PorTab = 'hisse' | 'yatirim-karsilastir' | 'mevduat' | 'tahvil' | 'portfoy-risk';

const POR_NAV: { key: PorTab; label: string }[] = [
  { key: 'hisse', label: 'Hisse takibi' },
  { key: 'yatirim-karsilastir', label: 'Yatırım karşılaştırma' },
  { key: 'mevduat', label: 'Mevduat' },
  { key: 'tahvil', label: 'Tahvil / bono' },
  { key: 'portfoy-risk', label: 'Portföy riski' },
];

type FuzTab = 'sistemler' | 'karar' | 'kumeler';

const FUZ_NAV: { key: FuzTab; label: string }[] = [
  { key: 'sistemler', label: 'Bulanık çıkarım sistemleri' },
  { key: 'karar', label: 'Karar verme (AHP / TOPSIS)' },
  { key: 'kumeler', label: 'Küme işlemleri' },
];

const MODULE_TITLE: Record<ModuleKey, string> = {
  ekonomi: 'Mühendislik Ekonomisi',
  simulasyon: 'Simülasyon ve Risk',
  portfoy: 'Portföy Yatırımları',
  bulanik: 'Bulanık Mantık',
  dogrulama: 'Doğrulama merkezi',
  egitim: 'Eğitim',
  arsiv: 'Arşiv',
  ayarlar: 'Ayarlar',
};

type Route = { module: 'home' } | { module: ModuleKey; page?: string };

/** Arşivden açılan kaydın ilgili sayfaya aktarılan başlangıç durumu */
interface Restore { key: string; module: ArchiveModule; data: unknown }

export default function App() {
  const [route, setRoute] = useState<Route>({ module: 'home' });
  const [ekoPage, setEkoPage] = useState<EkoPage>('projeler');
  const [simPage, setSimPage] = useState<SimTab>('benzetim');
  const [openId, setOpenId] = useState<string | null>(null);
  const [simModels, setSimModels] = useSimModels();
  const [openSimId, setOpenSimId] = useState<string | null>(null);
  const [fuzPage, setFuzPage] = useState<FuzTab>('sistemler');
  const [porPage, setPorPage] = useState<PorTab>('hisse');
  const [fuzzySystems, setFuzzySystems] = useFuzzySystems();
  const [openFisId, setOpenFisId] = useState<string | null>(null);
  const [mcdm, setMcdm] = useMcdmProblems();
  const [openMcdmId, setOpenMcdmId] = useState<string | null>(null);
  const [restore, setRestore] = useState<Restore | null>(null);
  const [saving, setSaving] = useState<{ module: ArchiveModule; title: string; summary: string; data: unknown } | null>(null);
  const [toast, setToast] = useState('');
  const [guideModule, setGuideModule] = useState<string | undefined>(undefined);
  const [projects, setProjects] = useProjects();
  const [defaults, setDefaults] = useDefaults();
  const archive = useArchive();
  const open = projects.find((p) => p.id === openId);
  // TÜRGEN: program Arena düzenindeki çalışma alanıyla açılır; diğer modüller Araçlar menüsünden
  const [turgen, setTurgen] = useState(true);
  const [turgenModelId, setTurgenModelId] = usePersistent<string | null>('turgen.acik.v1', null);
  const openInTurgen = (id: string) => { setTurgenModelId(id); setTurgen(true); };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const goHome = () => { setRoute({ module: 'home' }); setRestore(null); setOpenId(null); setOpenSimId(null); setOpenFisId(null); };
  const goModule = (m: ModuleKey) => { setRoute({ module: m }); setRestore(null); setOpenId(null); setOpenSimId(null); setOpenFisId(null); };
  const goEko = (p: EkoPage) => { setRoute({ module: 'ekonomi' }); setEkoPage(p); setRestore(null); setOpenId(null); };
  const goSim = (p: SimTab) => {
    // Model düzenleyici artık TÜRGEN çalışma alanıdır
    if (p === 'benzetim') { setTurgen(true); return; }
    setRoute({ module: 'simulasyon' }); setSimPage(p); setRestore(null); setOpenSimId(null);
  };

  const onSave = (module: ArchiveModule, title: string, summary: string, data: unknown) =>
    setSaving({ module, title, summary, data });

  const openEntry = (e: ArchiveEntry) => {
    const r: Restore = { key: e.id + ':' + Date.now(), module: e.module, data: e.data };
    if (e.module === 'proje') {
      // Arşivdeki proje, çalışma alanına yeni bir kopya olarak açılır (arşiv kaydı değişmez)
      const copy = normalizeProject({ ...(e.data as Project), id: uid(), name: `${e.title} (arşivden)`, updatedAt: new Date().toISOString() });
      setProjects([copy, ...projects]);
      setRoute({ module: 'ekonomi' });
      setEkoPage('projeler');
      setOpenId(copy.id);
      setRestore(null);
      setToast(`"${e.title}" çalışma projelerine kopyalandı ve açıldı.`);
      return;
    }
    if (e.module === 'karar') {
      const copy = { ...(e.data as McdmProblem), id: uid(), name: `${e.title} (arşivden)`, updatedAt: new Date().toISOString() };
      setMcdm([copy, ...mcdm]);
      setRoute({ module: 'bulanik' });
      setFuzPage('karar');
      setOpenMcdmId(copy.id);
      setRestore(null);
      setToast(`"${e.title}" karar problemlerinize kopyalandı ve açıldı.`);
      return;
    }
    if (e.module === 'bulanik') {
      const copy = { ...(e.data as Fis), id: uid(), name: `${e.title} (arşivden)`, updatedAt: new Date().toISOString() };
      setFuzzySystems([copy, ...fuzzySystems]);
      setRoute({ module: 'bulanik' });
      setFuzPage('sistemler');
      setOpenFisId(copy.id);
      setRestore(null);
      setToast(`"${e.title}" sistemlerinize kopyalandı ve açıldı.`);
      return;
    }
    if (e.module === 'benzetim') {
      const copy = { ...(e.data as SimModel), id: uid(), name: `${e.title} (arşivden)`, updatedAt: new Date().toISOString() };
      setSimModels([copy, ...simModels]);
      openInTurgen(copy.id);
      setRestore(null);
      setToast(`"${e.title}" modellerinize kopyalandı ve açıldı.`);
      return;
    }
    if (MODULE_INFO[e.module].group === 'portfoy') {
      setRoute({ module: 'portfoy' });
      setPorPage(e.module as PorTab);
      setRestore(r);
      return;
    }
    if (MODULE_INFO[e.module].group === 'ekonomi') {
      setRoute({ module: 'ekonomi' });
      setEkoPage(e.module as EkoPage);
      setOpenId(null);
    } else {
      setRoute({ module: 'simulasyon' });
      setSimPage(e.module as SimTab);
      setOpenSimId(null);
    }
    setRestore(r);
  };

  /** Eğitim sayfasındaki 'Örneği aç' düğmeleri */
  const guideAction = (a: GuideAction) => {
    setRestore(null);
    if (a.kind === 'proje') {
      const p = { ...newProject(defaults, a.tpl), ...(a.patch ?? {}) };
      setProjects([p, ...projects]);
      setRoute({ module: 'ekonomi' });
      setEkoPage('projeler');
      setOpenId(p.id);
      setToast(`Eğitim örneği oluşturuldu: ${p.name}`);
    } else if (a.kind === 'sim') {
      const t = SIM_TEMPLATES.find((x) => x.key === a.key);
      if (!t) return;
      const m = t.build();
      setSimModels([m, ...simModels]);
      openInTurgen(m.id);
      setToast(`Eğitim örneği oluşturuldu: ${m.name}`);
    } else {
      setRoute({ module: a.module });
      setOpenId(null);
      setOpenSimId(null);
      setOpenFisId(null);
      setOpenMcdmId(null);
      if (a.page && a.module === 'ekonomi') setEkoPage(a.page as EkoPage);
      if (a.page && a.module === 'simulasyon') setSimPage(a.page as SimTab);
      if (a.page && a.module === 'portfoy') setPorPage(a.page as PorTab);
      if (a.page && a.module === 'bulanik') setFuzPage(a.page as FuzTab);
    }
  };

  const initialFor = <T,>(m: ArchiveModule): T | undefined => (restore?.module === m ? (restore.data as T) : undefined);
  const keyFor = (m: ArchiveModule) => (restore?.module === m ? restore.key : m);

  const mod = route.module;

  const saveDialog = saving && (
    <SaveDialog
      module={saving.module}
      defaultTitle={saving.title}
      summary={saving.summary}
      onClose={() => setSaving(null)}
      onSave={(title, note) => {
        archive.add({ module: saving.module, title, note, summary: saving.summary, data: saving.data });
        setSaving(null);
        setToast(`"${title}" arşive kaydedildi.`);
      }}
    />
  );

  const navigate = (t: NavTarget) => {
    setTurgen(false);
    if (t === 'home') goHome();
    else if (t === 'girdi-analizi' || t === 'surec-analizi' || t === 'optimizasyon' || t === 'rassal' || t === 'kuyruk') goSim(t);
    else {
      if (t === 'egitim') setGuideModule(undefined);
      goModule(t);
    }
  };

  if (turgen) {
    return (
      <>
        <Splash />
        <ArenaWorkspace
          models={simModels}
          setModels={setSimModels}
          openId={turgenModelId}
          setOpenId={setTurgenModelId}
          onSave={onSave}
          onNavigate={navigate}
        />
        {saveDialog}
        {toast && <div className="toast no-print">{toast}</div>}
      </>
    );
  }

  return (
    <div className="app" data-mod={mod}>
      <Splash />
      <header className="topbar no-print">
        <button className="brand" onClick={goHome} title="Ana sayfa">
          <span className="logo">∑</span>
          <span className="brand-text">TÜRGEN</span>
        </button>
        {mod !== 'home' && (
          <div className="crumb">
            <button className="crumb-home" onClick={goHome}>Ana sayfa</button>
            <span className="crumb-sep">›</span>
            <span className="crumb-cur">{MODULE_TITLE[mod]}</span>
          </div>
        )}
        <span className="spacer" />
        <button className="back-turgen" onClick={() => setTurgen(true)} title="TÜRGEN model penceresine dön">◧ TÜRGEN'e dön</button>
        <DataFileChip onClick={() => goModule('ayarlar')} />
        <nav className="quick">
          <button className={mod === 'arsiv' ? 'on' : ''} onClick={() => goModule('arsiv')}>
            Arşiv{archive.entries.length > 0 && <span className="count">{archive.entries.length}</span>}
          </button>
          <button className={mod === 'egitim' ? 'on' : ''} onClick={() => { setGuideModule(undefined); goModule('egitim'); }}>Eğitim</button>
          <button className={mod === 'dogrulama' ? 'on' : ''} onClick={() => goModule('dogrulama')}>Doğrulama</button>
          <button className={mod === 'ayarlar' ? 'on' : ''} onClick={() => goModule('ayarlar')}>Ayarlar</button>
        </nav>
      </header>

      <DataFileBanner />

      {(mod === 'ekonomi' || mod === 'simulasyon' || mod === 'bulanik' || mod === 'portfoy') && (
        <div className="subnav no-print">
          <nav>
            {mod === 'portfoy' && POR_NAV.map((n) => (
              <button key={n.key} className={porPage === n.key ? 'on' : ''} onClick={() => { setPorPage(n.key); setRestore(null); }}>{n.label}</button>
            ))}
            {mod === 'bulanik' && FUZ_NAV.map((n) => (
              <button key={n.key} className={fuzPage === n.key ? 'on' : ''} onClick={() => { setFuzPage(n.key); setOpenFisId(null); setOpenMcdmId(null); }}>{n.label}</button>
            ))}
            {mod === 'ekonomi' && EKO_NAV.map((n) => (
              <button key={n.key} className={ekoPage === n.key ? 'on' : ''} onClick={() => goEko(n.key)}>{n.label}</button>
            ))}
            {mod === 'simulasyon' && SIM_NAV.map((n, k) => (
              <span key={n.key} className="nav-item">
                {(k === 0 || SIM_NAV[k - 1].group !== n.group) && <span className="nav-group">{n.group}</span>}
                <button className={simPage === n.key ? 'on' : ''} onClick={() => goSim(n.key)}>{n.label}</button>
              </span>
            ))}
          </nav>
          <button className="nav-guide" title="Bu modülün eğitim dersleri" onClick={() => { setGuideModule(MODULE_TITLE[mod]); goModule('egitim'); }}>📘 Dersler</button>
        </div>
      )}

      <div className="print-head print-only">
        <strong>TÜRGEN — Analiz Raporu</strong>
        <span>{new Date().toLocaleDateString('tr-TR', { dateStyle: 'long' })}</span>
      </div>

      <main>
        {mod === 'home' && (
          <HomePage onOpen={goModule} archive={archive} onOpenEntry={openEntry} projectCount={projects.length} defaultsDate={defaults.guncellemeTarihi} />
        )}

        {mod === 'ekonomi' && ekoPage === 'projeler' && open && (
          <ProjectEditor
            project={open}
            defaults={defaults}
            onBack={() => setOpenId(null)}
            onChange={(p) => setProjects(projects.map((x) => (x.id === p.id ? p : x)))}
            onSave={onSave}
          />
        )}
        {mod === 'ekonomi' && ekoPage === 'projeler' && !open && (
          <ProjectsPage
            projects={projects}
            onOpen={setOpenId}
            onCreate={(tpl) => {
              const p = newProject(defaults, tpl);
              setProjects([p, ...projects]);
              setOpenId(p.id);
            }}
            onDelete={(id) => setProjects(projects.filter((p) => p.id !== id))}
            onDuplicate={(id) => {
              const src = projects.find((p) => p.id === id);
              if (src) setProjects([{ ...structuredClone(src), id: uid(), name: src.name + ' (kopya)' }, ...projects]);
            }}
            onImport={(list) => setProjects([...list.map((p) => normalizeProject({ ...p, id: uid() })), ...projects])}
            onSave={onSave}
          />
        )}
        {mod === 'ekonomi' && ekoPage === 'kirala-al' && (
          <LeaseBuyPage key={keyFor('kirala-al')} defaults={defaults} initial={initialFor<LeaseBuyInput>('kirala-al')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'degistirme' && (
          <ReplacementPage key={keyFor('degistirme')} defaults={defaults} initial={initialFor<ReplacementState>('degistirme')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'kredi' && (
          <LoanPage key={keyFor('kredi')} defaults={defaults} initial={initialFor<LoanState>('kredi')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'basabas' && (
          <BreakEvenPage key={keyFor('basabas')} defaults={defaults} initial={initialFor<BreakEvenState>('basabas')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'butce' && (
          <RationingPage key={keyFor('butce')} projects={projects} initial={initialFor<RationingState>('butce')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'kamu' && (
          <PublicProjectPage key={keyFor('kamu')} initial={initialFor<PublicState>('kamu')} onSave={onSave} />
        )}
        {mod === 'ekonomi' && ekoPage === 'karsilastirma' && (
          <ComparePage key={keyFor('karsilastirma')} projects={projects} defaults={defaults} initial={initialFor<CompareState>('karsilastirma')} onSave={onSave} />
        )}

        {mod === 'simulasyon' && simPage === 'benzetim' && (
          <DesPage models={simModels} setModels={setSimModels} openId={openSimId} setOpenId={setOpenSimId} onSave={onSave} />
        )}
        {mod === 'simulasyon' && simPage === 'rassal' && <RngPage />}
        {mod === 'simulasyon' && simPage === 'girdi-analizi' && (
          <InputAnalyzerPage key={keyFor('girdi-analizi')} initial={initialFor<{ text: string }>('girdi-analizi')} onSave={onSave} />
        )}
        {mod === 'simulasyon' && simPage === 'surec-analizi' && (
          <ProcessAnalyzerPage key={keyFor('surec-analizi')} models={simModels} initial={initialFor<ProcessAnalyzerState>('surec-analizi')} onSave={onSave} />
        )}
        {mod === 'simulasyon' && simPage === 'optimizasyon' && (
          <OptimizerPage key={keyFor('optimizasyon')} models={simModels} setModels={setSimModels} initial={initialFor<OptimizerState>('optimizasyon')} onSave={onSave}
            onOpenModel={(id) => { setSimPage('benzetim'); setOpenSimId(id); setToast('En iyi çözümle yeni model oluşturuldu.'); }} />
        )}
        {mod === 'simulasyon' && simPage === 'kuyruk' && (
          <QueueCalcPage onBuildModel={(m) => {
            setSimModels([m, ...simModels]);
            setSimPage('benzetim');
            setOpenSimId(m.id);
            setToast('Model oluşturuldu; ▶ Çalıştır ile teorik sonuçla karşılaştırın.');
          }} />
        )}
        {mod === 'simulasyon' && simPage === 'duyarlilik' && (
          <SensitivityPage key={keyFor('duyarlilik')} projects={projects} initial={initialFor<SensState>('duyarlilik')} onSave={onSave} />
        )}
        {mod === 'simulasyon' && simPage === 'senaryo' && (
          <ScenarioPage key={keyFor('senaryo')} projects={projects} initial={initialFor<ScenState>('senaryo')} onSave={onSave} />
        )}
        {mod === 'simulasyon' && simPage === 'montecarlo' && (
          <MonteCarloPage key={keyFor('montecarlo')} projects={projects} initial={initialFor<McState>('montecarlo')} onSave={onSave} />
        )}

        {mod === 'portfoy' && porPage === 'hisse' && (
          <StockTrackerPage key={keyFor('hisse')} defaults={defaults} initial={initialFor<StockBook>('hisse')} onSave={onSave} />
        )}
        {mod === 'portfoy' && porPage === 'yatirim-karsilastir' && (
          <InvestComparePage key={keyFor('yatirim-karsilastir')} defaults={defaults} initial={initialFor<CompareInput>('yatirim-karsilastir')} onSave={onSave} />
        )}
        {mod === 'portfoy' && porPage === 'mevduat' && (
          <DepositPage key={keyFor('mevduat')} defaults={defaults} initial={initialFor<DepositState>('mevduat')} onSave={onSave} />
        )}
        {mod === 'portfoy' && porPage === 'tahvil' && (
          <BondPage key={keyFor('tahvil')} defaults={defaults} initial={initialFor<BondState>('tahvil')} onSave={onSave} />
        )}
        {mod === 'portfoy' && porPage === 'portfoy-risk' && (
          <PortfolioRiskPage key={keyFor('portfoy-risk')} defaults={defaults} initial={initialFor<RiskState>('portfoy-risk')} onSave={onSave} />
        )}
        {mod === 'bulanik' && fuzPage === 'sistemler' && (
          <FuzzyPage systems={fuzzySystems} setSystems={setFuzzySystems} openId={openFisId} setOpenId={setOpenFisId} onSave={onSave} />
        )}
        {mod === 'bulanik' && fuzPage === 'karar' && (
          <McdmPage problems={mcdm} setProblems={setMcdm} openId={openMcdmId} setOpenId={setOpenMcdmId} onSave={onSave} />
        )}
        {mod === 'bulanik' && fuzPage === 'kumeler' && <FuzzySetsPage />}
        {mod === 'egitim' && <GuidePage key={guideModule ?? 'tum'} defaults={defaults} onAction={guideAction} startModule={guideModule} />}
        {mod === 'arsiv' && <ArchivePage archive={archive} onOpenEntry={openEntry} />}
        {mod === 'dogrulama' && (
          <VerificationPage
            onOpenProject={(p) => {
              const copy = normalizeProject({ ...p, id: uid(), updatedAt: new Date().toISOString() });
              setProjects([copy, ...projects]);
              setRoute({ module: 'ekonomi' });
              setEkoPage('projeler');
              setOpenId(copy.id);
              setToast(`"${copy.name}" çalışma projelerine eklendi; aynı sonuçları ekranda görebilirsiniz.`);
            }}
            onOpenSimModel={(m) => {
              const copy = { ...m, id: uid() };
              setSimModels([copy, ...simModels]);
              openInTurgen(copy.id);
              setToast(`"${copy.name}" modellerinize eklendi; ▶ Çalıştır ile sonuçları görün.`);
            }}
          />
        )}
        {mod === 'ayarlar' && <SettingsPage defaults={defaults} setDefaults={setDefaults} />}
      </main>

      <footer className="foot">
        Sonuçlar girdiğiniz varsayımlara dayanır; karar destek amaçlıdır, yatırım tavsiyesi değildir.
      </footer>

      {saveDialog}
      {toast && <div className="toast no-print">{toast}</div>}
    </div>
  );
}
