import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createPortal, memo } from 'preact/compat';
import type { Content, Player } from '../shared/types.ts';
import type { View } from '../shared/protocol.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { Boards, Discs, FieldPic, FlatDecks, Marks, RIM, standing } from './board.tsx';
import { Ink, ink, Pens, usePen } from './draw.tsx';
import { css, fit, mix, project, unproject, type Cam } from './cam.ts';
import { eye, hint, moved as sees, point, useEye } from './eye.ts';
import { atSpace, cellOf } from './hud.tsx';
import { about, cardOf, Die, GameCard } from './cards.tsx';
import { BACK, backOf, faceOf, spots, type Spot } from './decks.ts';
import type { DieSpec } from './dice3d.ts';
import { SIZE, type Cell, type Geo } from './geo.ts';
import { Piece } from './icons.tsx';
import { PlaceNote } from './panels.tsx';
import { press } from './press.ts';
import { Grip, size as sizeOf, ui } from './size.tsx';
import { bump, look, problem, remember, ROLL, send, st, usd, use } from './store.ts';
import { Table3D, type Building, type Pile } from './table3d.ts';

type Mode = 'board' | 'close' | 'all' | 'free';
const TILT = 29;

const Owned = memo(function Owned({ geo, deeds, players, flat }: { geo: Geo; deeds: View['deeds']; players: Player[]; flat: boolean }) {
  return <g>{Object.entries(deeds).map(([id, d]) => { const c = geo.bySpace.get(id)?.[0]; return c && (d.owner || d.houses || d.works) ? <Marks key={id} cell={c} d={d} owner={players.find((p) => p.id === d.owner)} flat={flat} /> : null; })}</g>;
}, (a, b) => a.geo === b.geo && a.deeds === b.deeds && a.flat === b.flat);

/** where Public Works stand on a space */
function worksOn(cell: Cell, key: string, color: string): Building {
  const { w, h } = cell, bar = h * 0.172, a = cell.r * Math.PI / 180, lx = w * 0.27, ly = -h / 2 + bar + h * 0.36;
  return { key, kind: 'works', x: cell.x + lx * Math.cos(a) - ly * Math.sin(a), y: cell.y + lx * Math.sin(a) + ly * Math.cos(a), r: cell.r, s: bar / 31, color };
}
/** what is built where, for the 3D layer */
function town(geo: Geo, v: View, c: Content): Building[] {
  const out: Building[] = [];
  for (const [id, d] of Object.entries(v.deeds)) {
    const cell = geo.bySpace.get(id)?.[0];
    if (!cell || !(d.houses || d.works || d.bldg)) continue;
    const { w, h } = cell, bar = h * 0.172, a = cell.r * Math.PI / 180, s = bar / 31, owner = v.players.find((p) => p.id === d.owner)?.color ?? '#ccc';
    const put = (key: string, kind: Building['kind'], lx: number, ly: number, k: number, color: string) => out.push({ key: id + key, kind, x: cell.x + lx * Math.cos(a) - ly * Math.sin(a), y: cell.y + lx * Math.sin(a) + ly * Math.cos(a), r: cell.r, s: k, color });
    const y = -h / 2 + bar / 2, step = Math.min(21 * s, w / 4.25), k = Math.min(s * 1.08, step / 19);
    if (d.houses > 0 && d.houses < 5) for (let i = 0; i < d.houses; i++) put('h' + i, 'house', (i - (d.houses - 1) / 2) * step, y, k, '#12a13f');
    if (d.houses === 5) put('H', 'hotel', 0, y, s * 1.05, '#e01f26');
    if (d.houses === 6) put('T', 'tower', 0, y, s * 1.05, '#aeb9bf');
    if (d.works) out.push(worksOn(cell, id + 'w', owner));
    if (d.bldg) put('s', 'station', w * 0.26, -h / 2 + h * 0.36, s * 1.0, owner);
  }
  void c;
  return out;
}

export function Stage({ wide: full }: { /** the table fills the page, everything else lies on it */ wide?: boolean }) {
  const s = use(), geo = s.geo!, view = s.s!, box = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null), glass = useRef<HTMLCanvasElement>(null), table = useRef<Table3D | null>(null);
  const [mode, setMode] = useState<Mode>((remember.get('cam', 'board') as Mode) || 'board'), [turn, setTurn] = useState(+remember.get('turn', '0') || 0), [tilt, setTilt] = useState(remember.get('tilt', '1') === '1'), [flat, setFlat] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 600 }), /** the space and the deck under the mouse */ [hover, setHover] = useState<{ id: string; key: string } | null>(null), [board, setBoard] = useState<number | null>(null), [over, setOver] = useState<string | null>(null);
  const cam = useRef<Cam>({ x: SIZE / 2, y: SIZE / 2, k: 0.4, r: turn, t: tilt ? TILT : 0, ox: 0, oy: 0 }), glide = useRef<{ from: Cam; to: Cam; t0: number } | null>(null), rest = useRef(0), drag = useRef<Map<number, { x: number; y: number }>>(new Map()), first = useRef(true);

  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { table.current = Table3D.make(glass.current!); if (!table.current) setFlat(true); return () => { table.current?.stop(); table.current = null; }; }, []);
  useLayoutEffect(() => { table.current?.size(size.w, size.h); }, [size.w, size.h]);
  const men = standing(geo, view.players), who = men.map((m) => [m.p.id, m.p.token, m.p.color, m.x | 0, m.y | 0, m.s | 0, !!m.p.jail, view.turn === m.p.id].join()).join('|');
  useEffect(() => { table.current?.pawns(men.map((m) => ({ id: m.p.id, token: m.p.token, color: m.p.color, x: m.x, y: m.y, s: m.s, jail: m.p.jail > 0, on: view.turn === m.p.id && !view.over })), !s.busy); }, [who, flat, !!view.over]);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, stood = useRef<Geo | null>(null);
  useEffect(() => { table.current?.buildings(town(geo, view, s.content!), calm || stood.current !== geo); stood.current = geo; }, [view.deeds, geo]);

  const places = useMemo(() => spots(geo, s.content!), [geo, s.content]), used = (q: Spot) => view.piles[q.deck]?.out ?? [], count = (q: Spot) => (q.kind === 'draw' ? view.piles[q.deck]?.draw ?? 0 : q.kind === 'out' ? used(q).length : view.events[q.slot!] ? 1 : 0);
  /** the card that lies open on a place */
  const shown = (q: Spot) => { const id = q.kind === 'out' ? used(q).at(-1) : q.kind === 'event' ? view.events[q.slot!]?.id : undefined; return id ? cardOf(s.content!, id)?.card : undefined; };
  const pile = (q: Spot): Pile => {
    const ready = () => table.current?.repaint(top), c = shown(q), top: HTMLCanvasElement = c ? faceOf(c.id, c.title, c.text, q.deck, ready) : backOf(q.deck, ready);
    return { key: q.key, x: q.x, y: q.y, r: q.r, w: q.w * 0.9, h: q.h * 0.9, n: count(q), top };
  };
  const lay = useRef<Map<string, Pile>>(new Map()), lands = useRef(0);
  useEffect(() => {
    const t = table.current, now = places.map(pile), was = lay.current, me = ++lands.current;
    if (!t) return;
    // a used card goes from the piece to its pile, and the used cards go back to an empty deck
    const late = new Map<string, Pile>();
    if (was.size && !calm) for (const p of now) {
      const b = was.get(p.key), q = places.find((x) => x.key === p.key)!, m = men.find((x) => x.p.id === view.turn);
      if (!b || q.kind !== 'out') continue;
      if (p.n === b.n + 1 && m) { t.deal(p, m, true); late.set(p.key, b); }
      const deck = now.find((x) => x.key === q.deck);
      if (!p.n && b.n > 1 && deck) for (let i = 0; i < Math.min(6, b.n); i++) t.deal(b, deck, false, i * 70);
    }
    lay.current = new Map(now.map((p) => [p.key, p]));
    t.piles(now.map((p) => late.get(p.key) ?? p));
    if (late.size) setTimeout(() => { if (lands.current === me) table.current?.piles(now); }, 620);
  }, [places, places.map((q) => `${count(q)}${shown(q)?.id ?? ''}`).join(), flat]);
  eye.deck = (deck) => { const q = places.find((y) => y.key === deck); if (!q || !size.w) return null; const p = project(cam.current, size.w, size.h, q.x, q.y); return { x: p[0], y: p[1], r: q.r + cam.current.r, w: q.w * cam.current.k }; };
  // a card I draw goes to my piece. The cards of others are shown large, coming from their deck
  useEffect(() => { const x = s.spot, m = x && men.find((q) => q.p.id === x.p), q = x && places.find((y) => y.key === x.deck); if (!full && x && x.act === 'draws' && x.p === s.me && m && q && !calm) table.current?.deal(pile(q), m); }, [s.spot?.n]);
  const wide = !full && size.w - size.h > 170, foot = full ? Math.round(116 * sizeOf('hand')) : wide ? 0 : 38, head = full ? (document.getElementById('hud')?.offsetHeight ?? 62) + 2 : 0, left = full ? 160 * ui() : 0;
  const active = view.players.find((p) => p.id === (s.busy && s.moved ? s.moved : view.turn)) ?? view.players[0];
  const cell = active && (geo.at.get(`${active.track}:${active.pos}`) ?? geo.bySpace.get(active.pos)?.[0]);
  const b = board ?? cell?.board ?? 0;
  const rolls = full && !s.busy ? s.mine.find((q) => q.kind === 'turn' && q.opts?.some((o) => o.id === 'roll' && !o.off)) : undefined, thrown = useRef(0);
  // dice are thrown into the middle of the board, or to where the camera looks. Before my roll they lie there and wait
  useEffect(() => {
    const d = s.dice, t = table.current, c = cam.current;
    if (!size.w || (d && !rolls?.whites && thrown.current === d.n)) return;
    if (!d && !rolls) { eye.dice = null; t?.pickUp(); return; }
    const on = geo.boards[b], mid: [number, number] = [on.x + on.w / 2, on.y + on.h / 2], p = project(c, size.w, size.h, ...mid), seen = on.w > 0 && (mode === 'board' || mode === 'all') || on.w > 0 && p[0] > size.w * 0.12 && p[0] < size.w * 0.88 && p[1] > size.h * 0.12 && p[1] < size.h * 0.88;
    const [x, y] = seen ? mid : unproject(c, size.w, size.h, size.w / 2, size.h * 0.66), big = Math.max(76, (size.w < 600 ? 27 : 40) / c.k);
    eye.dice = { x, y, size: big, room: seen ? geo.hole[b].size / 2 : undefined };
    const wait = !d || (rolls?.whites && thrown.current === d.n && !d.rolling), red = String(s.content!.rules.speedFaces), left = d && keptOf(d);
    t?.roll(!wait ? diceOf(d!) : [{ v: '6', color: 'white' }, { v: '5', color: 'white' }, ...(red && !rolls?.whites ? [{ v: 'M', color: 'red' as const, speed: true }] : [])], x, y, big, -90 + (Math.random() - 0.5) * 80 + c.r, !wait && d!.rolling ? ROLL : 0, (wait ? left : d!.kept) ? { v: (wait ? left : d!.kept)!, color: 'red', speed: true } : undefined);
    if (d) thrown.current = d.n;
    if (t) { const n = t.low(c.r) + big * 1.05; eye.dice.tag = [x + Math.sin(c.r * Math.PI / 180) * n, y + Math.cos(c.r * Math.PI / 180) * n]; }
    sees();
    if (d && !d.rolling) bump();
    if (seen || !d) return;
    const n = setTimeout(() => table.current?.pickUp(), ROLL + 2400);
    return () => clearTimeout(n);
  }, [s.dice?.n, flat, rolls?.id]);
  // the mouse: which space or deck is under it, and what a press began on. One way for all of them, so that they all behave the same
  const mouseAt = useRef<[number, number] | null>(null), tip = useRef<HTMLDivElement>(null), began = useRef<{ s: string; q: string } | null>(null);
  const what = (t: Element | null) => { const e = t && box.current?.contains(t) && !t.closest('.overlay,.offline') ? t.closest('[data-s],[data-q]') : null; return e ? { s: e.getAttribute('data-s') ?? '', key: e.getAttribute('data-k') ?? '', q: e.getAttribute('data-q') ?? '' } : null; };
  const sense = (t: Element | null, x: number, y: number) => {
    const w = what(t);
    mouseAt.current = [x, y];
    setHover((h) => (w?.s ? (h?.key === w.key ? h : { id: w.s, key: w.key }) : null));
    setOver(w?.q || null);
    point(w?.s ?? '');
    place();
  };
  const away = () => { mouseAt.current = null; setHover(null); setOver(null); point(''); };
  /** next to the mouse, on the side where there is room */
  const place = () => {
    const e = tip.current, m = mouseAt.current;
    if (!e || !m) return;
    const w = e.offsetWidth, h = e.offsetHeight, x = m[0] + 20 + w > innerWidth - 6 ? m[0] - w - 16 : m[0] + 20, y = Math.min(m[1] + 14, innerHeight - h - 8);
    e.style.transform = `translate(${Math.round(Math.max(6, x))}px, ${Math.round(Math.max(6, y))}px)`;
  };
  useLayoutEffect(place);
  const paint = () => { eye.cam = cam.current; eye.w = size.w; eye.h = size.h; eye.head = head; eye.foot = foot; sees(); const w = world.current; if (w) { w.style.willChange = 'transform'; w.style.transform = css(cam.current, size.w, size.h); clearTimeout(rest.current); rest.current = setTimeout(() => { if (world.current) world.current.style.willChange = 'auto'; const m = mouseAt.current; if (m && !press.down.size) sense(document.elementFromPoint(...m), ...m); }, 160) as unknown as number; } table.current?.view(cam.current); };
  const fly = (to: Cam) => {
    const calm = first.current || matchMedia('(prefers-reduced-motion: reduce)').matches;
    first.current = false;
    if (calm) { cam.current = to; glide.current = null; paint(); return; }
    const mine = (glide.current = { from: { ...cam.current }, to, t0: performance.now() });
    const step = () => { if (glide.current !== mine) return; const f = Math.min(1, (performance.now() - mine.t0) / 620), e = 1 - (1 - f) ** 3; cam.current = mix(mine.from, mine.to, e); paint(); if (f < 1) requestAnimationFrame(step); else glide.current = null; };
    requestAnimationFrame(step);
  };
  // the camera follows the game unless somebody moved it by hand
  useEffect(() => {
    if (size.w < 10) return;
    const t = tilt ? TILT : 0;
    const all = () => fit(-RIM, -RIM, geo.width + 2 * RIM, geo.height + 2 * RIM, turn, t, size.w, size.h, 8, foot, head, left), one = () => (b ? fit(geo.mat.x - RIM, -RIM, geo.mat.w + 2 * RIM, geo.height + 2 * RIM, turn, t, size.w, size.h, 8, foot, head, left) : fit(-RIM, -RIM, SIZE + 2 * RIM, SIZE + 2 * RIM, turn, t, size.w, size.h, 8, foot, head, left));
    if (mode === 'all') fly(all());
    else if (mode === 'board') { const o = one(), a = all(); fly(full && board === null && a.k > o.k * 0.74 ? a : o); }
    else if (mode === 'close' && cell) fly({ x: cell.x, y: cell.y, k: Math.max(0.7, Math.min(size.w, size.h) / 820), r: turn, t, ox: 0, oy: size.h * 0.05 });
    else fly({ ...cam.current, r: turn, t });
  }, [mode === 'free' ? 'free' : mode, board, b, head, foot, size.w, size.h, turn, tilt, geo, mode === 'close' ? cell?.key : '']);
  const choose = (m: Mode, n: number | null = null) => { setMode(m); setBoard(n); if (m !== 'free') remember.set('cam', m); };

  const zoom = (f: number, px: number, py: number) => {
    glide.current = null;
    const c = (cam.current = { ...cam.current }), p = unproject(c, size.w, size.h, px, py);
    c.k = Math.max(0.12, Math.min(2.4, c.k * f));
    for (let i = 0; i < 4; i++) { const q = unproject(c, size.w, size.h, px, py); c.x += p[0] - q[0]; c.y += p[1] - q[1]; }
    if (mode !== 'free') setMode('free');
    paint();
  };
  useEffect(() => {
    const el = box.current!, f = (e: WheelEvent) => { if ((e.target as Element).closest('.overlay')) return; e.preventDefault(); const r = el.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top); };
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  });
  const pen = usePen(geo, () => ({ cam: cam.current, w: size.w, h: size.h, box: box.current! })), last = useRef<[number, number, number] | null>(null);
  const down = (e: PointerEvent) => {
    mouse.current = e.pointerType === 'mouse';
    if (!press.drag) began.current = what(e.target as Element);
    if ((e.target as Element).closest('.overlay')) return;
    const first = pen.busy() ? last.current : null;
    if (pen.down(e)) { last.current = [e.pointerId, e.clientX, e.clientY]; began.current = null; return; }
    if (first && e.pointerType !== 'mouse') drag.current.set(first[0], { x: first[1], y: first[2] }); // the finger that was drawing now helps to move the table
    if (e.pointerType === 'mouse') drag.current.clear();
    drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e: PointerEvent) => {
    const isMouse = e.pointerType === 'mouse';
    if (isMouse && !e.buttons) drag.current.clear(); // the button was let go somewhere else
    if (placing && isMouse) { mouse.current = true; const r = box.current!.getBoundingClientRect(), id = (e.target as Element).closest('.overlay,.offline') ? undefined : what(e.target as Element)?.s ?? ''; if (id !== undefined && (!hold!.set || (id && ready.has(id)))) { over3(id || null, e.clientX - r.left, e.clientY - r.top); aim(id && ready.has(id) ? id : null); } }
    if (pen.move(e)) { last.current = [e.pointerId, e.clientX, e.clientY]; away(); return; }
    const o = drag.current.get(e.pointerId), n = drag.current.size;
    if (isMouse) { if (o && press.drag) away(); else sense(e.target as Element, e.clientX, e.clientY); }
    if (!o) return;
    if (press.drag) {
      const r = box.current!.getBoundingClientRect();
      if (n === 2) {
        const other = [...drag.current].find(([id]) => id !== e.pointerId)![1], was = Math.hypot(o.x - other.x, o.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (was > 5) zoom(now / was, (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top);
      }
      glide.current = null;
      const c = (cam.current = { ...cam.current }), p = unproject(c, size.w, size.h, o.x - r.left, o.y - r.top), q = unproject(c, size.w, size.h, o.x + (e.clientX - o.x) / n - r.left, o.y + (e.clientY - o.y) / n - r.top);
      c.x += p[0] - q[0]; c.y += p[1] - q[1];
      if (mode !== 'free') setMode('free');
      box.current!.setPointerCapture?.(e.pointerId);
      paint();
    }
    drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => { pen.up(e); drag.current.delete(e.pointerId); };
  /** a click counts for the space the button was pressed on, even if the hand was not quite still */
  const clicked = (e: MouseEvent) => {
    const w = began.current;
    began.current = null;
    if (press.drag || !w || (e.target as Element).closest('.overlay,.offline,button')) return;
    if (w.s) click(w.s);
    else if (w.q) { s.pile = places.find((q) => q.key === w.q)?.deck ?? null; bump(); }
  };

  // a Public Works card is in my hand and looks for its place
  const hold = s.placing, spotsFor = hold && !s.busy ? s.can?.works[hold.uid] : undefined, ready = useMemo(() => new Map((spotsFor ?? []).filter((o) => !o.err).map((o) => [o.space, o])), [spotsFor]), placing = !!spotsFor && ready.size > 0, my = view.players.find((p) => p.id === s.me);
  const card = placing && my ? cardOf(s.content!, my.works.find((h) => h.uid === hold!.uid)?.id ?? '')?.card : undefined, home = useRef<Cam | null>(null), mouse = useRef(true);
  const over3 = (id: string | null, x = 0, y = 0) => {
    const c = id && ready.has(id) ? geo.bySpace.get(id)?.[0] : undefined, t = table.current, some = geo.bySpace.get([...ready.keys()][0])?.[0];
    if (!t || !some) return;
    if (c) t.hold(worksOn(c, id + 'w', my!.color)); else if (x || y) { const [a, b] = unproject(cam.current, size.w, size.h, x, y); t.hold({ ...worksOn(some, '', my!.color), x: a, y: b, r: -cam.current.r }, true); } else t.hold(null);
  };
  const aim = (id: string | null, set = false) => { if (s.placing && (s.placing.aim !== id || !!s.placing.set !== set)) { s.placing = { ...s.placing, aim: id, set }; bump(); } };
  const build = (id: string) => {
    const o = ready.get(id), cash = my?.cash ?? 0;
    if (!o || !hold) return;
    if (cash < o.cost) { problem(`It costs ${usd(o.cost)}, you have ${usd(cash)}`); return; }
    over3(id); table.current?.release();
    send({ t: 'act', a: { a: 'works', uid: hold.uid, space: id } });
    s.placing = null; bump();
  };
  eye.build = build;
  useEffect(() => { if (s.placing && !s.busy && !s.can?.works[s.placing.uid]?.some((o) => !o.err)) { s.placing = null; bump(); } });
  useEffect(() => {
    if (!placing) { table.current?.hold(null); if (home.current) { fly(home.current); home.current = null; } return; }
    s.open = null;
    // the spaces have to be in sight and big enough to hit
    const l = [...ready.keys()].flatMap((id) => geo.bySpace.get(id)?.[0] ?? []), out = l.some((c) => { const p = project(cam.current, size.w, size.h, c.x, c.y); return p[0] < 12 || p[0] > size.w - 12 || p[1] < head || p[1] > size.h - foot; });
    if (!l.length || !(out || Math.min(...l.map((c) => Math.min(c.w, c.h))) * cam.current.k < 24)) return;
    const pad = 150, x = Math.min(...l.map((c) => c.x)) - pad, y = Math.min(...l.map((c) => c.y)) - pad, to = fit(x, y, Math.max(...l.map((c) => c.x)) + pad - x, Math.max(...l.map((c) => c.y)) + pad - y, turn, tilt ? TILT : 0, size.w, size.h, 8, foot, head + 50, 0);
    if (to.k > cam.current.k || out) { if (mode !== 'free') home.current = { ...cam.current }; fly(to); }
  }, [placing, hold?.uid]);
  useEffect(() => { if (placing && hold!.set) over3(hold!.aim); }, [placing, hold?.aim, hold?.set]);
  // spaces to choose from: a question about spaces, or one whose answers are spaces
  const ask = s.mine.find((q) => q.kind === 'space' || (q.kind === 'pick' && !q.space && q.opts!.filter((o) => o.space && !o.off).length > 1)), way = ask?.kind === 'pick' ? new Map(ask.opts!.filter((o) => o.space && !o.off).map((o) => [o.space!, o.id])) : null, can = way ? new Set(way.keys()) : ask ? new Set(ask.spaces) : placing ? new Set(ready.keys()) : null, pickTool = s.pickSpace;
  const click = (id: string) => {
    if (placing) {
      const o = spotsFor!.find((x) => x.space === id);
      if (!ready.has(id)) problem(o?.err ?? (view.deeds[id]?.works ? 'There is already a Public Work here' : view.deeds[id]?.owner === s.me ? 'There is no place for Public Works here' : 'It has to be one of your own properties'));
      else if (mouse.current) build(id);
      else aim(id, true);
      return;
    }
    if (pickTool) { s.pickSpace = null; pickTool(id); return; }
    if (can?.has(id)) { send({ t: 'answer', id: ask!.id, v: way?.get(id) ?? id }); return; }
    s.open = s.open === id ? null : id; s.from = 'board'; s.held = null;
    if (s.open) look(id);
    bump(); // the card is not a part of the table: the page has to be drawn again
  };
  const open = new Set(s.mine.flatMap((q) => (q.space ? [q.space] : []))), me = view.players.find((p) => p.id === s.me), focus = full && !s.busy ? cellOf(s.mine.find(atSpace)?.space, me) : undefined;
  // a question about a space that is out of sight: go there
  useEffect(() => { const c = s.look ? cellOf(s.look, me) : focus; s.look = null; if (!c || !size.w || glide.current) return; const p = project(cam.current, size.w, size.h, c.x, c.y); if (p[0] < 30 || p[0] > size.w - 30 || p[1] < head || p[1] > size.h - foot) fly({ ...cam.current, x: c.x, y: c.y, ox: 0, oy: 0 }); }, [focus?.key, s.look]);
  useEffect(() => { if (!rolls || placing) return; const f = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as Element).closest('input,textarea,select,.dialog')) send({ t: 'answer', id: rolls.id, v: 'roll' }); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [rolls?.id, placing]);
  const hv = hover && s.content!.spaces.find((x) => x.id === hover.id), hd = hover && view.deeds[hover.id], ho = hd && view.players.find((p) => p.id === hd.owner), hl = hover && hd?.owner ? s.looks.get(hover.id) : null;
  useEffect(() => { if (hover && view.deeds[hover.id]?.owner) look(hover.id); }, [hover?.id, view]);
  return (
    <div class={'stage' + (full ? ' full' : '') + (can || pickTool ? ' choosing' : '') + (placing ? ' placing' : '') + (ink.tool ? ' inking' : '')} ref={box} onContextMenu={(e) => { if (ink.tool || press.drag) e.preventDefault(); }} onClick={clicked} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={(e) => { away(); if (ink.at && !pen.busy()) pen.move(e); }}>
      <div class="world" ref={world}>
        <Ink geo={geo} />
        <svg width={geo.width} height={geo.height} viewBox={`0 0 ${geo.width} ${geo.height}`}>
          <Boards geo={geo} content={s.content!} />
          <Owned geo={geo} deeds={view.deeds} players={view.players} flat={flat} />
          <Trail />
          {focus && <path class="dimmed" fill-rule="evenodd" d={`M-3000-3000H${geo.width + 3000}V${geo.height + 3000}H-3000z${shape(focus)}`} />}
          {cell && !view.over && <path key={cell.key + view.turn} class="stands" d={shape(cell)} style={{ '--c': active.color }} />}
          <Glow />
          {flat && <FlatDecks list={places} count={count} title={(q) => shown(q)?.title ?? ''} />}
          <g class="hits decks">{places.map((q) => <rect key={q.key} data-q={q.key} x={-q.w / 2} y={-q.h / 2} width={q.w} height={q.h} transform={`translate(${q.x} ${q.y}) rotate(${q.r})`} />)}</g>
          <g class="hits">{geo.cells.map((c) => {
            const id = c.space.id, pick = can?.has(id), here = cell?.key === c.key;
            return <rect key={c.key} data-s={id} data-k={c.key} class={(pick ? 'pick' + (placing && hold!.aim === id ? ' aim' : '') : can ? 'off' : '') + (here ? ' here' : '') + (s.open === id || open.has(id) ? ' open' : '')} x={-c.w / 2} y={-c.h / 2} width={c.w} height={c.h} transform={`translate(${c.x} ${c.y}) rotate(${c.r})`} />;
          })}</g>
          {flat && <Discs geo={geo} view={view} />}
        </svg>
      </div>
      <canvas class="glass" ref={glass} />
      {(hover && hv || over) && createPortal(<div class="tipbox" ref={tip}><div class={'tip' + (hover ? ' field' : '')} style={{ zoom: Math.min(sizeOf('pop'), innerHeight / 240, innerWidth / 420) }}>{hover && hv ? <>
        <FieldPic cell={geo.at.get(hover.key) ?? geo.bySpace.get(hover.id)![0]} content={s.content!} size={204} />
        <div>
          <b>{hv.name}</b>
          {hv.price !== undefined ? <>
            <span>{ho ? <><i class="dot" style={{ background: ho.color }} /> {ho.name}</> : `Not owned, ${usd(hv.price)}`}</span>
            {ho && <span class="hi">{hd!.mort ? 'Mortgaged, no rent' : hl ? `Rent ${hl.per ? `${hl.per} x roll` : usd(hl.rent)}` : ''}</span>}
            {ho && hd!.houses > 0 && <span>{hd!.houses === 1 ? '1 house' : hd!.houses < 5 ? `${hd!.houses} houses` : hd!.houses === 5 ? 'Hotel' : 'Skyscraper'}</span>}
            {!ho && hv.rent && <span>Rent {usd(hv.rent[0])}, hotel {usd(hv.rent[5])}</span>}
            {!ho && hv.house && <span>One house {usd(hv.house)}</span>}
            {hd?.works && <span>With {cardOf(s.content!, hd.works.id)?.card.title}</span>}
          </> : <span class="hi">{about(s.content!, hv)}</span>}
          {men.some((m) => m.p.pos === hover.id) && <span>Here: {men.filter((m) => m.p.pos === hover.id).map((m) => m.p.name).join(', ')}</span>}
          {placing && <span class={ready.has(hover.id) ? 'yes' : 'no'}>{ready.has(hover.id) ? `Build ${card?.title} here for ${usd(ready.get(hover.id)!.cost)}` : spotsFor!.find((o) => o.space === hover.id)?.err ?? 'It cannot be built here'}</span>}
        </div>
      </> : (() => {
        const q = places.find((x) => x.key === over);
        if (!q) return null;
        const c = shown(q), k = view.piles[q.deck], n = k?.out.length ?? 0;
        if (q.kind === 'event') return c ? <GameCard card={c} deck={q.deck} rules={s.content!.rules} /> : <><b>Free place</b><span>For a Global Event that stays</span></>;
        if (q.kind === 'out') return <><b>{BACK[q.deck].label}, used</b>{c ? <><span>{n === 1 ? '1 card' : `${n} cards, on top:`}</span><GameCard card={c} deck={q.deck} rules={s.content!.rules} /></> : <span>No used cards yet</span>}</>;
        return <><b>{BACK[q.deck].label}</b><span>{k?.draw ?? 0} {k?.draw === 1 ? 'card' : 'cards'} left{n > 0 && `, ${n} used`}</span></>;
      })()}</div></div>, document.body)}
      {!full && <Rolled />}
      {rolls && !placing && !s.dice && <RollHere q={rolls.id} shake={(on) => table.current?.shake(on)} />}
      {rolls && !placing && s.dice && !s.dice.rolling && <RollHere q={rolls.id} again shake={(on) => table.current?.shake(on)} />}
      <Spotlight from={(deck) => { const q = places.find((y) => y.key === deck); if (!q || !size.w) return null; const p = project(cam.current, size.w, size.h, q.x, q.y); return { x: Math.max(-size.w, Math.min(size.w, p[0] - size.w / 2)), y: p[1] - size.h / 2, r: q.r + cam.current.r, k: q.w * cam.current.k / Math.min(330 * sizeOf('pop'), size.w * 0.86) }; }} seat={(id) => { const r = full && document.querySelector(id === s.me ? '#hand' : `[data-seat="${id}"]`)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2 - size.w / 2, y: r.top + r.height / 2 - size.h / 2, r: 0, k: 0.3 } : null; }} />
      <div class="banners" aria-live="polite">{s.banners.map((x) => { const p = view.players.find((y) => y.id === x.p); return <div key={x.id} class={'banner ' + (x.tone ?? '')}>{p && <Piece token={p.token} color={p.color} size={34} />}<span><b>{x.title}</b>{x.text && <small>{x.text}</small>}</span></div>; })}</div>
      {me && <Pens host={s.lobby?.host === s.me} row={wide} grip={full} />}
      <div class="campos overlay"><div class={'cams overlay' + (wide ? ' tall' : '')}>
        <button class={mode === 'board' && board === null ? 'on' : ''} onClick={() => choose('board')} title={full ? 'The whole table' : 'Whole board of the player whose turn it is'}>{full ? 'Table' : 'Follow'}</button>
        <button class={mode === 'close' ? 'on' : ''} onClick={() => choose('close')} title="Close to the moving piece">Close</button>
        {<><button class={mode === 'board' && board === 0 ? 'on' : ''} onClick={() => choose('board', 0)}>Board 1</button><button class={mode === 'board' && board === 1 ? 'on' : ''} onClick={() => choose('board', 1)}>{geo.boards[1].w ? 'Board 2' : 'Cards'}</button>{!full && <button class={mode === 'all' ? 'on' : ''} onClick={() => choose('all')}>Both</button>}</>}
        <button class={tilt ? 'on' : ''} aria-pressed={tilt} onClick={() => { setTilt(!tilt); remember.set('tilt', tilt ? '0' : '1'); }} title="Look at the board from the side or from above">Tilt</button>
        <button onClick={() => { setTurn(turn + 90); remember.set('turn', String((turn + 90) % 360)); }} title="Turn the board">Turn</button>
      </div>{full && <Grip part="cams" at="lb" box=".campos" hold={(r) => [r.right, r.top]} />}</div>
      {!s.on && <div class="offline">Connection lost. Trying again...</div>}
      {placing && !full && <div class="offline pickhint placehint"><PlaceNote /></div>}
      {pickTool && <div class="offline pickhint">Click a space on the board <button onClick={() => { s.pickSpace = null; bump(); }}>Cancel</button></div>}
    </div>
  );
}

const shape = (c: Cell) => { const a = c.r * Math.PI / 180, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = i * c.w / 2, y = j * c.h / 2; return `${(c.x + x * Math.cos(a) - y * Math.sin(a)).toFixed(1)} ${(c.y + x * Math.sin(a) + y * Math.cos(a)).toFixed(1)}`; }); return `M${q.join('L')}z`; };
/** the spaces a piece has just walked over */
function Trail() { const s = use(); return <g class="trail">{s.trail.map((x) => { const c = s.geo!.at.get(x.key); return c && <path key={x.n} d={shape(c)} fill={x.c} />; })}</g>; }
/** the space that is pointed at in the hand or in a list */
function Glow() {
  const [id, set] = useState('');
  useEffect(() => { const f = () => set(hint.id); hint.on.add(f); return () => { hint.on.delete(f); }; }, []);
  return <g class="glow">{id && st.geo!.bySpace.get(id)?.map((c) => <path key={c.key} d={shape(c)} />)}</g>;
}
/** the dice wait to be thrown: click them */
function RollHere({ q, again, shake }: { q: number; again?: boolean; shake: (on: boolean) => void }) {
  const e = useRef<HTMLButtonElement>(null), [sent, setSent] = useState(false);
  useEye(() => { const d = eye.dice, b = e.current; if (!d || !b) return; const p = project(eye.cam, eye.w, eye.h, d.x, d.y), r = Math.min(Math.max(56, d.size * eye.cam.k * 2.3), d.room ? d.room * eye.cam.k * 0.86 : 80); Object.assign(b.style, { width: 2 * r + 'px', height: 2 * r + 'px', transform: `translate(${p[0] - r}px, ${p[1] - r}px)` }); }, [q]);
  useEffect(() => () => shake(false), []);
  return <button ref={e} class="rollhere overlay" disabled={sent} aria-label="Roll the dice" onPointerEnter={() => shake(true)} onPointerLeave={() => shake(false)} onClick={() => { shake(false); setSent(true); setTimeout(() => setSent(false), 1500); send({ t: 'answer', id: q, v: 'roll' }); }}><span>{again ? 'Roll again' : 'Roll'}</span></button>;
}
type Thrown = NonNullable<typeof st.dice>;
/** next property or bus from the speed die that comes after the doubles */
export const keptOf = (d: Pick<Thrown, 'speed' | 'kept'>) => (d.speed === 'M' || d.speed === 'B' ? d.speed : d.kept ?? '');
const diceOf = (d: Thrown): DieSpec[] => [...d.white.map((n) => ({ v: String(n), color: d.why === 'Roll 3' ? 'blue' as const : 'white' as const })), ...d.extra.map((n) => ({ v: String(n), color: 'blue' as const })), ...(d.speed ? [{ v: d.speed, color: 'red' as const, speed: true }] : [])];
/** what was rolled, to read at a glance */
function Rolled() {
  const s = use(), d = s.dice, p = d && s.s!.players.find((x) => x.id === d.p);
  if (!d || !p) return null;
  const sum = d.white.reduce((a, x) => a + x, 0) + d.extra.reduce((a, x) => a + x, 0) + (Number(d.speed) || 0);
  return <div class="rolled"><Piece token={p.token} color={p.color} size={30} />{d.rolling ? <span>{p.name} rolls</span> : <>{diceOf(d).map((x) => <Die face={x.v} color={x.color} size={26} />)}{d.why !== 'Roll 3' && <b>{sum}</b>}{keptOf(d) && <span class="plus">{keptOf(d) === 'M' ? 'and the next property' : 'and the bus'}</span>}</>}</div>;
}

/** the card that was just drawn or played, or the bids of an auction */
type Start = { x: number; y: number; r: number; k: number } | null;
function Spotlight({ from, seat }: { from: (deck: string) => Start; seat: (p: string) => Start }) {
  const s = use(), at = s.spot ? (s.spot.act === 'plays' ? seat(s.spot.p) : from(s.spot.deck)) : null, start = at ? { '--fx': `${at.x}px`, '--fy': `${at.y}px`, '--fr': `${((at.r % 360) + 540) % 360 - 180}deg`, '--fk': at.k } as any : undefined, v = s.s!, c = s.spot && cardOf(s.content!, s.spot.id), who = s.spot && v.players.find((p) => p.id === s.spot!.p);
  if (s.bids) {
    const w = v.players.find((p) => p.id === s.bids!.winner), x = s.content!.spaces.find((y) => y.id === s.bids!.space);
    return <div class="spot bids overlay"><h4>{x?.name}</h4>{Object.entries(s.bids.bids).sort((a, b) => b[1] - a[1]).map(([id, n]) => { const p = v.players.find((y) => y.id === id)!; return <p class={id === s.bids!.winner ? 'won' : ''}><Piece token={p.token} color={p.color} size={24} /><span>{p.name}</span><b>{usd(n)}</b></p>; })}<small>{w ? `${w.name} gets it` : 'Nobody wants it'}</small></div>;
  }
  if (s.spot && !s.spot.id && who) return <div key={s.spot.n} class={'spot overlay' + (at ? ' dealt' : '')} style={start}><small><Piece token={who.token} color={who.color} size={24} /> {who.name} keeps a card</small><div class={`gcard back d-${s.spot.deck}`}><span class="script">{DECK_LABEL[s.spot.deck]}</span></div></div>;
  if (!c || !who || s.mine.some((q) => q.card?.id === c.card.id)) return null;
  return <div key={s.spot!.n} class={'spot overlay' + (at ? ' dealt' : '')} style={start} onClick={() => { s.spot = null; }}><small><Piece token={who.token} color={who.color} size={24} /> {who.name} {s.spot!.act === 'plays' ? 'plays' : s.spot!.act === 'gets' ? 'gets' : 'draws'}</small><GameCard card={c.card} deck={s.spot!.deck} rules={s.content!.rules} /></div>;
}
