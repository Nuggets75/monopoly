import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { remember } from './store.ts';

/** where a window is: the distance to the two nearest edges of the page, so that it stays there when the page changes its size */
export interface Place { ax: 'l' | 'r'; ay: 't' | 'b'; x: number; y: number; w?: number; h?: number }
const resets = new Set<() => void>();
/** all windows go back to where they were at first */
export const tidy = () => { for (const f of resets) f(); };
let front = 10;
const read = (id: string): Place | null => { try { const p = JSON.parse(remember.get('win-' + id, 'null')); return p && isFinite(p.x) && isFinite(p.y) ? p : null; } catch { return null; } };

/** a window that can be dragged by its head and remembers its place */
export function Win({ id, at, head, cls, sizable, children, onEnter, onLeave }: { id: string; at: Place; head: ComponentChildren; cls?: string; /** the smallest size, if it can be resized */ sizable?: [number, number]; children?: ComponentChildren; onEnter?: () => void; onLeave?: () => void }) {
  const box = useRef<HTMLDivElement>(null), [own, setOwn] = useState<Place | null>(() => read(id)), [z, setZ] = useState(10), p = { ...at, ...own };
  useEffect(() => { const f = () => { remember.set('win-' + id, 'null'); setOwn(null); }; resets.add(f); return () => { resets.delete(f); }; }, []);
  const save = (q: Place) => { setOwn(q); remember.set('win-' + id, JSON.stringify(q)); };
  const place = (r: { left: number; top: number; right: number; bottom: number }, size: Pick<Place, 'w' | 'h'>): Place => {
    const W = innerWidth, H = innerHeight, l = r.left + r.right < W, t = r.top + r.bottom < H;
    return { ax: l ? 'l' : 'r', ay: t ? 't' : 'b', x: Math.max(4, l ? r.left : W - r.right), y: Math.max(4, t ? r.top : H - r.bottom), ...size };
  };
  const drag = (e: PointerEvent) => {
    if (e.button || (e.target as Element).closest('button,input,select,a,label')) return;
    const el = box.current!, b = el.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top, h = e.currentTarget as HTMLElement;
    let moved = false;
    h.setPointerCapture(e.pointerId);
    const move = (q: PointerEvent) => {
      moved = true;
      const x = Math.max(4, Math.min(innerWidth - b.width - 4, q.clientX - dx)), y = Math.max(4, Math.min(innerHeight - Math.min(b.height, 60) - 4, q.clientY - dy));
      Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); if (moved) save(place(el.getBoundingClientRect(), own ? { w: own.w, h: own.h } : {})); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  };
  const resize = (e: PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    const el = box.current!, b = el.getBoundingClientRect(), sx = p.ax === 'l' ? 1 : -1, sy = p.ay === 't' ? 1 : -1, g = e.currentTarget as HTMLElement;
    let w = b.width, h = b.height;
    g.setPointerCapture(e.pointerId);
    const move = (q: PointerEvent) => { w = Math.max(sizable![0], Math.min(innerWidth - 20, b.width + (q.clientX - e.clientX) * sx)); h = Math.max(sizable![1], Math.min(innerHeight - 20, b.height + (q.clientY - e.clientY) * sy)); el.style.width = w + 'px'; el.style.height = h + 'px'; };
    const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); save({ ax: p.ax, ay: p.ay, x: p.x, y: p.y, w: Math.round(w), h: Math.round(h) }); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  };
  const w = p.w ?? 300, style: Record<string, any> = { zIndex: z, width: w, height: p.h, left: 'auto', right: 'auto', top: 'auto', bottom: 'auto', maxHeight: `calc(100dvh - ${Math.max(4, p.y) + 8}px)` };
  style[p.ax === 'l' ? 'left' : 'right'] = `clamp(4px, ${p.x}px, calc(100vw - ${w + 4}px))`;
  style[p.ay === 't' ? 'top' : 'bottom'] = `clamp(4px, ${p.y}px, calc(100dvh - 64px))`;
  return <div ref={box} id={'win-' + id} class={'win ' + (cls ?? '')} style={style} onPointerDown={() => { if (z < front) setZ(++front); }} onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <header class="winhead" onPointerDown={drag} onDblClick={(e) => { if (!(e.target as Element).closest('button,input,select')) { remember.set('win-' + id, 'null'); setOwn(null); } }} title="Drag to move. Double-click puts it back">{head}</header>
    <div class="winbody">{children}</div>
    {sizable && <i class={`grip ${p.ax}${p.ay}`} onPointerDown={resize} title="Drag to resize" />}
  </div>;
}
