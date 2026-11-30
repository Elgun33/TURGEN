/**
 * Sürükle-bırak akış şeması editörü (Arena tarzı).
 *  - Modülü sürükleyerek taşıyın; konumlar modelde saklanır.
 *  - Modülün sağındaki çıkış noktasından (●) sürükleyip başka bir modülün üzerine bırakarak bağlayın.
 *  - Bağlantıya tıklayıp Delete ile kaldırın; seçili modülü Delete ile silin.
 *  - Boş alanı sürükleyerek kaydırın, fare tekerleğiyle yakınlaştırın.
 *  - Animasyon sırasında kuyruklar, işlemdeki varlıklar, kaynak durumu ve sayaçlar şema üzerinde gösterilir.
 */
import { PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { isMove, FlowModule, KIND_LABEL, SimModel, successors } from '../../engine/des';

export const NODE_W = 150;
export const NODE_H = 54;
const GAP_X = 80;
const GAP_Y = 46;
const GRID = 10;

export type Pos = { x: number; y: number };

/** Proje çubuğundan sürükle-bırak veri türü */
export const DND_KIND = 'application/x-turgen-kind';

/** Otomatik yerleşim: Create'lerden genişlik öncelikli katmanlar, soldan sağa. */
export function autoLayout(model: SimModel): Record<string, Pos> {
  const byId = new Map(model.modules.map((m) => [m.id, m]));
  const depth = new Map<string, number>();
  const q: string[] = [];
  model.modules.filter((m) => m.kind === 'create').forEach((m) => { depth.set(m.id, 0); q.push(m.id); });
  while (q.length) {
    const id = q.shift()!;
    const m = byId.get(id);
    if (!m) continue;
    // Sıraya göre Route'un hedefleri: iş sıralarındaki istasyonlar (yerleşim için)
    const next = isMove(m) && m.type === 'sira'
      ? (model.sequences ?? []).flatMap((s) => s.steps.map((st) => st.station))
      : successors(m);
    for (const s of next) if (s && byId.has(s) && !depth.has(s)) { depth.set(s, depth.get(id)! + 1); q.push(s); }
  }
  const maxD = Math.max(0, ...depth.values());
  model.modules.forEach((m) => !depth.has(m.id) && depth.set(m.id, maxD + 1));
  const rows = new Map<number, number>();
  const out: Record<string, Pos> = {};
  model.modules.forEach((m) => {
    const d = depth.get(m.id)!;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    out[m.id] = { x: 40 + d * (NODE_W + GAP_X), y: 40 + r * (NODE_H + GAP_Y) };
  });
  return out;
}

/** Kayıtlı konumlar + eksikler için otomatik yerleşim */
export function modulePositions(model: SimModel): Record<string, Pos> {
  const auto = autoLayout(model);
  const out: Record<string, Pos> = {};
  model.modules.forEach((m) => (out[m.id] = model.layout?.[m.id] ?? auto[m.id]));
  return out;
}

/** Yeni modül için seçili modülün sağında boş bir yer bulur. */
export function placeNear(model: SimModel, near: string | null): Pos {
  const pos = modulePositions(model);
  const base = near && pos[near] ? { x: pos[near].x + NODE_W + GAP_X, y: pos[near].y } : { x: 40, y: 40 };
  const taken = (p: Pos) => Object.values(pos).some((o) => Math.abs(o.x - p.x) < NODE_W && Math.abs(o.y - p.y) < NODE_H + 10);
  const p = { ...base };
  while (taken(p)) p.y += NODE_H + GAP_Y;
  return p;
}

type PortKey = 'next' | 'else' | 'dup' | `b${number}` | `m${number}`;

interface Port { key: PortKey; x: number; y: number; label?: string; target: string | null }

function portsOf(m: FlowModule, p: Pos): Port[] {
  if (m.kind === 'dispose') return [];
  if (m.kind === 'decide') {
    const n = m.branches.length + 1;
    const two = m.branches.length === 1;
    const list: Port[] = m.branches.map((b, k) => ({
      key: `b${k}` as PortKey, x: p.x + NODE_W, y: p.y + (NODE_H * (k + 1)) / (n + 1) - (n > 2 ? 0 : 4),
      label: two ? 'D' : String(k + 1), target: b.next,
    }));
    list.push({ key: 'else', x: p.x + NODE_W / 2, y: p.y + NODE_H + 6, label: two ? 'Y' : 'E', target: m.elseNext });
    return list;
  }
  if (m.kind === 'separate' && m.type === 'kopyala') {
    return [
      { key: 'next', x: p.x + NODE_W, y: p.y + NODE_H / 3, label: 'Asıl', target: m.next },
      { key: 'dup', x: p.x + NODE_W, y: p.y + (2 * NODE_H) / 3, label: 'Kopya', target: m.duplicateNext },
    ];
  }
  if (m.kind === 'match') {
    const n = m.inputs.length;
    return m.inputs.map((i, k) => ({ key: `m${k}` as PortKey, x: p.x + NODE_W, y: p.y + (NODE_H * (k + 1)) / (n + 1), label: i.entityType, target: i.next }));
  }
  if (isMove(m)) return m.type === 'istasyon' ? [{ key: 'next', x: p.x + NODE_W, y: p.y + NODE_H / 2, label: 'taşıma', target: m.destination }] : [];
  if (m.kind === 'search') {
    return [
      { key: 'next', x: p.x + NODE_W, y: p.y + NODE_H / 2, label: 'Bulundu', target: m.next },
      { key: 'else', x: p.x + NODE_W / 2, y: p.y + NODE_H + 6, label: 'Yok', target: m.elseNext },
    ];
  }
  if (m.kind === 'remove') {
    return [
      { key: 'next', x: p.x + NODE_W, y: p.y + NODE_H / 3, label: 'Asıl', target: m.next },
      { key: 'dup', x: p.x + NODE_W, y: p.y + (2 * NODE_H) / 3, label: 'Çıkarılan', target: m.removedNext },
    ];
  }
  if (m.kind === 'pickstation') {
    const n = m.candidates.length;
    return m.candidates.map((c, k) => ({ key: `b${k}` as PortKey, x: p.x + NODE_W, y: p.y + (NODE_H * (k + 1)) / (n + 1), label: String(k + 1), target: c.station }));
  }
  return [{ key: 'next', x: p.x + NODE_W, y: p.y + NODE_H / 2, target: m.next }];
}

export function setLink(model: SimModel, from: string, port: PortKey, to: string | null): SimModel {
  return {
    ...model,
    modules: model.modules.map((m) => {
      if (m.id !== from) return m;
      if (m.kind === 'decide') {
        if (port === 'else') return { ...m, elseNext: to };
        const k = Number(port.slice(1));
        return { ...m, branches: m.branches.map((b, j) => (j === k ? { ...b, next: to } : b)) };
      }
      if (m.kind === 'dispose') return m;
      if (m.kind === 'separate' && port === 'dup') return { ...m, duplicateNext: to };
      if (m.kind === 'match') {
        const k = Number(port.slice(1));
        return { ...m, inputs: m.inputs.map((i, j) => (j === k ? { ...i, next: to } : i)) };
      }
      if (isMove(m)) return { ...m, destination: to };
      if (m.kind === 'search') return port === 'else' ? { ...m, elseNext: to } : { ...m, next: to };
      if (m.kind === 'remove') return port === 'dup' ? { ...m, removedNext: to } : { ...m, next: to };
      if (m.kind === 'pickstation') {
        const k = Number(port.slice(1));
        return { ...m, candidates: m.candidates.map((c, j) => (j === k ? { ...c, station: to } : c)) };
      }
      return { ...m, next: to };
    }),
  };
}

function Shape({ m, x, y, cls }: { m: FlowModule; x: number; y: number; cls: string }) {
  const W = NODE_W, H = NODE_H;
  switch (m.kind) {
    case 'create': return <path className={cls} d={`M${x},${y} H${x + W - 18} L${x + W},${y + H / 2} L${x + W - 18},${y + H} H${x} Z`} />;
    case 'dispose': return <path className={cls} d={`M${x + 18},${y} H${x + W} V${y + H} H${x + 18} L${x},${y + H / 2} Z`} />;
    case 'decide': return <path className={cls} d={`M${x + W / 2},${y - 6} L${x + W},${y + H / 2} L${x + W / 2},${y + H + 6} L${x},${y + H / 2} Z`} />;
    case 'assign': return <rect className={cls} x={x} y={y} width={W} height={H} rx={4} />;
    case 'record': return <path className={cls} d={`M${x},${y} H${x + W} V${y + H - 8} Q${x + W * 0.75},${y + H + 6} ${x + W / 2},${y + H - 6} T${x},${y + H - 6} Z`} />;
    // Batch: girişte daralan huni; Separate: çıkışta açılan çatal
    case 'batch': return <path className={cls} d={`M${x},${y} L${x + W - 24},${y + 8} V${y + H - 8} L${x},${y + H} Z M${x + W - 24},${y + 8} H${x + W} V${y + H - 8} H${x + W - 24}`} />;
    case 'separate': return <path className={cls} d={`M${x},${y + 8} H${x + 24} L${x + W},${y} V${y + H} L${x + 24},${y + H - 8} H${x} Z`} />;
    // Hold: iki dikey çizgili bekleme kutusu; Signal: bayrak; Match: iki girişin birleştiği kutu
    case 'hold': return <path className={cls} d={`M${x},${y} H${x + W} V${y + H} H${x} Z M${x + 10},${y + 6} V${y + H - 6} M${x + 16},${y + 6} V${y + H - 6}`} />;
    case 'signal': return <path className={cls} d={`M${x},${y} H${x + W} L${x + W - 14},${y + H / 2} L${x + W},${y + H} H${x} Z`} />;
    case 'match': return <path className={cls} d={`M${x},${y} L${x + 20},${y + H / 2} L${x},${y + H} H${x + W} V${y} Z`} />;
    // Station: kalın kenarlı kutu; Route: sağa yatık paralelkenar (taşıma)
    case 'station': return <rect className={cls} x={x} y={y} width={W} height={H} rx={2} />;
    case 'route': return <path className={cls} d={`M${x + 14},${y} H${x + W} L${x + W - 14},${y + H} H${x} Z`} />;
    // Taşıyıcı: Request (çağır) sağa ok uçlu, Transport paralelkenar + tekerlek, Free sola açılan
    case 'request': return <path className={cls} d={`M${x},${y} H${x + W - 14} L${x + W},${y + H / 2} L${x + W - 14},${y + H} H${x} Z M${x + 8},${y + H - 5} h10`} />;
    case 'transport': return <path className={cls} d={`M${x + 14},${y} H${x + W} L${x + W - 14},${y + H} H${x} Z M${x + 22},${y + H - 4} a3,3 0 1,0 0.1,0 M${x + W - 30},${y + H - 4} a3,3 0 1,0 0.1,0`} />;
    case 'free': return <path className={cls} d={`M${x + 14},${y} H${x + W} V${y + H} H${x + 14} L${x},${y + H / 2} Z`} />;
    // Konveyör: Access ve Exit kutu + bant çizgisi, Convey bantlı paralelkenar
    case 'access': return <path className={cls} d={`M${x},${y} H${x + W} V${y + H} H${x} Z M${x},${y + H - 7} H${x + W}`} />;
    case 'convey': return <path className={cls} d={`M${x + 14},${y} H${x + W} L${x + W - 14},${y + H} H${x} Z M${x + 6},${y + H - 7} H${x + W - 8}`} />;
    case 'exit': return <path className={cls} d={`M${x},${y} H${x + W} V${y + H} H${x} Z M${x},${y + 7} H${x + W}`} />;
    // Search: büyüteçli kutu; Remove: köşesi kesik kutu; PickStation: çatallı paralelkenar
    case 'search': return <path className={cls} d={`M${x},${y} H${x + W} V${y + H} H${x} Z M${x + 12},${y + H - 10} a5,5 0 1,0 0.1,0 M${x + 16},${y + H - 6} l5,5`} />;
    case 'remove': return <path className={cls} d={`M${x},${y} H${x + W - 14} L${x + W},${y + 14} V${y + H} H${x} Z`} />;
    case 'pickstation': return <path className={cls} d={`M${x + 14},${y} H${x + W} L${x + W - 14},${y + H} H${x} Z M${x + W - 30},${y + H / 2} l10,-8 M${x + W - 30},${y + H / 2} l10,8`} />;
    default: return <rect className={cls} x={x} y={y} width={W} height={H} rx={10} />;
  }
}

function subLabel(m: FlowModule) {
  if (m.kind === 'create') return m.arrivalType === 'cizelge' ? `çizelge: ${m.schedule ?? '?'}` : m.interarrival;
  if (m.kind === 'process') return m.action === 'delay' ? m.delay : `${m.resources.map((r) => (r.type === 'kume' ? `{${r.resource}}` : r.resource)).join(', ')} · ${m.delay}`;
  if (m.kind === 'decide') return m.type === 'olasilik' ? `%${m.branches.map((b) => b.value).join(' / %')}` : 'koşul';
  if (m.kind === 'assign') return m.assignments.map((a) => a.name).join(', ');
  if (m.kind === 'record') return m.tallyName;
  if (m.kind === 'batch') return `${m.size}'li ${m.type === 'gecici' ? 'geçici' : 'kalıcı'}`;
  if (m.kind === 'separate') return m.type === 'kopyala' ? `${m.copies} kopya` : 'grubu ayır';
  if (m.kind === 'hold') return m.type === 'sinyal' ? `sinyal ${m.signal}` : m.condition;
  if (m.kind === 'signal') return `sinyal ${m.value}${m.limit.trim() ? ` · en çok ${m.limit}` : ''}`;
  if (m.kind === 'match') return m.inputs.map((i) => i.entityType).join(' + ');
  if (m.kind === 'route') return m.type === 'sira' ? `iş sırası · ${m.duration}` : m.duration;
  if (m.kind === 'request' || m.kind === 'free') return m.transporter;
  if (m.kind === 'transport') return `${m.transporter}${m.type === 'sira' ? ' · iş sırası' : ''}`;
  if (m.kind === 'access') return `${m.conveyor} · ${m.cells} hücre`;
  if (m.kind === 'convey') return `${m.conveyor}${m.type === 'sira' ? ' · iş sırası' : ''}`;
  if (m.kind === 'exit') return m.conveyor;
  if (m.kind === 'search') return `${m.queue} · ${m.condition}`;
  if (m.kind === 'remove') return `${m.queue} · sıra ${m.rank}`;
  if (m.kind === 'pickstation') return `${m.rule === 'min' ? 'en küçük' : 'en büyük'} · ${m.candidates.length} aday`;
  return '';
}
/** İşaretçiyi yakala (sürükleme kapsayıcı dışına çıksa da sürsün); desteklenmezse sessizce geç. */
function capture(el: Element, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* yakalanamayan işaretçi: sürükleme yine de svg olaylarıyla çalışır */
  }
}

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export interface AnimOverlay {
  t: number;
  timeLabel: string;
  module: Record<string, number>;
  queue: Record<string, number>;
  resource: Record<string, number>;
  /** Etkin kapasite (çizelge ve arızalar) */
  capacity: Record<string, number>;
}

function edgePath(sx: number, sy: number, tx: number, ty: number, low: number) {
  if (tx > sx + 24) {
    const mx = (sx + tx) / 2;
    return { d: `M${sx},${sy} C${mx},${sy} ${mx},${ty} ${tx - 2},${ty}`, lx: mx, ly: (sy + ty) / 2 - 6, back: false };
  }
  // Geri dönüş: aşağıdan dolaşan eğri
  const y = Math.max(sy, ty) + low;
  return {
    d: `M${sx},${sy} C${sx + 50},${sy} ${sx + 50},${y} ${(sx + tx) / 2},${y} S${tx - 50},${ty} ${tx - 2},${ty}`,
    lx: (sx + tx) / 2, ly: y - 5, back: true,
  };
}

export function FlowCanvas(props: {
  model: SimModel;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (m: SimModel) => void;
  onDeleteModule: (id: string) => void;
  anim?: AnimOverlay | null;
  height?: number;
  /** Kapsayıcıyı tamamen doldur (Arena çalışma alanı) */
  fill?: boolean;
  /** Modüle çift tıklandığında (Arena: modül iletişim kutusu) */
  onOpen?: (id: string) => void;
  /** Proje çubuğundan sürüklenip bırakılan yeni modül (dünya koordinatında sol üst köşe) */
  onDropKind?: (kind: FlowModule['kind'], pos: Pos) => void;
}) {
  const { model, anim } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 900, h: props.height ?? 520 });
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [drag, setDrag] = useState<
    | { kind: 'node'; id: string; ox: number; oy: number; moved: boolean }
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
    | { kind: 'link'; from: string; port: PortKey; x: number; y: number }
    | null
  >(null);
  const [dragPos, setDragPos] = useState<Pos | null>(null);
  const [selEdge, setSelEdge] = useState<{ from: string; port: PortKey } | null>(null);
  const editable = !anim;

  const base = useMemo(() => modulePositions(model), [model]);
  const pos = (id: string) => (drag?.kind === 'node' && drag.id === id && dragPos ? dragPos : base[id]);
  const byId = useMemo(() => new Map(model.modules.map((m) => [m.id, m])), [model.modules]);

  // Kapsayıcı boyutu
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // İlk açılışta tümünü sığdır
  const fitted = useRef(false);
  const fit = () => {
    const ps = Object.values(base);
    if (!ps.length) return;
    const minX = Math.min(...ps.map((p) => p.x)) - 40;
    const minY = Math.min(...ps.map((p) => p.y)) - 50;
    const maxX = Math.max(...ps.map((p) => p.x)) + NODE_W + 50;
    const maxY = Math.max(...ps.map((p) => p.y)) + NODE_H + 90;
    const z = Math.min(1.3, Math.max(0.35, Math.min(size.w / (maxX - minX), size.h / (maxY - minY))));
    setView({ x: minX - (size.w / z - (maxX - minX)) / 2, y: minY - (size.h / z - (maxY - minY)) / 2, z });
  };
  useEffect(() => {
    if (!fitted.current && size.w > 100) {
      fitted.current = true;
      fit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w]);

  // Tekerlekle yakınlaştırma (sayfa kaymasın diye pasif olmayan dinleyici)
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      setView((v) => {
        const z = Math.min(2.5, Math.max(0.25, v.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
        const px = v.x + cx / v.z;
        const py = v.y + cy / v.z;
        return { x: px - cx / z, y: py - cy / z, z };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.z, y: view.y + (e.clientY - r.top) / view.z };
  };
  const hitNode = (p: Pos, exclude?: string) =>
    model.modules.find((m) => m.id !== exclude && p.x >= base[m.id].x - 6 && p.x <= base[m.id].x + NODE_W + 6 && p.y >= base[m.id].y - 10 && p.y <= base[m.id].y + NODE_H + 10);

  const onPointerMove = (e: RPointerEvent) => {
    if (!drag) return;
    if (drag.kind === 'node') {
      const w = toWorld(e);
      const p = { x: Math.round((w.x - drag.ox) / GRID) * GRID, y: Math.round((w.y - drag.oy) / GRID) * GRID };
      if (!drag.moved && (Math.abs(p.x - base[drag.id].x) > 3 || Math.abs(p.y - base[drag.id].y) > 3)) setDrag({ ...drag, moved: true });
      setDragPos(p);
    } else if (drag.kind === 'pan') {
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 4) setDrag({ ...drag, moved: true });
      setView((v) => ({ ...v, x: drag.vx - dx / v.z, y: drag.vy - dy / v.z }));
    } else {
      const w = toWorld(e);
      setDrag({ ...drag, x: w.x, y: w.y });
    }
  };

  const onPointerUp = (e: RPointerEvent) => {
    if (!drag) return;
    if (drag.kind === 'node' && drag.moved && dragPos) {
      // Tüm konumları sabitle (otomatik yerleşimden kayıtlı yerleşime geçiş)
      props.onChange({ ...model, layout: { ...base, [drag.id]: dragPos } });
    } else if (drag.kind === 'pan' && !drag.moved) {
      props.onSelect(null);
      setSelEdge(null);
    } else if (drag.kind === 'link') {
      const target = hitNode(toWorld(e), drag.from);
      const src = byId.get(drag.from);
      // Route yalnız Station'a bağlanır
      if (target && target.kind !== 'create' && (!src || !(isMove(src) || src.kind === 'pickstation') || target.kind === 'station')) props.onChange(setLink(model, drag.from, drag.port, target.id));
    }
    setDrag(null);
    setDragPos(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!editable || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (selEdge) {
      props.onChange(setLink(model, selEdge.from, selEdge.port, null));
      setSelEdge(null);
      e.preventDefault();
    } else if (props.selected) {
      const m = byId.get(props.selected);
      if (m && confirm(`"${m.name}" modülü silinsin mi?`)) props.onDeleteModule(m.id);
      e.preventDefault();
    }
  };

  const autoArrange = () => {
    const rest: SimModel = { ...model };
    delete rest.layout;
    props.onChange(rest);
    fitted.current = false;
    setTimeout(() => fit(), 0);
  };

  // Kenarlar
  const edges: { from: string; port: Port; to: string }[] = [];
  model.modules.forEach((m) => {
    const p = pos(m.id);
    if (!p) return;
    portsOf(m, p).forEach((pt) => pt.target && byId.has(pt.target) && edges.push({ from: m.id, port: pt, to: pt.target }));
  });

  const vb = `${view.x} ${view.y} ${size.w / view.z} ${size.h / view.z}`;

  return (
    <div
      className={'canvas-wrap' + (props.fill ? ' fill' : '')}
      ref={wrap}
      style={props.fill ? undefined : { height: props.height ?? 520 }}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        if (props.onDropKind && editable && e.dataTransfer.types.includes(DND_KIND)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const kind = e.dataTransfer.getData(DND_KIND) as FlowModule['kind'];
        if (!kind || !props.onDropKind || !editable) return;
        e.preventDefault();
        const w = toWorld(e);
        props.onDropKind(kind, { x: Math.round((w.x - NODE_W / 2) / GRID) * GRID, y: Math.round((w.y - NODE_H / 2) / GRID) * GRID });
        wrap.current?.focus();
      }}
    >
      <div className="canvas-tools no-print">
        <button className="btn sm" title="Uzaklaştır" onClick={() => setView((v) => ({ ...v, z: Math.max(0.25, v.z / 1.2) }))}>−</button>
        <span className="small">%{Math.round(view.z * 100)}</span>
        <button className="btn sm" title="Yakınlaştır" onClick={() => setView((v) => ({ ...v, z: Math.min(2.5, v.z * 1.2) }))}>+</button>
        <button className="btn sm" onClick={fit}>Sığdır</button>
        {editable && <button className="btn sm" onClick={autoArrange} title="Konumları sıfırla ve otomatik yerleştir">Otomatik yerleştir</button>}
        {selEdge && editable && (
          <button className="btn sm danger" onClick={() => { props.onChange(setLink(model, selEdge.from, selEdge.port, null)); setSelEdge(null); }}>
            Bağlantıyı kaldır
          </button>
        )}
      </div>
      {anim && <div className="anim-clock">{anim.timeLabel}</div>}
      <svg
        ref={svg}
        className={'canvas' + (drag?.kind === 'pan' ? ' panning' : '')}
        width={size.w}
        height={size.h}
        viewBox={vb}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onPointerDown={(e) => {
          if (e.target === svg.current || (e.target as Element).classList.contains('canvas-bg')) {
            capture(e.target as Element, e.pointerId);
            setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false });
          }
        }}
        role="application"
        aria-label="Model akış şeması editörü"
      >
        <defs>
          <pattern id="grid" width={20} height={20} patternUnits="userSpaceOnUse">
            <circle cx={1} cy={1} r={1} className="grid-dot" />
          </pattern>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="edge-head" />
          </marker>
          <marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="edge-head sel" />
          </marker>
        </defs>
        <rect className="canvas-bg" x={view.x - 5000} y={view.y - 5000} width={10000 + size.w / view.z} height={10000 + size.h / view.z} fill="url(#grid)" />

        {edges.map((e, k) => {
          const tp = pos(e.to);
          const sp = e.port;
          const sx = sp.key === 'else' ? sp.x : sp.x;
          const sy = sp.y;
          const { d, lx, ly, back } = edgePath(sx, sy, tp.x, tp.y + NODE_H / 2, 40 + (k % 3) * 12);
          const isSel = selEdge?.from === e.from && selEdge.port === sp.key;
          return (
            <g key={k}>
              <path d={d} className={'edge' + (back ? ' back' : '') + (isSel ? ' sel' : '')} markerEnd={isSel ? 'url(#arr-sel)' : 'url(#arr)'} />
              {editable && (
                <path d={d} className="edge-hit" onPointerDown={(ev) => { ev.stopPropagation(); setSelEdge({ from: e.from, port: sp.key }); props.onSelect(null); wrap.current?.focus(); }} />
              )}
              {sp.label && <text x={lx} y={ly} textAnchor="middle" className="edge-label">{sp.label === 'D' ? 'Doğru' : sp.label === 'Y' ? 'Yanlış' : sp.label}</text>}
            </g>
          );
        })}

        {drag?.kind === 'link' && (() => {
          const m = byId.get(drag.from)!;
          const pt = portsOf(m, pos(m.id)).find((p) => p.key === drag.port)!;
          return <line x1={pt.x} y1={pt.y} x2={drag.x} y2={drag.y} className="link-temp" />;
        })()}

        {model.modules.map((m) => {
          const p = pos(m.id);
          if (!p) return null;
          const sel = props.selected === m.id;
          return (
            <g key={m.id} className="node-g">
              <g
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  props.onOpen?.(m.id);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  props.onSelect(m.id);
                  setSelEdge(null);
                  wrap.current?.focus();
                  if (!editable) return;
                  capture(e.currentTarget as Element, e.pointerId);
                  const w = toWorld(e);
                  setDrag({ kind: 'node', id: m.id, ox: w.x - p.x, oy: w.y - p.y, moved: false });
                  setDragPos(p);
                }}
              >
                <Shape m={m} x={p.x} y={p.y} cls={`node node-${m.kind}${sel ? ' sel' : ''}`} />
                <text x={p.x + NODE_W / 2} y={p.y + 21} textAnchor="middle" className="node-title">{trunc(m.name, 20)}</text>
                <text x={p.x + NODE_W / 2} y={p.y + 38} textAnchor="middle" className="node-sub">{trunc(`${KIND_LABEL[m.kind]} · ${subLabel(m)}`, 26)}</text>
              </g>
              {editable && portsOf(m, p).map((pt) => (
                <circle
                  key={pt.key}
                  cx={pt.x}
                  cy={pt.y}
                  r={6}
                  className={'port' + (pt.target ? ' linked' : '')}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    capture(e.currentTarget as Element, e.pointerId);
                    setDrag({ kind: 'link', from: m.id, port: pt.key, x: pt.x, y: pt.y });
                  }}
                >
                  <title>Sürükleyip bir modülün üzerine bırakın</title>
                </circle>
              ))}
              {anim && <AnimBadges m={m} p={p} anim={anim} model={model} />}
            </g>
          );
        })}
      </svg>
      {editable && model.modules.length > 0 && (
        <div className="canvas-hint no-print">
          Sürükle: taşı · ● çıkışından sürükle: bağla · bağlantıya tıkla + Delete: kaldır · tekerlek: yakınlaştır · boş alan: kaydır
        </div>
      )}
    </div>
  );
}

const DOT = 7;

function AnimBadges({ m, p, anim, model }: { m: FlowModule; p: Pos; anim: AnimOverlay; model: SimModel }) {
  const count = anim.module[m.id] ?? 0;
  if (m.kind === 'process') {
    const q = anim.queue[m.id] ?? 0;
    const shown = Math.min(q, 12);
    // Küme kullanımı: her üye için ayrı çubuk
    const res = m.action === 'delay' ? [] : m.resources.flatMap((u) => (u.type === 'kume'
      ? ((model.sets ?? []).find((s) => s.name === u.resource)?.members ?? []).map((n) => ({ ...u, resource: n, type: 'kaynak' as const }))
      : [u]));
    return (
      <g className="anim">
        {/* Kuyruk: modülün üstünde, sağdan sola dizilen varlıklar */}
        {Array.from({ length: shown }, (_, k) => (
          <circle key={k} cx={p.x + NODE_W - 8 - k * (DOT + 3)} cy={p.y - 12} r={DOT / 2 + 0.5} className="ent q" />
        ))}
        {q > 12 && <text x={p.x + NODE_W - 8 - 12 * (DOT + 3)} y={p.y - 8} className="anim-more" textAnchor="end">+{q - 12}</text>}
        {q > 0 && <text x={p.x} y={p.y - 22} className="anim-label">kuyruk {q}</text>}
        {/* İşlemdeki varlıklar */}
        {Array.from({ length: Math.min(count, 6) }, (_, k) => (
          <circle key={'s' + k} cx={p.x + 12 + k * (DOT + 3)} cy={p.y + NODE_H - 8} r={DOT / 2 + 0.5} className="ent s" />
        ))}
        {count > 6 && <text x={p.x + 12 + 6 * (DOT + 3)} y={p.y + NODE_H - 4} className="anim-more">+{count - 6}</text>}
        {/* Kaynak durumu */}
        {res.map((u, k) => {
          const def = model.resources.find((r) => r.name === u.resource);
          const cap = anim.capacity[u.resource] ?? def?.capacity ?? 1;
          const busy = anim.resource[u.resource] ?? 0;
          const y = p.y + NODE_H + 8 + k * 18;
          // Kapasite 0: vardiya dışı veya arızalı (gri/kırmızı çizgili)
          const off = cap <= 0;
          return (
            <g key={u.resource}>
              <rect x={p.x} y={y} width={NODE_W} height={14} rx={3} className={'res-bg' + (off ? ' off' : '')} />
              {!off && <rect x={p.x} y={y} width={NODE_W * Math.min(1, busy / cap)} height={14} rx={3} className={'res-fill' + (busy >= cap ? ' full' : '')} />}
              <text x={p.x + 5} y={y + 11} className="res-text">{trunc(u.resource, 14)} {off ? (busy > 0 ? `${busy} · kapalı` : 'kapalı') : `${busy}/${cap}`}</text>
            </g>
          );
        })}
      </g>
    );
  }
  if (m.kind === 'batch' || m.kind === 'hold' || m.kind === 'match') {
    const q = anim.queue[m.id] ?? 0;
    return (
      <g className="anim">
        {Array.from({ length: Math.min(q, 12) }, (_, k) => (
          <circle key={k} cx={p.x + NODE_W - 8 - k * (DOT + 3)} cy={p.y - 12} r={DOT / 2 + 0.5} className="ent q" />
        ))}
        {q > 12 && <text x={p.x + NODE_W - 8 - 12 * (DOT + 3)} y={p.y - 8} className="anim-more" textAnchor="end">+{q - 12}</text>}
        <text x={p.x} y={p.y + NODE_H + 14} className="anim-label">{m.kind === 'batch' ? 'grupta bekleyen' : m.kind === 'hold' ? 'bekleyen' : 'eşleşme bekleyen'} {q}</text>
      </g>
    );
  }
  return (
    <g className="anim">
      <rect x={p.x + NODE_W - 38} y={p.y - 20} width={44} height={16} rx={8} className={'cnt-bg cnt-' + m.kind} />
      <text x={p.x + NODE_W - 16} y={p.y - 8} textAnchor="middle" className="cnt-text">{count.toLocaleString('tr-TR')}</text>
    </g>
  );
}
