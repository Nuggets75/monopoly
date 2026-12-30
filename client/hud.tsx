import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { DeckId, Held, Opt, Player, Prompt, Space } from '../shared/types.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { FieldPic, standing } from './board.tsx';
import { cardOf, DeedCard, Die, GameCard } from './cards.tsx';
import { BACK } from './decks.ts';
import { corners, eye, hint, point, seen, useEye } from './eye.ts';
import type { Cell } from './geo.ts';
import { Icon, light, Piece, spaceIcon } from './icons.tsx';
import { Ask, Chips, PlaceNote, playerOf, PropRow, spaceOf, StockRow, Things, TradeNote, Waiting, WorksPlaces } from './panels.tsx';
import { bump, look, remember, send, st, usd, use } from './store.ts';
import { everything, Grip, isNormal, normal, onSize, resettle, size, useSize } from './size.tsx';
import { tidy, Win } from './win.tsx';

/** a decision about one space is made at that space, everything else in the window with the moves */
export const atSpace = (q: Prompt) => !!q.space && !!st.geo?.bySpace.has(q.space) && (q.kind === 'pick' || q.kind === 'bid');
/** a space may lie on two tracks. The one a player stands on counts */
export function cellOf(id?: string | null, p?: Player): Cell | undefined { return id ? (p && st.geo?.at.get(`${p.track}:${id}`)) || st.geo?.bySpace.get(id)?.[0] : undefined; }
const tone = (c: string) => `color-mix(in srgb, ${c} 58%, #fff)`;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- above: the players, the pool, the menu
export function Top({ host, open, trade }: { host: boolean; open: (x: 'tools' | 'rules') => void; trade: () => void }) {
  const s = use(), v = s.s!, c = s.content!, [menu, setMenu] = useState(false), [sure, setSure] = useState(false), max = Number(c.rules.maxEvents);
  void trade;
  useEffect(() => { if (!menu) return; const f = (e: PointerEvent) => { if (!(e.target as Element).closest('.menu')) { setMenu(false); setSure(false); } }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true); }, [menu]);
  // the table begins below this row, however high it is
  useLayoutEffect(() => { const h = document.getElementById('hud')!, o = new ResizeObserver(() => { document.documentElement.style.setProperty('--head', h.offsetHeight + 'px'); if (Math.abs(h.offsetHeight + 2 - eye.head) > 1) bump(); }); resettle(); o.observe(h); return () => o.disconnect(); }, [v.players.length]);
  const right = () => [innerWidth, 0] as [number, number];
  return <header class="hud" id="hud">
    <div class="sign"><b>INSANE</b><small>Round {v.round}</small></div>
    <div class={'plates' + (v.players.length > 5 ? ' many' : '')} style={{ '--n': v.players.length > 8 ? Math.ceil(v.players.length / 2) : v.players.length }}>{v.players.map((p, i) => <Plate key={p.id} p={p} host={host} last={i === v.players.length - 1} />)}</div>
    <div class="common">
      <span class="kitty" title="The Pool"><Icon id="money" size={22} /><b>{usd(v.pool)}</b></span>
      {(max > 0 || v.events.length > 0) && <div class="nows">{v.events.map((e) => { const k = cardOf(c, e.id)?.card; return <span class="event-now" key={e.uid} tabIndex={0}><b>{k?.title}</b><span class="more"><GameCard card={k!} deck="global" /></span></span>; })}{!v.events.length && <small>No Global Event</small>}</div>}
      <Grip part="menu" at="lb" box=".common" hold={right} />
    </div>
    <div class="menu">
      {host && <button disabled={!s.canUndo} onClick={() => send({ t: 'undo' })} title="Take back the last step of the game">Undo</button>}
      <button onClick={() => open('rules')} title="Rules and all cards">Rules</button>
      <button aria-expanded={menu} class={menu ? 'on' : ''} onClick={() => setMenu(!menu)}>Menu</button>
      {menu && <div class="drop">
        <small>Table {s.lobby?.code}</small>
        {host && <button onClick={() => { setMenu(false); open('tools'); }}>Table tools</button>}
        <button onClick={() => { s.pile = 'chance'; setMenu(false); bump(); }}>Discard piles</button>
        <button onClick={() => { tidy(); setMenu(false); }}>Put the windows back</button>
        <Everything />
        <Volume />
        {sure ? <button class="bad" onClick={() => send({ t: 'leave' })}>Really leave the table?</button> : <button onClick={() => setSure(true)}>Leave the table</button>}
      </div>}
    </div>
  </header>;
}
import { setVolume, volume } from './sound.ts';
function Volume() { const [n, set] = useState(volume()); return <label class="volume">Sound<input type="range" min={0} max={1} step={0.05} value={n} onInput={(e) => { set(+e.currentTarget.value); setVolume(+e.currentTarget.value); }} /></label>; }

/** one control for all parts at once. It counts when it is let go, otherwise it would run away from the mouse */
function Everything() {
  const [n, set] = useState(everything.get()), [, again] = useState(0);
  useEffect(() => onSize(() => { set(everything.get()); again((x) => x + 1); }), []);
  return <>
    <label class="volume">Size<input type="range" min={0.7} max={2} step={0.05} value={n} onInput={(e) => set(+e.currentTarget.value)} onChange={(e) => everything.set(+e.currentTarget.value)} /><b>{Math.round(n * 100)}%</b></label>
    {!isNormal() && <button onClick={() => { normal(); }}>Normal sizes</button>}
  </>;
}

function Plate({ p, host, last }: { p: Player; host: boolean; last: boolean }) {
  const s = st, v = s.s!, w = s.wait.find((x) => x.p === p.id), seat = s.lobby?.seats.find((x) => x.id === p.id), turn = v.turn === p.id && !v.over, busy = w && !v.over && !s.busy && p.id !== s.me;
  return <div class={'plate' + (turn ? ' turn' : '') + (p.out ? ' out' : '') + (s.who === p.id ? ' shown' : '')} data-seat={p.id} style={{ '--c': p.color }}>
    <button onClick={() => { s.who = s.who === p.id ? null : p.id; bump(); }} title={p.out ? 'Bankrupt' : `${p.name}, worth ${usd(v.extra[p.id]?.worth ?? 0)}. Click to see everything`}>
      <Piece token={p.token} color={p.color} size={38} />
      <span class="name">{p.name}{p.id === s.me && <em>you</em>}{seat && !seat.online && !p.bot && <em>away</em>}</span>
      <b class="cash">{p.out ? 'out' : usd(p.cash)}</b>
      <span class="chips">{!p.out && <><span class="props" title="Properties">{Object.values(v.deeds).filter((d) => d.owner === p.id).length || ''}{Object.values(v.deeds).some((d) => d.owner === p.id) && ' deeds'}</span><Chips p={p} /></>}{p.jail > 0 && <span class="bad">In jail</span>}{p.skip > 0 && <span class="bad">skips {p.skip}</span>}</span>
    </button>
    {busy && <span class="thinking" title={w.title}><i /><i /><i /></span>}
    {w && host && p.id !== s.me && !p.bot && seat && !seat.online && <button class="poke" onClick={() => send({ t: 'poke', id: p.id })}>Answer for them</button>}
    <div class="floats">{s.floats.filter((f) => f.p === p.id).map((f) => <span key={f.id} class={f.amount > 0 ? 'plus' : 'minus'}>{f.amount > 0 ? '+' : ''}{usd(f.amount)}<small>{f.why}</small></span>)}</div>
    {last && <Grip part="players" at="rb" box=".plates" hold={() => { const l = [...document.querySelectorAll('.plate')].map((e) => e.getBoundingClientRect()); return [(Math.min(...l.map((r) => r.left)) + Math.max(...l.map((r) => r.right))) / 2, 0]; }} />}
  </div>;
}

/** everything somebody owns, as a list */
export function Owner({ onTrade }: { onTrade: (to?: string) => void }) {
  const s = use(), v = s.s!, p = playerOf(s.who), me = playerOf(s.me);
  if (!p) return null;
  const own = p.id === s.me;
  return <Win id="owner" cls="owner" sizable={[290, 180]} at={{ ax: 'l', ay: 't', x: 12, y: 84, w: 372 }} head={<><Piece token={p.token} color={p.color} size={30} /><b>{own ? 'What you own' : p.name}</b><small>worth {usd(v.extra[p.id]?.worth ?? 0)}</small>{me && !me.out && !p.out && !v.over && <button class="trade" onClick={() => onTrade(own ? undefined : p.id)}>Trade</button>}<button class="shut" aria-label="Close" onClick={() => { s.who = null; bump(); }}>x</button></>}>
    <Things p={p} own={own} />
  </Win>;
}

// ---------------------------------------------------------------- the chat window
const FADES: [number, string][] = [[5, 'after 5 s'], [10, 'after 10 s'], [20, 'after 20 s'], [60, 'after 1 min'], [0, 'never']];
/** names in the colour of the player */
function Said({ text }: { text: string }) {
  const l = [...st.s!.players].sort((a, b) => b.name.length - a.name.length), re = new RegExp(`(^|[^\\p{L}])(${l.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'gu'), out: ComponentChildren[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) { const i = m.index + m[1].length, p = l.find((x) => x.name === m[2])!; out.push(text.slice(at, i), <b style={{ color: tone(p.color) }}>{m[2]}</b>); at = i + m[2].length; }
  return <>{out}{text.slice(at)}</>;
}
export function Chat() {
  const s = use(), [tab, setTab] = useState<'all' | 'chat'>('all'), [text, setText] = useState(''), [secs, setSecs] = useState(+remember.get('chat-fade', '10')), [on, setOn] = useState(true), [over, setOver] = useState(false), [typing, setTyping] = useState(false);
  const lines = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), timer = useRef(0), stick = useRef(true);
  const hot = over || typing, list = tab === 'all' ? s.feed.slice(-160) : s.feed.filter((l) => l.chat), last = s.feed.at(-1)?.n;
  useEffect(() => { setOn(true); clearTimeout(timer.current); if (secs && !hot) timer.current = setTimeout(() => setOn(false), secs * 1000) as unknown as number; return () => clearTimeout(timer.current); }, [last, secs, hot]);
  useLayoutEffect(() => { if (stick.current && lines.current) lines.current.scrollTop = 1e7; }, [last, tab, hot]);
  useEffect(() => { const e = lines.current!, o = new ResizeObserver(() => { if (stick.current) e.scrollTop = 1e7; }); o.observe(e); return () => o.disconnect(); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key !== 'Enter' || e.ctrlKey || e.altKey || (e.target as Element).closest('input,textarea,select,button,a,.dialog')) return; e.preventDefault(); input.current?.focus(); };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, []);
  return <Win id="chat" cls={'chat' + (hot ? ' hot' : on ? '' : ' idle')} sizable={[250, 130]} at={innerWidth > 1500 ? { ax: 'l', ay: 'b', x: 12, y: 12, w: 356, h: 232 } : { ax: 'l', ay: 'b', x: 10, y: 10, w: 306, h: 178 }} onEnter={() => setOver(true)} onLeave={() => setOver(false)} head={<>
    <nav><button class={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>Everything</button><button class={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Only chat</button></nav>
    <label>Fades <select value={secs} onChange={(e) => { setSecs(+e.currentTarget.value); remember.set('chat-fade', e.currentTarget.value); }}>{FADES.map(([n, t]) => <option value={n}>{t}</option>)}</select></label></>}>
    <div class="feed" ref={lines} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 24; }}>
      <div class="fill" />
      {list.map((l) => { const p = l.chat ? playerOf(l.p) : null, name = p?.name ?? s.lobby?.seats.find((x) => x.id === l.p)?.name; return l.chat ? <p key={l.n} class="said"><b style={p ? { color: tone(p.color) } : undefined}>{name}:</b> {l.text}</p> : <p key={l.n} class={l.tone ?? ''}><Said text={l.text} /></p>; })}
    </div>
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ t: 'chat', text }); setText(''); input.current?.blur(); }}>
      <input ref={input} value={text} maxLength={300} placeholder={typing ? 'Write a message' : 'Press Enter to chat'} onInput={(e) => setText(e.currentTarget.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setText(''); e.currentTarget.blur(); } }} />
    </form>
    <button class="wake" onClick={() => input.current?.focus()} title="Write something (Enter)">Chat</button>
  </Win>;
}

// ---------------------------------------------------------------- what I can do
export function Moves() {
  const s = use(), v = s.s!, turn = playerOf(v.turn), me = playerOf(s.me), here = s.mine.filter((q) => !atSpace(q)), there = s.mine.filter(atSpace), offers = v.trades.filter((t) => t.to === s.me || t.from === s.me);
  if (v.over || !turn) return null;
  return <Win id="do" cls={'do' + (s.mine.length ? ' yours' : '')} sizable={[220, 0]} at={{ ax: 'r', ay: 'b', x: 12, y: 12, w: innerWidth > 1500 ? 296 : 268 }} head={<><Piece token={turn.token} color={turn.color} size={28} /><b>{turn.id === s.me ? 'Your turn' : `${turn.name}'s turn`}</b></>}>
    {offers.map((t) => <TradeNote key={t.id} t={t} />)}
    {s.placing && !s.busy && s.can ? <div class="placenote"><PlaceNote /></div> : here.map((q) => <Ask key={q.id} q={q} hand />)}
    {there.map((q) => <button key={q.id} class="there" onClick={() => { s.look = q.space!; bump(); }}><i />{q.kind === 'bid' ? 'Bid on the board' : 'Decide on the board'}<small>{spaceOf(q.space)?.name}</small></button>)}
    {!s.mine.length && <Waiting me={me} turn={turn} />}
  </Win>;
}

// ---------------------------------------------------------------- my hand: deeds, cards and shares lie in front of me
interface Item { key: string; space?: Space; held?: Held; deck?: DeckId; stock?: { id: string; name: string; color: string; n: number } }
interface Pack { key: string; note?: string; items: Item[] }
/** what a card of mine can do for the question I have to answer */
export const useOf = (uid: number): { q: Prompt; o: Opt } | null => { for (const q of st.mine) { const o = q.opts?.find((x) => x.card && x.id.slice(1) === String(uid)); if (o) return { q, o }; } return null; };
export function Hand({ onTrade }: { onTrade: () => void }) {
  const s = use(), v = s.s!, c = s.content!, me = playerOf(s.me), box = useRef<HTMLDivElement>(null), [w, setW] = useState(900);
  useLayoutEffect(() => { if (!box.current) return; const o = new ResizeObserver(([e]) => { if (e.contentRect.width) setW(e.contentRect.width); }); o.observe(box.current); return () => o.disconnect(); }, [!!me && !me.out && !v.over]);
  // the hand lies between the windows at the bottom. When there is too little room the chat moves up and lies above it
  const lie = useRef<HTMLDivElement>(null), k = useSize('hand');
  useLayoutEffect(() => {
    const put = () => {
      const e = lie.current, root = document.documentElement.style, W = innerWidth, k = size('hand'), band = innerHeight - 104 * k, chat = document.getElementById('win-chat')?.getBoundingClientRect(), up = parseFloat(root.getPropertyValue('--lift')) || 0, other = document.getElementById('win-do')?.getBoundingClientRect();
      if (!e) return;
      let l = 10, r = 10;
      const beside = (q: DOMRect | undefined, more: number) => { if (!q || q.bottom + more <= band || q.top >= innerHeight) return false; if (q.left + q.right < W) l = Math.max(l, q.right + 14); else r = Math.max(r, W - q.left + 14); return true; };
      beside(other, 0);
      const [a, b] = [l, r], low = beside(chat, up), lift = low && (W - l - r) / k < 610;
      if (lift) [l, r] = [a, b];
      if (W - l - r < 330) { l = 10; r = 10; } // not even that fits: then they overlap
      root.setProperty('--lift', (lift ? Math.round(112 * k) : 0) + 'px');
      e.style.left = l + 'px'; e.style.right = r + 'px';
    };
    put();
    const o = new ResizeObserver(put), off = onSize(put);
    for (const id of ['win-chat', 'win-do']) { const e = document.getElementById(id); if (e) o.observe(e); }
    addEventListener('resize', put);
    return () => { o.disconnect(); off(); removeEventListener('resize', put); };
  });
  // a space that is pointed at on the board lifts its deed
  useEffect(() => { const f = () => { for (const e of box.current?.querySelectorAll('.hot') ?? []) e.classList.remove('hot'); if (hint.id) box.current?.querySelector(`[data-deed="${CSS.escape(hint.id)}"]`)?.classList.add('hot'); }; hint.on.add(f); return () => { hint.on.delete(f); }; }, []);
  if (!me || me.out || v.over) return null;
  const mine = c.spaces.filter((x) => v.deeds[x.id]?.owner === me.id), all: Pack[] = [], gap = 8;
  const deeds = (key: string, l: Space[], n: number) => { if (l.length) all.push({ key, note: `${l.length} of ${n}`, items: l.map((x) => ({ key: x.id, space: x })) }); };
  for (const g of c.groups) deeds(g.id, mine.filter((x) => x.group === g.id), c.spaces.filter((x) => x.group === g.id).length);
  for (const t of ['rail', 'cab', 'harbor', 'airport', 'utility']) deeds(t, mine.filter((x) => x.type === t), c.spaces.filter((x) => x.type === t).length);
  const cards = (key: string, l: Held[]) => { if (l.length) all.push({ key, items: l.map((h) => ({ key: 'c' + h.uid, held: h, deck: h.deck })) }); };
  cards('hand', me.hand); cards('emps', me.emps); cards('works', me.works); cards('vouchers', me.vouchers); cards('roll3', me.roll3);
  const stocks = c.stocks.filter((k) => me.stocks[k.id]).map((k) => ({ key: 's' + k.id, stock: { id: k.id, name: k.name, color: k.color, n: me.stocks[k.id] } }));
  if (stocks.length) all.push({ key: 'stocks', items: stocks });
  // one pile for each color. When the room gets scarce the cards get smaller and neighbours share a pile
  let packs = all, cw = 104;
  for (const [size, most] of [[104, 4], [92, 5], [82, 6], [74, 7], [70, 9], [66, 14]]) {
    const room = Math.max(1, Math.floor((w + gap) / (size + gap)));
    packs = [...all]; cw = size;
    while (packs.length > room) {
      let best = -1, n = 99;
      for (let k = 0; k + 1 < packs.length; k++) { const q = packs[k].items.length + packs[k + 1].items.length; if (q < n && !packs[k].items[0].space === !packs[k + 1].items[0].space) { n = q; best = k; } }
      if (best < 0 || n > most) break;
      const [a, b] = packs.splice(best, 2);
      packs.splice(best, 0, { key: a.key + b.key, items: [...a.items, ...b.items] });
    }
    if (packs.length <= room) break;
  }
  return <div class="hand" id="hand" ref={lie}><div class="handin" style={{ '--cw': cw + 'px', zoom: k }}>
    <div class="seat"><Grip part="hand" at="lt" box=".seat" hold={() => [null, innerHeight]} /><Piece token={me.token} color={me.color} size={44} /><b>{usd(me.cash)}</b><span><button onClick={() => { s.who = s.who === me.id ? null : me.id; bump(); }} title="Everything you own as a list">List</button><button onClick={onTrade}>Trade</button></span></div>
    <div class="packs" ref={box}>{packs.map((p) => { const step = Math.min(22, 96 / Math.max(1, p.items.length - 1)); return <div class="pack" key={p.key} style={{ height: 66 + (p.items.length - 1) * step, '--sh': Math.min(20, step - 1.2) + 'px' }}>
      {p.note && <small class="cnt">{p.note}</small>}
      {p.items.map((i, k) => <Small key={i.key} i={i} y={k * step} z={k} w={cw} />)}
    </div>; })}
      {!all.length && <p class="empty">Your deeds and cards will lie here. Land on a free property to buy it.</p>}
    </div>
  </div></div>;
}
const SHORT: [RegExp, string][] = [[/ Avenue$/, ' Ave'], [/ Street$/, ' St'], [/ Boulevard$/, ' Blvd'], [/ Railroad$/, ' RR'], [/ Square$/, ' Sq'], [/ Company$/, ' Co'], [/ (Intl|International) Airport$/, ' Airport'], [/ Service Provider$/, '']];
/** a name as large as it fits into the strip of a small card */
function Strip({ s, w, style }: { s: string; w: number; style?: any }) { let t = s; if (t.length > 11) for (const [a, b] of SHORT) t = t.replace(a, b); return <span class="strip" style={{ ...style, fontSize: Math.max(7.6, Math.min(10.8, (w - 9) / (t.length * 0.66))) + 'px' }}>{t}</span>; }
/** one card in the hand, small */
function Small({ i, y, z, w }: { i: Item; y: number; z: number; w: number }) {
  const s = st, v = s.s!, style: any = { '--y': y + 'px', zIndex: z };
  if (i.space) {
    const x = i.space, d = v.deeds[x.id], g = s.content!.groups.find((q) => q.id === x.group), b = s.can?.build[x.id], up = b && !b.err || s.can?.transit[x.id] !== undefined, ink = g && light(g.color.length === 7 ? g.color : '#ffffff') ? '#111' : '#fff';
    return <button class={'mini-card deedlet' + (d.mort ? ' mort' : '') + (s.open === x.id ? ' up' : '')} style={style} data-deed={x.id} onPointerEnter={() => point(x.id)} onPointerLeave={() => point('')} onClick={() => { s.held = null; s.open = s.open === x.id ? null : x.id; s.from = 'hand'; if (s.open) look(x.id); bump(); }}>
      <Strip s={x.name} w={w} style={g ? { background: g.color, color: ink } : undefined} />
      <span class="low">{!g && <Icon id={spaceIcon(x.type, x.icon, x.v?.deck)} size={26} tint={x.v?.tint as string} />}{d.mort ? <em>mortgaged</em> : d.houses > 0 ? <span class="built">{d.houses < 5 ? Array.from({ length: d.houses }, () => <i />) : <i class={d.houses === 5 ? 'hotel' : 'tower'} />}</span> : d.bldg ? <em>x{String(s.content!.rules.transitBuildingMult)}</em> : g && x.rent ? <em>Rent {usd(x.rent[0])}</em> : null}{d.works && <Icon id="works" size={18} />}</span>
      {up && <i class="can" title="You can build here now" />}
    </button>;
  }
  if (i.stock) return <button class="mini-card share" style={{ ...style, '--c': i.stock.color }} data-card={'s' + i.stock.id} onClick={() => { s.open = null; s.held = s.held === -1 ? null : -1; bump(); }}><span class="strip">{i.stock.name.replace(/ Stock$/, '')}</span><span class="low"><b>{i.stock.n}</b><em>share{i.stock.n > 1 ? 's' : ''}</em></span></button>;
  const h = i.held!, k = cardOf(s.content!, h.id)?.card, use = useOf(h.uid);
  return <button class={'mini-card cardlet' + (use && !use.o.off ? ' play' : '') + (s.held === h.uid || s.placing?.uid === h.uid ? ' up' : '')} style={{ ...style, '--c': BACK[h.deck].color }} data-card={h.uid} onClick={() => { s.open = null; s.placing = null; s.held = s.held === h.uid ? null : h.uid; bump(); }}>
    <span class="strip">{h.deck === 'roll3' && k?.fx[0]?.nums ? String(k.fx[0].nums).split(',').join(' ') : k?.title ?? 'Hidden'}</span><span class="low"><Icon id={BACK[h.deck].icon} size={26} tint={BACK[h.deck].print} /></span>
  </button>;
}

// ---------------------------------------------------------------- cards that pop out of the board or the hand
type Box = { left: number; top: number; right: number; bottom: number };
const cut = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
/** the outline around all points */
function hull(l: [number, number][]) {
  const p = [...l].sort((a, b) => a[0] - b[0] || a[1] - b[1]), side = (q: [number, number][]) => { const o: [number, number][] = []; for (const c of q) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (c[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (c[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(c); } o.pop(); return o; };
  return [...side(p), ...side(p.reverse())];
}
/** a card next to a space (or above a card in the hand), tied to its space by a cone of light */
function Pop({ id, cell, el, cls, close, children }: { id: string; cell?: Cell; /** it belongs to this card in the hand */ el?: string; cls?: string; close?: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null), ray = useRef<SVGPathElement>(null), rim = useRef<SVGPathElement>(null), side = useRef(-1), shift = useRef<[number, number] | null>(null), /** where it is while its size changes, and where it would be */ still = useRef<[number, number] | null>(null), home = useRef<[number, number]>([0, 0]);
  const k = useSize('pop'), now = useRef(k);
  now.current = k;
  const put = () => {
    const b = box.current;
    if (!b) return;
    const W = innerWidth, H = innerHeight, inner = b.firstElementChild as HTMLElement, z = Math.min(now.current, (W - 20) / 296, (H - 16) / inner.offsetHeight); // always as large as fits on the page
    if (Math.abs(+inner.style.zoom - z) > 0.002) { (inner.style as any).zoom = z; b.style.width = 296 * z + 'px'; }
    const w = b.offsetWidth, h = b.offsetHeight, top = eye.head + 6, low = H - eye.foot - 8, q = cell ? corners(cell) : null, own = el ? document.querySelector(el)?.getBoundingClientRect() : null;
    let x = 0, y = 0;
    const fit = (a: number, o: number): [number, number] => [Math.max(10, Math.min(W - w - 10, a)), Math.max(top, Math.min(Math.max(top, low - h), o))];
    if (own) {
      [x, y] = [Math.max(10, Math.min(W - w - 10, (own.left + own.right) / 2 - w / 2)), Math.max(top, Math.min(low - h, own.top - h - 14))];
      const m = document.getElementById('win-do')?.getBoundingClientRect();
      if (m && cut(m, { left: x, top: y, right: x + w, bottom: y + h }) > 0) x = m.left - w - 10 > 10 ? m.left - w - 10 : m.right + 10;
    }
    else if (q) {
      const X = q.map((c) => c[0]), Y = q.map((c) => c[1]), s: Box = { left: Math.min(...X), right: Math.max(...X), top: Math.min(...Y), bottom: Math.max(...Y) }, cx = (s.left + s.right) / 2, cy = (s.top + s.bottom) / 2;
      const win = [...document.querySelectorAll(cls === 'yours' ? '.win.do,.win.owner' : '.win.do,.win.owner,.pop.yours .popped')].map((e) => e.getBoundingClientRect()), spots: [number, number][] = [[s.right + 46, cy - h / 2], [s.left - w - 46, cy - h / 2], [cx - w / 2, s.top - h - 34], [cx - w / 2, s.bottom + 34]];
      let best = 0, score = Infinity;
      spots.forEach((o, i) => { const [a, c] = fit(...o), r = { left: a, top: c, right: a + w, bottom: c + h }, n = cut(r, s) * 60 + win.reduce((t, e) => t + cut(r, e), 0) * 3 + Math.hypot(a - o[0], c - o[1]) * 90 - (i === side.current ? 9000 : 0); if (n < score) { score = n; best = i; } });
      side.current = best;
      [x, y] = fit(...spots[best]);
    }
    home.current = [x, y];
    if (still.current) [x, y] = [Math.max(4, Math.min(W - w - 6, still.current[0])), Math.max(4, Math.min(H - h - 6, still.current[1]))];
    else if (shift.current) [x, y] = [Math.max(10, Math.min(W - w - 10, x + shift.current[0])), Math.max(4, Math.min(H - 60, y + shift.current[1]))];
    b.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (q && ray.current && rim.current) {
      const l = hull([...q, [x + 4, y + 4], [x + w - 4, y + 4], [x + w - 4, y + h - 4], [x + 4, y + h - 4]]);
      ray.current.setAttribute('d', 'M' + l.map((c) => c.map(Math.round).join(' ')).join('L') + 'z');
      rim.current.setAttribute('d', 'M' + q.map((c) => c.map(Math.round).join(' ')).join('L') + 'z');
    }
  };
  useEye(put, [cell?.key, el, id, k]);
  useLayoutEffect(() => { const o = new ResizeObserver(put); o.observe(box.current!); return () => o.disconnect(); }, [cell?.key, el, id]);
  // it grows out of the space
  useLayoutEffect(() => {
    const b = box.current!, q = cell && !el ? corners(cell) : null;
    side.current = -1; shift.current = null; still.current = null; put();
    if (calm()) return;
    const zoom = +(b.firstElementChild as HTMLElement).style.zoom || 1, r = b.getBoundingClientRect(), own = el ? document.querySelector(el)?.getBoundingClientRect() : null, cx = q ? (q[0][0] + q[2][0]) / 2 : own ? (own.left + own.right) / 2 : 0, cy = q ? (q[0][1] + q[2][1]) / 2 : own ? own.top + 30 : 0;
    if (cx) (b.firstElementChild as HTMLElement).animate([{ transform: `translate(${(cx - r.left - r.width / 2) / zoom}px, ${(cy - r.top - r.height / 2) / zoom}px) scale(.16)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }, [id]);
  const drag = (e: PointerEvent) => {
    if (e.button || (e.target as Element).closest('button,input,a')) return;
    const h = e.currentTarget as HTMLElement, o = shift.current ?? [0, 0];
    h.setPointerCapture(e.pointerId);
    const m = (q: PointerEvent) => { shift.current = [o[0] + q.clientX - e.clientX, o[1] + q.clientY - e.clientY]; put(); }, u = () => { h.removeEventListener('pointermove', m); h.removeEventListener('pointerup', u); };
    h.addEventListener('pointermove', m); h.addEventListener('pointerup', u);
  };
  return <><svg class="ray" aria-hidden="true"><path ref={ray} /><path ref={rim} class="rim" /></svg>
    <div class={'pop ' + (cls ?? '')} ref={box}><div class="popped" onPointerDown={drag}>{close && <button class="shut" aria-label="Close" onClick={close}>x</button>}{children}
      <Grip part="pop" at="rb" box=".pop" hold={(r) => [r.left, r.top]} start={() => { const r = box.current!.getBoundingClientRect(); still.current = [r.left, r.top]; }} end={() => { const r = box.current!.getBoundingClientRect(); shift.current = [r.left - home.current[0], r.top - home.current[1]]; still.current = null; }} />
    </div></div></>;
}
export function Pops() {
  const s = use(), v = s.s!, c = s.content!, me = playerOf(s.me), q = s.mine.find(atSpace), out: ComponentChildren[] = [];
  if (q) out.push(<Pop key="ask" id={'q' + q.id} cell={cellOf(q.space, me)} cls="yours"><Ask key={q.id} q={q} board /></Pop>);
  const x = s.open ? spaceOf(s.open) : null;
  if (x) {
    const d = v.deeds[x.id], here = v.players.filter((p) => !p.out && p.pos === x.id), hand = s.from === 'hand' && d?.owner === s.me;
    out.push(<Pop key="open" id={'x' + x.id} cell={cellOf(x.id)} el={hand ? `[data-deed="${CSS.escape(x.id)}"]` : undefined} close={() => { s.open = null; bump(); }}>
      <DeedCard content={c} space={x} view={v} rent={d?.owner ? look(x.id) : undefined} pic={x.price === undefined && s.geo?.bySpace.has(x.id) && <FieldPic cell={s.geo.bySpace.get(x.id)![0]} content={c} size={264} />}>{here.length > 0 && <p class="here">{here.map((p) => <Piece token={p.token} color={p.color} size={24} />)} {here.length === 1 ? 'is' : 'are'} here</p>}</DeedCard>
      {d?.owner === s.me && !v.over && <PropRow x={x} own bare />}
    </Pop>);
  }
  if (me && s.held === -1) out.push(<Pop key="held" id="stocks" el=".share" close={() => { s.held = null; bump(); }}><div class="shares"><h4>Your shares</h4>{c.stocks.filter((k) => me.stocks[k.id]).map((k) => <StockRow k={k} p={me} own />)}</div></Pop>);
  else if (me && s.held !== null) {
    const h = [...me.hand, ...me.emps, ...me.works, ...me.vouchers, ...me.roll3].find((y) => y.uid === s.held), k = h && cardOf(c, h.id), use = h && useOf(h.uid);
    if (h && k) out.push(<Pop key="held" id={'h' + h.uid} el={`[data-card="${h.uid}"]`} close={() => { s.held = null; bump(); }}>
      <GameCard card={h.copy ? { ...k.card, text: `${k.card.text} Copies: ${cardOf(c, h.copy)?.card.title}.` } : k.card} deck={k.deck} rules={c.rules} />
      {use && <button class="opt go big" disabled={use.o.off} onClick={() => { s.held = null; send({ t: 'answer', id: use.q.id, v: use.o.id }); bump(); }}><span class="label">Use it now{use.o.sub && <small>{use.o.sub}</small>}</span></button>}
      {h.deck === 'works' && !use && <WorksPlaces h={h} />}
    </Pop>);
  }
  return <>{out}</>;
}

// ---------------------------------------------------------------- things that hang over the table
/** keeps an element at a place of the table */
function Tag({ x, y, dy = 0, cls, children }: { x: number; y: number; dy?: number; cls?: string; children: ComponentChildren }) {
  const e = useRef<HTMLDivElement>(null);
  useEye(() => { const [a, b] = seen(x, y); if (e.current) e.current.style.transform = `translate(${Math.round(a)}px, ${Math.round(b + dy)}px)`; }, [x, y, dy]);
  return <div class={'tag ' + (cls ?? '')} ref={e}>{children}</div>;
}
/** what was rolled, who is deciding, and the money that changes hands, right at the pieces */
export function Over() {
  const s = use(), v = s.s!, men = useMemo(() => standing(s.geo!, v.players), [v.players.map((p) => `${p.track}:${p.pos}${p.out ?? ''}`).join()]), d = s.dice, sum = d ? [...d.white, ...d.extra].reduce((a, x) => a + x, 0) + (Number(d.speed) || 0) : 0;
  const kept = d ? (d.speed === 'M' || d.speed === 'B' ? d.speed : d.kept) : '';
  return <div class="aloft">
    {d && !d.rolling && eye.dice && !s.spot && !(!s.busy && s.mine.some((q) => q.whites)) && <Tag x={eye.dice.tag?.[0] ?? eye.dice.x} y={eye.dice.tag?.[1] ?? eye.dice.y + eye.dice.size * 2} dy={16} cls="sum"><span><b>{d.why === 'Roll 3' ? 'Roll 3' : sum}</b>{d.white.length === 2 && d.white[0] === d.white[1] && d.why === 'move' ? ', doubles!' : ''}{kept ? (d.white[0] === d.white[1] && d.why === 'move' ? ` ${kept === 'M' ? 'The next property' : 'The bus'} comes later` : ` and the ${kept === 'M' ? 'next property' : 'bus'}`) : ''}</span></Tag>}
    {men.map(({ p, x, y, s: r }) => {
      const w = !s.busy && p.id !== s.me && s.wait.find((q) => q.p === p.id), l = s.floats.filter((f) => f.p === p.id).slice(-3);
      return <Tag key={p.id} x={x} y={y - r * 1.9} cls="man">{l.map((f) => <span key={f.id} class={'cashfly ' + (f.amount > 0 ? 'plus' : 'minus')}>{f.amount > 0 ? '+' : ''}{usd(f.amount)}</span>)}{w && !v.over && <span class="busy" style={{ '--c': p.color }}>{p.name}<span class="thinking"><i /><i /><i /></span></span>}</Tag>;
    })}
  </div>;
}
/** deeds and cards on their way */
export function Flights() { const s = use(); return <>{s.fly.map((f) => <Flight key={f.n} f={f} />)}</>; }
function Flight({ f }: { f: (typeof st.fly)[number] }) {
  const e = useRef<HTMLDivElement>(null), x = spaceOf(f.space), g = x && st.content!.groups.find((q) => q.id === x.group);
  useLayoutEffect(() => {
    const mid = (r?: DOMRect | null) => (r ? [r.left + r.width / 2, r.top + r.height / 2] : null), seat = (p?: string) => document.querySelector(p === st.me ? '#hand' : `[data-seat="${p}"]`)?.getBoundingClientRect();
    const deck = f.deck ? eye.deck(f.deck) : null, cell = f.space ? cellOf(f.space) : undefined, from = f.from === 'mid' ? [innerWidth / 2, innerHeight / 2] : deck ? [deck.x, deck.y] : f.from ? mid(seat(f.from)) : cell ? seen(cell.x, cell.y) : null;
    const to = f.to === 'do' ? mid(document.querySelector('#win-do')?.getBoundingClientRect()) : mid(seat(f.p)), el = e.current!;
    if (!from || !to) { el.remove(); return; }
    const small = deck ? Math.max(0.2, deck.w / 150) : 0.4, turn = deck ? ((deck.r % 360) + 540) % 360 - 180 : 0, up = Math.min(160, Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.24), at = (p: number[], k: number, r: number) => `translate(${p[0]}px, ${p[1]}px) translate(-50%, -50%) rotate(${r}deg) scale(${k})`, late = f.space ? 260 : 0;
    el.animate([{ transform: at(from, f.from === 'mid' ? 1.4 : small, turn), opacity: f.space ? 0 : 1 }, { transform: at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - up], 1.15, turn / 3), opacity: 1, offset: 0.5 }, { transform: at(to, f.to === 'do' ? 1.3 : 0.5, 0), opacity: f.to === 'do' ? 0.2 : 0.75 }], { duration: f.to === 'do' ? 460 : 720, delay: late, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
  }, []);
  return <div class="flight" ref={e}>{x ? <span class="mini-card deedlet"><span class="strip" style={g ? { background: g.color, color: light(g.color) ? '#111' : '#fff' } : undefined}>{x.name}</span><span class="low">{!g && <Icon id={spaceIcon(x.type, x.icon, x.v?.deck)} size={34} tint={x.v?.tint as string} />}</span></span>
    : <span class="cardback" style={{ '--c': BACK[f.deck!].color }}><Icon id={BACK[f.deck!].icon} size={52} tint={BACK[f.deck!].tint} /></span>}</div>;
}
export { DECK_LABEL, Die };
