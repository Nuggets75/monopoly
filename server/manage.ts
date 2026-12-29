import type { DeckId, Held, Offer, Player, Trade } from '../shared/types.ts';
import { type Game, TRANSIT, usd } from './engine.ts';

const N = (x: unknown) => Number(x || 0);

/** a property changes hands by a card: houses go back to the bank, public works buildings stay */
export function transfer(g: Game, id: string, to: Player) {
  const d = g.s.deeds[id], x = g.sp(id), old = d.owner ? g.P(d.owner) : null;
  if (d.houses && old) { g.gain(old, d.houses * N(x.house) * g.R('sellPercent') / 100, `Houses on ${x.name}`); d.houses = 0; }
  d.owner = to.id;
  g.log(`${x.name} goes ${old ? `from ${old.name} ` : ''}to ${to.name}`, to);
}

const spots = (g: Game, max: (h: number) => boolean) => Object.values(g.s.deeds).reduce((a, d) => a + (max(d.houses) ? (d.houses < 5 ? d.houses : 1) : 0), 0);

/** the level a property would have after building one step, 0 = not possible. why() explains */
export function nextLevel(g: Game, p: Player, id: string, free = false): number { const v = check(g, p, id, free); return typeof v === 'number' ? v : 0; }
export function whyNot(g: Game, p: Player, id: string): string | null { const v = check(g, p, id, false); return typeof v === 'string' ? v : null; }

function check(g: Game, p: Player, id: string, free: boolean): number | string {
  const d = g.s.deeds[id], x = g.sp(id);
  if (!d || x.type !== 'prop' || d.owner !== p.id) return 'Not your property';
  if (d.mort) return 'The property is mortgaged';
  if (g.event('noBuild', p)) return 'Construction Holiday: nothing can be built';
  if (!free && g.yes('onePerTurn') && d.built === g.s.turnNo) return 'Only one house per property and turn';
  const mono = g.monopoly(p, x.group), own = g.owned(p, x.group!), quick = d.houses === 3 && !free && g.emps(p, 'quickHotel').length > 0;
  let max: number;
  if (g.c.rules.buildMode === 'official') max = mono ? 6 : g.majority(p, x.group) ? 5 : 0;
  else max = mono ? 6 : g.majority(p, x.group) ? Math.min(4, own) : 0;
  if (max === 6 && !g.yes('skyscrapers')) max = 5;
  for (const w of g.worksBy('groupToll')) if (w.fx.noHouse && (w.space.id === id || leftInGroup(g, w.space.id) === id)) return `${w.c.title}: no houses here`;
  const to = quick && max >= 5 ? 5 : d.houses + 1;
  if (to > max) return max === 0 ? 'You need a majority of the group' : max < 5 ? `You own ${own} of this group: ${max} house${max > 1 ? 's' : ''} at most` : 'Fully built';
  if (g.yes('evenBuild')) {
    const mine = g.group(x.group!).filter((y) => g.s.deeds[y.id].owner === p.id && !g.s.deeds[y.id].mort && !blockedByFlea(g, y.id));
    if (mine.some((y) => g.s.deeds[y.id].houses < d.houses)) return 'Build evenly within the group';
  }
  if (to < 5 && spots(g, (h) => h > 0 && h < 5) >= g.R('houses')) return 'The bank has no houses left';
  if (to === 5 && spots(g, (h) => h === 5) >= g.R('hotels')) return 'The bank has no hotels left';
  return to;
}
function leftInGroup(g: Game, id: string): string | null {
  const l = g.tracks.get(g.on.get(id)![0])!.spaces, i = l.indexOf(id), grp = g.sp(id).group;
  for (let k = 1; k < 16; k++) { const y = l[(i + k) % l.length]; if (g.sp(y).group === grp) return y; }
  return null;
}
const blockedByFlea = (g: Game, id: string) => g.worksBy('groupToll').some((w) => w.fx.noHouse && (w.space.id === id || leftInGroup(g, w.space.id) === id));

export function houseCost(g: Game, p: Player, id: string): number {
  const x = g.sp(id), d = g.s.deeds[id];
  let n = N(x.house);
  for (const w of g.worksOf(p, 'cheapGroup')) if (w.space.group === x.group) n *= 1 - w.fx.percent / 100;
  for (const e of g.emps(p, 'buildCut')) n *= 1 - e.fx.percent / 100;
  if (g.worksBy('slums').some((w) => w.space.group === x.group || g.leftGroup(w.space.group!) === x.group)) n *= 0.5;
  if (d.houses === 3 && nextLevel(g, p, id) === 5) n += N(x.house) / 2; // salary of the Receptionist
  return Math.round(n);
}
export function worksCost(g: Game, p: Player, cardId: string, space: string): number {
  let n = g.worksPrice(g.card(cardId), g.sp(space)) + g.eventSum('worksCost', 'amount', p);
  const e = g.emps(p, 'worksCut')[0];
  if (e) n = Math.min(n, n * (1 - e.fx.percent / 100) + g.salary(p, e));
  return Math.round(n);
}
export function transitCost(g: Game, p: Player, id: string): number {
  let n = g.R(g.sp(id).type + 'Building');
  for (const e of g.emps(p, 'transitCut')) n *= 1 - e.fx.percent / 100;
  return Math.round(n);
}
export function worksError(g: Game, p: Player, h: Held | undefined, id: string): string | null {
  const d = g.s.deeds[id], x = g.sp(id);
  if (!h) return 'You do not have this card';
  if (!d || d.owner !== p.id || !x.pw) return 'Needs one of your properties with a Public Works space';
  if (d.mort) return 'The property is mortgaged';
  if (d.works) return 'There is already a public works building';
  if (g.event('noBuild', p)) return 'Construction Holiday: nothing can be built';
  for (const f of g.card(h.id).fx) {
    if (f.need === 'monopoly' && !g.monopoly(p, x.group)) return 'Only in a monopoly';
    if (f.need === 'majority' && !g.majority(p, x.group)) return 'Only in a majority';
    if (f.monopolies && g.counts(p).monopoly < N(f.monopolies)) return `You need ${f.monopolies} monopolies`;
    if (f.noHouse && (d.houses || (leftInGroup(g, id) && g.s.deeds[leftInGroup(g, id)!].houses))) return 'Sell the houses here and to the left first';
  }
  return null;
}

/** returns an error text or null */
export function act(g: Game, pid: string, a: any): string | null {
  const s = g.s, p = g.P(pid);
  if (a.a === 'tool') return tool(g, a);
  if (!p || p.out || s.over) return 'Not possible';
  const mine = g.open.filter((q) => q.p === pid && !g.answered(q.id));
  // building: only in your own turn. Selling and mortgaging: also whenever the game waits for you
  const myTurn = s.turn === pid && mine.some((q) => q.kind === 'turn');
  const waiting = s.turn === pid || mine.length > 0;
  const pay = (n: number, why: string) => { p.cash -= n; g.emit({ t: 'money', from: p.id, to: null, amount: n, why }); };
  const d = s.deeds[a.space], x = g.sp(a.space);

  switch (a.a) {
    case 'build': {
      if (!myTurn) return 'You can build on your own turn';
      const lv = check(g, p, a.space, false);
      if (typeof lv === 'string') return lv;
      const n = houseCost(g, p, a.space);
      if (p.cash < n) return `You need ${usd(n)}`;
      pay(n, `${lv === 5 ? 'Hotel' : lv === 6 ? 'Skyscraper' : 'House'} on ${x.name}`);
      d.houses = lv; d.built = s.turnNo;
      g.log(`${p.name} builds ${lv === 5 ? 'a hotel' : lv === 6 ? 'a skyscraper' : `house ${lv}`} on ${x.name}`, p);
      for (const q of g.others(p)) for (const e of g.emps(q, 'buildShare')) g.gain(q, n * e.fx.percent / 100 * (e.h.copy ? 0.5 : 1), e.c.title);
      return null;
    }
    case 'unbuild': {
      if (!waiting) return 'Not right now';
      if (!d || d.owner !== pid || !d.houses) return 'Nothing to sell here';
      if (g.yes('evenBuild') && g.group(x.group!).some((y) => s.deeds[y.id].owner === pid && s.deeds[y.id].houses > d.houses)) return 'Sell evenly within the group';
      const rate = Math.max(g.R('sellPercent'), ...g.emps(p, 'sellRate').map((e) => N(e.fx.percent)));
      const slum = g.worksBy('slums').some((w) => w.space.group === x.group || g.leftGroup(w.space.group!) === x.group) ? 0.5 : 1;
      d.houses--;
      g.gain(p, N(x.house) * slum * rate / 100, `Sold: ${x.name}`);
      g.log(`${p.name} sells a building on ${x.name}`, p);
      return null;
    }
    case 'works': {
      if (!myTurn) return 'You can build on your own turn';
      const h = p.works.find((y) => y.uid === a.uid), err = worksError(g, p, h, a.space);
      if (err) return err;
      const n = worksCost(g, p, h!.id, a.space);
      if (p.cash < n) return `You need ${usd(n)}`;
      p.works.splice(p.works.indexOf(h!), 1);
      d.works = { uid: h!.uid, id: h!.id, deck: 'works' };
      pay(n, g.card(h!.id).title);
      g.emit({ t: 'banner', title: `${p.name} builds: ${g.card(h!.id).title}`, text: `on ${x.name}`, p: pid });
      g.log(`${p.name} builds ${g.card(h!.id).title} on ${x.name}`, p);
      return null;
    }
    case 'unworks': {
      if (!waiting) return 'Not right now';
      if (!d?.works || d.owner !== pid) return 'Nothing to sell here';
      const c = g.card(d.works.id);
      if (c.fx.some((f) => f.op === 'slums')) return `${c.title} cannot be removed`;
      d.works = undefined;
      g.toPile('works', c.id);
      g.gain(p, g.worksPrice(c, x) / 2, `Sold: ${c.title}`);
      g.log(`${p.name} sells ${c.title} on ${x.name}`, p);
      return null;
    }
    case 'transit': {
      if (!myTurn) return 'You can build on your own turn';
      if (!d || d.owner !== pid || !TRANSIT.includes(x.type) || d.bldg || d.mort) return 'Not possible here';
      if (g.event('noBuild', p)) return 'Construction Holiday: nothing can be built';
      const n = transitCost(g, p, a.space);
      if (p.cash < n) return `You need ${usd(n)}`;
      d.bldg = true;
      pay(n, `Transit building on ${x.name}`);
      g.log(`${p.name} upgrades ${x.name}`, p);
      return null;
    }
    case 'untransit': {
      if (!waiting || !d?.bldg || d.owner !== pid) return 'Nothing to sell here';
      d.bldg = false;
      g.gain(p, g.R(x.type + 'Building') / 2, `Sold: building on ${x.name}`);
      return null;
    }
    case 'mortgage': {
      if (!waiting) return 'Not right now';
      if (!d || d.owner !== pid || d.mort) return 'Not possible';
      if (d.houses || d.bldg) return 'Sell the buildings first';
      d.mort = true;
      g.gain(p, N(x.price) / 2, `Mortgage: ${x.name}`);
      g.log(`${p.name} mortgages ${x.name}`, p);
      return null;
    }
    case 'unmortgage': {
      if (!waiting) return 'Not right now';
      if (!d || d.owner !== pid || !d.mort) return 'Not possible';
      const n = Math.round(N(x.price) / 2 * (g.emps(p, 'noFee').length ? 1 : 1 + g.R('mortgageFee') / 100));
      if (p.cash < n) return `You need ${usd(n)}`;
      d.mort = false;
      pay(n, `Mortgage lifted: ${x.name}`);
      g.log(`${p.name} lifts the mortgage on ${x.name}`, p);
      return null;
    }
    case 'loan': case 'unloan': {
      const st = g.stock(a.stock);
      if (!waiting || !st) return 'Not right now';
      const n = st.par / 2, on = N(p.loans[st.id]);
      if (a.a === 'loan') { if (g.shares(p, st.id) <= 0) return 'No free share'; p.loans[st.id] = on + 1; g.gain(p, n, `Loan on ${st.name}`); return null; }
      if (!on) return 'No loan'; if (p.cash < n) return `You need ${usd(n)}`;
      p.loans[st.id] = on - 1; pay(n, `Loan repaid: ${st.name}`);
      return null;
    }
    case 'interrupt': {
      const h = g.held(p, 'interrupt')[0];
      if (!h || s.turn === pid || s.phase === 'start' || !s.dice) return 'You can interrupt another player after the dice are rolled';
      if (g.t.interrupt) return 'The turn is already being interrupted';
      g.discard(p, h);
      g.played(p, h);
      g.t.interrupt = pid;
      g.force('interrupt');
      return null;
    }
    case 'offer': {
      const to = g.P(a.to);
      if (!to || to.out || to === p) return 'Whom?';
      const t: Trade = { id: g.uid(), from: pid, to: a.to, give: clean(a.give), get: clean(a.get), note: String(a.note ?? '').slice(0, 200) || undefined };
      const err = tradeError(g, t);
      if (err) return err;
      s.trades = s.trades.filter((y) => y.from !== pid || y.to !== a.to);
      s.trades.push(t);
      g.log(`${p.name} offers ${to.name} a trade`, p);
      return null;
    }
    case 'cancel': case 'decline': {
      const t = s.trades.find((y) => y.id === a.id && (y.from === pid || y.to === pid));
      if (!t) return 'The offer is gone';
      s.trades.splice(s.trades.indexOf(t), 1);
      if (t.to === pid) g.log(`${p.name} declines the trade with ${g.P(t.from).name}`, p);
      return null;
    }
    case 'accept': {
      const t = s.trades.find((y) => y.id === a.id && y.to === pid);
      if (!t) return 'The offer is gone';
      const err = tradeError(g, t);
      if (err) return err;
      const from = g.P(t.from);
      move(g, from, p, t.give); move(g, p, from, t.get);
      s.trades = s.trades.filter((y) => y !== t && !tradeError(g, y));
      g.emit({ t: 'banner', title: `${from.name} and ${p.name} have a deal`, p: from.id });
      g.log(`${from.name} gives ${words(g, t.give)}; ${p.name} gives ${words(g, t.get)}`, p, 'go');
      return null;
    }
  }
  return 'Unknown action';
}

const ids = (l: unknown) => (Array.isArray(l) ? [...new Set(l.map(Number).filter(Number.isFinite))] : []);
function clean(o: any): Offer {
  return { cash: Math.max(0, Math.floor(N(o?.cash))), props: Array.isArray(o?.props) ? [...new Set(o.props.map(String))] as string[] : [], hand: ids(o?.hand), vouchers: ids(o?.vouchers), roll3: ids(o?.roll3), emps: ids(o?.emps), works: ids(o?.works), stocks: Object.fromEntries(Object.entries(o?.stocks ?? {}).map(([k, v]) => [k, Math.max(0, Math.floor(N(v)))]).filter(([, v]) => v)) };
}
const SLOTS: [keyof Offer, DeckId][] = [['hand', 'chance'], ['vouchers', 'travel'], ['roll3', 'roll3'], ['emps', 'emp'], ['works', 'works']];

function tradeError(g: Game, t: Trade): string | null {
  const empty = (o: Offer) => !o.cash && !o.props.length && !SLOTS.some(([k]) => (o[k] as number[]).length) && !Object.keys(o.stocks).length;
  if (empty(t.give) && empty(t.get)) return 'The offer is empty';
  for (const [who, o] of [[t.from, t.give], [t.to, t.get]] as const) {
    const p = g.P(who);
    if (!p || p.out) return 'This player is gone';
    if (p.cash < o.cash) return `${p.name} does not have ${usd(o.cash)}`;
    for (const id of o.props) {
      const d = g.s.deeds[id];
      if (!d || d.owner !== who) return `${p.name} does not own ${g.name(id)}`;
      if (d.houses && !g.yes('tradeBuilt')) return `Sell the houses on ${g.name(id)} first`;
    }
    for (const [k, deck] of SLOTS) for (const uid of o[k] as number[]) {
      const h = g.slot(p, deck).find((y) => y.uid === uid);
      if (!h) return `${p.name} no longer has one of the cards`;
      if (!g.card(h.id).tradable) return 'One of these cards cannot be traded';
    }
    for (const [k, n] of Object.entries(o.stocks)) if (g.shares(p, k) < n) return `${p.name} does not have ${n} free shares`;
    if (Object.keys(o.stocks).length && g.event('noStocks')) return 'Public Holiday: shares cannot be traded';
    const o2 = g.P(who === t.from ? t.to : t.from), get = (who === t.from ? t.get : t.give).vouchers.length;
    if (o2.vouchers.length - get + o.vouchers.length > Math.max(g.R('maxVouchers'), o2.vouchers.length)) return `${o2.name} cannot hold that many travel vouchers`;
  }
  return null;
}
function move(g: Game, a: Player, b: Player, o: Offer) {
  a.cash -= o.cash; b.cash += o.cash;
  if (o.cash) g.emit({ t: 'money', from: a.id, to: b.id, amount: o.cash, why: 'Trade' });
  for (const id of o.props) g.s.deeds[id].owner = b.id;
  for (const [k, deck] of SLOTS) for (const uid of o[k] as number[]) { const l = g.slot(a, deck), i = l.findIndex((h) => h.uid === uid); if (i >= 0) g.slot(b, deck).push(...l.splice(i, 1)); }
  for (const [k, n] of Object.entries(o.stocks)) { a.stocks[k] -= n; b.stocks[k] = N(b.stocks[k]) + n; }
}
function words(g: Game, o: Offer): string {
  const n = SLOTS.reduce((a, [k]) => a + (o[k] as number[]).length, 0), sh = Object.entries(o.stocks).map(([k, v]) => `${v} ${g.stock(k)?.name}`);
  return [o.cash ? usd(o.cash) : '', ...o.props.map((id) => g.name(id)), n ? `${n} card${n > 1 ? 's' : ''}` : '', ...sh].filter(Boolean).join(', ') || 'nothing';
}

/** table tools of the host: put anything right by hand */
function tool(g: Game, a: any): string | null {
  const s = g.s, p = g.P(a.p), d = s.deeds[a.space];
  const say = (t: string) => { g.log(`Host: ${t}`, p, 'host'); return null; };
  switch (a.tool) {
    case 'cash': if (!p) return 'Which player?'; p.cash = Math.max(0, p.cash + Math.round(N(a.n))); return say(`${p.name} ${N(a.n) < 0 ? 'loses' : 'gets'} ${usd(Math.abs(N(a.n)))}`);
    case 'pool': s.pool = Math.max(0, Math.round(N(a.n))); return say(`the Pool is now ${usd(s.pool)}`);
    case 'invest': if (!p) return 'Which player?'; p.invest = Math.max(0, Math.round(N(a.n))); return say(`${p.name}'s investment is now ${usd(p.invest)}`);
    case 'move': if (!p || !g.on.has(a.space)) return 'Where to?'; p.jail = 0; g.jump(p, a.space); return say(`${p.name} is moved to ${g.name(a.space)}`);
    case 'jail': if (!p) return 'Which player?'; p.jail = p.jail ? 0 : 1; if (p.jail) g.jump(p, g.c.spaces.find((x) => x.type === 'jail')!.id); return say(`${p.name} is ${p.jail ? 'sent to' : 'let out of'} jail`);
    case 'owner': if (!d) return 'Which property?'; d.owner = p && !p.out ? p.id : null; if (!d.owner) { if (d.works) g.toPile('works', d.works.id); s.deeds[a.space] = { owner: null, houses: 0, mort: false }; } return say(`${g.name(a.space)} now belongs to ${p?.name ?? 'the bank'}`);
    case 'houses': if (!d || g.sp(a.space).type !== 'prop') return 'Which property?'; d.houses = Math.max(0, Math.min(6, Math.round(N(a.n)))); return say(`${g.name(a.space)} is set to building level ${d.houses}`);
    case 'mort': if (!d) return 'Which property?'; d.mort = !d.mort; return say(`${g.name(a.space)} is ${d.mort ? 'mortgaged' : 'no longer mortgaged'}`);
    case 'give': {
      if (!p) return 'Which player?';
      const c = g.cards.get(a.card), deck = (Object.keys(g.c.decks) as DeckId[]).find((k) => g.c.decks[k].some((y) => y.id === a.card));
      if (!c || !deck || deck === 'global') return 'Which card?';
      const k = s.piles[deck], l = k.draw.includes(c.id) ? k.draw : k.out.includes(c.id) ? k.out : null;
      if (l) l.splice(l.indexOf(c.id), 1);
      g.slot(p, deck).push({ uid: g.uid(), id: c.id, deck, extra: l ? undefined : true });
      return say(`${p.name} gets ${c.title}`);
    }
    case 'take': {
      if (!p) return 'Which player?';
      for (const deck of ['chance', 'travel', 'roll3', 'emp', 'works'] as DeckId[]) { const h = g.slot(p, deck).find((y) => y.uid === a.uid); if (h) { g.discard(p, h); return say(`${p.name} loses ${g.card(h.id).title}`); } }
      const c = p.court.find((y) => y.uid === a.uid);
      if (c) { g.dropCourt(p, c); return say(`${p.name}'s court fees "${c.title}" are removed`); }
      return 'Which card?';
    }
    case 'event': { const e = s.events.find((y) => y.uid === a.uid); if (!e) return 'Which event?'; s.events.splice(s.events.indexOf(e), 1); g.toPile('global', e.id); return say(`the event "${g.card(e.id).title}" ends`); }
    case 'refill': { const deck = a.deck as DeckId; if (!s.piles[deck]?.out.length) return 'There are no used cards'; g.refill(deck); return null; }
    case 'skip': if (!p) return 'Which player?'; p.skip = Math.max(0, Math.round(N(a.n))); return say(`${p.name} skips ${p.skip} turns`);
    case 'out': if (!p) return 'Which player?'; g.bankrupt(p, null); return null;
    case 'end': g.finish([...g.alive].sort((x, y) => g.worth(y) - g.worth(x))[0] ?? null, 'the host ended the game, highest net worth'); return null;
  }
  return 'Unknown tool';
}
