import { useMemo, useState } from 'react';
import { ArchiveApi, ArchiveEntry, ArchiveModule, MODULE_INFO, storageUsageKB } from './archive';
import { Callout, Field, Modal, PageHead } from './components';
import { downloadJSON, pickJSON } from './store';

export type ModuleKey = 'ekonomi' | 'simulasyon' | 'portfoy' | 'bulanik' | 'arsiv' | 'ayarlar' | 'dogrulama' | 'egitim';

const MODULES: { key: ModuleKey; no: string; title: string; desc: string; items: string[]; art: () => JSX.Element }[] = [
  {
    key: 'ekonomi', no: '01', title: 'Mühendislik Ekonomisi',
    desc: 'Yıllara yayılan yatırım kararları: fizibilite, finansman, vergi ve teşvik.',
    items: ['NPV, IRR, B/C · reel ve nominal', 'Vergi, teşvik, dövizli kredi', 'Kirala–al, değiştirme, başabaş', 'Bütçe kısıtı, kamu projeleri'],
    art: CashflowArt,
  },
  {
    key: 'simulasyon', no: '02', title: 'Simülasyon ve Risk',
    desc: 'Arena tarzı kesikli olay benzetimi ve yatırım riski analizi.',
    items: ['Akış şeması, animasyon, rapor', 'Kuyruk teorisi ile doğrulama', 'Senaryo, optimizasyon', 'Duyarlılık, Monte Carlo'],
    art: QueueArt,
  },
  {
    key: 'portfoy', no: '03', title: 'Portföy Yatırımları',
    desc: 'Mevduat, tahvil, hisse; vergi sonrası reel getiri ve portföy riski.',
    items: ['Hisse takibi, ortalama maliyet', 'Mevduat, tahvil, süre', 'Araç karşılaştırma', 'Etkin sınır, Sharpe, VaR'],
    art: FrontierArt,
  },
  {
    key: 'bulanik', no: '04', title: 'Bulanık Mantık',
    desc: 'Belirsiz ve sözel bilgiyle modelleme ve karar verme.',
    items: ['Üyelik fonksiyonları, kümeler', 'Mamdani / Sugeno çıkarımı', 'Kontrol yüzeyi', 'AHP, TOPSIS (bulanık)'],
    art: MembershipArt,
  },
];

/* Modül kartlarının teknik çizimleri: renkleri CSS'teki modül renginden (currentColor) alır */
function CashflowArt() {
  // Nakit akış diyagramı: 0'da yatırım (aşağı ok), sonraki yıllarda gelirler (yukarı oklar)
  const up = [1, 2, 3, 4, 5, 6];
  return (
    <svg viewBox="0 0 220 90" aria-hidden="true">
      <line x1="12" y1="52" x2="210" y2="52" className="art-axis" />
      {[0, ...up].map((t) => <line key={t} x1={20 + t * 28} y1="49" x2={20 + t * 28} y2="55" className="art-axis" />)}
      <line x1="20" y1="52" x2="20" y2="84" className="art-strong" />
      <path d="M15 77 L20 85 L25 77" className="art-strong" />
      {up.map((t, k) => {
        const h = 16 + (k % 3) * 6 + (k === 5 ? 10 : 0);
        const x = 20 + t * 28;
        return <g key={t}><line x1={x} y1="52" x2={x} y2={52 - h} className="art-line" /><path d={`M${x - 4} ${58 - h} L${x} ${50 - h} L${x + 4} ${58 - h}`} className="art-line" /></g>;
      })}
      <text x="22" y="18" className="art-label">i = MARR</text>
    </svg>
  );
}
function QueueArt() {
  // Kuyruk: bekleyen varlıklar → sunucu → çıkış
  return (
    <svg viewBox="0 0 220 90" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((k) => <circle key={k} cx={22 + k * 17} cy="48" r="6" className={k < 4 ? 'art-dot' : 'art-dot faint'} />)}
      <line x1="10" y1="60" x2="104" y2="60" className="art-axis" />
      <rect x="118" y="30" width="44" height="36" rx="3" className="art-box" />
      <circle cx="140" cy="48" r="6" className="art-dot solid" />
      <path d="M104 48 H114 M110 44 L115 48 L110 52" className="art-line" />
      <path d="M166 48 H204 M199 43 L205 48 L199 53" className="art-line" />
      <text x="120" y="22" className="art-label">μ</text>
      <text x="14" y="30" className="art-label">λ</text>
      <text x="170" y="80" className="art-label">W, L, ρ</text>
    </svg>
  );
}
function FrontierArt() {
  // Etkin sınır eğrisi, varlıklar ve teğet (sermaye piyasası) doğrusu
  return (
    <svg viewBox="0 0 220 90" aria-hidden="true">
      <line x1="16" y1="80" x2="210" y2="80" className="art-axis" />
      <line x1="16" y1="80" x2="16" y2="8" className="art-axis" />
      <path d="M58 72 C 40 58, 46 30, 96 22 S 180 12, 204 10" className="art-strong" />
      <line x1="16" y1="64" x2="200" y2="6" className="art-line dashed" />
      <circle cx="103" cy="21" r="4.5" className="art-dot solid" />
      {[[70, 60], [120, 44], [150, 30], [96, 52], [176, 36]].map(([x, y], k) => <circle key={k} cx={x} cy={y} r="3" className="art-dot faint" />)}
      <text x="160" y="76" className="art-label">σ</text>
      <text x="22" y="16" className="art-label">μ</text>
    </svg>
  );
}
function MembershipArt() {
  // Örtüşen üyelik fonksiyonları ve bir α-kesim
  return (
    <svg viewBox="0 0 220 90" aria-hidden="true">
      <line x1="10" y1="80" x2="212" y2="80" className="art-axis" />
      <path d="M12 80 L12 14 L52 14 L92 80" className="art-line" />
      <path d="M60 80 L110 14 L160 80" className="art-strong" />
      <path d="M128 80 L168 14 L210 14 L210 80" className="art-line" />
      <line x1="10" y1="44" x2="212" y2="44" className="art-line dashed" />
      <text x="190" y="40" className="art-label">α</text>
      <text x="100" y="10" className="art-label">μ(x)</text>
    </svg>
  );
}

export function HomePage(props: {
  onOpen: (m: ModuleKey) => void;
  archive: ArchiveApi;
  onOpenEntry: (e: ArchiveEntry) => void;
  projectCount: number;
  defaultsDate: string;
}) {
  const recent = props.archive.entries.slice(0, 5);
  return (
    <div className="page home">
      <section className="hero">
        <div className="hero-kicker">Türkiye koşulları · TL · enflasyon · vergi</div>
        <h1>Mühendislik Ekonomisi<br /><span>ve Yatırım Analizi</span></h1>
        <p className="muted">
          Yatırım, benzetim, portföy ve bulanık karar araçları tek yerde. Hesaplar bilgisayarınızda yapılır,
          sonuçlar bilinen örneklerle doğrulanmıştır; verileriniz dışarı gönderilmez.
        </p>
      </section>

      <div className="module-grid">
        {MODULES.map((m) => (
          <button key={m.key} className={`module-card m-${m.key}`} onClick={() => props.onOpen(m.key)}>
            <div className="mc-art"><m.art /></div>
            <div className="mc-body">
              <div className="mc-head">
                <span className="mc-no">{m.no}</span>
                <span className="module-title">{m.title}</span>
              </div>
              <div className="mc-desc">{m.desc}</div>
              <ul>{m.items.map((x) => <li key={x}>{x}</li>)}</ul>
              {m.key === 'ekonomi' && props.projectCount > 0 && <div className="module-foot">{props.projectCount} çalışma projesi</div>}
              <span className="mc-go">Modüle gir →</span>
            </div>
          </button>
        ))}
      </div>

      <div className="home-row">
        <button className="module-card slim m-egitim" onClick={() => props.onOpen('egitim')}>
          <span className="module-icon">✎</span>
          <div>
            <div className="module-title">Eğitim</div>
            <div className="muted small">Örneklerle adım adım kullanım, alıştırmalar</div>
          </div>
        </button>
        <button className="module-card slim" onClick={() => props.onOpen('arsiv')}>
          <span className="module-icon">▤</span>
          <div>
            <div className="module-title">Arşiv</div>
            <div className="muted small">{props.archive.entries.length} kayıtlı analiz · yedekleme ve geri yükleme</div>
          </div>
        </button>
        <button className="module-card slim" onClick={() => props.onOpen('dogrulama')}>
          <span className="module-icon">✓</span>
          <div>
            <div className="module-title">Doğrulama merkezi</div>
            <div className="muted small">Hesapların doğruluğunu bilinen örneklerle denetleyin</div>
          </div>
        </button>
        <button className="module-card slim" onClick={() => props.onOpen('ayarlar')}>
          <span className="module-icon">⚙</span>
          <div>
            <div className="module-title">Ayarlar ve veri dosyası</div>
            <div className="muted small">Varsayılan değerler · güncelleme: {props.defaultsDate}</div>
          </div>
        </button>
      </div>

      {recent.length > 0 && (
        <>
          <h2>Son arşiv kayıtları</h2>
          <div className="archive-list">
            {recent.map((e) => <ArchiveRow key={e.id} e={e} onOpen={() => props.onOpenEntry(e)} />)}
          </div>
        </>
      )}
    </div>
  );
}
function ArchiveRow(props: { e: ArchiveEntry; onOpen: () => void; actions?: React.ReactNode }) {
  const { e } = props;
  const info = MODULE_INFO[e.module];
  return (
    <div className="archive-row">
      <span className={'mod-badge ' + info.group}>{info.label}</span>
      <button className="archive-main" onClick={props.onOpen}>
        <div className="archive-title">{e.title}</div>
        <div className="muted small">
          {new Date(e.createdAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
          {e.summary && <> · {e.summary}</>}
        </div>
        {e.note && <div className="archive-note">{e.note}</div>}
      </button>
      {props.actions}
    </div>
  );
}

export function ArchivePage(props: { archive: ArchiveApi; onOpenEntry: (e: ArchiveEntry) => void }) {
  const { archive } = props;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<ArchiveModule | 'hepsi'>('hepsi');
  const [editing, setEditing] = useState<ArchiveEntry | null>(null);
  const [msg, setMsg] = useState('');

  const list = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr-TR');
    return archive.entries.filter(
      (e) =>
        (filter === 'hepsi' || e.module === filter) &&
        (!s || (e.title + ' ' + e.note + ' ' + e.summary).toLocaleLowerCase('tr-TR').includes(s)),
    );
  }, [archive.entries, q, filter]);
  const counts = useMemo(() => {
    const c: Partial<Record<ArchiveModule, number>> = {};
    archive.entries.forEach((e) => (c[e.module] = (c[e.module] ?? 0) + 1));
    return c;
  }, [archive.entries]);

  return (
    <div className="page">
      <PageHead
        title="Arşiv"
        sub="Kaydettiğiniz analizler, kayıt anındaki girdileriyle saklanır. Açtığınızda kaldığınız yerden devam edersiniz; arşivdeki kayıt değişmez."
        actions={
          <>
            <button className="btn ghost sm" onClick={() => downloadJSON(`arsiv-yedek-${new Date().toISOString().slice(0, 10)}.json`, archive.entries)}
              disabled={archive.entries.length === 0}>Tümünü yedekle</button>
            <button className="btn ghost sm" onClick={() =>
              pickJSON<ArchiveEntry[] | ArchiveEntry>()
                .then((d) => setMsg(`${archive.importMany(Array.isArray(d) ? d : [d])} kayıt yedekten yüklendi.`))
                .catch(() => setMsg('Dosya okunamadı.'))}>Yedekten yükle</button>
          </>
        }
      />
      {msg && <Callout tone="good">{msg}</Callout>}

      <div className="archive-tools">
        <input placeholder="Ara: başlık, not, sonuç…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          <button className={filter === 'hepsi' ? 'on' : ''} onClick={() => setFilter('hepsi')}>Tümü ({archive.entries.length})</button>
          {(Object.keys(MODULE_INFO) as ArchiveModule[]).filter((m) => counts[m]).map((m) => (
            <button key={m} className={filter === m ? 'on' : ''} onClick={() => setFilter(m)}>{MODULE_INFO[m].label} ({counts[m]})</button>
          ))}
        </div>
      </div>

      {archive.entries.length === 0 && (
        <Callout>
          Arşiv boş. Herhangi bir modülde sağ üstteki <b>"Arşive kaydet"</b> düğmesiyle analizlerinizi buraya saklayabilirsiniz.
        </Callout>
      )}
      <div className="archive-list">
        {list.map((e) => (
          <ArchiveRow
            key={e.id}
            e={e}
            onOpen={() => props.onOpenEntry(e)}
            actions={
              <div className="row gap">
                <button className="btn primary sm" onClick={() => props.onOpenEntry(e)}>Aç</button>
                <button className="btn ghost sm" onClick={() => setEditing(e)}>Düzenle</button>
                <button className="btn ghost sm" onClick={() => downloadJSON(`${e.title}.json`, e)}>Dışa aktar</button>
                <button className="btn ghost sm danger" onClick={() => { if (confirm(`"${e.title}" arşivden silinsin mi?`)) archive.remove(e.id); }}>Sil</button>
              </div>
            }
          />
        ))}
      </div>
      <p className="muted small">Tarayıcı depolama kullanımı: yaklaşık {storageUsageKB()} KB. Düzenli olarak "Tümünü yedekle" ile dosyaya yedek almanız önerilir.</p>

      {editing && (
        <ArchiveEditModal
          entry={editing}
          onClose={() => setEditing(null)}
          onSave={(title, note) => { archive.update(editing.id, { title, note }); setEditing(null); }}
        />
      )}
    </div>
  );
}

function ArchiveEditModal(props: { entry: ArchiveEntry; onClose: () => void; onSave: (title: string, note: string) => void }) {
  const [title, setTitle] = useState(props.entry.title);
  const [note, setNote] = useState(props.entry.note);
  return (
    <Modal title="Kaydı düzenle" onClose={props.onClose}
      actions={<><button className="btn ghost" onClick={props.onClose}>Vazgeç</button><button className="btn primary" onClick={() => props.onSave(title, note)}>Kaydet</button></>}>
      <Field label="Başlık"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Not"><textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}

/** "Arşive kaydet" penceresi */
export function SaveDialog(props: {
  module: ArchiveModule;
  defaultTitle: string;
  summary: string;
  onClose: () => void;
  onSave: (title: string, note: string) => void;
}) {
  const [title, setTitle] = useState(props.defaultTitle);
  const [note, setNote] = useState('');
  return (
    <Modal title="Arşive kaydet" onClose={props.onClose}
      actions={
        <>
          <button className="btn ghost" onClick={props.onClose}>Vazgeç</button>
          <button className="btn primary" disabled={!title.trim()} onClick={() => props.onSave(title.trim(), note.trim())}>Arşive kaydet</button>
        </>
      }>
      <p className="muted small">
        <span className={'mod-badge ' + MODULE_INFO[props.module].group}>{MODULE_INFO[props.module].label}</span>
        {props.summary && <> · {props.summary}</>}
      </p>
      <Field label="Başlık"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Not (isteğe bağlı)" help="Örn. hangi varsayımlarla yapıldı, kime sunuldu, karar ne oldu.">
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}
