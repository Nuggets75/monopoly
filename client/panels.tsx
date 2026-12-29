import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Content, Held, Opt, Player, Prompt, Space, Trade } from '../shared/types.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { cardOf, DeedCard, GameCard } from './cards.tsx';
import { Icon, Piece, spaceIcon } from './icons.tsx';
import { FieldPic } from './board.tsx';
import { eye, point } from './eye.ts';
import { bump, look, send, st, usd, use } from './store.ts';
import { TradeText } from './trade.tsx';

export const spaceOf = (id?: string) => st.content!.spaces.find((x) => x.id === id);
const act = (a: object) => send({ t: 'act', a });
export const Dot = ({ space: x }: { space: Space }) => { const g = st.content!.groups.find((y) => y.id === x.group); return g ? <i class="swatch" style={{ background: g.color }} /> : <Icon id={spaceIcon(x.type, x.icon, x.v?.deck)} size={18} tint={x.v?.tint as string} />; };
export const playerOf = (id?: string | null) => st.s!.players.find((p) => p.id === id);

/** what somebody holds, in numbers */
export function Chips({ p }: { p: Player }) {
  const cards = p.hand.length + p.roll3.length, fees = st.s!.extra[p.id]?.court ?? 0;
  return <>{cards > 0 && <span title="Cards kept"><Icon id="chance" size={13} tint="#d8171e" />{cards}</span>}{p.vouchers.length > 0 && <span title="Travel vouchers"><Icon id="bus" size={14} />{p.vouchers.length}</span>}{p.emps.length > 0 && <span title="Employees"><Icon id="emp" size={14} />{p.emps.length}</span>}{p.works.length > 0 && <span title="Unbuilt Public Works cards"><Icon id="works" size={13} />{p.works.length}</span>}{p.invest > 0 && <span title="Investment"><Icon id="chart" size={13} />{usd(p.invest)}</span>}{fees > 0 && <span class="bad" title="Court fees"><Icon id="scales" size={13} />{usd(fees)}</span>}</>;
}
// ---------------------------------------------------------------- the panels of the small layout: players, events, log
export function Players() {
  const s = use(), v = s.s!, host = s.lobby?.host === s.me, i = v.players.findIndex((p) => p.id === v.turn), order = [...v.players.slice(0)];
  void i;
  return <section class="players" aria-label="Players">{order.map((p) => {
    const w = s.wait.find((x) => x.p === p.id), seat = s.lobby?.seats.find((x) => x.id === p.id), x = spaceOf(p.pos);
    return <div key={p.id} class={'player' + (v.turn === p.id && !v.over ? ' turn' : '') + (p.out ? ' out' : '') + (s.who === p.id ? ' shown' : '')} style={{ '--c': p.color }}>
      <button class="who" onClick={() => { s.who = s.who === p.id || p.id === s.me ? null : p.id; bump(); }} title={`Show what ${p.name} owns`}>
        <Piece token={p.token} color={p.color} size={46} />
        <span class="name">{p.name}{p.id === s.me ? ' (you)' : ''}{seat && !seat.online && <em>away</em>}</span>
        <b class="cash">{p.out ? 'out' : usd(p.cash)}</b>
        <small>{p.out ? 'Bankrupt' : <>{p.jail ? 'In jail' : x?.name}{p.skip > 0 ? `, skips ${p.skip}` : ''}</>}</small>
        <small class="worth" title="Net worth">{p.out ? '' : usd(v.extra[p.id]?.worth ?? 0)}</small>
      </button>
      {!p.out && <div class="chips">
        <Chips p={p} />
        {w && !v.over && !s.busy && p.id !== s.me && <span class="thinking"><i /><i /><i />{w.kind === 'debt' ? 'raises money' : w.title === 'may react' || w.title === 'is bidding' ? w.title : 'chooses'}</span>}
        {w && host && p.id !== s.me && !p.bot && seat && !seat.online && <button onClick={() => send({ t: 'poke', id: p.id })} title="Take the default answer for this player">Answer for them</button>}
      </div>}
      <div class="floats">{s.floats.filter((f) => f.p === p.id).map((f) => <span key={f.id} class={f.amount > 0 ? 'plus' : 'minus'}>{f.amount > 0 ? '+' : ''}{usd(f.amount)}<small>{f.why}</small></span>)}</div>
    </div>;
  })}</section>;
}

export function Events() {
  const s = use(), v = s.s!, c = s.content!, max = Number(c.rules.maxEvents);
  const [open, setOpen] = useState<number | null>(null);
  return <section class="events">
    <div class="pool"><Icon id="money" size={30} /><span>Pool</span><b>{usd(v.pool)}</b></div>
    {(v.events.length > 0 || max > 0) && <div class="slots"><span class="script">Global Events</span>
      {v.events.map((e) => { const k = cardOf(c, e.id)!; return <button key={e.uid} class="event" aria-expanded={open === e.uid} onClick={() => setOpen(open === e.uid ? null : e.uid)}><b>{k?.card.title}</b>{open === e.uid ? <small>{k?.card.text}</small> : null}</button>; })}
      {v.events.length < max && <div class="event none">{max - v.events.length} of {max} slots free</div>}
    </div>}
  </section>;
}

export function Log() {
  const s = use(), ref = useRef<HTMLDivElement>(null), [text, setText] = useState(''), [tab, setTab] = useState<'log' | 'chat'>('log'), seen = useRef(0), stick = useRef(true);
  const list = tab === 'log' ? s.log : s.chat;
  useEffect(() => { if (stick.current && ref.current) ref.current.scrollTop = 1e6; if (tab === 'chat') seen.current = s.chat.length; }, [list.length, tab, list.at(-1)]);
  const unread = tab === 'chat' ? 0 : s.chat.slice(seen.current).filter((m) => m.from !== s.me).length;
  return <section class="log">
    <nav class="tabs"><button class={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>What happened</button><button class={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat{unread > 0 && <em>{unread}</em>}</button></nav>
    <div class="lines" ref={ref} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 30; }}>
      {tab === 'log' ? s.log.map((l, i) => { const p = playerOf(l.p); return <p key={i} class={l.tone ?? ''} style={p ? { borderColor: p.color } : undefined}>{l.text}</p>; })
        : s.chat.length ? s.chat.map((m) => { const p = playerOf(m.from); return <p style={p ? { borderColor: p.color } : undefined}><b>{p?.name ?? s.lobby?.seats.find((x) => x.id === m.from)?.name}</b> {m.text}</p>; }) : <p class="hint">No messages yet.</p>}
    </div>
    {tab === 'chat' && <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ t: 'chat', text }); setText(''); }}><input value={text} maxLength={300} placeholder="Write a message" onInput={(e) => setText(e.currentTarget.value)} /><button>Send</button></form>}
  </section>;
}

// ---------------------------------------------------------------- right: what you can do
const Timer = ({ q }: { q: Prompt }) => (q.left !== undefined ? <div class="timer" key={q.id}><i style={{ animationDuration: `${q.left}ms` }} /></div> : null);
function Option({ o, big, onClick }: { o: Opt; big?: boolean; onClick: () => void }) {
  const c = o.card?.id ? cardOf(st.content!, o.card.id) : null, x = !c && o.space ? spaceOf(o.space) : null, p = o.player ? playerOf(o.player) : null, back = o.card && !o.card.id;
  return <button class={`opt ${o.tone ?? ''}${big ? ' big' : ''}${c ? ' card' : ''}`} disabled={o.off} onPointerEnter={o.space ? () => point(o.space!) : undefined} onPointerLeave={o.space ? () => point('') : undefined} onClick={() => { if (o.space) point(''); onClick(); }}>
    {p && <Piece token={p.token} color={p.color} size={26} />}{x && <Dot space={x} />}{c && <span class="script">{DECK_LABEL[c.deck]}</span>}{back && <Icon id={spaceIcon('draw', undefined, o.card!.deck) || { emp: 'emp', works: 'works', travel: 'bus', roll3: 'dice3', global: 'globe' }[o.card!.deck as 'emp'] || ''} size={24} tint={o.card!.deck === 'chance' ? '#d8171e' : o.card!.deck === 'shen' ? '#0a8a34' : undefined} />}
    <span class="label">{c ? c.card.title : o.label}{(o.sub || c) && <small>{[o.sub, c?.card.text].filter(Boolean).join('. ')}</small>}</span>
  </button>;
}

export function Action() {
  const s = use(), v = s.s!, me = playerOf(s.me), trades = v.trades.filter((t) => t.to === s.me || t.from === s.me), turn = playerOf(v.turn);
  if (v.over) return null;
  return <section class={'action' + (s.mine.length ? ' yours' : '')} aria-live="polite">
    {trades.map((t) => <TradeNote key={t.id} t={t} />)}
    {s.mine.map((q) => <Ask key={q.id} q={q} />)}
    {!s.mine.length && <Idle me={me} turn={turn} />}
  </section>;
}
/** nothing to do for me: who is it that the game waits for */
export function Waiting({ me, turn }: { me?: Player; turn: Player }) {
  const s = st, w = s.wait.filter((x) => x.p !== s.me), t = w[0]?.title, c = me?.hand.find((h) => cardOf(s.content!, h.id)?.card.use === 'interrupt');
  return <div class="waiting">
    <p>{!me ? 'You are watching.' : s.busy || !w.length ? '' : `${w.map((x) => playerOf(x.p)?.name).join(', ')} ${t && w[0].kind !== 'turn' ? (t === 'may react' || t === 'is bidding' ? t.replace(/^is/, w.length > 1 ? 'are' : 'is') : `decides: ${t}`) : w.length > 1 ? 'have to move' : 'has to move'}`}</p>
    {c && turn.id !== s.me && s.s!.dice && <button class="opt bad" onClick={() => act({ a: 'interrupt' })}><span class="label">Play "{cardOf(s.content!, c.id)!.card.title}"<small>{cardOf(s.content!, c.id)!.card.text}</small></span></button>}
  </div>;
}
function Idle({ me, turn }: { me?: Player; turn?: Player }) {
  const s = st, w = s.wait.filter((x) => x.p !== s.me);
  const c = me?.hand.find((h) => cardOf(s.content!, h.id)?.card.use === 'interrupt');
  return <div class="idle">
    {turn && <Piece token={turn.token} color={turn.color} size={56} />}
    <p>{!me ? 'You are watching.' : turn?.id === s.me ? (s.busy ? 'Your turn' : 'Waiting for the others') : `${turn?.name}'s turn`}{!s.busy && w.length > 0 && <small>{w.map((x) => playerOf(x.p)?.name).join(', ')} {w[0].title && w[0].kind !== 'turn' ? (w[0].title === 'may react' || w[0].title === 'is bidding' ? w[0].title.replace(/^is/, w.length > 1 ? 'are' : 'is') : `decides: ${w[0].title}`) : w.length > 1 ? 'have to move' : 'has to move'}</small>}</p>
    {c && turn?.id !== s.me && s.s!.dice && <button class="opt bad" onClick={() => act({ a: 'interrupt' })}><span class="label">Play "{cardOf(s.content!, c.id)!.card.title}"<small>{cardOf(s.content!, c.id)!.card.text}</small></span></button>}
  </div>;
}
export function TradeNote({ t }: { t: Trade }) {
  const mine = t.from === st.me, o = playerOf(mine ? t.to : t.from)!;
  return <div class="offer"><h4>{mine ? `Your offer to ${o.name}` : `${o.name} offers you a trade`}</h4>
    <div class="two"><div><small>{mine ? 'You give' : 'You get'}</small><TradeText o={t.give} from={playerOf(t.from)!} /></div><div><small>{mine ? 'You get' : 'You give'}</small><TradeText o={t.get} from={playerOf(t.to)!} /></div></div>
    {t.note && <p class="note">{t.note}</p>}
    <div class="row">{mine ? <button class="opt plain" onClick={() => act({ a: 'cancel', id: t.id })}>Withdraw</button> : <><button class="opt go" onClick={() => act({ a: 'accept', id: t.id })}>Accept</button><button class="opt plain" onClick={() => act({ a: 'decline', id: t.id })}>Decline</button></>}</div>
  </div>;
}

export function Ask({ q, board, hand }: { q: Prompt; /** it pops out of its space */ board?: boolean; /** my cards lie in front of me and can be used there */ hand?: boolean }) {
  const [sent, setSent] = useState(false), [sure, setSure] = useState(false), v = st.s!, me = playerOf(st.me)!;
  const say = (x: any) => { setSent(true); send({ t: 'answer', id: q.id, v: x }); setTimeout(() => setSent(false), 1500); };
  const c = q.card?.id ? cardOf(st.content!, q.card.id) : null, x = spaceOf(q.space);
  const head = <>{q.title !== c?.card.title && q.title !== 'Your turn' && !(board && q.title === x?.name) && <h3>{q.title}</h3>}{q.text && !(c && q.text === c.card.text) && !(board && q.text === 'Nobody owns this yet.') && <p>{q.text}</p>}</>;
  if (q.kind === 'turn') {
    const main = q.opts!.filter((o) => o.tone === 'go'), way = q.opts!.filter((o) => o.id[0] === 'v'), rest = q.opts!.filter((o) => o.tone !== 'go' && o.id[0] !== 'v' && o.card), other = q.opts!.filter((o) => o.tone !== 'go' && o.id[0] !== 'v' && !o.card);
    return <div class={'ask turn' + (sent ? ' sent' : '')}>
      {head}
      {main.map((o, i) => <Option key={o.id} o={o} big={i === main.length - 1 || o.id === 'roll'} onClick={() => say(o.id)} />)}
      {other.map((o) => <Option key={o.id} o={o} onClick={() => say(o.id)} />)}
      {hand && way.length + rest.length > 0 && <p class="hint">{way.length + rest.length === 1 ? 'The glowing card' : 'The glowing cards'} in your hand can be used now.</p>}
      {way.length > 0 && <Fold title={q.def === 'roll' ? 'Travel vouchers instead of rolling' : 'Use one of your travel vouchers'} n={way.length} open={q.def === 'roll' ? (hand ? false : undefined) : true}>{way.map((o) => <Option key={o.id} o={o} onClick={() => say(o.id)} />)}</Fold>}
      {rest.length > 0 && <Fold title="Cards and helpers you can use now" n={rest.length} open={!hand}>{rest.map((o) => <Option key={o.id} o={o} onClick={() => say(o.id)} />)}</Fold>}
    </div>;
  }
  return <div class={'ask' + (sent ? ' sent' : '')}>
    <Timer q={q} />
    {board && x && <DeedCard content={st.content!} space={x} view={v} compact />}
    {head}
    {c && <GameCard card={c.card} deck={c.deck} rules={st.content!.rules} />}
    {x && !board && <DeedCard content={st.content!} space={x} view={v} compact />}
    {q.kind === 'pick' && <div class="opts">{q.opts!.map((o) => <Option key={o.id} o={o} big={q.opts!.length === 1} onClick={() => say(o.id)} />)}</div>}
    {q.kind === 'space' && <SpaceList q={q} say={say} />}
    {(q.kind === 'number' || q.kind === 'bid') && <Amount q={q} say={say} />}
    {q.kind === 'debt' && <>
      <p class="hint">You have {usd(me.cash)}. {me.cash < q.amount! ? `Sell buildings, mortgage properties or make a trade to raise ${usd(q.amount! - me.cash)} more.` : ''}</p>
      <button class="opt go big" disabled={me.cash < q.amount!} onClick={() => say('pay')}><span class="label">Pay {usd(q.amount!)}</span></button>
      {sure ? <div class="row"><button class="opt bad" onClick={() => say('bankrupt')}>Yes, I am out</button><button class="opt plain" onClick={() => setSure(false)}>Keep playing</button></div> : <button class="link" onClick={() => setSure(true)}>Declare bankruptcy</button>}
    </>}
  </div>;
}
function Fold({ title, n, open, children }: { title: string; n: number; open?: boolean; children: ComponentChildren }) {
  const [on, set] = useState(open ?? n <= 2);
  return <div class="fold"><button class="foldhead" aria-expanded={on} onClick={() => set(!on)}>{title}<em>{n}</em></button>{on && children}</div>;
}
function SpaceList({ q, say }: { q: Prompt; say: (x: any) => void }) {
  const [f, setF] = useState(''), v = st.s!, all = q.spaces!.map((id) => spaceOf(id)!).filter(Boolean), l = all.filter((x) => (x.name + ' ' + (st.content!.groups.find((g) => g.id === x.group)?.name ?? '')).toLowerCase().includes(f.toLowerCase()));
  return <div class="spaces">
    <p class="hint">Click a highlighted space on the board or choose here.</p>
    {(q.opts ?? []).map((o) => <Option key={o.id} o={o} onClick={() => say(o.id)} />)}
    {all.length > 9 && <input class="filter" value={f} placeholder="Search a space or color group" onInput={(e) => setF(e.currentTarget.value)} />}
    <div class="list">{l.slice(0, 80).map((x) => { const p = playerOf(v.deeds[x.id]?.owner); return <button key={x.id} onClick={() => { point(''); say(x.id); }} onPointerEnter={() => point(x.id)} onPointerLeave={() => point('')}><Dot space={x} /><span>{x.name}</span>{p ? <Piece token={p.token} color={p.color} size={20} /> : x.price !== undefined && <small>{usd(x.price)}</small>}</button>; })}</div>
  </div>;
}
function Amount({ q, say }: { q: Prompt; say: (x: any) => void }) {
  const min = q.min ?? 0, max = q.max ?? 0, [n, set] = useState<number>(q.def ?? min), clamp = (x: number) => Math.max(min, Math.min(max, Math.round(x) || 0)), price = q.kind === 'bid' ? spaceOf(q.space)?.price : undefined;
  return <form class="amount" onSubmit={(e) => { e.preventDefault(); say(clamp(n)); }}>
    <div class="row"><button type="button" onClick={() => set(clamp(n - (q.step ?? 10)))} aria-label="Less">-</button><label>$<input type="number" min={min} max={max} value={n} onInput={(e) => set(+e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} /></label><button type="button" onClick={() => set(clamp(n + (q.step ?? 10)))} aria-label="More">+</button></div>
    <input type="range" min={min} max={max} step={q.step ?? 1} value={n} onInput={(e) => set(+e.currentTarget.value)} aria-label="Amount" />
    <div class="row quick">{[min, ...(price ? [price / 2, price] : []), max].filter((x, i, l) => x <= max && l.indexOf(x) === i).map((x) => <button type="button" onClick={() => set(clamp(x))}>{x === max ? `All ${usd(x)}` : usd(x)}</button>)}</div>
    <button class="opt go big"><span class="label">{q.kind === 'bid' ? (n > 0 ? `Bid ${usd(clamp(n))}` : 'Bid nothing') : usd(clamp(n))}</span></button>
  </form>;
}

// ---------------------------------------------------------------- right: what somebody owns
const TYPES: [string, string][] = [['rail', 'Railroads'], ['cab', 'Cab companies'], ['harbor', 'Harbors'], ['airport', 'Airports'], ['utility', 'Utilities']];
export function Belongings({ onTrade }: { onTrade: (to?: string) => void }) {
  const s = use(), v = s.s!, me = playerOf(s.me), p = playerOf(s.who) ?? me ?? v.players[0], own = p.id === s.me;
  return <section class="mine">
    <header><Piece token={p.token} color={p.color} size={36} /><h3>{own ? 'What you own' : `What ${p.name} owns`}</h3>{!own && me && <button class="link" onClick={() => { s.who = null; bump(); }}>Back to yours</button>}{me && !me.out && !p.out && !v.over && <button class="trade" onClick={() => onTrade(own ? undefined : p.id)}>Trade</button>}</header>
    <Things p={p} own={own} />
  </section>;
}
export function Things({ p, own }: { p: Player; own: boolean }) {
  const s = st, v = s.s!, c = s.content!, [tab, setTab] = useState<'props' | 'cards' | 'stocks'>('props');
  const props = c.spaces.filter((x) => v.deeds[x.id]?.owner === p.id), cards = p.hand.length + p.vouchers.length + p.roll3.length + p.emps.length + p.works.length + p.court.length, shares = Object.values(p.stocks).reduce((a, n) => a + n, 0);
  return <>
    <nav class="tabs"><button class={tab === 'props' ? 'on' : ''} onClick={() => setTab('props')}>Properties<em>{props.length}</em></button><button class={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>Cards<em>{cards}</em></button><button class={tab === 'stocks' ? 'on' : ''} onClick={() => setTab('stocks')}>Stocks<em>{shares}</em></button></nav>
    <div class="scroll">
      {tab === 'props' && (props.length ? <>
        {c.groups.map((g) => { const l = props.filter((x) => x.group === g.id), all = c.spaces.filter((x) => x.group === g.id).length; return l.length ? <div class="group" key={g.id}><h4><i class="swatch" style={{ background: g.color }} />{g.name}<small>{l.length} of {all}{l.length === all ? ', monopoly' : l.length > all / 2 ? ', majority' : ''}</small></h4>{l.map((x) => <PropRow key={x.id} x={x} own={own} />)}</div> : null; })}
        {TYPES.map(([t, name]) => { const l = props.filter((x) => x.type === t), all = c.spaces.filter((x) => x.type === t).length; return l.length ? <div class="group" key={t}><h4><Icon id={t === 'utility' ? 'bulb' : t} size={18} />{name}<small>{l.length} of {all}</small></h4>{l.map((x) => <PropRow key={x.id} x={x} own={own} />)}</div> : null; })}
      </> : <p class="hint">{own ? 'Nothing yet. Land on an unowned property to buy it.' : 'No properties yet.'}</p>)}
      {tab === 'cards' && <Cards p={p} own={own} />}
      {tab === 'stocks' && <Stocks p={p} own={own} />}
    </div>
  </>;
}
const LEVEL = ['', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel', 'Skyscraper'];
export function PropRow({ x, own, bare }: { x: Space; own: boolean; /** only the buttons */ bare?: boolean }) {
  const s = st, d = s.s!.deeds[x.id], can = s.can, b = can?.build[x.id], tr = can?.transit[x.id], w = d.works && cardOf(s.content!, d.works.id)?.card, idle = !s.mine.length && s.s!.turn !== s.me;
  const cost = Math.round((x.price ?? 0) / 2);
  return <div class={'prop' + (d.mort ? ' mort' : '') + (s.open === x.id ? ' open' : '') + (bare ? ' bare' : '')} onPointerEnter={() => point(x.id)} onPointerLeave={() => point('')}>
    <button class="name" onClick={() => { s.from = 'board'; s.open = s.open === x.id ? null : x.id; if (s.open) look(x.id); bump(); }}>{x.name}<small>{[d.mort ? 'mortgaged' : LEVEL[d.houses], d.bldg ? 'own building' : '', w?.title].filter(Boolean).join(', ')}</small></button>
    {own && !s.s!.over && <span class="acts">
      {b && !d.mort && <button disabled={!!b.err} title={b.err ?? `Build for ${usd(b.cost)}`} onClick={() => act({ a: 'build', space: x.id })}>Build {usd(b.cost)}</button>}
      {tr !== undefined && <button title="Doubles the rent" onClick={() => act({ a: 'transit', space: x.id })}>Upgrade {usd(tr)}</button>}
      {d.houses > 0 && <button disabled={idle} class="sell" title="Sell one building back to the bank" onClick={() => act({ a: 'unbuild', space: x.id })}>Sell a building</button>}
      {d.bldg && <button disabled={idle} class="sell" onClick={() => act({ a: 'untransit', space: x.id })}>Sell the building</button>}
      {w && !w.fx.some((f) => f.op === 'slums') && <button disabled={idle} class="sell" title={`Sell ${w.title} back to the bank for half its price`} onClick={() => act({ a: 'unworks', space: x.id })}>Sell {w.title} +{usd((typeof w.cost === 'string' ? parseInt(w.cost) * (x.house ?? 0) : Number(w.cost || 0)) / 2)}</button>}
      {!d.houses && !d.bldg && !d.mort && <button disabled={idle} class="sell" title="Mortgage this property" onClick={() => act({ a: 'mortgage', space: x.id })}>Mortgage +{usd(cost)}</button>}
      {d.mort && <button disabled={idle} title={`Costs ${usd(cost)} and the fee`} onClick={() => act({ a: 'unmortgage', space: x.id })}>Lift mortgage</button>}
    </span>}
  </div>;
}
function Cards({ p, own }: { p: Player; own: boolean }) {
  const s = st, c = s.content!;
  const row = (title: string, l: Held[], foot?: (h: Held) => ComponentChildren) => l.length > 0 && <div class="cardset"><h4>{title}</h4>{l.map((h) => { const k = cardOf(c, h.id); return !h.id ? <div class={`gcard back d-${h.deck}`}><span class="script">{DECK_LABEL[h.deck]}</span></div> : k && <GameCard key={h.uid} card={h.copy ? { ...k.card, text: `${k.card.text} Copies: ${cardOf(c, h.copy)?.card.title}.` } : k.card} deck={k.deck} small foot={foot?.(h)} />; })}</div>;
  if (!(p.hand.length + p.vouchers.length + p.roll3.length + p.emps.length + p.works.length + p.court.length)) return <p class="hint">No cards.</p>;
  return <>
    {p.court.length > 0 && <div class="cardset"><h4>Court fees, due when leaving jail: {usd(s.s!.extra[p.id]?.court ?? 0)}</h4>{p.court.map((x) => <div class="fee"><span>{x.title}</span><b>{x.per ? 'depends' : usd(x.amount)}</b></div>)}</div>}
    {row('Kept cards', p.hand)}
    {row('Employees', p.emps)}
    {row('Public Works to build', p.works, (h) => own && <WorksPlaces h={h} list />)}
    {row('Travel vouchers', p.vouchers)}
    {row('Roll 3 cards', p.roll3)}
  </>;
}
/** a Public Works card is not built by a button: it is taken to the board and put on a space */
export function WorksPlaces({ h, list }: { h: Held; /** the board is small: the spaces can be chosen here, too */ list?: boolean }) {
  const s = st, l = s.can?.works[h.uid] ?? [], ok = l.filter((o) => !o.err), cost = ok.map((o) => o.cost), low = Math.min(...cost), high = Math.max(...cost), cash = playerOf(s.me)?.cash ?? 0, on = s.placing?.uid === h.uid;
  const why = !s.can ? 'You can build on your own turn.' : !l.length ? 'You need a property with the little temple on it.' : !ok.length ? [...new Set(l.map((o) => `${o.err}.`))].join(' ') : cash < low ? `It costs ${usd(low)}, you have ${usd(cash)}.` : '';
  if (why) return <span class="places"><small>{why}</small></span>;
  if (on && list) return <span class="places">{ok.map((o) => <button key={o.space} class={s.placing!.aim === o.space ? 'on' : ''} onClick={() => { s.placing = { uid: h.uid, aim: o.space, set: true }; s.look = o.space; bump(); }}>{spaceOf(o.space)?.name} <b>{usd(o.cost)}</b></button>)}</span>;
  return <button class="opt go big placeit" onClick={() => { s.held = s.open = null; s.placing = { uid: h.uid, aim: null }; bump(); }}><span class="label">Place it on the board<small>{low === high ? usd(low) : `${usd(low)} to ${usd(high)}`}{ok.length > 1 ? `, ${ok.length} possible spaces` : ''}</small></span></button>;
}
/** what to do while a Public Works card is being placed */
export function PlaceNote() {
  const s = st, h = s.placing, c = h && cardOf(s.content!, playerOf(s.me)?.works.find((x) => x.uid === h.uid)?.id ?? '')?.card, l = (h && s.can?.works[h.uid]) || [], o = h?.set && h.aim ? l.find((x) => x.space === h.aim) : undefined;
  if (!h || !c) return null;
  return <>{o ? <><span><b>{c.title}</b> on {spaceOf(o.space)?.name}?</span><button class="yes" onClick={() => eye.build(o.space)}>Build for {usd(o.cost)}</button></> : <span>Where do you want to build <b>{c.title}</b>? Choose a lit space on the board.</span>}<button onClick={() => { s.placing = null; bump(); }}>Cancel</button></>;
}
export function StockRow({ k, p, own }: { k: Content['stocks'][number]; p: Player; own: boolean }) {
  const s = st, idle = !s.mine.length && s.s!.turn !== s.me, n = p.stocks[k.id] ?? 0, on = p.loans[k.id] ?? 0;
  return <div class={'stock' + (n ? '' : ' none')} style={{ '--c': k.color }}><span>{k.name}<small>{n ? `${n} share${n > 1 ? 's' : ''}, pays ${usd(k.div[n - 1] ?? 0)}` : `${s.s!.bank[k.id] ?? 0} left at ${usd(k.par)}`}{on ? `, ${on} on loan` : ''}</small></span>
    {own && n > on && <button disabled={idle} title="Borrow half the price of a share. It pays nothing until the loan is repaid" onClick={() => act({ a: 'loan', stock: k.id })}>Loan +{usd(k.par / 2)}</button>}{own && on > 0 && <button disabled={idle} onClick={() => act({ a: 'unloan', stock: k.id })}>Repay</button>}</div>;
}
function Stocks({ p, own }: { p: Player; own: boolean }) {
  const s = st;
  return <div class="stocks">
    <div class="invest"><Icon id="chart" size={34} /><span>Investment<small>Pays x{String(s.content!.rules.investPass)} when passing, x{String(s.content!.rules.investLand)} when landing</small></span><b>{usd(p.invest)}</b></div>
    {s.content!.stocks.map((k) => <StockRow key={k.id} k={k} p={p} own={own} />)}
  </div>;
}

/** the card of the space that was clicked */
export function OpenSpace() {
  const s = use(), x = s.open ? s.content!.spaces.find((y) => y.id === s.open) : null;
  if (!x) return null;
  const here = s.s!.players.filter((p) => !p.out && p.pos === x.id), d = s.s!.deeds[x.id];
  return <div class="opened overlay"><button class="x" aria-label="Close" onClick={() => { s.open = null; bump(); }}>x</button>
    <DeedCard content={s.content!} space={x} view={s.s} rent={d?.owner ? look(x.id) : undefined} pic={x.price === undefined && s.geo?.bySpace.has(x.id) && <FieldPic cell={s.geo.bySpace.get(x.id)![0]} content={s.content!} size={230} />}>
      {here.length > 0 && <p class="here">{here.map((p) => <Piece token={p.token} color={p.color} size={24} />)} {here.length === 1 ? 'is' : 'are'} here</p>}
      {d?.owner === s.me && !s.s!.over && <div class="group"><PropRow x={x} own /></div>}
    </DeedCard></div>;
}
export type { Content };
