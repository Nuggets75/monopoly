import { press } from './press.ts';
import { Grip } from './size.tsx';
import { useState } from 'preact/hooks';
import type { DeckId } from '../shared/types.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { cardOf, GameCard } from './cards.tsx';
import { BACK, USED } from './decks.ts';
import { Piece } from './icons.tsx';
import { CardSwitches, RuleForm } from './rules.tsx';
import { bump, remember, send, usd, use } from './store.ts';

const T = (a: object) => send({ t: 'act', a: { a: 'tool', ...a } });
/** the host can put anything right, like moving things by hand on a real table */
export function Tools({ close }: { close: () => void }) {
  const s = use(), v = s.s!, c = s.content!, alive = v.players.filter((p) => !p.out);
  const [who, setWho] = useState(v.turn), [n, setN] = useState(100), [deck, setDeck] = useState<DeckId>('chance'), [f, setF] = useState(''), [sure, setSure] = useState(''), [sp, setSp] = useState('');
  const p = v.players.find((x) => x.id === who) ?? alive[0], d = v.deeds[sp], held = p ? [...p.hand, ...p.vouchers, ...p.roll3, ...p.emps, ...p.works] : [];
  const cards = c.decks[deck].filter((k) => k.n > 0 && k.title.toLowerCase().includes(f.toLowerCase())).slice(0, 60);
  const ask = (k: string, label: string, go: () => void) => (sure === k ? <button class="bad" onClick={() => { go(); setSure(''); }}>Really {label.toLowerCase()}?</button> : <button onClick={() => setSure(k)}>{label}</button>);
  const onBoard = (go: (id: string) => void) => { s.pickSpace = (id) => { go(id); }; close(); bump(); };
  return <div class="veil" onClick={(e) => { if (e.target === e.currentTarget && !press.drag) close(); }}><div class="dialog tools" role="dialog" aria-label="Table tools"><Grip part="dialog" at="rb" box=".dialog" hold={(r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]} />
    <header><h2>Table tools</h2><p class="hint">For putting things right by hand. Everybody sees what you change.</p><button class="x" aria-label="Close" onClick={close}>x</button></header>
    <div class="scroll">
      <div class="row wrap">{v.players.map((x) => <button class={'chip' + (x.id === p?.id ? ' on' : '')} onClick={() => setWho(x.id)}><Piece token={x.token} color={x.color} size={24} />{x.name}</button>)}</div>
      {p && <>
        <h4>Money</h4>
        <div class="row wrap"><input type="number" value={n} aria-label="Amount" onInput={(e) => setN(+e.currentTarget.value)} /><button onClick={() => T({ tool: 'cash', p: p.id, n })}>Give</button><button onClick={() => T({ tool: 'cash', p: p.id, n: -n })}>Take</button><button onClick={() => T({ tool: 'invest', p: p.id, n })}>Set investment</button><button onClick={() => T({ tool: 'pool', n })}>Set the Pool</button></div>
        <h4>Position</h4>
        <div class="row wrap"><button onClick={() => onBoard((id) => T({ tool: 'move', p: p.id, space: id }))}>Move {p.name} to a space</button><button onClick={() => T({ tool: 'jail', p: p.id })}>{p.jail ? 'Let out of jail' : 'Send to jail'}</button><button onClick={() => T({ tool: 'skip', p: p.id, n: p.skip ? 0 : 1 })}>{p.skip ? 'Do not skip' : 'Skip the next turn'}</button><button onClick={() => { send({ t: 'poke', id: p.id }); }}>Answer for {p.name}</button></div>
        <h4>Property</h4>
        <div class="row wrap"><select value={sp} onChange={(e) => setSp(e.currentTarget.value)}><option value="">Choose a property</option>{c.spaces.filter((x) => v.deeds[x.id]).map((x) => <option value={x.id}>{x.name}{v.deeds[x.id].owner ? ` (${v.players.find((y) => y.id === v.deeds[x.id].owner)?.name})` : ''}</option>)}</select>
          {d && <><button onClick={() => T({ tool: 'owner', p: p.id, space: sp })}>Give to {p.name}</button><button onClick={() => T({ tool: 'owner', space: sp })}>Back to the bank</button><button onClick={() => T({ tool: 'mort', space: sp })}>{d.mort ? 'Lift mortgage' : 'Mortgage'}</button>{c.spaces.find((x) => x.id === sp)?.type === 'prop' && <label>Buildings <select value={d.houses} onChange={(e) => T({ tool: 'houses', space: sp, n: +e.currentTarget.value })}>{['None', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel', 'Skyscraper'].map((t, i) => <option value={i}>{t}</option>)}</select></label>}</>}</div>
        <h4>Cards of {p.name}</h4>
        <div class="row wrap">{held.map((h) => <button title="Take away" onClick={() => T({ tool: 'take', p: p.id, uid: h.uid })}>{cardOf(c, h.id)?.card.title ?? 'Hidden card'} x</button>)}{p.court.map((x) => <button title="Remove" onClick={() => T({ tool: 'take', p: p.id, uid: x.uid })}>{x.title} (court fees) x</button>)}{!held.length && !p.court.length && <small>None</small>}</div>
        <div class="row wrap"><select value={deck} onChange={(e) => setDeck(e.currentTarget.value as DeckId)}>{(Object.keys(c.decks) as DeckId[]).filter((x) => x !== 'global').map((x) => <option value={x}>{DECK_LABEL[x]}</option>)}</select><input value={f} placeholder="Search a card to give" onInput={(e) => setF(e.currentTarget.value)} /></div>
        <div class="row wrap give">{f && cards.map((k) => <button title={k.text} onClick={() => T({ tool: 'give', p: p.id, card: k.id })}>+ {k.title}</button>)}</div>
      </>}
      {v.events.length > 0 && <><h4>Global Events</h4><div class="row wrap">{v.events.map((e) => <button onClick={() => T({ tool: 'event', uid: e.uid })}>End "{cardOf(c, e.id)?.card.title}"</button>)}</div></>}
      <h4>The game</h4>
      <div class="row wrap">{p && !p.out && ask('out', `Take ${p.name} out of the game`, () => T({ tool: 'out', p: p.id }))}{ask('end', 'End the game now', () => { T({ tool: 'end' }); close(); })}{ask('close', 'Close and delete this table', () => send({ t: 'close' }))}</div>
    </div>
  </div></div>;
}

export function RulesDialog({ close }: { close: () => void }) {
  const s = use(), [tab, setTab] = useState<'rules' | 'cards'>('rules'), c = s.content!;
  return <div class="veil" onClick={(e) => { if (e.target === e.currentTarget && !press.drag) close(); }}><div class="dialog rules" role="dialog" aria-label="Rules and cards"><Grip part="dialog" at="rb" box=".dialog" hold={(r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]} />
    <header><h2>Rules and cards</h2><nav class="tabs"><button class={tab === 'rules' ? 'on' : ''} onClick={() => setTab('rules')}>Rules of this game</button><button class={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>All cards</button></nav><button class="x" aria-label="Close" onClick={close}>x</button></header>
    <div class="scroll">{tab === 'rules' ? <><RuleForm rules={c.rules} base={c.rules} /><p class="hint credits">Many of the symbols are by Lorc, Delapouite and others from <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a> (<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>, changed), others from Openclipart.</p></> : <CardSwitches content={c} off={[]} />}</div>
  </div></div>;
}

/** the used cards of every deck, the last one first */
export function PilesDialog({ deck, host }: { deck: DeckId; host: boolean }) {
  const s = use(), v = s.s!, c = s.content!, k = v.piles[deck], back = !USED.includes(deck) && deck !== 'global', close = () => { s.pile = null; bump(); };
  const l = [...(k?.out ?? [])].reverse();
  return <div class="veil" onClick={(e) => { if (e.target === e.currentTarget && !press.drag) close(); }}><div class="dialog piles" role="dialog" aria-label="Discard piles"><Grip part="dialog" at="rb" box=".dialog" hold={(r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]} />
    <header><h2>Discard piles</h2><button class="x" aria-label="Close" onClick={close}>x</button></header>
    <nav class="decks">{([...USED, 'global', 'works', 'emp'] as DeckId[]).filter((d) => v.piles[d]).map((d) => <button class={d === deck ? 'on' : ''} style={{ '--c': BACK[d].color }} onClick={() => { s.pile = d; bump(); }}><b>{BACK[d].label}</b><small>{v.piles[d].out.length} used, {v.piles[d].draw} left</small></button>)}</nav>
    <p class="hint">{back ? `Used ${BACK[deck].label} cards go straight back into the deck.` : 'When the deck is empty, its used cards are shuffled and become the new deck.'}{host && l.length > 0 && <button onClick={() => T({ tool: 'refill', deck })}>Shuffle them in now</button>}</p>
    <div class="scroll">{l.length ? <div class="used">{l.map((id, i) => { const card = cardOf(c, id)?.card; return card && <GameCard key={l.length - i} card={card} deck={deck} rules={c.rules} small />; })}</div> : <p class="none">{back ? 'There is no discard pile for this deck.' : 'No used cards yet.'}</p>}</div>
  </div></div>;
}

export function GameOver() {
  const s = use(), v = s.s!, [hide, setHide] = useState(false), l = [...v.players].sort((a, b) => Number(b.id === v.over!.winner) - Number(a.id === v.over!.winner) || Number(!!a.out) - Number(!!b.out) || (v.extra[b.id]?.worth ?? 0) - (v.extra[a.id]?.worth ?? 0)), w = l[0];
  if (hide) return null;
  return <div class="veil"><div class="dialog over" role="dialog" aria-label="Game over"><Grip part="dialog" at="rb" box=".dialog" hold={(r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]} />
    <Piece token={w.token} color={w.color} size={110} />
    <h2>{v.over!.winner ? `${w.name} wins` : 'Game over'}</h2><p>{v.over!.why}, after {v.round} rounds</p>
    <table><thead><tr><th>Player</th><th>Net worth</th><th>Rent collected</th><th>Rent paid</th><th>In jail</th></tr></thead><tbody>{l.map((p) => <tr class={p.out ? 'out' : ''}><td><Piece token={p.token} color={p.color} size={24} /> {p.name}</td><td>{p.out ? 'bankrupt' : usd(v.extra[p.id]?.worth ?? 0)}</td><td>{usd(p.stats.rentGot)}</td><td>{usd(p.stats.rentPaid)}</td><td>{p.stats.jail}x</td></tr>)}</tbody></table>
    <div class="row"><button class="opt plain" onClick={() => setHide(true)}>Look at the board</button><button class="opt go" onClick={() => { send({ t: 'leave' }); }}>Back to the start</button></div>
  </div></div>;
}
export { remember };
