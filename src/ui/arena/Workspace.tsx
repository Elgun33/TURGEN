/**
 * TÜRGEN çalışma alanı — Arena düzeninde masaüstü ekranı.
 *
 *   ┌ Menü çubuğu (Dosya · Düzen · Görünüm · Çalıştır · Araçlar · Yardım) ───────────────┐
 *   ├ Araç çubuğu (yeni/aç/kaydet · geri al · çalıştır/duraklat/durdur/hızlı · ayarlar) ─┤
 *   │ Proje çubuğu      │ Model penceresi (akış şeması / rapor sekmeleri)                 │
 *   │ (modül panelleri, │                                                                │
 *   │  sürükle-bırak)   ├────────────────────────────────────────────────────────────────┤
 *   │                   │ Tablo görünümü (seçili modül türünün veya veri modülünün tablosu)│
 *   └ Durum çubuğu ─────────────────────────────────────────────────────────────────────┘
 *
 * Modül eklemek: proje çubuğundan şemaya sürükleyin ya da tıklayın.
 * Modülü düzenlemek: şemada çift tıklayın (iletişim kutusu) ya da alttaki tabloda düzenleyin.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { TRANSPORTER_RULE_LABEL,
  ACTION_LABEL, checkExpr, clearLinks, FlowModule, KELTON_TEMPLATES, KIND_LABEL, linkFirstEmpty, SIM_TEMPLATES, SimModel, SimRunResult, Trace, validateModel,
} from '../../engine/des';
import type { SaveFn } from '../archive';
import { fmtNum, uid } from '../format';
import { downloadJSON, pickJSON } from '../store';
import { defaultSpeed, overlayAt, SPEEDS } from '../des/anim';
import { DesReport, unitLabel } from '../des/DesReport';
import {
  AnimLegend, ConveyorsPanel, DistancesPanel, exportSimExcel, newModule, ResourcesPanel, RunSetupPanel, ScheduleEditor, SetsPanel, StatisticsPanel, TransportersPanel, VariablesPanel,
} from '../des/DesPage';
import { DND_KIND, FlowCanvas, modulePositions, placeNear, Pos } from '../des/FlowCanvas';
import { ModuleForm } from '../des/ModuleForms';
import { SequenceEditor } from '../des/SequenceEditor';
import { runAnimationAsync, runSimulationAsync, SimCancelled } from '../des/simClient';
import { kapak } from './Splash';

export type NavTarget =
  | 'girdi-analizi' | 'surec-analizi' | 'optimizasyon' | 'rassal' | 'kuyruk'
  | 'ekonomi' | 'portfoy' | 'bulanik' | 'egitim' | 'dogrulama' | 'arsiv' | 'ayarlar' | 'home';

type Kind = FlowModule['kind'];
type DataSheet = 'kaynak' | 'kume' | 'degisken' | 'cizelge' | 'istatistik' | 'sira' | 'tasiyici' | 'mesafe' | 'konveyor';
type Sheet = Kind | DataSheet;

/* ───────── Proje çubuğu panelleri (Arena: Basic Process, Advanced Process, Advanced Transfer) ───────── */

const PANELS: { key: string; title: string; en: string; flow: Kind[]; data: { key: DataSheet; label: string; en: string }[] }[] = [
  {
    key: 'temel', title: 'Temel İşlem', en: 'Basic Process',
    flow: ['create', 'dispose', 'process', 'decide', 'batch', 'separate', 'assign', 'record'],
    data: [
      { key: 'kaynak', label: 'Kaynak', en: 'Resource' },
      { key: 'kume', label: 'Küme', en: 'Set' },
      { key: 'degisken', label: 'Değişken', en: 'Variable' },
      { key: 'cizelge', label: 'Çizelge', en: 'Schedule' },
    ],
  },
  { key: 'ileri', title: 'İleri İşlem', en: 'Advanced Process', flow: ['hold', 'signal', 'match', 'search', 'remove'], data: [{ key: 'istatistik', label: 'İstatistik', en: 'Statistic' }] },
  {
    key: 'tasima', title: 'İleri Taşıma', en: 'Advanced Transfer', flow: ['station', 'route', 'pickstation', 'request', 'transport', 'free', 'access', 'convey', 'exit'],
    data: [
      { key: 'sira', label: 'İş sırası', en: 'Sequence' },
      { key: 'tasiyici', label: 'Taşıyıcı', en: 'Transporter' },
      { key: 'mesafe', label: 'Mesafe', en: 'Distance' },
      { key: 'konveyor', label: 'Konveyör', en: 'Conveyor' },
    ],
  },
];

const DATA_LABEL: Record<DataSheet, string> = { kaynak: 'Kaynak (Resource)', kume: 'Kaynak kümesi (Set)', degisken: 'Değişken (Variable)', cizelge: 'Çizelge (Schedule)', istatistik: 'İstatistik (Statistic)', tasiyici: 'Taşıyıcı (Transporter)', mesafe: 'Mesafe (Distance)', konveyor: 'Konveyör (Conveyor)', sira: 'İş sırası (Sequence)' };

/** Proje çubuğundaki küçük modül simgesi (şemadaki şekillerin küçültülmüşü) */
function KindIcon({ kind }: { kind: Kind }) {
  const W = 34, H = 20, x = 1, y = 2;
  const d: Record<Kind, string> = {
    create: `M${x},${y} H${x + W - 8} L${x + W},${y + H / 2} L${x + W - 8},${y + H} H${x} Z`,
    dispose: `M${x + 8},${y} H${x + W} V${y + H} H${x + 8} L${x},${y + H / 2} Z`,
    process: `M${x},${y + 3} Q${x},${y} ${x + 3},${y} H${x + W - 3} Q${x + W},${y} ${x + W},${y + 3} V${y + H - 3} Q${x + W},${y + H} ${x + W - 3},${y + H} H${x + 3} Q${x},${y + H} ${x},${y + H - 3} Z`,
    decide: `M${x + W / 2},${y - 1} L${x + W},${y + H / 2} L${x + W / 2},${y + H + 1} L${x},${y + H / 2} Z`,
    assign: `M${x},${y} H${x + W} V${y + H} H${x} Z`,
    record: `M${x},${y} H${x + W} V${y + H - 4} Q${x + W * 0.75},${y + H + 3} ${x + W / 2},${y + H - 3} T${x},${y + H - 3} Z`,
    batch: `M${x},${y} L${x + W - 9},${y + 4} V${y + H - 4} L${x},${y + H} Z M${x + W - 9},${y + 4} H${x + W} V${y + H - 4} H${x + W - 9}`,
    separate: `M${x},${y + 4} H${x + 9} L${x + W},${y} V${y + H} L${x + 9},${y + H - 4} H${x} Z`,
    hold: `M${x},${y} H${x + W} V${y + H} H${x} Z M${x + 4},${y + 3} V${y + H - 3} M${x + 7},${y + 3} V${y + H - 3}`,
    signal: `M${x},${y} H${x + W} L${x + W - 6},${y + H / 2} L${x + W},${y + H} H${x} Z`,
    match: `M${x},${y} L${x + 8},${y + H / 2} L${x},${y + H} H${x + W} V${y} Z`,
    station: `M${x},${y} H${x + W} V${y + H} H${x} Z`,
    route: `M${x + 6},${y} H${x + W} L${x + W - 6},${y + H} H${x} Z`,
    request: `M${x},${y} H${x + W - 7} L${x + W},${y + H / 2} L${x + W - 7},${y + H} H${x} Z`,
    transport: `M${x + 6},${y} H${x + W} L${x + W - 6},${y + H} H${x} Z M${x + 10},${y + H - 3} h2 M${x + W - 14},${y + H - 3} h2`,
    free: `M${x + 7},${y} H${x + W} V${y + H} H${x + 7} L${x},${y + H / 2} Z`,
    access: `M${x},${y} H${x + W} V${y + H} H${x} Z M${x},${y + H - 4} H${x + W}`,
    convey: `M${x + 6},${y} H${x + W} L${x + W - 6},${y + H} H${x} Z M${x + 3},${y + H - 4} H${x + W - 4}`,
    exit: `M${x},${y} H${x + W} V${y + H} H${x} Z M${x},${y + 4} H${x + W}`,
    search: `M${x},${y} H${x + W} V${y + H} H${x} Z M${x + 7},${y + H - 7} a3,3 0 1,0 0.1,0 M${x + 9},${y + H - 5} l3,3`,
    remove: `M${x},${y} H${x + W - 7} L${x + W},${y + 7} V${y + H} H${x} Z`,
    pickstation: `M${x + 6},${y} H${x + W} L${x + W - 6},${y + H} H${x} Z M${x + W - 14},${y + H / 2} l5,-4 M${x + W - 14},${y + H / 2} l5,4`,
  };
  return (
    <svg width={W + 2} height={H + 4} viewBox={`0 0 ${W + 2} ${H + 4}`} aria-hidden="true">
      <path d={d[kind]} className={`node node-${kind}`} />
    </svg>
  );
}

/* ───────── Araç çubuğu simgeleri ───────── */

function Icon({ name }: { name: string }) {
  const p: Record<string, JSX.Element> = {
    yeni: <path d="M4 1h6l3 3v11H4z M10 1v3h3" />,
    ac: <path d="M1 4h5l1.5 1.5H15v8.5H1z M1 7h14" />,
    kaydet: <path d="M2 2h10l2 2v10H2z M5 2v4h6V2 M4 14v-5h8v5" />,
    geri: <path d="M5 4 2 7l3 3 M2 7h8a4 4 0 0 1 0 8H7" />,
    ileri: <path d="m11 4 3 3-3 3 M14 7H6a4 4 0 0 0 0 8h3" />,
    calistir: <path d="M4 2.5v11l9-5.5z" className="fill" />,
    duraklat: <path d="M4 3h3v10H4z M9 3h3v10H9z" className="fill" />,
    durdur: <path d="M3.5 3.5h9v9h-9z" className="fill" />,
    hizli: <path d="M1.5 3v10l6-5z M8 3v10l6-5z" className="fill" />,
    ayar: <path d="M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z M8 1v2.2 M8 12.8V15 M1 8h2.2 M12.8 8H15 M3 3l1.6 1.6 M11.4 11.4 13 13 M13 3l-1.6 1.6 M4.6 11.4 3 13" />,
    denetle: <path d="m2.5 8.5 3.5 3.5 7.5-8" />,
    rapor: <path d="M2 14h12 M4 12V7 M7 12V3 M10 12V8 M13 12V5" />,
    sil: <path d="M3 4h10 M6 4V2h4v2 M4.5 4l.8 10h5.4l.8-10" />,
  };
  return (
    <svg className="tb-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">{p[name]}</svg>
  );
}

/* ───────── Yardımcılar ───────── */

const RUN_DEFAULTS: SimModel['run'] = { replications: 10, length: 480, warmup: 0, timeUnit: 'dakika', seed: 12345 };

function blankModel(models: SimModel[]): SimModel {
  let n = 1;
  while (models.some((m) => m.name === `Model ${n}`)) n++;
  return {
    id: 's' + uid(), name: `Model ${n}`, description: '', modules: [], resources: [], variables: [],
    run: { ...RUN_DEFAULTS }, updatedAt: new Date().toISOString(),
  };
}

/** Kopyalanan modülün bağlantılarını temizler (yapıştırılan kopya bağlantısız gelir) */
function unlinked(m: FlowModule): FlowModule {
  const c = structuredClone(m) as FlowModule;
  switch (c.kind) {
    case 'dispose': break;
    case 'decide': c.branches = c.branches.map((b) => ({ ...b, next: null })); c.elseNext = null; break;
    case 'match': c.inputs = c.inputs.map((i) => ({ ...i, next: null })); break;
    case 'route': case 'transport': case 'convey': c.destination = null; break;
    case 'search': c.next = null; c.elseNext = null; break;
    case 'remove': c.next = null; c.removedNext = null; break;
    case 'pickstation': c.candidates = c.candidates.map((x) => ({ ...x, station: null })); break;
    case 'separate': c.next = null; c.duplicateNext = null; break;
    default: c.next = null;
  }
  return c;
}

function summary(m: FlowModule): string {
  switch (m.kind) {
    case 'create': return m.arrivalType === 'cizelge' ? `çizelge: ${m.schedule ?? '?'}` : `${m.entityType} · ${m.interarrival}`;
    case 'process': return m.action === 'delay' ? m.delay : `${m.resources.map((r) => `${r.quantity} ${r.type === 'kume' ? `{${r.resource}}` : r.resource}`).join(', ')} · ${m.delay}`;
    case 'decide': return m.type === 'olasilik' ? `olasılık: %${m.branches.map((b) => b.value).join(' / %')}` : `koşul: ${m.branches.map((b) => b.value).join(' | ')}`;
    case 'assign': return m.assignments.map((a) => `${a.name} = ${a.value}`).join(' ; ');
    case 'record': return m.tallyName;
    case 'batch': return `${m.size} · ${m.type === 'gecici' ? 'geçici' : 'kalıcı'}`;
    case 'separate': return m.type === 'kopyala' ? `${m.copies} kopya` : 'grubu ayır';
    case 'hold': return m.type === 'sinyal' ? `sinyal ${m.signal}` : m.condition;
    case 'signal': return `sinyal ${m.value}`;
    case 'match': return m.inputs.map((i) => i.entityType).join(' + ');
    case 'route': return `${m.type === 'sira' ? 'iş sırası' : 'istasyon'} · ${m.duration}`;
    case 'request': return `${m.transporter} · ${TRANSPORTER_RULE_LABEL[m.rule]}`;
    case 'transport': case 'convey': return `${m.kind === 'transport' ? m.transporter : m.conveyor} → ${m.type === 'sira' ? 'iş sırası' : 'istasyon'}`;
    case 'free': return m.transporter;
    case 'access': return `${m.conveyor} · ${m.cells} hücre`;
    case 'exit': return m.conveyor;
    case 'search': return `${m.queue} · ${m.condition} → ${m.saveVar || 'J'}`;
    case 'remove': return `${m.queue} · sıra ${m.rank}`;
    case 'pickstation': return m.candidates.map((c) => c.expr).join(' | ');
    default: return '';
  }
}

/** Tablo hücresinde ifade girişi: hatalıysa kırmızı çerçeve ve açıklama */
function ExprCell({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const err = value.trim() ? checkExpr(value) : 'İfade boş';
  return <input className={'cell-input mono' + (err ? ' bad' : '')} value={value} title={err ?? ''} onChange={(e) => onChange(e.target.value)} />;
}

function TextCell({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="cell-input" value={value} onChange={(e) => onChange(e.target.value)} />;
}

/* ───────── Tablo görünümü (Arena spreadsheet view) ───────── */

function FlowSheet({ model, kind, selected, onSelect, onOpen, onPatch, onDelete }: {
  model: SimModel; kind: Kind; selected: string | null;
  onSelect: (id: string) => void; onOpen: (id: string) => void;
  onPatch: (m: FlowModule) => void; onDelete: (id: string) => void;
}) {
  const rows = model.modules.filter((m) => m.kind === kind);
  const cols: string[] = ['Ad'];
  if (kind === 'create') cols.push('Varlık tipi', 'Varışlar arası süre', 'Varış başına', 'En fazla varış', 'İlk varış');
  else if (kind === 'process') cols.push('Eylem', 'Kaynaklar', 'Süre (Delay)', 'Süre tipi', 'Öncelik');
  else if (kind === 'record') cols.push('İstatistik adı', 'Değer / öznitelik');
  else if (kind === 'batch') cols.push('Grup büyüklüğü', 'Tip');
  else if (kind === 'route') cols.push('Taşıma süresi', 'Hedef');
  else if (kind !== 'dispose' && kind !== 'station') cols.push('Ayrıntı');
  return (
    <table className="sheet-table">
      <thead>
        <tr><th className="rownum">#</th>{cols.map((c) => <th key={c}>{c}</th>)}<th className="act" /></tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr><td colSpan={cols.length + 2} className="sheet-empty">Modelde {KIND_LABEL[kind]} modülü yok. Soldaki panelden şemaya sürükleyerek ekleyin.</td></tr>
        )}
        {rows.map((m, k) => {
          const set = (patch: Partial<FlowModule>) => onPatch({ ...m, ...patch } as FlowModule);
          return (
            <tr key={m.id} className={selected === m.id ? 'on' : ''} onClick={() => onSelect(m.id)} onDoubleClick={() => onOpen(m.id)}>
              <td className="rownum">{k + 1}</td>
              <td><TextCell value={m.name} onChange={(v) => set({ name: v })} /></td>
              {m.kind === 'create' && (
                <>
                  <td><TextCell value={m.entityType} onChange={(v) => set({ entityType: v } as Partial<FlowModule>)} /></td>
                  <td>{m.arrivalType === 'cizelge' ? <span className="muted">çizelge: {m.schedule}</span> : <ExprCell value={m.interarrival} onChange={(v) => set({ interarrival: v } as Partial<FlowModule>)} />}</td>
                  <td><ExprCell value={m.batchSize} onChange={(v) => set({ batchSize: v } as Partial<FlowModule>)} /></td>
                  <td><input className="cell-input num" type="number" min={0} value={m.maxArrivals} onChange={(e) => set({ maxArrivals: Math.max(0, Math.round(Number(e.target.value) || 0)) } as Partial<FlowModule>)} /></td>
                  <td><ExprCell value={m.firstCreation} onChange={(v) => set({ firstCreation: v } as Partial<FlowModule>)} /></td>
                </>
              )}
              {m.kind === 'process' && (
                <>
                  <td>
                    <select className="cell-input" value={m.action} onChange={(e) => set({ action: e.target.value } as Partial<FlowModule>)}>
                      {Object.entries(ACTION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td className="muted">{m.action === 'delay' ? '—' : m.resources.map((r) => `${r.quantity} × ${r.type === 'kume' ? `küme ${r.resource}` : r.resource}`).join(', ') || '—'}</td>
                  <td><ExprCell value={m.delay} onChange={(v) => set({ delay: v } as Partial<FlowModule>)} /></td>
                  <td>
                    <select className="cell-input" value={m.allocation} onChange={(e) => set({ allocation: e.target.value } as Partial<FlowModule>)}>
                      <option value="VA">Katma değerli</option><option value="NVA">Katma değersiz</option><option value="Transfer">Taşıma</option>
                      <option value="Wait">Bekleme</option><option value="Other">Diğer</option>
                    </select>
                  </td>
                  <td>
                    <select className="cell-input" value={m.priority} onChange={(e) => set({ priority: Number(e.target.value) } as Partial<FlowModule>)}>
                      <option value={1}>Yüksek (1)</option><option value={2}>Orta (2)</option><option value={3}>Düşük (3)</option>
                    </select>
                  </td>
                </>
              )}
              {m.kind === 'record' && (
                <>
                  <td><TextCell value={m.tallyName} onChange={(v) => set({ tallyName: v } as Partial<FlowModule>)} /></td>
                  <td><TextCell value={m.value} onChange={(v) => set({ value: v } as Partial<FlowModule>)} /></td>
                </>
              )}
              {m.kind === 'batch' && (
                <>
                  <td><ExprCell value={m.size} onChange={(v) => set({ size: v } as Partial<FlowModule>)} /></td>
                  <td className="muted">{m.type === 'gecici' ? 'Geçici' : 'Kalıcı'}</td>
                </>
              )}
              {m.kind === 'route' && (
                <>
                  <td><ExprCell value={m.duration} onChange={(v) => set({ duration: v } as Partial<FlowModule>)} /></td>
                  <td className="muted">{m.type === 'sira' ? 'İş sırasına göre' : model.modules.find((x) => x.id === m.destination)?.name ?? '—'}</td>
                </>
              )}
              {(m.kind === 'decide' || m.kind === 'assign' || m.kind === 'separate' || m.kind === 'hold' || m.kind === 'signal' || m.kind === 'match'
                || m.kind === 'request' || m.kind === 'transport' || m.kind === 'free' || m.kind === 'access' || m.kind === 'convey' || m.kind === 'exit'
                || m.kind === 'search' || m.kind === 'remove' || m.kind === 'pickstation') && (
                <td className="muted mono">{summary(m)}</td>
              )}
              <td className="act">
                <button className="tb-mini" title="Düzenle (iletişim kutusu)" onClick={(e) => { e.stopPropagation(); onOpen(m.id); }}>…</button>
                <button className="tb-mini" title="Sil" onClick={(e) => { e.stopPropagation(); if (confirm(`"${m.name}" modülü silinsin mi?`)) onDelete(m.id); }}>✕</button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ───────── Menü çubuğu ───────── */

interface MenuItem { label?: string; key?: string; onClick?: () => void; disabled?: boolean; sep?: boolean; sub?: MenuItem[] }

function MenuBar({ menus }: { menus: { title: string; items: MenuItem[] }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  const run = (it: MenuItem) => { if (it.disabled || !it.onClick) return; setOpen(null); it.onClick(); };
  const renderItems = (items: MenuItem[]) => items.map((it, k) => it.sep
    ? <div key={k} className="menu-sep" />
    : (
      <div key={k} className={'menu-item' + (it.disabled ? ' disabled' : '') + (it.sub ? ' has-sub' : '')} onClick={() => run(it)}>
        <span>{it.label}</span>
        {it.key && <span className="menu-key">{it.key}</span>}
        {it.sub && <span className="menu-key">▸</span>}
        {it.sub && <div className="menu-drop sub">{renderItems(it.sub)}</div>}
      </div>
    ));
  return (
    <div className="menubar" ref={ref}>
      {menus.map((m, k) => (
        <div key={m.title} className={'menu' + (open === k ? ' open' : '')}>
          <button onMouseDown={(e) => { e.preventDefault(); setOpen(open === k ? null : k); }} onMouseEnter={() => open !== null && setOpen(k)}>{m.title}</button>
          {open === k && <div className="menu-drop">{renderItems(m.items)}</div>}
        </div>
      ))}
    </div>
  );
}

/* ───────── İletişim kutusu ───────── */

function Dialog({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  return (
    <div className="arena-dlg-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'arena-dlg' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="arena-dlg-title"><span>{title}</span><button onClick={onClose} aria-label="Kapat">✕</button></div>
        <div className="arena-dlg-body">{children}</div>
        <div className="arena-dlg-foot">{footer ?? <button className="ab primary" onClick={onClose}>Tamam</button>}</div>
      </div>
    </div>
  );
}

/* ───────── Çalışma alanı ───────── */

type DialogState =
  | { kind: 'module'; id: string }
  | { kind: 'ayarlar' }
  | { kind: 'ac' }
  | { kind: 'denetle' }
  | { kind: 'hakkinda' }
  | { kind: 'aciklama' }
  | null;

interface Anim { trace: Trace; end: number; t: number; playing: boolean; speed: number; snap: string }

export function ArenaWorkspace(props: {
  models: SimModel[];
  setModels: (m: SimModel[]) => void;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onSave: SaveFn;
  onNavigate: (t: NavTarget) => void;
}) {
  const { models, setModels } = props;
  const model = models.find((m) => m.id === props.openId) ?? null;

  // Açık model yoksa (ilk açılış) boş bir model oluştur
  useEffect(() => {
    if (!model) {
      const last = models[0];
      if (last) props.setOpenId(last.id);
      else {
        const m = blankModel(models);
        setModels([m, ...models]);
        props.setOpenId(m.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model?.id, models.length]);

  if (!model) return <div className="arena" />;
  return <Workspace key={model.id} {...props} model={model} />;
}

function Workspace({ model, models, setModels, setOpenId, onSave, onNavigate }: {
  model: SimModel; models: SimModel[]; setModels: (m: SimModel[]) => void;
  setOpenId: (id: string | null) => void; onSave: SaveFn; onNavigate: (t: NavTarget) => void;
}) {
  const tu = unitLabel[model.run.timeUnit];
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>('create');
  const [showSheet, setShowSheet] = useState(true);
  const [showBar, setShowBar] = useState(true);
  const [sheetH, setSheetH] = useState(230);
  const [openPanels, setOpenPanels] = useState<Record<string, boolean>>({ temel: true, ileri: true, tasima: true, raporlar: true, gezinme: false });
  const [dialog, setDialog] = useState<DialogState>(null);
  const [view, setView] = useState<'model' | 'rapor'>('model');
  const [res, setRes] = useState<{ result: SimRunResult; snap: string } | null>(null);
  const [busy, setBusy] = useState<null | 'rapor' | 'anim'>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('Hazır');
  const [anim, setAnim] = useState<Anim | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const clip = useRef<FlowModule | null>(null);
  const hist = useRef<{ past: SimModel[]; future: SimModel[] }>({ past: [], future: [] });
  const [, bump] = useState(0);

  const validation = useMemo(() => validateModel(model), [model]);
  const selected = model.modules.find((m) => m.id === sel) ?? null;
  const snapshot = (m: SimModel) => JSON.stringify({ ...m, updatedAt: '', layout: undefined });
  const stale = res && res.snap !== snapshot(model);

  useEffect(() => () => cancelRef.current?.(), []);
  useEffect(() => { if (err) setStatus('Hata: ' + err.split('\n')[0]); }, [err]);

  /* ── Model değişiklikleri (geri al / yinele) ── */
  const commit = (m: SimModel) => setModels(models.map((x) => (x.id === m.id ? { ...m, updatedAt: new Date().toISOString() } : x)));
  const change = (m: SimModel) => {
    const h = hist.current;
    h.past.push(model);
    if (h.past.length > 100) h.past.shift();
    h.future = [];
    commit(m);
  };
  const undo = () => {
    const h = hist.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(model);
    commit(prev);
    bump((x) => x + 1);
  };
  const redo = () => {
    const h = hist.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(model);
    commit(next);
    bump((x) => x + 1);
  };

  const patchModule = (m: FlowModule) => change({ ...model, modules: model.modules.map((x) => (x.id === m.id ? m : x)) });
  const deleteModule = (id: string) => {
    change({
      ...model,
      modules: model.modules.filter((x) => x.id !== id).map((x) => clearLinks(x, id)),
    });
    if (sel === id) setSel(null);
  };
  const addModule = (kind: Kind, at?: Pos) => {
    const m = newModule(kind, model);
    let modules = [...model.modules, m];
    // Arena "Auto-Connect": yeni modül, seçili modülün boş çıkışına bağlanır
    if (selected && kind !== 'create') modules = modules.map((x) => (x.id === selected.id ? linkFirstEmpty(x, m) : x));
    const layout = { ...modulePositions(model), [m.id]: at ?? placeNear(model, selected?.id ?? null) };
    change({ ...model, modules, layout });
    setSel(m.id);
    setSheet(kind);
    setStatus(`${KIND_LABEL[kind]} eklendi. Düzenlemek için çift tıklayın.`);
  };
  const copySel = () => { if (selected) { clip.current = selected; setStatus(`"${selected.name}" kopyalandı.`); } };
  const paste = () => {
    const src = clip.current;
    if (!src) return;
    const c = unlinked(src);
    c.id = 'm' + uid();
    let name = `${src.name} kopya`;
    let n = 2;
    while (model.modules.some((x) => x.name === name)) name = `${src.name} kopya ${n++}`;
    c.name = name;
    const pos = modulePositions(model);
    const p = pos[src.id] ?? { x: 40, y: 40 };
    change({ ...model, modules: [...model.modules, c], layout: { ...pos, [c.id]: { x: p.x + 30, y: p.y + 30 } } });
    setSel(c.id);
  };

  /* ── Dosya ── */
  const newFile = () => {
    const m = blankModel(models);
    setModels([m, ...models]);
    setOpenId(m.id);
  };
  const openTemplate = (build: () => SimModel) => {
    const m = build();
    setModels([m, ...models]);
    setOpenId(m.id);
  };
  const openFromDisk = () => pickJSON<SimModel>().then((m) => {
    if (m && Array.isArray(m.modules)) {
      const copy = { ...m, id: 's' + uid() };
      setModels([copy, ...models]);
      setOpenId(copy.id);
    }
  }).catch(() => {});
  const saveToDisk = () => { downloadJSON(`${model.name}.json`, model); setStatus(`"${model.name}.json" indirildi.`); };
  const saveAs = () => {
    const name = prompt('Yeni model adı', `${model.name} (kopya)`);
    if (!name) return;
    const copy = { ...structuredClone(model), id: 's' + uid(), name };
    setModels([copy, ...models]);
    setOpenId(copy.id);
  };
  const rename = () => {
    const name = prompt('Model adı', model.name);
    if (name) change({ ...model, name });
  };

  /* ── Çalıştırma ── */
  const checkFirst = (what: string) => {
    setErr('');
    if (validation.errors.length) {
      setErr(`${what} başlatılamadı:\n` + validation.errors.join('\n'));
      setDialog({ kind: 'denetle' });
      return false;
    }
    return true;
  };
  const runFast = () => {
    if (busy || !checkFirst('Benzetim')) return;
    setAnim(null);
    const snap = snapshot(model);
    setBusy('rapor');
    setProgress({ done: 0, total: model.run.replications });
    setStatus('Çalışıyor…');
    const job = runSimulationAsync(model, (done, total) => { setProgress({ done, total }); setStatus(`Çalışıyor: tekrar ${done}/${total}`); });
    cancelRef.current = job.cancel;
    job.promise
      .then((result) => {
        setRes({ result, snap });
        setView('rapor');
        setStatus(`Tamamlandı: ${model.run.replications} tekrar, ${result.totalEvents.toLocaleString('tr-TR')} olay, ${fmtNum(result.elapsedMs / 1000, 2)} sn`);
      })
      .catch((e) => {
        if (e instanceof SimCancelled) setStatus('Benzetim durduruldu.');
        else setErr((e as Error).message);
      })
      .finally(() => { setBusy(null); setProgress(null); cancelRef.current = null; });
  };
  const runAnim = () => {
    if (anim) { setAnim({ ...anim, playing: !anim.playing, t: anim.t >= anim.end ? 0 : anim.t }); return; }
    if (busy || !checkFirst('Animasyon')) return;
    const snap = snapshot(model);
    setBusy('anim');
    setStatus('Animasyon hazırlanıyor…');
    const job = runAnimationAsync(model);
    cancelRef.current = job.cancel;
    job.promise
      .then(({ trace, end }) => {
        setAnim({ trace, end, t: 0, playing: true, speed: defaultSpeed(end), snap });
        setView('model');
        setStatus('Animasyon oynatılıyor (1. tekrar).');
      })
      .catch((e) => { if (!(e instanceof SimCancelled)) setErr((e as Error).message); })
      .finally(() => { setBusy(null); cancelRef.current = null; });
  };
  const pause = () => { if (anim) setAnim({ ...anim, playing: false }); };
  const stop = () => {
    cancelRef.current?.();
    if (anim) { setAnim(null); setStatus('Animasyon sonlandırıldı.'); }
  };

  // Animasyon oynatma (~30 kare/sn)
  const lastFrame = useRef<number | null>(null);
  useEffect(() => {
    if (!anim?.playing) { lastFrame.current = null; return; }
    lastFrame.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - (lastFrame.current ?? now)) / 1000;
      lastFrame.current = now;
      setAnim((a) => {
        if (!a || !a.playing) return a;
        const t = Math.min(a.end, a.t + dt * a.speed);
        return { ...a, t, playing: t < a.end };
      });
    }, 33);
    return () => clearInterval(id);
  }, [anim?.playing]);
  // Model değişirse animasyon geçersiz
  useEffect(() => {
    if (anim && anim.snap !== snapshot(model)) setAnim(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);
  const overlay = anim
    ? overlayAt(anim.trace, anim.t, `t = ${fmtNum(anim.t, 1)} ${tu}${anim.trace.truncatedAt !== null && anim.t > anim.trace.truncatedAt ? ' (kayıt sınırı aşıldı)' : ''}`)
    : null;

  /* ── Klavye kısayolları ── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'F5') { e.preventDefault(); if (e.shiftKey) stop(); else runAnim(); return; }
      if (e.key === 'F6') { e.preventDefault(); runFast(); return; }
      if (e.key === 'F4') { e.preventDefault(); setDialog({ kind: 'denetle' }); return; }
      if (!ctrl || typing || dialog) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
      else if (k === 'c') { copySel(); }
      else if (k === 'v') { e.preventDefault(); paste(); }
      else if (k === 's') { e.preventDefault(); saveToDisk(); }
      else if (k === 'n') { e.preventDefault(); newFile(); }
      else if (k === 'o') { e.preventDefault(); setDialog({ kind: 'ac' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ── Tablo görünümü boyutlandırma ── */
  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = sheetH;
    const move = (ev: PointerEvent) => setSheetH(Math.min(window.innerHeight - 200, Math.max(110, h0 - (ev.clientY - y0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const sysW = res?.result.rows.find((x) => x.stat === 'Ortalama sistemde kalma süresi');
  const canUndo = hist.current.past.length > 0;
  const canRedo = hist.current.future.length > 0;

  const menus: { title: string; items: MenuItem[] }[] = [
    {
      title: 'Dosya', items: [
        { label: 'Yeni', key: 'Ctrl+N', onClick: newFile },
        { label: 'Aç…', key: 'Ctrl+O', onClick: () => setDialog({ kind: 'ac' }) },
        { label: 'Bilgisayardan aç…', onClick: openFromDisk },
        { label: 'Örnek modeller', sub: SIM_TEMPLATES.map((t) => ({ label: t.title, onClick: () => openTemplate(t.build) })) },
        { label: 'Kitap örnekleri (Kelton, Simulation with Arena)', sub: KELTON_TEMPLATES.map((t) => ({ label: t.title, onClick: () => openTemplate(t.build) })) },
        { sep: true },
        { label: 'Bilgisayara kaydet', key: 'Ctrl+S', onClick: saveToDisk },
        { label: 'Farklı kaydet…', onClick: saveAs },
        { label: 'Arşive kaydet…', onClick: () => onSave('benzetim', model.name, sysW ? `W = ${fmtNum(sysW.mean, 3)} ${tu} · ${model.run.replications} tekrar` : `${model.modules.length} modül`, model) },
        { sep: true },
        { label: 'Modeli yeniden adlandır…', onClick: rename },
        { label: 'Model açıklaması…', onClick: () => setDialog({ kind: 'aciklama' }) },
        { sep: true },
        { label: 'Raporu Excel\'e aktar', disabled: !res, onClick: () => res && exportSimExcel(model, res.result) },
        { label: 'Yazdır / PDF', disabled: !res, onClick: () => { setView('rapor'); setTimeout(() => window.print(), 100); } },
      ],
    },
    {
      title: 'Düzen', items: [
        { label: 'Geri al', key: 'Ctrl+Z', disabled: !canUndo, onClick: undo },
        { label: 'Yinele', key: 'Ctrl+Y', disabled: !canRedo, onClick: redo },
        { sep: true },
        { label: 'Kopyala', key: 'Ctrl+C', disabled: !selected, onClick: copySel },
        { label: 'Yapıştır', key: 'Ctrl+V', disabled: !clip.current, onClick: paste },
        { label: 'Sil', key: 'Delete', disabled: !selected, onClick: () => selected && confirm(`"${selected.name}" silinsin mi?`) && deleteModule(selected.id) },
        { sep: true },
        { label: 'Modülü düzenle…', disabled: !selected, onClick: () => selected && setDialog({ kind: 'module', id: selected.id }) },
      ],
    },
    {
      title: 'Görünüm', items: [
        { label: (showBar ? '✓ ' : '') + 'Proje çubuğu', onClick: () => setShowBar(!showBar) },
        { label: (showSheet ? '✓ ' : '') + 'Tablo görünümü', onClick: () => setShowSheet(!showSheet) },
        { sep: true },
        { label: 'Model penceresi', onClick: () => setView('model') },
        { label: 'Rapor', disabled: !res, onClick: () => setView('rapor') },
      ],
    },
    {
      title: 'Çalıştır', items: [
        { label: anim?.playing ? 'Devam ediyor…' : anim ? 'Devam et' : 'Çalıştır (animasyonlu)', key: 'F5', disabled: busy === 'rapor', onClick: runAnim },
        { label: 'Hızlı çalıştır ve raporla', key: 'F6', disabled: !!busy, onClick: runFast },
        { label: 'Duraklat', disabled: !anim?.playing, onClick: pause },
        { label: 'Sonlandır', key: 'Shift+F5', disabled: !anim && !busy, onClick: stop },
        { sep: true },
        { label: 'Modeli denetle', key: 'F4', onClick: () => setDialog({ kind: 'denetle' }) },
        { label: 'Çalıştırma ayarları…', onClick: () => setDialog({ kind: 'ayarlar' }) },
      ],
    },
    {
      title: 'Araçlar', items: [
        { label: 'Girdi Analizi (Input Analyzer)', onClick: () => onNavigate('girdi-analizi') },
        { label: 'Senaryo Karşılaştırma (Process Analyzer)', onClick: () => onNavigate('surec-analizi') },
        { label: 'Optimizasyon (OptQuest benzeri)', onClick: () => onNavigate('optimizasyon') },
        { sep: true },
        { label: 'Rassal sayı üretimi', onClick: () => onNavigate('rassal') },
        { label: 'Kuyruk teorisi hesaplayıcı', onClick: () => onNavigate('kuyruk') },
        { sep: true },
        { label: 'Arşiv', onClick: () => onNavigate('arsiv') },
        { label: 'Diğer modüller', sub: [
          { label: 'Mühendislik Ekonomisi', onClick: () => onNavigate('ekonomi') },
          { label: 'Portföy Yatırımları', onClick: () => onNavigate('portfoy') },
          { label: 'Bulanık Mantık', onClick: () => onNavigate('bulanik') },
          { label: 'Ana sayfa', onClick: () => onNavigate('home') },
        ] },
        { label: 'Ayarlar', onClick: () => onNavigate('ayarlar') },
      ],
    },
    {
      title: 'Yardım', items: [
        { label: 'Dersler ve örnekler', onClick: () => onNavigate('egitim') },
        { label: 'Doğrulama merkezi', onClick: () => onNavigate('dogrulama') },
        { sep: true },
        { label: 'TÜRGEN hakkında', onClick: () => setDialog({ kind: 'hakkinda' }) },
      ],
    },
  ];

  const dlgModule = dialog?.kind === 'module' ? model.modules.find((m) => m.id === dialog.id) : null;
  const flowSheet = (['create', 'dispose', 'process', 'decide', 'batch', 'separate', 'assign', 'record', 'hold', 'signal', 'match', 'station', 'route',
    'request', 'transport', 'free', 'access', 'convey', 'exit', 'search', 'remove', 'pickstation'] as string[]).includes(sheet);
  const sheetTitle = flowSheet ? `${KIND_LABEL[sheet as Kind]} — akış modülleri` : DATA_LABEL[sheet as DataSheet];

  return (
    <div className={'arena' + (showBar ? '' : ' no-bar') + (showSheet && view === 'model' ? '' : ' no-sheet')}>
      <MenuBar menus={menus} />

      <div className="toolbar">
        <button className="tb" title="Yeni (Ctrl+N)" onClick={newFile}><Icon name="yeni" /></button>
        <button className="tb" title="Aç (Ctrl+O)" onClick={() => setDialog({ kind: 'ac' })}><Icon name="ac" /></button>
        <button className="tb" title="Bilgisayara kaydet (Ctrl+S)" onClick={saveToDisk}><Icon name="kaydet" /></button>
        <span className="tb-sep" />
        <button className="tb" title="Geri al (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Icon name="geri" /></button>
        <button className="tb" title="Yinele (Ctrl+Y)" disabled={!canRedo} onClick={redo}><Icon name="ileri" /></button>
        <button className="tb" title="Seçili modülü sil" disabled={!selected} onClick={() => selected && confirm(`"${selected.name}" silinsin mi?`) && deleteModule(selected.id)}><Icon name="sil" /></button>
        <span className="tb-sep" />
        <button className={'tb run' + (anim?.playing ? ' on' : '')} title="Çalıştır — animasyonlu (F5)" disabled={busy === 'rapor'} onClick={runAnim}><Icon name="calistir" /></button>
        <button className="tb" title="Duraklat" disabled={!anim?.playing} onClick={pause}><Icon name="duraklat" /></button>
        <button className="tb stop" title="Sonlandır (Shift+F5)" disabled={!anim && !busy} onClick={stop}><Icon name="durdur" /></button>
        <button className="tb wide" title="Hızlı çalıştır ve raporla (F6)" disabled={!!busy} onClick={runFast}>
          <Icon name="hizli" /><span>{busy === 'rapor' && progress ? `Tekrar ${progress.done}/${progress.total}` : 'Hızlı çalıştır'}</span>
        </button>
        <span className="tb-sep" />
        <button className="tb" title="Modeli denetle (F4)" onClick={() => setDialog({ kind: 'denetle' })}><Icon name="denetle" /></button>
        <button className="tb" title="Çalıştırma ayarları" onClick={() => setDialog({ kind: 'ayarlar' })}><Icon name="ayar" /></button>
        <button className="tb" title="Rapor" disabled={!res} onClick={() => setView('rapor')}><Icon name="rapor" /></button>
        <span className="tb-spacer" />
        <span className="tb-run-info">{model.run.replications} tekrar × {fmtNum(model.run.length, 0)} {tu}{model.run.warmup > 0 ? ` · ısınma ${fmtNum(model.run.warmup, 0)}` : ''}</span>
      </div>

      {showBar && (
        <aside className="projectbar">
          {PANELS.map((p) => (
            <section key={p.key} className="pb-panel">
              <button className="pb-head" onClick={() => setOpenPanels({ ...openPanels, [p.key]: !openPanels[p.key] })}>
                <span className="pb-caret">{openPanels[p.key] ? '▾' : '▸'}</span>{p.title}<span className="pb-en">{p.en}</span>
              </button>
              {openPanels[p.key] && (
                <div className="pb-body">
                  <div className="pb-grid">
                    {p.flow.map((k) => (
                      <button
                        key={k}
                        className={'pb-item' + (sheet === k ? ' on' : '')}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData(DND_KIND, k); e.dataTransfer.effectAllowed = 'copy'; }}
                        onClick={() => setSheet(k)}
                        onDoubleClick={() => addModule(k)}
                        title={`${KIND_LABEL[k]}: şemaya sürükleyin (çift tıklama: seçili modülün yanına ekler)`}
                      >
                        <KindIcon kind={k} />
                        <span>{KIND_LABEL[k]}</span>
                      </button>
                    ))}
                  </div>
                  {p.data.length > 0 && (
                    <div className="pb-data">
                      {p.data.map((d) => (
                        <button key={d.key} className={'pb-row' + (sheet === d.key ? ' on' : '')} onClick={() => { setSheet(d.key); setShowSheet(true); setView('model'); }}>
                          <span className="pb-table-ico">▦</span>{d.label}<span className="pb-en">{d.en}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          ))}
          <section className="pb-panel">
            <button className="pb-head" onClick={() => setOpenPanels({ ...openPanels, raporlar: !openPanels.raporlar })}>
              <span className="pb-caret">{openPanels.raporlar ? '▾' : '▸'}</span>Raporlar<span className="pb-en">Reports</span>
            </button>
            {openPanels.raporlar && (
              <div className="pb-body pb-data">
                <button className="pb-row" disabled={!res} onClick={() => setView('rapor')}><span className="pb-table-ico">▤</span>Kategori özeti</button>
                <button className="pb-row" disabled={!res} onClick={() => res && exportSimExcel(model, res.result)}><span className="pb-table-ico">▤</span>Excel'e aktar</button>
                {!res && <p className="pb-note">Rapor için ⏩ Hızlı çalıştır (F6).</p>}
              </div>
            )}
          </section>
          <section className="pb-panel">
            <button className="pb-head" onClick={() => setOpenPanels({ ...openPanels, gezinme: !openPanels.gezinme })}>
              <span className="pb-caret">{openPanels.gezinme ? '▾' : '▸'}</span>Gezinme<span className="pb-en">Navigate</span>
            </button>
            {openPanels.gezinme && (
              <div className="pb-body pb-data">
                {model.modules.length === 0 && <p className="pb-note">Modelde modül yok.</p>}
                {model.modules.map((m) => (
                  <button key={m.id} className={'pb-row' + (sel === m.id ? ' on' : '')} onClick={() => { setSel(m.id); setSheet(m.kind); setView('model'); }} onDoubleClick={() => setDialog({ kind: 'module', id: m.id })}>
                    <span className="pb-kind">{KIND_LABEL[m.kind]}</span>{m.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        </aside>
      )}

      <section className="modelwin">
        <div className="mw-tabs">
          <button className={view === 'model' ? 'on' : ''} onClick={() => setView('model')}>{model.name}</button>
          {res && <button className={view === 'rapor' ? 'on' : ''} onClick={() => setView('rapor')}>Rapor{stale ? ' (eski)' : ''}</button>}
        </div>
        {anim && view === 'model' && (
          <div className="mw-anim">
            <button className="ab" onClick={runAnim}>{anim.playing ? '⏸ Duraklat' : anim.t >= anim.end ? '↺ Baştan' : '▶ Devam'}</button>
            <input type="range" min={0} max={anim.end} step={anim.end / 1000} value={anim.t}
              onChange={(e) => setAnim({ ...anim, t: Number(e.target.value), playing: false })} aria-label="Benzetim zamanı" />
            <span className="mono">{fmtNum(anim.t, 1)} / {fmtNum(anim.end, 0)} {tu}</span>
            <label>Hız{' '}
              <select value={anim.speed} onChange={(e) => setAnim({ ...anim, speed: Number(e.target.value) })}>
                {SPEEDS.map((s) => <option key={s} value={s}>{s.toLocaleString('tr-TR')} {tu}/sn</option>)}
              </select>
            </label>
            <span className="tb-spacer" />
            <button className="ab" onClick={runFast} disabled={!!busy}>⏩ Raporu oluştur</button>
            <button className="ab danger" onClick={stop}>■ Sonlandır</button>
          </div>
        )}
        <div className="mw-body">
          {view === 'model' && (
            <>
              <FlowCanvas
                model={model}
                selected={sel}
                onSelect={(id) => { setSel(id); const m = model.modules.find((x) => x.id === id); if (m) setSheet(m.kind); }}
                onChange={change}
                onDeleteModule={deleteModule}
                anim={overlay}
                fill
                onOpen={(id) => setDialog({ kind: 'module', id })}
                onDropKind={(k, p) => addModule(k, p)}
              />
              {model.modules.length === 0 && !anim && (
                <div className="mw-empty">
                  <h3>Boş model</h3>
                  <p>Soldaki <b>Temel İşlem</b> panelinden <b>Create</b>, <b>Process</b> ve <b>Dispose</b> modüllerini şemaya sürükleyin.
                    Modülün sağındaki ● noktasından sürükleyip diğerine bırakarak bağlayın; düzenlemek için çift tıklayın.</p>
                  <div className="mw-empty-actions">
                    <button className="ab primary" onClick={() => openTemplate(SIM_TEMPLATES[0].build)}>Basit model ile başla</button>
                    <button className="ab" onClick={() => setDialog({ kind: 'ac' })}>Örnek veya kayıtlı model aç…</button>
                  </div>
                </div>
              )}
              {anim && <div className="mw-legend"><AnimLegend /></div>}
            </>
          )}
          {view === 'rapor' && res && (
            <div className="mw-report">
              {stale && <div className="mw-stale">Model son çalıştırmadan sonra değişti; güncel sonuçlar için yeniden çalıştırın (F6).</div>}
              <div className="mw-report-actions no-print">
                <button className="ab" onClick={() => exportSimExcel(model, res.result)}>Excel'e aktar</button>
                <button className="ab" onClick={() => window.print()}>Yazdır / PDF</button>
              </div>
              <DesReport model={model} res={res.result} />
            </div>
          )}
        </div>
      </section>

      {showSheet && view === 'model' && (
        <section className="sheet" style={{ height: sheetH }}>
          <div className="sheet-resize" onPointerDown={startResize} title="Boyutlandırmak için sürükleyin" />
          <div className="sheet-head">
            <span className="sheet-title">{sheetTitle}</span>
            {flowSheet && <button className="ab sm" onClick={() => addModule(sheet as Kind)}>+ {KIND_LABEL[sheet as Kind]} ekle</button>}
            <span className="tb-spacer" />
            <button className="tb-mini" title="Tablo görünümünü gizle" onClick={() => setShowSheet(false)}>✕</button>
          </div>
          <div className="sheet-body">
            {flowSheet && (
              <FlowSheet model={model} kind={sheet as Kind} selected={sel} onSelect={setSel}
                onOpen={(id) => setDialog({ kind: 'module', id })} onPatch={patchModule} onDelete={deleteModule} />
            )}
            {sheet === 'kaynak' && <ResourcesPanel model={model} onChange={change} tu={tu} />}
            {sheet === 'kume' && <SetsPanel model={model} onChange={change} />}
            {sheet === 'degisken' && <VariablesPanel model={model} onChange={change} />}
            {sheet === 'istatistik' && <StatisticsPanel model={model} onChange={change} />}
            {sheet === 'tasiyici' && <TransportersPanel model={model} onChange={change} />}
            {sheet === 'mesafe' && <DistancesPanel model={model} onChange={change} />}
            {sheet === 'konveyor' && <ConveyorsPanel model={model} onChange={change} />}
            {sheet === 'cizelge' && <ScheduleEditor model={model} onChange={change} tu={tu} />}
            {sheet === 'sira' && <SequenceEditor model={model} onChange={change} />}
          </div>
        </section>
      )}

      <footer className="statusbar">
        <span className="sb-msg">{busy === 'rapor' && progress ? <><span className="sb-bar"><span style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} /></span> Tekrar {progress.done}/{progress.total}</> : status}</span>
        <button className={'sb-valid' + (validation.errors.length ? ' bad' : validation.warnings.length ? ' warn' : ' ok')} onClick={() => setDialog({ kind: 'denetle' })}>
          {validation.errors.length ? `✕ ${validation.errors.length} hata` : '✓ Model geçerli'}
          {validation.warnings.length > 0 && ` · ⚠ ${validation.warnings.length} uyarı`}
        </button>
        <span className="sb-cell">{model.modules.length} modül · {model.resources.length} kaynak</span>
        <span className="sb-cell">{anim ? `t = ${fmtNum(anim.t, 1)} ${tu}` : `Zaman birimi: ${tu}`}</span>
      </footer>

      {/* ── İletişim kutuları ── */}
      {dlgModule && (
        <Dialog title={`${KIND_LABEL[dlgModule.kind]} — ${dlgModule.name}`} onClose={() => setDialog(null)}>
          <ModuleForm model={model} m={dlgModule} onChange={patchModule} onDelete={() => { deleteModule(dlgModule.id); setDialog(null); }} />
        </Dialog>
      )}
      {dialog?.kind === 'ayarlar' && (
        <Dialog title="Çalıştırma ayarları (Run Setup)" wide onClose={() => setDialog(null)}>
          <RunSetupPanel model={model} onChange={change} tu={tu} />
        </Dialog>
      )}
      {dialog?.kind === 'aciklama' && (
        <Dialog title="Model açıklaması" onClose={() => setDialog(null)}>
          <textarea className="arena-textarea" rows={6} value={model.description} onChange={(e) => change({ ...model, description: e.target.value })} />
        </Dialog>
      )}
      {dialog?.kind === 'denetle' && (
        <Dialog title="Modeli denetle" onClose={() => setDialog(null)}>
          {err && <pre className="arena-err">{err}</pre>}
          {validation.errors.length === 0 && validation.warnings.length === 0 && <p className="v-ok">✓ Model geçerli, çalıştırılabilir. Hata veya uyarı yok.</p>}
          {validation.errors.length === 0 && validation.warnings.length > 0 && <p className="v-ok">✓ Model çalıştırılabilir.</p>}
          {validation.errors.map((e) => <div key={e} className="v-err">✕ {e}</div>)}
          {validation.warnings.map((e) => <div key={e} className="v-warn">⚠ {e}</div>)}
        </Dialog>
      )}
      {dialog?.kind === 'ac' && (
        <Dialog title="Model aç" wide onClose={() => setDialog(null)}
          footer={<><button className="ab" onClick={() => { setDialog(null); openFromDisk(); }}>Bilgisayardan aç…</button><button className="ab primary" onClick={() => setDialog(null)}>Kapat</button></>}>
          <div className="open-grid">
            <div>
              <h4>Modellerim ({models.length})</h4>
              <div className="open-list">
                {models.map((m) => (
                  <div key={m.id} className={'open-row' + (m.id === model.id ? ' on' : '')}>
                    <button className="open-main" onClick={() => { setOpenId(m.id); setDialog(null); }}>
                      <b>{m.name}</b>
                      <span className="muted small">{m.modules.length} modül · {new Date(m.updatedAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </button>
                    <button className="tb-mini" title="Bilgisayara kaydet" onClick={() => downloadJSON(`${m.name}.json`, m)}>⤓</button>
                    <button className="tb-mini" title="Sil" disabled={m.id === model.id}
                      onClick={() => { if (confirm(`"${m.name}" silinsin mi?`)) setModels(models.filter((x) => x.id !== m.id)); }}>✕</button>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4>Kitap örnekleri (Kelton, Simulation with Arena)</h4>
              <div className="open-list short">
                {KELTON_TEMPLATES.map((t) => (
                  <button key={t.key} className="open-row open-main" onClick={() => { openTemplate(t.build); setDialog(null); }}>
                    <b>{t.title}</b><span className="muted small">{t.desc}</span>
                  </button>
                ))}
              </div>
              <h4 style={{ marginTop: 12 }}>Örnek modeller</h4>
              <div className="open-list">
                {SIM_TEMPLATES.map((t) => (
                  <button key={t.key} className="open-row open-main" onClick={() => { openTemplate(t.build); setDialog(null); }}>
                    <b>{t.title}</b><span className="muted small">{t.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'hakkinda' && (
        <Dialog title="TÜRGEN hakkında" wide onClose={() => setDialog(null)}>
          <img className="about-cover" src={kapak} alt="TÜRGEN Simülasyon Yazılımı — İstanbul Üniversitesi" />
          <p><b>TÜRGEN 0.2</b> — Türkçe kesikli olay benzetimi yazılımı · İstanbul Üniversitesi</p>
          <p>Geliştirenler: Gökhan Gönüllük, Elgün Abdullayev</p>
          <p className="muted">Modeller Arena mantığıyla kurulur: Create, Process, Decide, Batch, Separate, Assign, Record, Dispose; Hold, Signal, Match;
            Station ve Route. Sonuçlar tekrarlar arası %95 güven aralıklarıyla raporlanır ve uygun modellerde kuyruk teorisiyle karşılaştırılır.</p>
          <p className="muted small">"Arena", Rockwell Automation'ın ticari markasıdır; TÜRGEN bağımsız bir eğitim yazılımıdır.</p>
        </Dialog>
      )}
    </div>
  );
}
