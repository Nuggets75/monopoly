import { memo } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { S2C } from '../shared/protocol.ts';
import type { Line } from '../shared/ink.ts';
import { unproject, type Cam } from './cam.ts';
import type { Geo } from './geo.ts';
import { Grip } from './size.tsx';
import { bump, quick, remember, send, st } from './store.ts';

/** pen and eraser: how thick they are, in the measure of the table */
const PEN = [6, 13, 28], RUB = [16, 36, 80];
/** what is drawn on the table. It changes many times in a second, so it is kept apart from everything else */
export const ink = {
  list: [] as Line[],
  /** my lines the server has not yet sent back completely */
  mine: [] as Line[],
  tool: '' as '' | 'pen' | 'rub', size: Math.min(2, Math.max(0, +remember.get('pen', '1') || 0)),
  /** where the tool is over the table */
  at: null as [number, number] | null,
  on: new Set<() => void>(),
};
let due = false;
const tell = () => { if (due) return; due = true; requestAnimationFrame(() => { due = false; for (const f of [...ink.on]) f(); }); };
/** true: the message was about drawing, nothing else on the page changes */
function inked(m: S2C): boolean {
  if (m.t === 'ink') { ink.list = m.list; ink.mine = []; }
  else if (m.t === 'draw') {
    const i = ink.list.findIndex((l) => l.id === m.line.id);
    if (i < 0) ink.list = [...ink.list, m.line]; else { ink.list = [...ink.list]; ink.list[i] = { ...ink.list[i], pts: ink.list[i].pts.concat(m.line.pts) }; }
    if (m.end) ink.mine = ink.mine.filter((l) => l.id !== m.line.id);
  } else if (m.t === 'cut') { const by = new Map(m.list); ink.list = ink.list.flatMap((l) => by.get(l.id) ?? [l]); }
  else return false;
  tell();
  return true;
}
quick.f = inked;
export function take(tool: typeof ink.tool) { ink.tool = ink.tool === tool ? '' : tool; if (!ink.tool) ink.at = null; tell(); bump(); }

/** a soft line through all points */
function trace(p: number[]) {
  const n = p.length;
  if (n < 4) return `M${p[0]} ${p[1]}h.01`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < n - 4; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`;
  return d + (n > 4 ? `Q${p[n - 4]} ${p[n - 3]} ` : 'L') + `${p[n - 2]} ${p[n - 1]}`;
}
const Stroke = memo(function Stroke({ l }: { l: Line }) { return <path d={trace(l.pts)} stroke={l.c} stroke-width={l.w} />; });
/** the lines on the felt. The boards lie on top of them */
export function Ink({ geo }: { geo: Geo }) {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); ink.on.add(f); return () => { ink.on.delete(f); }; }, []);
  return <svg class="ink" width={geo.width} height={geo.height} viewBox={`0 0 ${geo.width} ${geo.height}`} aria-hidden="true">
    {ink.list.map((l) => <Stroke key={l.id} l={l} />)}{ink.mine.map((l) => <Stroke key={'my' + l.id} l={l} />)}
    {ink.tool && ink.at && <circle class={ink.tool} cx={ink.at[0]} cy={ink.at[1]} r={ink.tool === 'pen' ? PEN[ink.size] / 2 : RUB[ink.size]} style={{ '--c': color() }} />}
  </svg>;
}
const color = () => st.s?.players.find((p) => p.id === st.me)?.color ?? '#fff';

interface Job { id: number; n: string; tool: 'pen' | 'rub'; pts: number[]; sent: number; at: number; touch: boolean; /** this press has closed a card: a click alone leaves no dot */ quiet: boolean; line: Line | null; x: number; y: number }
/** the pen in the hand. Each of the three says if it has dealt with the event */
export function usePen(geo: Geo, view: () => { cam: Cam; w: number; h: number; box: HTMLElement }) {
  const job = useRef<Job | null>(null);
  const spot = (e: { clientX: number; clientY: number }) => { const v = view(), r = v.box.getBoundingClientRect(); return unproject(v.cam, v.w, v.h, e.clientX - r.left, e.clientY - r.top); };
  /** a line may start on the wooden frame, it comes out from below it */
  const felt = ([x, y]: [number, number]) => ![...geo.boards.filter((b) => b.w), geo.mat].some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
  const over = (e: PointerEvent) => !(e.target as Element).closest('.overlay,.offline,button');
  const flush = (j: Job, end: boolean) => {
    if (!end && (performance.now() - j.at < 45 || j.pts.length - j.sent < 2 || ((j.touch || j.quiet) && j.pts.length < 6))) return;
    if (j.tool === 'pen') { if (j.pts.length > j.sent || end) send({ t: 'draw', n: j.n, w: PEN[ink.size], pts: j.pts.slice(j.sent), end }); }
    else for (let i = Math.max(0, j.sent - 2); i === 0 || i < j.pts.length - 2; i += 100) { send({ t: 'erase', r: RUB[ink.size], pts: j.pts.slice(i, i + 102) }); if (j.pts.length < 3) break; }
    j.sent = j.pts.length; j.at = performance.now();
  };
  const begin = (e: PointerEvent, p: [number, number]) => {
    const n = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), touch = e.pointerType !== 'mouse', quiet = st.open !== null || st.held !== null;
    const j: Job = (job.current = { id: e.pointerId, n, tool: ink.tool as 'pen' | 'rub', pts: [...p], sent: 0, at: 0, touch, quiet, line: null, x: e.clientX, y: e.clientY });
    if (j.tool === 'pen') { j.line = { id: `${st.me}-${n}`, p: st.me, c: color(), w: PEN[ink.size], pts: j.pts }; ink.mine = [...ink.mine, j.line]; }
    if (!touch) flush(j, false);
  };
  /** end: false throws away what nobody has seen yet */
  const finish = (keep: boolean) => {
    const j = job.current;
    job.current = null;
    if (!j) return;
    if ((!keep && !j.sent) || (j.quiet && j.pts.length < 4)) { ink.mine = ink.mine.filter((l) => l !== j.line); tell(); return; }
    // the last point is sent again if there is nothing new, so that the line is finished for the others too
    if (j.tool === 'pen' && j.sent === j.pts.length) j.sent -= 2;
    if (j.tool === 'pen' || j.pts.length > j.sent) flush(j, true);
    const l = j.line;
    if (l) setTimeout(() => { if (ink.mine.includes(l)) { ink.mine = ink.mine.filter((x) => x !== l); tell(); } }, 5000);
    tell();
  };
  return {
    down(e: PointerEvent): boolean {
      if (job.current) { if (job.current.id !== e.pointerId) finish(false); return false; } // a second finger moves the table
      if (!ink.tool || e.button || !over(e)) return false;
      const p = spot(e);
      if (!felt(p)) return false;
      begin(e, p);
      if (job.current!.quiet) { st.open = null; st.held = null; bump(); }
      view().box.setPointerCapture(e.pointerId);
      ink.at = p;
      tell();
      return true;
    },
    move(e: PointerEvent): boolean {
      if (!ink.tool) return false;
      const j = job.current, p = spot(e);
      if (e.pointerType === 'mouse' || j) { const now = j || (over(e) && felt(p)) ? p : null; if (now || ink.at) { ink.at = now; tell(); } }
      if (!j || j.id !== e.pointerId) return false;
      const step = (e.pointerType === 'mouse' ? 1.6 : 2.4) / view().cam.k, l = e.getCoalescedEvents?.() ?? [];
      for (const q of l.length ? l : [e]) { const [x, y] = spot(q), n = j.pts.length; if (Math.hypot(x - j.pts[n - 2], y - j.pts[n - 1]) >= step) j.pts.push(x, y); }
      if (j.line) { const old = j.line; j.line = { ...old, pts: [...j.pts] }; ink.mine = ink.mine.map((x) => (x === old ? j.line! : x)); }
      flush(j, false);
      // a very long line goes on as a new one
      if (j.pts.length > 1600) { const { quiet } = j; finish(true); begin(e, p); job.current!.quiet = quiet; }
      return true;
    },
    up(e: PointerEvent): boolean {
      if (job.current?.id !== e.pointerId) return false;
      if (e.pointerType !== 'mouse') ink.at = null;
      finish(true);
      return true;
    },
    busy: () => !!job.current,
  };
}

const Pencil = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 19.8l1.2-4.9L16.6 3.7a1.6 1.6 0 0 1 2.3 0l1.4 1.4a1.6 1.6 0 0 1 0 2.3L9.1 18.6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /><path d="M14.4 5.9l3.7 3.7" stroke="currentColor" stroke-width="1.7" /><path d="M4.2 19.8l.8-3.2 2.4 2.4z" fill="currentColor" /></svg>;
const Rubber = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.3 19.6l-4.6-4.6a1.6 1.6 0 0 1 0-2.3l8.8-8.8a1.6 1.6 0 0 1 2.3 0l5.4 5.4a1.6 1.6 0 0 1 0 2.3l-8 8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /><path d="M7.9 8.5l7.7 7.7-3.4 3.4H8.3l-4.6-4.6a1.6 1.6 0 0 1 0-2.3z" fill="currentColor" /><path d="M8.3 20h12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" /></svg>;
/** pen and eraser at the edge of the table */
export function Pens({ host, row, grip }: { host: boolean; row?: boolean; grip?: boolean }) {
  const [sure, setSure] = useState(''), set = (n: number) => { ink.size = n; remember.set('pen', String(n)); tell(); bump(); };
  const wipe = (all: boolean) => { const k = all ? 'all' : 'mine'; if (sure !== k) { setSure(k); return; } send({ t: 'wipe', all }); setSure(''); };
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(''), 3500); return () => clearTimeout(t); }, [sure]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); if ((k === 'd' || k === 'e') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as Element).closest('input,textarea,select,.dialog')) take(k === 'd' ? 'pen' : 'rub'); };
    addEventListener('keydown', f);
    return () => { removeEventListener('keydown', f); ink.tool = ''; ink.at = null; };
  }, []);
  return <div class={'penpos overlay' + (row ? ' row' : '')}><div class={'pens overlay' + (row ? ' row' : '')} style={{ '--c': color() }}>
    <button class={'pen' + (ink.tool === 'pen' ? ' on' : '')} aria-pressed={ink.tool === 'pen'} aria-label="Draw" title="Draw on the table around the boards (D). The right mouse button still moves the table" onClick={() => take('pen')}><Pencil /></button>
    <button class={ink.tool === 'rub' ? 'on' : ''} aria-pressed={ink.tool === 'rub'} aria-label="Eraser" title="Eraser, for every color (E)" onClick={() => take('rub')}><Rubber /></button>
    {ink.tool && <>
      <div class="sizes">{['Thin', 'Medium', 'Thick'].map((t, i) => <button key={t} class={ink.size === i ? 'on' : ''} aria-label={t} title={t} onClick={() => set(i)}><i style={{ width: 5 + i * 6 + 'px', height: 5 + i * 6 + 'px' }} class={ink.tool} /></button>)}</div>
      <button class="wipe" title="Remove everything you have drawn" onClick={() => wipe(false)}>{sure === 'mine' ? 'Sure?' : 'Clear mine'}</button>
      {host && <button class="wipe" title="Remove all drawings of everybody" onClick={() => wipe(true)}>{sure === 'all' ? 'Sure?' : 'Clear all'}</button>}
    </>}
  </div>{grip && <Grip part="pens" at="rb" box=".penpos" hold={(r) => [r.left, r.top]} />}</div>;
}
