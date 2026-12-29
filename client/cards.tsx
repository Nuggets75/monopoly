import type { ComponentChildren } from 'preact';
import { DECK_LABEL } from '../shared/schema.ts';
import type { Card, Content, DeckId, Space } from '../shared/types.ts';
import type { View } from '../shared/protocol.ts';
import { Icon, spaceIcon, light } from './icons.tsx';
import { usd } from './store.ts';

export const cardOf = (c: Content, id: string): { deck: DeckId; card: Card } | null => { for (const deck of Object.keys(c.decks) as DeckId[]) { const card = c.decks[deck].find((k) => k.id === id); if (card) return { deck, card }; } return null; };
const KEEP: Record<string, string> = { now: 'Play this card immediately.', stay: 'In effect until discarded.', build: '', emp: '', move: 'Play on your turn instead of rolling.', roll3: '', no: 'Keep until needed.' };

/** a card as printed: white, thin black frame, the deck's name in script */
export function GameCard({ card, deck, rules, small, foot, onClick, dim, picked, title }: { card: Card; deck: DeckId; rules?: Content['rules']; small?: boolean; foot?: ComponentChildren; onClick?: () => void; dim?: boolean; picked?: boolean; title?: string }) {
  const cost = deck === 'works' ? (typeof card.cost === 'string' ? `Cost: ${parseInt(card.cost)} houses of the group` : `Cost to build: ${usd(Number(card.cost || 0))}`) : deck === 'emp' ? (Number(card.cost) ? `Salary: ${usd(Number(card.cost))}` : card.cost === 'half' ? 'Salary: half' : 'No salary') : '';
  const advance = rules?.advanceNoRent && card.fx.some((f) => (f.op === 'advance' || f.op === 'nearest') && !(f.op === 'nearest' && f.direct));
  const nums = deck === 'roll3' ? String(card.fx[0]?.nums ?? '').split(',') : null, side = deck !== 'global' && deck !== 'travel' && !nums;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag class={`gcard d-${deck}${small ? ' small' : ''}${onClick ? ' click' : ''}${dim ? ' dim' : ''}${picked ? ' picked' : ''}${side ? ' side' : ''}`} onClick={onClick} title={title}>
      <span class="script">{DECK_LABEL[deck]}</span>
      <span class="body">
        {nums ? <span class="nums">{nums.map((n) => <Die n={+n} size={small ? 26 : 44} />)}</span> : <b class={card.title.length > 34 ? 'long' : ''}>{card.title}</b>}
        {!nums && <span class="txt">{card.text}</span>}
        {cost && <span class="cost">{cost}</span>}
        {advance && <span class="house">House rule: no rent where you arrive.</span>}
        {(KEEP[card.use] ?? 'Keep until needed.') && !small && <i>{KEEP[card.use] ?? 'Keep until needed.'}{card.tradable && deck !== 'travel' ? ' May be traded.' : ''}</i>}
        {foot}
      </span>
    </Tag>
  );
}

const PIPS: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export function Die({ n, size = 44, face, color = 'white' }: { n?: number; size?: number; face?: string; color?: 'white' | 'red' | 'blue' }) {
  const f = face ?? String(n ?? 1), k = Number(f), body = { white: '#fff', red: '#c4151c', blue: '#1b55c4' }[color], ink = color === 'white' ? '#111' : '#fff';
  return (
    <svg class="die" width={size} height={size} viewBox="0 0 60 60" aria-label={f}>
      <rect x="2" y="2" width="56" height="56" rx="10" fill={body} stroke="#111" stroke-width="2.5" />
      {k ? PIPS[k]?.map((i) => <circle cx={14 + (i % 3) * 16} cy={14 + Math.floor(i / 3) * 16} r="5.4" fill={ink} />)
        : <use href={f === 'B' ? '#i-bus' : '#i-run'} x="7" y="7" width="46" height="46" style={{ '--out': ink, '--in': body } as any} />}
    </svg>
  );
}

/** what happens on a space nobody can buy */
export function about(c: Content, s: Space): string {
  const v = (s.v ?? {}) as Record<string, any>, R = c.rules;
  switch (s.type) {
    case 'draw': return `Draw the top card of the ${DECK_LABEL[v.deck as DeckId]} deck.`;
    case 'employee': return 'Draw an Employee card.';
    case 'gotojail': return 'Go directly to jail. Your turn is over.';
    case 'jail': return `Landing here is only a visit. In jail you get out with doubles or for ${usd(Number(R.bail))} bail.`;
    case 'stock': return `Landing here pays everybody their dividends, then you can buy a share.${R.stockPass ? ' Passing pays you your own dividends.' : ''}`;
    case 'swap': return 'Swap places with another player who is not in jail.';
    case 'reverse': return 'Your next move goes backwards.';
    default: return s.text ?? '';
  }
}

const HOUSE = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel', 'Skyscraper'];
/** the title deed of a space with the current rent marked */
export function DeedCard({ content, space: s, view, rent, compact, pic, children }: { compact?: boolean; /** the space as it looks on the board, for spaces nobody can buy */ pic?: ComponentChildren; content: Content; space: Space; view?: View | null; rent?: { rent: number; why: string[]; per?: number }; children?: ComponentChildren }) {
  const g = content.groups.find((x) => x.id === s.group), d = view?.deeds[s.id], owner = view?.players.find((p) => p.id === d?.owner), R = content.rules, tab = (content.tables as Record<string, number[]>)[s.type];
  const size = g ? content.spaces.filter((x) => x.group === g.id).length : 0, have = g && owner ? content.spaces.filter((x) => x.group === g.id && view!.deeds[x.id]?.owner === owner.id).length : 0;
  const kin = tab && owner ? content.spaces.filter((x) => x.type === s.type && view!.deeds[x.id]?.owner === owner.id).length : 0;
  const card = d?.works && content.decks.works.find((k) => k.id === d.works!.id);
  return (
    <div class={'deed' + (d?.mort ? ' mort' : '')}>
      <header style={g ? { background: g.color, color: light(g.color.length === 7 ? g.color : '#ffffff') ? '#111' : '#fff' } : undefined}>
        {!g && (s.price === undefined && pic || <Icon id={spaceIcon(s.type, s.icon, s.v?.deck)} size={58} tint={s.v?.tint as string} />)}
        <h3>{s.name}</h3>
        {g && <small>{g.name}, {size} properties{s.pw ? ', public works space' : ''}</small>}
      </header>
      {compact && s.type === 'prop' && s.rent && <div class="rents">{HOUSE.map((n, i) => (i === 6 && !R.skyscrapers ? null : <span class={d?.owner && d.houses === i && !d.mort ? 'now' : ''}>{n}<b>{usd(s.rent![i])}</b></span>))}<span>House price<b>{usd(s.house ?? 0)}</b></span></div>}
      {!compact && s.type === 'prop' && s.rent && <table><tbody>
        {HOUSE.map((n, i) => (i === 6 && !R.skyscrapers && d?.houses !== 6 ? null : <tr class={d?.owner && d.houses === i && !d.mort ? 'now' : ''}><td>{n}</td><td>{usd(s.rent![i])}</td></tr>))}
        <tr class="gap"><td>Without houses: majority x{String(R.majorityMult)}, monopoly x{String(R.monopolyMult)}</td><td /></tr>
        <tr><td>One house</td><td>{usd(s.house ?? 0)}</td></tr>
      </tbody></table>}
      {compact && tab && <div class={'rents' + (s.type === 'utility' ? ' tight' : '')}>{tab.slice(0, s.type === 'utility' ? 9 : 6).map((n, i) => <span class={kin === i + 1 && !d?.mort ? 'now' : ''}>{i + 1} owned<b>{s.type === 'utility' ? `${n} x roll` : usd(n)}</b></span>)}</div>}
      {!compact && tab && <table><tbody>{tab.slice(0, s.type === 'utility' ? 9 : 6).map((n, i) => <tr class={kin === i + 1 && !d?.mort ? 'now' : ''}><td>{i + 1} owned</td><td>{s.type === 'utility' ? `${n} x roll` : usd(n)}</td></tr>)}{s.type !== 'utility' && <tr class="gap"><td>With its own building x{String(R.transitBuildingMult)}</td><td /></tr>}</tbody></table>}
      {!g && !tab && about(content, s) && <p class="txt">{about(content, s)}</p>}
      {s.price !== undefined && <div class="price"><span>Price {usd(s.price)}</span><span>Mortgage {usd(s.price / 2)}</span></div>}
      {view && s.price !== undefined && <div class="state">
        {owner ? <p><span class="dot" style={{ background: owner.color }} /> {owner.name}{d!.mort ? ', mortgaged' : ''}{g ? `, owns ${have} of ${size}` : ''}</p> : <p>Not owned yet</p>}
        {owner && rent && !d!.mort && <p><b>Rent now: {rent.per ? `${rent.per} x roll` : usd(rent.rent)}</b>{rent.why.length > 0 && <small> ({rent.why.join(', ')})</small>}</p>}
        {card && <GameCard card={card} deck="works" small />}
      </div>}
      {children}
    </div>
  );
}
