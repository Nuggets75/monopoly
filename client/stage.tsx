import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import type { Content, Player } from '../shared/types.ts';
import type { View } from '../shared/protocol.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { Boards, Discs, FlatDecks, Marks, RIM, standing } from './board.tsx';
import { css, fit, mix, project, unproject, type Cam } from './cam.ts';
import { cardOf, Die, GameCard } from './cards.tsx';
import { BACK, backOf, faceOf, spots, type Spot } from './decks.ts';
import { diceTray, type DieSpec } from './dice3d.ts';
import { GAP, SIZE, type Geo } from './geo.ts';
import { Piece } from './icons.tsx';
import { look, remember, send, st, usd, use } from './store.ts';
import { Table3D, type Building, type Pile } from './table3d.ts';

type Mode = 'board' | 'close' | 'all' | 'free';
const TILT = 29;

const Owned = memo(function Owned({ geo, deeds, players, flat }: { geo: Geo; deeds: View['deeds']; players: Player[]; flat: boolean }) {
  return <g>{Object.entries(deeds).map(([id, d]) => { const c = geo.bySpace.get(id)?.[0]; return c && (d.owner || d.houses || d.works) ? <Marks key={id} cell={c} d={d} owner={players.find((p) => p.id === d.owner)} flat={flat} /> : null; })}</g>;
}, (a, b) => a.geo === b.geo && a.deeds === b.deeds && a.flat === b.flat);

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
    if (d.works) put('w', 'works', w * 0.27, -h / 2 + bar + h * 0.36, s * 1.0, owner);
    if (d.bldg) put('s', 'station', w * 0.26, -h / 2 + h * 0.36, s * 1.0, owner);
  }
  void c;
  return out;
}

export function Stage() {
  const s = use(), geo = s.geo!, view = s.s!, box = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null), glass = useRef<HTMLCanvasElement>(null), table = useRef<Table3D | null>(null);
  const [mode, setMode] = useState<Mode>((remember.get('cam', 'board') as Mode) || 'board'), [turn, setTurn] = useState(+remember.get('turn', '0') || 0), [tilt, setTilt] = useState(remember.get('tilt', '1') === '1'), [flat, setFlat] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 600 }), [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null), [board, setBoard] = useState<number | null>(null), [over, setOver] = useState<{ q: Spot; x: number; y: number } | null>(null);
  const cam = useRef<Cam>({ x: SIZE / 2, y: SIZE / 2, k: 0.4, r: turn, t: tilt ? TILT : 0, ox: 0, oy: 0 }), glide = useRef<{ from: Cam; to: Cam; t0: number } | null>(null), rest = useRef(0), drag = useRef<Map<number, { x: number; y: number }>>(new Map()), moved = useRef(0), first = useRef(true);

  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { table.current = Table3D.make(glass.current!); if (!table.current) setFlat(true); return () => { table.current?.stop(); table.current = null; }; }, []);
  useLayoutEffect(() => { table.current?.size(size.w, size.h); }, [size.w, size.h]);
  const men = standing(geo, view.players), who = men.map((m) => [m.p.id, m.p.token, m.p.color, m.x | 0, m.y | 0, m.s | 0, !!m.p.jail, view.turn === m.p.id].join()).join('|');
  useEffect(() => { table.current?.pawns(men.map((m) => ({ id: m.p.id, token: m.p.token, color: m.p.color, x: m.x, y: m.y, s: m.s, jail: m.p.jail > 0, on: view.turn === m.p.id && !view.over })), !s.busy); }, [who, flat, !!view.over]);
  useEffect(() => { table.current?.buildings(town(geo, view, s.content!)); }, [view.deeds, geo]);

  const places = useMemo(() => spots(geo, s.content!), [geo, s.content]), count = (q: Spot) => (q.slot === undefined ? view.piles[q.deck]?.draw ?? 0 : view.events[q.slot] ? 1 : 0);
  const pile = (q: Spot): Pile => {
    const ready = () => table.current?.repaint(top), e = q.slot === undefined ? null : view.events[q.slot], c = e && cardOf(s.content!, e.id)?.card, top: HTMLCanvasElement = c ? faceOf(c.id, c.title, c.text, q.deck, ready) : backOf(q.deck, ready);
    return { key: q.key, x: q.x, y: q.y, r: q.r, w: q.w * 0.88, h: q.h * 0.88, n: count(q), top };
  };
  useEffect(() => { table.current?.piles(places.map(pile)); }, [places, places.map(count).join(), view.events.map((e) => e.id).join(), flat]);
  // a card I draw goes to my piece. The cards of others are shown large, coming from their deck
  useEffect(() => { const x = s.spot, m = x && men.find((q) => q.p.id === x.p), q = x && places.find((y) => y.key === x.deck); if (x && x.act === 'draws' && x.p === s.me && m && q && !matchMedia('(prefers-reduced-motion: reduce)').matches) table.current?.deal(pile(q), m); }, [s.spot?.n]);
  const wide = size.w - size.h > 170, foot = wide ? 0 : 38;
  const active = view.players.find((p) => p.id === (s.busy && s.moved ? s.moved : view.turn)) ?? view.players[0];
  const cell = active && (geo.at.get(`${active.track}:${active.pos}`) ?? geo.bySpace.get(active.pos)?.[0]);
  const b = board ?? cell?.board ?? 0;
  const paint = () => { const w = world.current; if (w) { w.style.willChange = 'transform'; w.style.transform = css(cam.current, size.w, size.h); clearTimeout(rest.current); rest.current = setTimeout(() => { if (world.current) world.current.style.willChange = 'auto'; }, 160) as unknown as number; } table.current?.view(cam.current); };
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
    if (mode === 'all') fly(fit(-RIM, -RIM, geo.width + 2 * RIM, SIZE + 2 * RIM, turn, t, size.w, size.h, 8, foot));
    else if (mode === 'board') fly(fit(b * (SIZE + GAP) - RIM, -RIM, SIZE + 2 * RIM, SIZE + 2 * RIM, turn, t, size.w, size.h, 8, foot));
    else if (mode === 'close' && cell) fly({ x: cell.x, y: cell.y, k: Math.max(0.7, Math.min(size.w, size.h) / 820), r: turn, t, ox: 0, oy: size.h * 0.05 });
    else fly({ ...cam.current, r: turn, t });
  }, [mode === 'free' ? 'free' : mode, b, size.w, size.h, turn, tilt, geo, mode === 'close' ? cell?.key : '']);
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
  const down = (e: PointerEvent) => { if ((e.target as Element).closest('.overlay')) return; drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (drag.current.size === 1) moved.current = 0; };
  const move = (e: PointerEvent) => {
    const o = drag.current.get(e.pointerId);
    if (!o) return;
    const n = drag.current.size, r = box.current!.getBoundingClientRect();
    if (n === 2) {
      const other = [...drag.current].find(([id]) => id !== e.pointerId)![1], was = Math.hypot(o.x - other.x, o.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (was > 5) zoom(now / was, (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top);
      moved.current = 99;
    }
    moved.current += (Math.abs(e.clientX - o.x) + Math.abs(e.clientY - o.y)) / n;
    if (moved.current > 6) {
      glide.current = null;
      const c = (cam.current = { ...cam.current }), p = unproject(c, size.w, size.h, o.x - r.left, o.y - r.top), q = unproject(c, size.w, size.h, o.x + (e.clientX - o.x) / n - r.left, o.y + (e.clientY - o.y) / n - r.top);
      c.x += p[0] - q[0]; c.y += p[1] - q[1];
      if (mode !== 'free') setMode('free');
      box.current!.setPointerCapture?.(e.pointerId);
      paint();
    }
    drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => { drag.current.delete(e.pointerId); };

  const ask = s.mine.find((q) => q.kind === 'space'), can = ask ? new Set(ask.spaces) : null, pickTool = s.pickSpace;
  const click = (id: string) => {
    if (moved.current > 6) return;
    if (pickTool) { s.pickSpace = null; pickTool(id); return; }
    if (can?.has(id)) { send({ t: 'answer', id: ask!.id, v: id }); return; }
    s.open = s.open === id ? null : id;
    if (s.open) look(id);
    setHover(null);
  };
  const open = new Set(s.mine.flatMap((q) => (q.space ? [q.space] : [])));
  const hv = hover && s.content!.spaces.find((x) => x.id === hover.id), hd = hover && view.deeds[hover.id], ho = hd && view.players.find((p) => p.id === hd.owner), hl = hover && hd?.owner ? s.looks.get(hover.id) : null;
  return (
    <div class={'stage' + (can || pickTool ? ' choosing' : '')} ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { setHover(null); setOver(null); }}>
      <div class="world" ref={world}>
        <svg width={geo.width} height={SIZE} viewBox={`0 0 ${geo.width} ${SIZE}`}>
          <Boards geo={geo} content={s.content!} />
          <Owned geo={geo} deeds={view.deeds} players={view.players} flat={flat} />
          {flat && <FlatDecks list={places} count={count} title={(q) => cardOf(s.content!, view.events[q.slot ?? 0]?.id)?.card.title ?? ''} />}
          <g class="hits decks">{places.map((q) => <rect key={q.key} x={-q.w / 2} y={-q.h / 2} width={q.w} height={q.h} transform={`translate(${q.x} ${q.y}) rotate(${q.r})`} onPointerLeave={() => setOver(null)} onPointerMove={(e) => { if (e.pointerType === 'mouse' && !drag.current.size) { const r = box.current!.getBoundingClientRect(); setHover(null); setOver({ q, x: e.clientX - r.left, y: e.clientY - r.top }); } }} onClick={(e) => { if (moved.current < 7) { const r = box.current!.getBoundingClientRect(); setHover(null); setOver({ q, x: e.clientX - r.left, y: e.clientY - r.top }); } }} />)}</g>
          <g class="hits">{geo.cells.map((c) => {
            const id = c.space.id, pick = can?.has(id), here = cell?.key === c.key;
            return <rect key={c.key} class={(pick ? 'pick' : can ? 'off' : '') + (here ? ' here' : '') + (s.open === id || open.has(id) ? ' open' : '')} x={-c.w / 2} y={-c.h / 2} width={c.w} height={c.h} transform={`translate(${c.x} ${c.y}) rotate(${c.r})`}
              onClick={() => click(id)} onPointerMove={(e) => { if (e.pointerType === 'mouse' && !drag.current.size) { const r = box.current!.getBoundingClientRect(); if (hover?.id !== id && view.deeds[id]?.owner) look(id); setHover({ id, x: e.clientX - r.left, y: e.clientY - r.top }); } }} />;
          })}</g>
          {flat && <Discs geo={geo} view={view} />}
        </svg>
      </div>
      <canvas class="glass" ref={glass} />
      {hover && hv && moved.current < 7 && <div class="tip" style={{ left: Math.min(hover.x + 16, size.w - 236), top: Math.min(hover.y + 16, size.h - 90) }}>
        <b>{hv.name}</b>
        {hv.price !== undefined ? <span>{ho ? <><i class="dot" style={{ background: ho.color }} /> {ho.name}{hd!.mort ? ', mortgaged' : hl ? `, rent ${hl.per ? `${hl.per} x roll` : usd(hl.rent)}` : ''}</> : `Not owned, ${usd(hv.price)}`}</span> : hv.text && <span>{hv.text}</span>}
        {men.some((m) => m.p.pos === hover.id) && <span>Here: {men.filter((m) => m.p.pos === hover.id).map((m) => m.p.name).join(', ')}</span>}
        {hd?.works && <span>With {cardOf(s.content!, hd.works.id)?.card.title}</span>}
      </div>}
      {over && !hover && moved.current < 7 && <div class="tip" style={{ left: Math.min(over.x + 16, size.w - 236), top: Math.min(over.y + 16, size.h - 90) }}>{(() => {
        const q = over.q, e = q.slot === undefined ? null : view.events[q.slot], c = e && cardOf(s.content!, e.id)?.card, k = view.piles[q.deck], last = k?.out.length ? cardOf(s.content!, k.out[k.out.length - 1])?.card : null;
        return q.slot !== undefined ? <><b>{c ? c.title : 'Free place'}</b><span>{c ? c.text : 'For a Global Event that stays'}</span></> : <><b>{BACK[q.deck].label}</b><span>{k?.draw ?? 0} {k?.draw === 1 ? 'card' : 'cards'} left, {k?.out.length ?? 0} used</span>{last && <span>Last used: {last.title}</span>}</>;
      })()}</div>}
      <DiceTray mid={mode === 'board'} />
      <Spotlight from={(deck) => { const q = places.find((y) => y.key === deck); if (!q || !size.w) return null; const p = project(cam.current, size.w, size.h, q.x, q.y); return { x: Math.max(-size.w, Math.min(size.w, p[0] - size.w / 2)), y: p[1] - size.h / 2, r: q.r + cam.current.r, k: q.w * cam.current.k / Math.min(330, size.w * 0.86) }; }} />
      <div class="banners" aria-live="polite">{s.banners.map((x) => { const p = view.players.find((y) => y.id === x.p); return <div key={x.id} class={'banner ' + (x.tone ?? '')}>{p && <Piece token={p.token} color={p.color} size={34} />}<span><b>{x.title}</b>{x.text && <small>{x.text}</small>}</span></div>; })}</div>
      <div class={'cams overlay' + (wide ? ' tall' : '')}>
        <button class={mode === 'board' && board === null ? 'on' : ''} onClick={() => choose('board')} title="Whole board of the player whose turn it is">Follow</button>
        <button class={mode === 'close' ? 'on' : ''} onClick={() => choose('close')} title="Close to the moving piece">Close</button>
        {geo.width > SIZE && <><button class={mode === 'board' && board === 0 ? 'on' : ''} onClick={() => choose('board', 0)}>Board 1</button><button class={mode === 'board' && board === 1 ? 'on' : ''} onClick={() => choose('board', 1)}>Board 2</button><button class={mode === 'all' ? 'on' : ''} onClick={() => choose('all')}>Both</button></>}
        <button class={tilt ? 'on' : ''} aria-pressed={tilt} onClick={() => { setTilt(!tilt); remember.set('tilt', tilt ? '0' : '1'); }} title="Look at the board from the side or from above">Tilt</button>
        <button onClick={() => { setTurn(turn + 90); remember.set('turn', String((turn + 90) % 360)); }} title="Turn the board">Turn</button>
      </div>
      {!s.on && <div class="offline">Connection lost. Trying again...</div>}
      {pickTool && <div class="offline pickhint">Click a space on the board <button onClick={() => { s.pickSpace = null; setHover(null); }}>Cancel</button></div>}
    </div>
  );
}

function DiceTray({ mid }: { mid: boolean }) {
  const s = use(), d = s.dice, ref = useRef<HTMLCanvasElement>(null), tray = useRef<ReturnType<typeof diceTray>>(null), [flat, setFlat] = useState(false), show = !!d && !s.spot && !s.bids, p = d && s.s!.players.find((x) => x.id === d.p);
  const list = useMemo<DieSpec[]>(() => (d ? [...d.white.map((n) => ({ v: String(n), color: '#ffffff' })), ...d.extra.map((n) => ({ v: String(n), color: '#bcd8ff' })), ...(d.speed ? [{ v: d.speed, color: '#ff8f7f', speed: true }] : [])] : []), [d?.n]);
  useEffect(() => () => { tray.current?.stop(); tray.current = null; }, []);
  useEffect(() => { if (!show || !ref.current) return; tray.current ??= diceTray(ref.current); if (!tray.current) { setFlat(true); return; } tray.current.roll(list, d!.rolling ? 760 : 0); }, [d?.n, show]);
  const sum = d ? d.white.reduce((a, x) => a + x, 0) + d.extra.reduce((a, x) => a + x, 0) + (Number(d.speed) || 0) : 0;
  return (
    <div class={'tray' + (mid ? ' mid' : '')} style={show ? undefined : { display: 'none' }}>
      {flat ? <div class="row">{d?.white.map((n) => <Die n={n} size={54} />)}{d?.extra.map((n) => <Die n={n} size={54} color="#bcd8ff" />)}{d?.speed && <Die face={d.speed} size={54} color="#ff8f7f" />}</div> : <canvas ref={ref} style={{ width: Math.max(170, list.length * 82) }} />}
      {d && p && <small>{d.rolling ? `${p.name} rolls` : <>{p.name}: <b>{sum}</b>{d.speed === 'M' ? ' and the next property' : d.speed === 'B' ? ' and the bus' : ''}</>}</small>}
    </div>
  );
}

/** the card that was just drawn or played, or the bids of an auction */
function Spotlight({ from }: { from: (deck: string) => { x: number; y: number; r: number; k: number } | null }) {
  const s = use(), at = s.spot?.act === 'draws' ? from(s.spot.deck) : null, start = at ? { '--fx': `${at.x}px`, '--fy': `${at.y}px`, '--fr': `${((at.r % 360) + 540) % 360 - 180}deg`, '--fk': at.k } as any : undefined, v = s.s!, c = s.spot && cardOf(s.content!, s.spot.id), who = s.spot && v.players.find((p) => p.id === s.spot!.p);
  if (s.bids) {
    const w = v.players.find((p) => p.id === s.bids!.winner), x = s.content!.spaces.find((y) => y.id === s.bids!.space);
    return <div class="spot bids overlay"><h4>{x?.name}</h4>{Object.entries(s.bids.bids).sort((a, b) => b[1] - a[1]).map(([id, n]) => { const p = v.players.find((y) => y.id === id)!; return <p class={id === s.bids!.winner ? 'won' : ''}><Piece token={p.token} color={p.color} size={24} /><span>{p.name}</span><b>{usd(n)}</b></p>; })}<small>{w ? `${w.name} gets it` : 'Nobody wants it'}</small></div>;
  }
  if (s.spot && !s.spot.id && who) return <div key={s.spot.n} class={'spot overlay' + (at ? ' dealt' : '')} style={start}><small><Piece token={who.token} color={who.color} size={24} /> {who.name} keeps a card</small><div class={`gcard back d-${s.spot.deck}`}><span class="script">{DECK_LABEL[s.spot.deck]}</span></div></div>;
  if (!c || !who || s.mine.some((q) => q.card?.id === c.card.id)) return null;
  return <div key={s.spot!.n} class={'spot overlay' + (at ? ' dealt' : '')} style={start} onClick={() => { s.spot = null; }}><small><Piece token={who.token} color={who.color} size={24} /> {who.name} {s.spot!.act === 'plays' ? 'plays' : 'draws'}</small><GameCard card={c.card} deck={s.spot!.deck} rules={s.content!.rules} /></div>;
}
