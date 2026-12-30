import { useEffect, useState } from 'preact/hooks';
import { bump, remember } from './store.ts';

/** How large the parts of the page are. Everything was drawn for a page of about 1920 x 950. On a larger page all of it
 *  grows along, and on top of that everybody makes single parts larger or smaller by dragging a corner. */
export type Part = 'players' | 'menu' | 'cams' | 'pens' | 'hand' | 'chat' | 'do' | 'owner' | 'pop' | 'dialog';
const PARTS: Part[] = ['players', 'menu', 'cams', 'pens', 'hand', 'chat', 'do', 'owner', 'pop', 'dialog'];
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n)), num = (k: string) => { const n = parseFloat(remember.get(k, '1')); return isFinite(n) && n > 0 ? n : 1; };
/** phones and small windows have their own layout, nothing is changed there */
const small = matchMedia('(max-width:920px), (max-height:520px)');
const own = new Map<Part, number>(PARTS.map((p) => [p, clamp(num('size-' + p), 0.4, 5)])), caps = new Map<Part, number>(), on = new Set<() => void>();
let all = clamp(num('size-all'), 0.6, 2.5);
/** what the size of the page alone makes of it */
const auto = () => clamp(Math.min(innerWidth / 1920, innerHeight / 950), 1, 2.6);
/** what everything is multiplied with */
export const ui = () => (small.matches ? 1 : auto() * all);
/** a part never gets larger than the page has room for, whatever was saved */
const most = (p: Part) => {
  const W = innerWidth, H = innerHeight;
  return Math.min(caps.get(p) ?? 9, p === 'dialog' ? 9 : 2.5 * auto(), p === 'hand' ? H * 0.36 / 116 : p === 'pens' ? (H - 90) / 250 : p === 'cams' ? W * 0.7 / 370 : p === 'dialog' ? Math.min(W / 620, H / 430) : p === 'players' || p === 'menu' ? Math.min(W / 700, H / 260) : 6);
};
export const size = (p: Part) => (small.matches ? 1 : Math.max(0.5, Math.min(most(p), ui() * own.get(p)!)));

/** the row at the top has to fit: when it gets too narrow for the players, what was made largest gives way first */
function settle() {
  const hud = document.getElementById('hud'), root = document.documentElement.style;
  const write = () => { for (const p of PARTS) root.setProperty('--z-' + p, String(+size(p).toFixed(4))); };
  caps.clear();
  root.setProperty('--ui', String(+ui().toFixed(4)));
  write();
  if (!hud) return;
  // the names have to stay readable. Only what somebody made larger than normal gives way for that
  for (let i = 0; i < 60; i++) {
    const l = hud.querySelectorAll('.plate'), k = size('players'), wide = hud.lastElementChild!.getBoundingClientRect().right > innerWidth - 8, room = l.length ? l[0].getBoundingClientRect().width / k : 999, tight = room < (l.length > 5 ? 120 : 188), least = wide || room < (l.length > 5 ? 118 : 132) ? 0.7 : auto() * 1.001;
    if (!tight && !wide) break;
    const p: Part = size('players') >= size('menu') ? 'players' : 'menu', q: Part = p === 'players' ? 'menu' : 'players', one = size(p) > least ? p : size(q) > least ? q : null;
    if (!one) break;
    caps.set(one, Math.max(least * 0.999, size(one) * 0.97));
    write();
  }
  root.setProperty('--head', hud.offsetHeight + 'px');
}
let due = false;
const tell = () => { if (due) return; due = true; requestAnimationFrame(() => { due = false; settle(); for (const f of [...on]) f(); }); };
export function resettle() { settle(); for (const f of [...on]) f(); }
addEventListener('resize', () => { settle(); tell(); });
small.addEventListener('change', tell);
settle();

export const everything = { get: () => all, set: (n: number) => { all = clamp(n, 0.6, 2.5); remember.set('size-all', String(all)); resettle(); bump(); } };
/** everything has its normal size again */
export function normal() { for (const p of PARTS) { own.set(p, 1); remember.set('size-' + p, '1'); } everything.set(1); }
export const isNormal = () => all === 1 && PARTS.every((p) => own.get(p) === 1);
export function onSize(f: () => void) { on.add(f); return () => { on.delete(f); }; }
/** the size of a part, and a new picture whenever it changes */
export function useSize(p: Part): number { const [, set] = useState(0); useEffect(() => onSize(() => set((n) => n + 1)), []); return size(p); }

/** The corner of a part. Dragging it makes the part larger or smaller with everything in it */
export function Grip({ part, at, box, hold, start, end }: { part: Part; at: 'lt' | 'rt' | 'lb' | 'rb'; /** what gets larger, seen from the corner */ box: string; /** the point of it that stays where it is. null: this direction does not count */ hold: (r: DOMRect) => [number | null, number | null]; start?: () => void; end?: () => void }) {
  const down = (e: PointerEvent) => {
    if (e.button) return;
    e.stopPropagation(); e.preventDefault();
    const g = e.currentTarget as HTMLElement, r = g.closest(box)!.getBoundingClientRect(), [ax, ay] = hold(r), from = size(part) / ui(), x0 = e.clientX, y0 = e.clientY;
    // a window never gets larger than the page
    const top = part === 'chat' || part === 'do' || part === 'owner' || part === 'pop' ? from * Math.max(1, Math.min(innerWidth * (part === 'pop' ? 0.5 : 0.62) / r.width, innerHeight * 0.92 / r.height)) : 5;
    const part1 = (now: number, then: number, a: number | null) => (a === null || Math.abs(then - a) < 24 ? 1 : (now - a) / (then - a));
    g.setPointerCapture(e.pointerId);
    g.classList.add('busy-grip');
    start?.();
    const move = (q: PointerEvent) => {
      const fx = part1(q.clientX, x0, ax), fy = part1(q.clientY, y0, ay), f = Math.abs(fx - 1) > Math.abs(fy - 1) ? fx : fy, n = clamp(from * f, 0.4, Math.min(5, top, most(part) / ui() * 1.02));
      own.set(part, Math.abs(n - 1) < 0.025 ? 1 : +n.toFixed(3));
      tell();
    };
    const up = () => {
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) g.removeEventListener(t, up);
      g.removeEventListener('pointermove', move);
      g.classList.remove('busy-grip');
      own.set(part, clamp(own.get(part)!, 0.4, 5));
      resettle();
      own.set(part, +(size(part) / ui()).toFixed(3));
      remember.set('size-' + part, String(own.get(part)));
      end?.();
      bump(); // the table makes room
    };
    g.addEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) g.addEventListener(t, up);
  };
  const back = (e: MouseEvent) => { e.stopPropagation(); own.set(part, 1); remember.set('size-' + part, '1'); resettle(); bump(); };
  return <button type="button" tabIndex={-1} class={'grip ' + at} aria-label="Change the size" title="Drag to make it larger or smaller. Double-click: normal size" onPointerDown={down} onDblClick={back} onClick={(e) => e.stopPropagation()} />;
}
