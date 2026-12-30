import { press } from './press.ts';
import { Grip } from './size.tsx';
import { useState } from 'preact/hooks';
import type { Held, Offer, Player } from '../shared/types.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { cardOf } from './cards.tsx';
import { Piece } from './icons.tsx';
import { Dot, playerOf, spaceOf } from './panels.tsx';
import { send, st, usd, use } from './store.ts';

const SLOTS = ['hand', 'emps', 'works', 'vouchers', 'roll3'] as const;
const none = (): Offer => ({ cash: 0, props: [], hand: [], vouchers: [], roll3: [], emps: [], works: [], stocks: {} });
const title = (h: Held) => { const k = cardOf(st.content!, h.id); return !h.id ? `a hidden ${DECK_LABEL[h.deck]} card` : k ? (k.deck === 'roll3' ? `Roll 3: ${k.card.title}` : k.card.title) : h.id; };

export function TradeText({ o, from }: { o: Offer; from: Player }) {
  const l = [...(o.cash ? [usd(o.cash)] : []), ...o.props.map((id) => spaceOf(id)?.name + (st.s!.deeds[id]?.mort ? ' (mortgaged)' : '')), ...SLOTS.flatMap((k) => o[k].map((u) => { const h = from[k].find((x) => x.uid === u); return h ? title(h) : 'a card'; })), ...Object.entries(o.stocks).map(([k, n]) => `${n} x ${st.content!.stocks.find((x) => x.id === k)?.name}`)];
  return <ul>{l.length ? l.map((x) => <li>{x}</li>) : <li class="hint">nothing</li>}</ul>;
}

function Side({ p, o, set, head }: { p: Player; o: Offer; set: (o: Offer) => void; head: string }) {
  const s = st, v = s.s!, c = s.content!, built = !!c.rules.tradeBuilt;
  const flip = <T,>(l: T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);
  const props = c.spaces.filter((x) => v.deeds[x.id]?.owner === p.id), order = [...c.groups.map((g) => g.id), undefined];
  props.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return <div class="tside">
    <h3><Piece token={p.token} color={p.color} size={28} />{head}</h3>
    <label class="cashline">Money $<input type="number" min={0} max={p.cash} value={o.cash || ''} placeholder="0" onInput={(e) => set({ ...o, cash: Math.max(0, Math.min(p.cash, Math.floor(+e.currentTarget.value) || 0)) })} /><small>of {usd(p.cash)}</small></label>
    <div class="scroll">
      {props.map((x) => { const d = v.deeds[x.id], off = d.houses > 0 && !built; return <label class={'pick' + (o.props.includes(x.id) ? ' on' : '')} title={off ? 'Sell the houses first' : ''}><input type="checkbox" disabled={off} checked={o.props.includes(x.id)} onChange={() => set({ ...o, props: flip(o.props, x.id) })} /><Dot space={x} /><span>{x.name}<small>{[d.mort ? 'mortgaged' : '', d.houses ? 'built on' : '', d.works ? cardOf(c, d.works.id)?.card.title : ''].filter(Boolean).join(', ')}</small></span></label>; })}
      {SLOTS.flatMap((k) => p[k].filter((h) => !h.id || cardOf(c, h.id)?.card.tradable).map((h) => <label class={'pick' + (o[k].includes(h.uid) ? ' on' : '')} title={cardOf(c, h.id)?.card.text}><input type="checkbox" checked={o[k].includes(h.uid)} onChange={() => set({ ...o, [k]: flip(o[k], h.uid) })} /><span>{title(h)}<small>{{ hand: 'card', emps: 'employee', works: 'Public Works card', vouchers: 'travel voucher', roll3: '' }[k]}</small></span></label>))}
      {c.stocks.filter((k) => (p.stocks[k.id] ?? 0) - (p.loans[k.id] ?? 0) > 0).map((k) => { const max = p.stocks[k.id] - (p.loans[k.id] ?? 0), n = o.stocks[k.id] ?? 0; return <div class={'pick' + (n ? ' on' : '')}><i class="swatch" style={{ background: k.color }} /><span>{k.name}<small>{max} share{max > 1 ? 's' : ''}</small></span><select value={n} onChange={(e) => { const x = { ...o.stocks, [k.id]: +e.currentTarget.value }; if (!x[k.id]) delete x[k.id]; set({ ...o, stocks: x }); }}>{Array.from({ length: max + 1 }, (_, i) => <option value={i}>{i}</option>)}</select></div>; })}
      {!props.length && !SLOTS.some((k) => p[k].length) && <p class="hint">Only money to trade.</p>}
    </div>
  </div>;
}

export function TradeDialog({ to, close }: { to?: string; close: () => void }) {
  const s = use(), me = playerOf(s.me)!, others = s.s!.players.filter((p) => p.id !== s.me && !p.out);
  const [who, setWho] = useState(to ?? others[0]?.id), [give, setGive] = useState(none), [get, setGet] = useState(none), [note, setNote] = useState('');
  const o = playerOf(who);
  if (!o || !me) return null;
  return <div class="veil" onClick={(e) => { if (e.target === e.currentTarget && !press.drag) close(); }}><div class="dialog trade" role="dialog" aria-label="Trade"><Grip part="dialog" at="rb" box=".dialog" hold={(r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]} />
    <header><h2>Trade with</h2>{others.map((p) => <button class={'chip' + (p.id === who ? ' on' : '')} onClick={() => { setWho(p.id); setGet(none()); }}><Piece token={p.token} color={p.color} size={24} />{p.name}</button>)}<button class="x" aria-label="Close" onClick={close}>x</button></header>
    <div class="sides"><Side p={me} o={give} set={setGive} head="You give" /><Side p={o} o={get} set={setGet} head={`${o.name} gives`} /></div>
    <footer><input value={note} maxLength={200} placeholder="Add a note (optional)" onInput={(e) => setNote(e.currentTarget.value)} /><button class="opt go" onClick={() => { send({ t: 'act', a: { a: 'offer', to: who, give, get, note } }); close(); }}>Send offer</button></footer>
  </div></div>;
}
