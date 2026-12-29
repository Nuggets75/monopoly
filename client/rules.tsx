import { useState } from 'preact/hooks';
import { RULES, type RuleDef } from '../shared/content.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import type { Content, DeckId, Rules } from '../shared/types.ts';
import { GameCard } from './cards.tsx';

const WORDS: Record<string, string> = { go: 'On GO', choice: 'GO or Cruise, by choice', owned: 'House rule: houses = properties owned', official: 'Official rules', voucher: 'Use a voucher or take a new one', any: 'The same, or go to the next card space', steps: 'One by one, every space counts', sum: 'Added up, only the last space', whites: 'White dice again, then the speed die move', all: 'All dice again, speed die move after every roll' };
const WILD: DeckId[] = ['chance', 'cc', 'shen', 'shady', 'travel', 'roll3', 'emp', 'works', 'global'];
/** the switches hosts change most come first */
const MAIN = ['skyscrapers', 'buildMode', 'onePerTurn', 'evenBuild', 'maxEvents', 'wildDecks', 'advanceNoRent', 'noRentInJail', 'maxVouchers', 'doubles', 'bus', 'combine', 'railVoucher', 'bonusWorks', 'stockPass', 'secretCards', 'startCorner', 'reactSecs'];

function Field({ id, r, value, set, base }: { id: string; r: RuleDef; value: any; set?: (v: any) => void; base: any }) {
  const off = !set, changed = value !== base;
  return <div class={'rule' + (changed ? ' changed' : '')}>
    <span class="what"><label for={'r-' + id}>{r.label}</label>{r.help && <small>{r.help}</small>}</span>
    <span class="how">
      {id === 'wildDecks' ? <span class="decks">{WILD.map((d) => { const l = String(value).split(',').filter(Boolean), on = l.includes(d); return <label class={'chip' + (on ? ' on' : '')}><input type="checkbox" disabled={off} checked={on} onChange={() => set!(WILD.filter((x) => (x === d ? !on : l.includes(x))).join(','))} />{DECK_LABEL[d]}</label>; })}</span>
        : typeof r.def === 'boolean' ? <input id={'r-' + id} type="checkbox" class="switch" disabled={off} checked={!!value} onChange={(e) => set!(e.currentTarget.checked)} />
          : r.opts ? <select id={'r-' + id} disabled={off} value={value} onChange={(e) => set!(e.currentTarget.value)}>{r.opts.map((o) => <option value={o}>{WORDS[o] ?? o}</option>)}</select>
            : typeof r.def === 'number' ? <input id={'r-' + id} type="number" disabled={off} value={value} min={0} onInput={(e) => { const v = e.currentTarget.value; if (v !== '' && +v >= 0) set!(+v); }} />
              : <input id={'r-' + id} disabled={off} value={value} onInput={(e) => set!(e.currentTarget.value)} />}
      {changed && set && <button class="link" onClick={() => set(base)} title="Back to the standard value">Undo</button>}
    </span>
  </div>;
}

/** all rules as a form, for the host and for the admin */
export function RuleForm({ rules, base, set }: { rules: Rules; base: Rules; set?: (k: string, v: number | string | boolean) => void }) {
  const [all, setAll] = useState(false), list = Object.keys(RULES).filter((k) => RULES[k].group !== 'Sounds'), groups = [...new Set(list.map((k) => RULES[k].group))];
  const field = (k: string) => <Field key={k} id={k} r={RULES[k]} value={rules[k]} base={base[k]} set={set ? (v) => set(k, v) : undefined} />;
  return <div class="ruleform">
    {MAIN.map(field)}
    <button class="foldhead" aria-expanded={all} onClick={() => setAll(!all)}>Everything else<em>{list.length - MAIN.length}</em></button>
    {all && groups.map((g) => { const l = list.filter((k) => RULES[k].group === g && !MAIN.includes(k)); return l.length ? <div key={g}><h4>{g}</h4>{l.map(field)}</div> : null; })}
  </div>;
}

/** switch single cards or whole decks off */
export function CardSwitches({ content, off, set }: { content: Content; off: string[]; set?: (off: string[]) => void }) {
  const [deck, setDeck] = useState<DeckId>('chance'), [f, setF] = useState(''), gone = new Set(off), decks = Object.keys(content.decks) as DeckId[];
  const cards = content.decks[deck].filter((c) => c.n > 0 && (c.title + ' ' + c.text).toLowerCase().includes(f.toLowerCase()));
  const count = (d: DeckId, all = false) => content.decks[d].reduce((a, c) => a + (all || !gone.has(c.id) ? c.n : 0), 0);
  const flip = (ids: string[], on: boolean) => { const s = new Set(off); for (const i of ids) if (on) s.delete(i); else s.add(i); set?.([...s]); };
  return <div class="switches">
    <nav class="decknav">{decks.map((d) => <button class={d === deck ? 'on' : ''} onClick={() => setDeck(d)}><span class="script">{DECK_LABEL[d]}</span><small>{count(d) === count(d, true) ? `${count(d)} cards` : `${count(d)} of ${count(d, true)} cards`}</small></button>)}</nav>
    <div class="bar"><input value={f} placeholder={`Search ${DECK_LABEL[deck]}`} onInput={(e) => setF(e.currentTarget.value)} />{set && <><button onClick={() => flip(content.decks[deck].map((c) => c.id), false)}>Switch deck off</button><button onClick={() => flip(content.decks[deck].map((c) => c.id), true)}>Switch deck on</button></>}</div>
    <div class="cardgrid">{cards.map((c) => <GameCard key={c.id} card={c} deck={deck} small dim={gone.has(c.id)} onClick={set ? () => flip([c.id], gone.has(c.id)) : undefined} foot={<span class="count">{gone.has(c.id) ? 'Switched off' : c.n > 1 ? `${c.n} times in the deck` : ''}</span>} />)}</div>
  </div>;
}
