import { t } from './i18n.ts';
import { PanelBottom, PanelLeft, PanelRight, PanelTop, PanelsTopLeft, SquareDashed } from 'lucide-react';
import {
  createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  clamp, dockDirection, dockEdges, dockTarget, floatingFraction, floatingPosition,
  resizeEdges, resizeFloating, sideDock, type DockEdge, type Position, type Rectangle, type ResizeEdge, type Size,
} from 'particle-viewer/src/ui/dock-layout.ts';
import './dock.css';
import { useExitPresence } from './presence.ts';

type Placement = DockEdge | 'float';
type Layout = {
  dock?: DockEdge;
  floating: boolean;
  position: Position;
  split?: Partial<Record<'column' | 'row', number>>;
  size?: Size;
};
type Move = { layout: Layout; preview?: Rectangle; draft?: Layout };
type Gesture = { id: number; start: Position; move: (point: Position) => Move; current?: Move };

const storageKey = 'particle-agent.dock';
const gap = 14;
const minimum = { width: 310, height: 225 };
const defaultLayout: Layout = { floating: false, position: { x: .5, y: .5 } };
const DockContext = createContext<{ placement: Placement; place: (placement: Placement) => void } | null>(null);

const choices = [
  { placement: 'left', label: 'dock.left', Icon: PanelLeft },
  { placement: 'right', label: 'dock.right', Icon: PanelRight },
  { placement: 'top', label: 'dock.top', Icon: PanelTop },
  { placement: 'bottom', label: 'dock.bottom', Icon: PanelBottom },
  { placement: 'float', label: 'dock.float', Icon: SquareDashed },
] as const;

function savedLayout(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved && typeof saved.floating === 'boolean' && Number.isFinite(saved.position?.x) && Number.isFinite(saved.position?.y)) {
      const size = saved.size;
      const split = saved.split;
      return {
        dock: dockEdges.includes(saved.dock) ? saved.dock : undefined,
        floating: saved.floating,
        position: saved.position,
        size: Number.isFinite(size?.width) && Number.isFinite(size?.height) ? size : undefined,
        split: {
          column: Number.isFinite(split?.column) ? split.column : undefined,
          row: Number.isFinite(split?.row) ? split.row : undefined,
        },
      };
    }
  } catch { /* The default layout also works when storage is blocked. */ }
  return defaultLayout;
}

function splitMetrics(area: Size, edge: DockEdge, layout: Layout) {
  const column = sideDock(edge);
  const axis = column ? 'column' : 'row';
  const available = Math.max(0, (column ? area.width : area.height) - gap);
  const min = Math.min(column ? minimum.width : minimum.height, available);
  const max = Math.max(min, available - (column ? 260 : 160));
  const saved = layout.split?.[axis];
  const initial = column ? clamp(window.innerWidth * .3, 356, 470) : available * .4;
  const pixels = clamp(saved === undefined ? initial : saved * available, min, max);
  return { axis, available, min, max, pixels };
}

function floatingRect(area: Rectangle, layout: Layout): Rectangle {
  const size = {
    width: clamp(layout.size?.width ?? clamp(window.innerWidth * .3, 356, 470), Math.min(minimum.width, area.width), area.width),
    height: clamp(layout.size?.height ?? Math.min(area.height * .76, 540), Math.min(minimum.height, area.height), area.height),
  };
  return { ...floatingPosition(area, size, layout.position), ...size };
}

function dockRect(area: Size, edge: DockEdge, layout: Layout): Rectangle {
  const { pixels } = splitMetrics(area, edge, layout);
  if (sideDock(edge)) return { x: edge === 'left' ? 0 : area.width - pixels, y: 0, width: pixels, height: area.height };
  return { x: 0, y: edge === 'top' ? 0 : area.height - pixels, width: area.width, height: pixels };
}

const rectStyle = ({ x, y, width, height }: Rectangle): CSSProperties => ({ left: x, top: y, width, height });
const pointer = (event: PointerEvent): Position => ({ x: event.clientX, y: event.clientY });
const liveMove = (layout: Layout): Move => ({ layout, draft: layout });

export function Dock({ chat, viewer }: { chat: ReactNode; viewer: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const chatPane = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | undefined>(undefined);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [saved, setSaved] = useState(savedLayout);
  const [drag, setDrag] = useState<Move>();
  const layout = drag?.draft ?? saved;
  const edge = size.width && size.width < 660 && (!layout.dock || sideDock(layout.dock)) ? 'bottom' : layout.dock ?? 'left';
  const split = splitMetrics(size, edge, layout);
  const area = { x: 0, y: 0, ...size };
  const floating = layout.floating ? floatingRect(area, layout) : undefined;

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* Keep the in-page layout. */ }
  }, [saved]);

  useEffect(() => {
    function cancel(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || !gesture.current) return;
      const id = gesture.current.id;
      gesture.current = undefined;
      setDrag(undefined);
      if (root.current?.hasPointerCapture(id)) root.current.releasePointerCapture(id);
    }
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, []);

  function place(placement: Placement) {
    setSaved(current => placement === 'float'
      ? { ...current, floating: true }
      : { ...current, floating: false, dock: placement });
  }

  function start(event: PointerEvent, move: Gesture['move']) {
    if (gesture.current || !event.isPrimary || event.button !== 0) return;
    gesture.current = { id: event.pointerId, start: pointer(event), move };
    root.current!.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moved(event: PointerEvent) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    const point = pointer(event);
    if (!active.current && Math.hypot(point.x - active.start.x, point.y - active.start.y) < 5) return;
    active.current = active.move(point);
    setDrag(active.current);
  }

  function end(event: PointerEvent, commit: boolean) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    if (commit && active.current) setSaved(active.move(pointer(event)).layout);
    gesture.current = undefined;
    setDrag(undefined);
    if (root.current?.hasPointerCapture(active.id)) root.current.releasePointerCapture(active.id);
  }

  function moveChat(event: PointerEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('[data-drag]') || target.closest('button, a, input, textarea, select, [contenteditable]')) return;
    const { left, top } = root.current!.getBoundingClientRect();
    const screenArea = { ...area, x: left, y: top };
    const panel = floating ?? floatingRect(area, saved);
    const initial = chatPane.current!.getBoundingClientRect();
    const grab = { x: clamp(event.clientX - initial.left, 0, panel.width), y: clamp(event.clientY - initial.top, 0, panel.height) };
    let lastEdge: DockEdge | undefined;
    start(event, point => {
      const candidate = dockTarget(point, screenArea, lastEdge);
      const threshold = Math.min(78, (candidate && sideDock(candidate) ? area.width : area.height) * .19);
      const distance = { left: point.x - left, right: left + area.width - point.x, top: point.y - top, bottom: top + area.height - point.y };
      lastEdge = candidate && distance[candidate] <= threshold ? candidate : undefined;
      const position = floatingFraction(area, panel, { x: point.x - left - grab.x, y: point.y - top - grab.y });
      const next = { ...saved, floating: true, position };
      const result = lastEdge ? { ...saved, dock: lastEdge, floating: false } : next;
      return {
        layout: result,
        draft: floating ? next : undefined,
        preview: lastEdge ? dockRect(area, lastEdge, result) : floating ? undefined : floatingRect(area, next),
      };
    });
  }

  function updateSplit(pixels: number): Layout {
    const fraction = clamp(pixels, split.min, split.max) / Math.max(1, split.available);
    return { ...saved, split: { ...saved.split, [split.axis]: fraction } };
  }

  function splitDrag(event: PointerEvent) {
    const from = pointer(event);
    const coordinate = sideDock(edge) ? 'x' : 'y';
    start(event, point => liveMove(updateSplit(split.pixels + dockDirection(edge) * (point[coordinate] - from[coordinate]))));
  }

  function splitKey(event: KeyboardEvent) {
    const arrows = sideDock(edge) ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const arrow = arrows.indexOf(event.key);
    if (arrow === -1 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const step = (event.shiftKey ? 32 : 8) * dockDirection(edge);
    const pixels = event.key === 'Home' ? split.min : event.key === 'End' ? split.max : split.pixels + (arrow ? step : -step);
    setSaved(updateSplit(pixels));
  }

  function resizeChat(event: PointerEvent, side: ResizeEdge) {
    if (!floating) return;
    const base = floating;
    const from = pointer(event);
    const min = { width: Math.min(minimum.width, area.width), height: Math.min(minimum.height, area.height) };
    start(event, point => {
      const rect = resizeFloating(base, area, side, { x: point.x - from.x, y: point.y - from.y }, min);
      return liveMove({ ...saved, size: { width: rect.width, height: rect.height }, position: floatingFraction(area, rect, rect) });
    });
  }

  return (
    <DockContext.Provider value={{ placement: floating ? 'float' : edge, place }}>
      <div
        ref={root} className="dock-workspace" data-dock={edge} data-floating={Boolean(floating)} data-dragging={drag ? '' : undefined}
        style={{ '--dock-size': split.pixels + 'px' } as CSSProperties}
        onPointerMove={moved} onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
        onLostPointerCapture={event => end(event, false)}
      >
        <div className="chat-pane" ref={chatPane} style={floating && rectStyle(floating)} onPointerDown={moveChat}>
          {chat}
          {floating && resizeEdges.map(side => (
            <div key={side} className="dock-resize" data-resize={side} aria-hidden="true" onPointerDown={event => resizeChat(event, side)} />
          ))}
        </div>
        <div className="viewer-pane">{viewer}</div>
        <div
          className="dock-splitter" hidden={Boolean(floating)} tabIndex={0} role="separator" aria-label={t('dock.resize')}
          aria-orientation={sideDock(edge) ? 'vertical' : 'horizontal'} aria-valuemin={Math.round(split.min)}
          aria-valuemax={Math.round(split.max)} aria-valuenow={Math.round(split.pixels)} onPointerDown={splitDrag} onKeyDown={splitKey}
        />
        {drag?.preview && <div className="dock-guide" aria-hidden="true" style={rectStyle(drag.preview)} />}
      </div>
    </DockContext.Provider>
  );
}

export function DockButton() {
  const dock = useContext(DockContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const present = useExitPresence(open || undefined);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const button = trigger.current;
    const popup = menu.current;
    const locate = () => {
      const { left, right, bottom, top } = button.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = popup;
      const x = right - width >= 8 ? right - width : left;
      const below = bottom + height + 6 <= window.innerHeight - 8;
      const y = below ? bottom + 6 : top - height - 6;
      popup.style.setProperty('--surface-offset', below ? '-5px' : '5px');
      popup.style.left = clamp(x, 8, window.innerWidth - width - 8) + 'px';
      popup.style.top = clamp(y, 8, window.innerHeight - height - 8) + 'px';
    };
    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !button.contains(event.target) && !popup.contains(event.target)) setOpen(false);
    };
    locate();
    const selected = popup.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    (selected ?? popup.querySelector('button'))?.focus({ preventScroll: true });
    window.addEventListener('resize', locate);
    window.addEventListener('scroll', locate, true);
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside);
    return () => {
      window.removeEventListener('resize', locate);
      window.removeEventListener('scroll', locate, true);
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  if (!dock) return null;

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function menuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll('button'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const offset = event.key === 'ArrowDown' ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + offset + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <>
      <button
        ref={trigger} className="icon-btn" type="button" title={t('dock.layout')} aria-label={t('dock.layout')}
        aria-expanded={open} aria-haspopup="menu" aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
        onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); } }}
      ><PanelsTopLeft size={16} aria-hidden="true" /></button>
      {present && createPortal(
        <div id={id} ref={menu} className="dock-menu floating-surface" role="menu" aria-label={t('dock.layout')} inert={!open} onKeyDown={menuKey}>
          {choices.map(({ placement, label, Icon }) => (
            <button key={placement} type="button" role="menuitemradio" aria-checked={dock.placement === placement}
              onClick={() => { dock.place(placement); close(); }}>
              <Icon size={16} aria-hidden="true" />{t(label)}
            </button>
          ))}
        </div>, document.body,
      )}
    </>
  );
}
