import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Grip, useSize, type Part } from './size.tsx';
import { bump, remember } from './store.ts';

/** where a window is: the distance to the two nearest edges of the page, so that it stays there when the page changes its size.
 *  w and h are measured before it is made larger or smaller */
export interface Place { ax: 'l' | 'r'; ay: 't' | 'b'; x: number; y: number; w?: number; h?: number }
const resets = new Set<() => void>();
/** all windows go back to where they were at first */
export const tidy = () => { for (const f of resets) f(); };
let front = 10;
const read = (id: string): Place | null => { try { const p = JSON.parse(remember.get('win-' + id, 'null')); return p && isFinite(p.x) && isFinite(p.y) ? p : null; } catch { return null; } };

/** A window that can be dragged by its head and remembers its place. A corner makes everything in it larger, an edge gives it more room */
export function Win({ id, at, head, cls, sizable, children, onEnter, onLeave }: { id: Part & ('chat' | 'do' | 'owner'); at: Place; head: ComponentChildren; cls?: string; /** the smallest width and height. Height 0: as high as what is in it */ sizable: [number, number]; children?: ComponentChildren; onEnter?: () => void; onLeave?: () => void }) {
  const box = useRef<HTMLDivElement>(null), [own, setOwn] = useState<Place | null>(() => read(id)), [z, setZ] = useState(10), p = { ...at, ...own }, w = p.w ?? 300;
  // never larger than the page
  const k = Math.min(useSize(id), (innerWidth - 16) / w, (innerHeight - 16) / (p.h ?? 150));
  useEffect(() => { const f = () => { remember.set('win-' + id, 'null'); setOwn(null); }; resets.add(f); return () => { resets.delete(f); }; }, []);
  const save = (q: Place) => { setOwn(q); remember.set('win-' + id, JSON.stringify(q)); bump(); };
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
      Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto', marginBottom: '0' });
    };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); el.style.marginBottom = ''; if (moved) save(place(el.getBoundingClientRect(), own ? { w: own.w, h: own.h } : {})); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  };
  /** an edge: more or less room, the letters keep their size */
  const stretch = (dir: 'x' | 'y') => (e: PointerEvent) => {
    if (e.button) return;
    e.stopPropagation(); e.preventDefault();
    const el = box.current!, b = el.getBoundingClientRect(), g = e.currentTarget as HTMLElement, sx = p.ax === 'l' ? 1 : -1, sy = p.ay === 't' ? 1 : -1;
    let nw = p.w, nh = p.h;
    g.setPointerCapture(e.pointerId);
    const move = (q: PointerEvent) => {
      if (dir === 'x') { nw = Math.round(Math.max(sizable[0], Math.min(innerWidth - p.x - 12, b.width + (q.clientX - e.clientX) * sx) / k)); el.style.width = nw * k + 'px'; }
      else { nh = Math.round(Math.max(sizable[1], Math.min(innerHeight - p.y - 12, b.height + (q.clientY - e.clientY) * sy) / k)); el.style.height = nh * k + 'px'; }
    };
    const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); if (nw !== p.w || nh !== p.h) save({ ax: p.ax, ay: p.ay, x: p.x, y: p.y, w: nw, h: nh }); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  };
  const style: Record<string, any> = { zIndex: z, width: w * k, height: p.h ? p.h * k : undefined, left: 'auto', right: 'auto', top: 'auto', bottom: 'auto', maxHeight: `calc(100dvh - ${Math.max(4, p.y) + 8}px)` };
  style[p.ax === 'l' ? 'left' : 'right'] = `clamp(4px, ${p.x}px, calc(100vw - ${w * k + 4}px))`;
  style[p.ay === 't' ? 'top' : 'bottom'] = `clamp(4px, ${p.y}px, calc(100dvh - 64px))`;
  return <div ref={box} id={'win-' + id} class={'win ' + (cls ?? '')} style={style} onPointerDown={() => { if (z < front) setZ(++front); }} onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <div class="winin" style={{ zoom: k }}>
      <header class="winhead" onPointerDown={drag} onDblClick={(e) => { if (!(e.target as Element).closest('button,input,select')) { remember.set('win-' + id, 'null'); setOwn(null); bump(); } }} title="Drag to move. Double-click puts it back">{head}</header>
      <div class="winbody">{children}</div>
    </div>
    <i class={'edge ' + (p.ax === 'l' ? 'r' : 'l')} onPointerDown={stretch('x')} title="Drag for more room" />
    {sizable[1] > 0 && <i class={'edge ' + (p.ay === 't' ? 'b' : 't')} onPointerDown={stretch('y')} title="Drag for more room" />}
    <Grip part={id} at={`${p.ax === 'l' ? 'r' : 'l'}${p.ay === 't' ? 'b' : 't'}` as 'lt'} box=".win" hold={(r) => [p.ax === 'l' ? r.left : r.right, p.ay === 't' ? r.top : r.bottom]} />
  </div>;
}
