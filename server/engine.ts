import type { Card, Content, Court, DeckId, Deed, Ev, Fx, Held, Opt, Player, Prompt, Roll, Space, State, Track } from '../shared/types.ts';
import { runFx, harmful, selfOnly, runGlobal } from './fx.ts';
import { act as manageAct } from './manage.ts';

/** The rules run as generators: they yield questions to players and continue with the answers. Everything is
 *  deterministic (own random generator in the state), so a game can be restored by replaying the answers. */
export type Gen<T = void> = Generator<Prompt[], T, any[]>;

export class EndTurn { constructor(public why = '') {} }

/** how a movement came about */
export interface Move {
  how: 'roll' | 'bonus' | 'card' | 'voucher' | 'direct';
  odd?: boolean; // for transit stations and Pay Day
  roll?: number;
  max?: boolean; // pay corners give their highest amount
  noRent?: boolean;
  noBuy?: boolean;
  mult?: number;
  dice?: number; // rent = dice x roll
  price?: number; // percent of the price
  cap?: number;
  extraInvest?: number;
  white?: number[];
  split?: number;
  half?: boolean;
}

export const TRANSIT = ['rail', 'cab', 'harbor', 'airport'];
export const OWNABLE = ['prop', ...TRANSIT, 'utility'];
export const CORNERS = ['go', 'payday', 'bonus', 'cruise', 'investment'];
export const DECK_NAME: Record<DeckId, string> = { chance: 'Chance', cc: 'Community Chest', shen: 'Shenanigans', shady: 'Shady Business', global: 'Global Event', works: 'Public Works', emp: 'Employee', travel: 'Travel Voucher', roll3: 'Roll 3' };
export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const list = (s: unknown) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
export type Seat = { id: string; name: string; token: string; color: string; bot?: boolean };

/** how a travel voucher went: never mind, done, done with another turn */
type Trip = 'no' | 'done' | 'again';
const freshTurn = () => ({ extra: 0, fewer: 0, loaded: 0, vouchers: 0, again: 0, redraw: false, interrupt: null as string | null, bonusUsed: false, rev: false });

export class Game {
  s: State;
  c: Content;
  ev: Ev[] = [];
  open: Prompt[] = [];
  private answers = new Map<number, any>();
  private gen: Gen | null = null;
  private fresh = new Map<number, () => Opt[]>();
  private trail: { p: string; path: string[]; tracks: string[] } | null = null;
  onTurn: (() => void) | null = null;

  spaces = new Map<string, Space>();
  tracks = new Map<string, Track>();
  cards = new Map<string, Card>();
  private groups = new Map<string, Space[]>();
  on = new Map<string, string[]>(); // space -> its tracks (two for transit stations)
  /** values that only live during a turn */
  t = freshTurn();

  constructor(content: Content, state: State) {
    this.c = content;
    this.s = state;
    this.index();
  }

  index() {
    this.spaces = new Map(this.c.spaces.map((x) => [x.id, x]));
    this.tracks = new Map(this.c.tracks.map((x) => [x.id, x]));
    this.cards = new Map(Object.values(this.c.decks).flat().map((x) => [x.id, x]));
    this.groups = new Map();
    for (const x of this.c.spaces) if (x.type === 'prop' && x.group) this.groups.set(x.group, [...(this.groups.get(x.group) ?? []), x]);
    this.on = new Map();
    for (const t of this.c.tracks) for (const id of t.spaces) this.on.set(id, [...(this.on.get(id) ?? []), t.id]);
  }

  static create(content: Content, who: Seat[], seed: number, id: string): Game {
    const s: State = {
      id, started: 0, seed, uid: 1, turnNo: 0, round: 1, players: [], turn: '', phase: '', pool: Number(content.rules.pool), deeds: {}, piles: {} as State['piles'], removed: [],
      events: [], divMods: [], bank: {}, trades: [], dir: 1,
    };
    const g = new Game(content, s);
    for (const deck of Object.keys(content.decks) as DeckId[]) s.piles[deck] = { draw: g.shuffle(content.decks[deck].flatMap((c) => Array(Math.max(0, c.n)).fill(c.id) as string[])), out: [] };
    for (const x of content.spaces) if (OWNABLE.includes(x.type)) s.deeds[x.id] = { owner: null, houses: 0, mort: false };
    for (const x of content.stocks) s.bank[x.id] = x.shares;
    const r = content.rules;
    const cash = Number(who.length <= 2 ? r.cash2 : who.length === 3 ? r.cash3 : who.length === 4 ? r.cash4 : r.cash);
    const start = content.spaces.find((x) => x.type === 'go')?.id ?? content.tracks[0].spaces[0];
    s.players = g.shuffle([...who]).map((w) => ({
      ...w, cash, pos: start, track: g.on.get(start)![0], invest: 0, hand: [], vouchers: [], roll3: [], emps: [], works: [], court: [], stocks: {}, loans: {}, jail: 0, skip: 0, start: r.startCorner === 'choice',
      stats: { rentPaid: 0, rentGot: 0, rolls: 0, jail: 0 },
    }));
    for (const p of s.players) {
      for (let i = 0; i < Number(r.startVouchers); i++) g.take(p, 'travel');
      for (let i = 0; i < Number(r.startRoll3); i++) g.take(p, 'roll3');
      for (let i = 0; i < Number(r.startEmployees); i++) g.take(p, 'emp');
    }
    s.turn = s.players[0].id;
    return g;
  }

  // ------------------------------------------------------------ running
  begin() {
    this.gen = this.main();
    this.step(undefined);
  }
  private step(v: any) {
    const r = this.gen!.next(v);
    this.flush();
    this.open = r.done ? [] : r.value;
    this.answers.clear();
  }
  /** returns an error text or null */
  answer(pid: string, id: number, v: any): string | null {
    const q = this.open.find((x) => x.id === id && x.p === pid);
    if (!q) return 'This question is no longer open';
    if (this.answers.has(id)) return 'Already answered';
    const a = this.check(q, v);
    if (a === undefined) return 'Not possible right now';
    this.answers.set(id, a);
    if (this.open.every((x) => this.answers.has(x.id))) this.step(this.open.map((x) => this.answers.get(x.id)));
    return null;
  }
  answered(id: number) { return this.answers.has(id); }

  private check(q: Prompt, v: any): any {
    if (q.kind === 'number' || q.kind === 'bid') {
      const n = Math.floor(Number(v));
      return !Number.isFinite(n) || n < (q.min ?? 0) || n > (q.max ?? Infinity) ? undefined : n;
    }
    if (q.kind === 'space') return q.spaces!.includes(v) || q.opts?.some((o) => o.id === v) ? v : undefined;
    if (q.kind === 'debt') return v === 'pay' ? (this.P(q.p).cash >= q.amount! ? 'pay' : undefined) : v === 'bankrupt' ? v : undefined;
    const o = q.opts!.find((x) => x.id === v);
    return o && !o.off ? v : undefined;
  }

  /** an action outside of the questions: building, mortgages, trades, table tools */
  act(pid: string, a: any): string | null {
    const err = manageAct(this, pid, a);
    if (!err) this.refresh();
    return err;
  }
  refresh() {
    this.flush();
    for (const q of this.open) { const f = this.fresh.get(q.id); if (f) q.opts = f(); }
  }
  /** answers the open turn menu from outside (interruption card) */
  force(v: string) {
    if (this.open.length === 1 && this.open[0].kind === 'turn') this.step([v]);
  }

  // ------------------------------------------------------------ basics
  rnd() {
    let a = (this.s.seed = (this.s.seed + 0x6d2b79f5) | 0);
    a = Math.imul(a ^ (a >>> 15), 1 | a);
    a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  }
  die() { return 1 + Math.floor(this.rnd() * 6); }
  shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  uid() { return this.s.uid++; }
  R(k: string) { return Number(this.c.rules[k]); }
  yes(k: string) { return this.c.rules[k] === true; }
  P(id: string): Player { return this.s.players.find((p) => p.id === id)!; }
  get cur() { return this.P(this.s.turn); }
  get alive() { return this.s.players.filter((p) => !p.out); }
  /** everybody else in turn order after p; the first one is "the player to the left" */
  others(p: Player) {
    const l = this.s.players, i = l.indexOf(p);
    return Array.from({ length: l.length - 1 }, (_, k) => l[(i + (k + 1) * this.s.dir + l.length * 2) % l.length]).filter((q) => !q.out);
  }
  order(p: Player) { return p.out ? this.others(p) : [p, ...this.others(p)]; }
  sp(id: string) { return this.spaces.get(id)!; }
  card(id: string): Card { return this.cards.get(id) ?? { id, title: id, text: '', n: 0, use: 'now', fx: [] }; }
  cardOf(h: Held) { return this.card(h.copy ?? h.id); }
  name(id: string) { return this.sp(id)?.name ?? id; }

  emit(e: Ev) { this.flush(); this.ev.push(e); }
  flush() {
    const t = this.trail;
    if (!t) return;
    this.trail = null;
    this.ev.push({ t: 'move', p: t.p, path: t.path, tracks: t.tracks });
  }
  log(text: string, p?: Player | null, tone?: string) { this.emit({ t: 'log', text, p: p?.id, tone }); }
  played(p: Player, h: Held, act = 'plays') {
    this.emit({ t: 'card', p: p.id, deck: h.deck, id: h.id, act });
    if (act === 'plays') this.log(`${p.name} plays ${this.card(h.id).title}`, p);
  }

  *ask(q: Omit<Prompt, 'id'>, fresh?: () => Opt[]): Gen<any> {
    this.flush();
    if (this.s.over) throw new EndTurn('over');
    const id = this.uid();
    if (fresh) { q.opts = fresh(); this.fresh.clear(); this.fresh.set(id, fresh); }
    if (this.P(q.p).out) return q.def ?? q.opts?.[0]?.id ?? 0;
    const [a] = yield [{ ...q, id }];
    return a;
  }
  *askAll(qs: Omit<Prompt, 'id'>[]): Gen<any[]> {
    this.flush();
    if (this.s.over) throw new EndTurn('over');
    if (!qs.length) return [];
    return yield qs.map((q) => ({ ...q, id: this.uid() }));
  }
  *yesNo(p: Player, title: string, text: string, yes: string, no: string, x: Partial<Prompt> = {}): Gen<boolean> {
    return (yield* this.ask({ p: p.id, kind: 'pick', title, text, opts: [{ id: 'y', label: yes, tone: 'go' }, { id: 'n', label: no }], def: 'n', ...x })) === 'y';
  }
  /** offers a kept card to its owner in a reaction window; true = used (and discarded) */
  *react(p: Player, h: Held, title: string, text: string, yes: string, no: string, x: Partial<Prompt> = {}): Gen<boolean> {
    if (!(yield* this.yesNo(p, title, text, yes, no, { card: { deck: h.deck, id: h.id }, secs: this.R('reactSecs'), ...x }))) return false;
    this.discard(p, h);
    this.played(p, h);
    return true;
  }
  *pickPlayer(p: Player, title: string, text: string, who = this.others(p)): Gen<Player | null> {
    if (!who.length) return null;
    if (who.length === 1) return who[0];
    const id = yield* this.ask({ p: p.id, kind: 'pick', title, text, opts: who.map((q) => ({ id: q.id, label: q.name, player: q.id, sub: usd(q.cash) })), def: who[0].id });
    return this.P(id);
  }
  *pickSpace(p: Player, title: string, text: string, spaces: string[], opts?: Opt[], card?: Prompt['card']): Gen<string | null> {
    if (!spaces.length) return null;
    const v = yield* this.ask({ p: p.id, kind: 'space', title, text, spaces, opts, def: opts?.[0]?.id ?? spaces[0], card });
    return this.spaces.has(v) ? v : null;
  }

  // ------------------------------------------------------------ money
  gain(p: Player, amount: number, why: string, from: Player | 'pool' | null = null) {
    amount = Math.round(amount);
    if (amount <= 0 || p.out) return 0;
    if (from === 'pool') { amount = Math.min(amount, this.s.pool); this.s.pool -= amount; if (!amount) return 0; }
    p.cash += amount;
    this.emit({ t: 'money', from: from === 'pool' ? 'pool' : from?.id ?? null, to: p.id, amount, why });
    return amount;
  }
  /** takes money from a player, who has to sell, mortgage or give up if it is not there. Returns what was paid */
  *charge(p: Player, amount: number, to: Player | 'bank' | 'pool', why: string): Gen<number> {
    amount = Math.round(amount);
    if (amount <= 0 || p.out) return 0;
    const heart = this.held(p, 'losing')[0];
    if (heart && amount >= this.R('heartMin') && (yield* this.yesNo(p, `You are about to lose ${usd(amount)}`, why, 'Fake my death', 'Pay', { card: { deck: heart.deck, id: heart.id } }))) {
      this.discard(p, heart);
      this.played(p, heart);
      return 0;
    }
    while (p.cash < amount) {
      const a = yield* this.ask({ p: p.id, kind: 'debt', title: `You owe ${usd(amount)}`, text: why, amount, to: typeof to === 'string' ? to : to.id, def: 'bankrupt' });
      if (a === 'bankrupt') { this.bankrupt(p, typeof to === 'string' ? null : to); if (p.id === this.s.turn) throw new EndTurn('bankrupt'); return 0; }
    }
    p.cash -= amount;
    if (to === 'pool') this.s.pool += amount;
    else if (to !== 'bank') to.cash += amount;
    this.emit({ t: 'money', from: p.id, to: to === 'pool' ? 'pool' : to === 'bank' ? null : to.id, amount, why });
    return amount;
  }

  bankrupt(p: Player, to: Player | null) {
    p.out = true;
    if (to?.out) to = null;
    this.emit({ t: 'banner', title: `${p.name} is bankrupt`, text: to ? `Everything goes to ${to.name}` : 'Everything goes back to the bank', p: p.id, tone: 'bad' });
    if (to) to.cash += p.cash;
    p.cash = 0;
    for (const id of Object.keys(this.s.deeds)) {
      const d = this.s.deeds[id];
      if (d.owner !== p.id) continue;
      d.houses = 0;
      if (to) d.owner = to.id;
      else { if (d.works) this.toPile('works', d.works.id); this.s.deeds[id] = { owner: null, houses: 0, mort: false }; }
    }
    for (const [k, n] of Object.entries(p.stocks)) if (to) { to.stocks[k] = (to.stocks[k] ?? 0) + n; to.loans[k] = (to.loans[k] ?? 0) + (p.loans[k] ?? 0); } else this.s.bank[k] += n;
    for (const h of [...p.hand, ...p.vouchers, ...p.roll3, ...p.works, ...p.emps, ...p.court.flatMap((c) => (c.card ? [c.card] : []))]) if (!h.extra) this.toPile(h.deck, h.id);
    p.stocks = {}; p.loans = {}; p.hand = []; p.vouchers = []; p.roll3 = []; p.works = []; p.emps = []; p.court = []; p.invest = 0; p.squat = undefined; p.jail = 0;
    this.s.trades = this.s.trades.filter((t) => t.from !== p.id && t.to !== p.id);
    this.checkOver();
  }
  worth(p: Player) {
    let n = p.cash + p.invest;
    for (const id of this.props(p)) {
      const d = this.s.deeds[id], x = this.sp(id);
      n += (d.mort ? 0.5 : 1) * (x.price ?? 0) + d.houses * (x.house ?? 0) + (d.bldg ? this.R(x.type + 'Building') : 0) + (d.works ? this.worksPrice(this.card(d.works.id), x) : 0);
    }
    for (const x of this.c.stocks) n += (p.stocks[x.id] ?? 0) * x.par - (p.loans[x.id] ?? 0) * (x.par / 2);
    return Math.round(n);
  }
  checkOver() {
    const left = this.alive;
    if (this.s.over) return;
    if (left.length <= 1) this.finish(left[0] ?? null, 'last one standing');
    else if (this.yes('endFirst')) this.finish([...left].sort((a, b) => this.worth(b) - this.worth(a))[0], 'highest net worth at the first bankruptcy');
  }
  finish(w: Player | null, why: string) {
    this.s.over = { winner: w?.id ?? null, why };
    this.emit({ t: 'banner', title: w ? `${w.name} wins!` : 'Game over', text: why, p: w?.id, tone: 'go' });
  }

  // ------------------------------------------------------------ cards and piles
  toPile(deck: DeckId, id: string) {
    if (!this.cards.has(id)) return;
    if (deck === 'works' || deck === 'emp') { this.s.piles[deck].draw.push(id); this.shuffle(this.s.piles[deck].draw); } else this.s.piles[deck].out.push(id);
  }
  pull(deck: DeckId): string | null {
    const p = this.s.piles[deck];
    p.draw = p.draw.filter((x) => this.cards.has(x));
    if (!p.draw.length) this.refill(deck);
    const id = p.draw.pop() ?? null;
    if (!p.draw.length) this.refill(deck);
    return id;
  }
  /** the used cards are shuffled and lie under what is left of the deck */
  refill(deck: DeckId): number {
    const p = this.s.piles[deck], l = this.shuffle(p.out.filter((x) => this.cards.has(x))), n = l.length, empty = !p.draw.length;
    if (!n) return 0;
    p.draw = [...l, ...p.draw]; p.out = [];
    this.log(`${empty ? `The ${DECK_NAME[deck]} deck is empty. Its` : `${DECK_NAME[deck]}: the`} ${n} used ${n === 1 ? 'card is' : 'cards are'} shuffled in`);
    return n;
  }
  slot(p: Player, deck: DeckId): Held[] { return deck === 'travel' ? p.vouchers : deck === 'roll3' ? p.roll3 : deck === 'emp' ? p.emps : deck === 'works' ? p.works : p.hand; }
  /** quiet draw into the hand */
  take(p: Player, deck: DeckId): Held | null {
    const id = this.pull(deck);
    if (!id) return null;
    const h: Held = { uid: this.uid(), id, deck };
    this.slot(p, deck).push(h);
    return h;
  }
  discard(p: Player, h: Held) {
    const l = this.slot(p, h.deck), i = l.findIndex((x) => x.uid === h.uid);
    if (i >= 0) l.splice(i, 1);
    if (!h.extra) this.toPile(h.deck, h.id);
  }
  held(p: Player, use: string) { return p.hand.filter((h) => this.card(h.id).use === use); }

  /** "draw a voucher / employee / works / Roll 3 card" with everything that hangs on it */
  *drawTo(p: Player, deck: 'travel' | 'roll3' | 'emp' | 'works', n = 1, why = ''): Gen<number> {
    let got = 0;
    if (deck === 'travel') for (const e of this.emps(p, 'voucherPlus')) if (p.vouchers.length + n < this.R('maxVouchers') && this.s.piles.travel.draw.length > n && (yield* this.useEmp(p, e, 'Draw one more travel voucher?'))) n++;
    for (let i = 0; i < n; i++) {
      if (deck === 'travel' && p.vouchers.length >= this.R('maxVouchers')) { this.log(`${p.name} already holds ${this.R('maxVouchers')} travel vouchers`, p); break; }
      const h = this.take(p, deck);
      if (!h) { this.log(`No ${DECK_NAME[deck]} cards left`); break; }
      got++;
      this.played(p, h, 'gets');
      this.log(`${p.name} gets ${DECK_NAME[deck]}: ${this.card(h.id).title}${why ? ` (${why})` : ''}`, p);
      if (deck === 'emp') {
        for (const w of this.worksBy('hireCut')) this.gain(w.owner, w.fx.amount, w.c.title);
        yield* this.hired(p, h);
      }
    }
    return got;
  }
  /** Stunt Double */
  *hired(p: Player, h: Held): Gen {
    const copies = (id: string) => this.card(id).fx.some((f) => f.op === 'copy');
    if (!copies(h.id)) return;
    const ids = [...new Set(this.s.players.flatMap((q) => q.emps.filter((e) => e.uid !== h.uid && !copies(e.id)).map((e) => e.id)))];
    if (!ids.length) return;
    const v = yield* this.ask({ p: p.id, kind: 'pick', title: `${this.card(h.id).title}: who to copy?`, opts: [...ids.map((id) => this.cardOpt('emp', id)), { id: '-', label: 'Nobody' }], def: '-' });
    if (v !== '-') { h.copy = v; this.log(`${p.name}'s ${this.card(h.id).title} copies ${this.card(v).title}`, p); }
  }

  /** draws from any deck and resolves the card */
  *drawCard(p: Player, deck: DeckId): Gen {
    if (deck === 'travel' || deck === 'roll3' || deck === 'emp' || deck === 'works') { yield* this.drawTo(p, deck); return; }
    if (deck === 'global') { yield* this.drawGlobal(p); return; }
    const ids: string[] = [];
    for (let i = 0; i < (this.event('doubleDraw', p) ? 2 : 1); i++) { const id = this.pull(deck); if (id) ids.push(id); }
    for (const e of this.emps(p, 'drawTwo')) {
      if (!ids.length || !(yield* this.useEmp(p, e, `Draw one more ${DECK_NAME[deck]} card, look at them and put one back?`))) continue;
      const x = this.pull(deck);
      if (!x) break;
      ids.push(x);
      const back = +(yield* this.ask({ p: p.id, kind: 'pick', title: 'Which card goes back on top?', opts: ids.map((id, i) => this.cardOpt(deck, id, String(i))), def: '0' }));
      this.s.piles[deck].draw.push(...ids.splice(back, 1));
      break;
    }
    while (ids.length) {
      const i = ids.length > 1 ? +(yield* this.ask({ p: p.id, kind: 'pick', title: 'Which card first?', opts: ids.map((id, k) => this.cardOpt(deck, id, String(k))), def: '0' })) : 0;
      const [id] = ids.splice(i, 1);
      yield* this.play(p, deck, id);
    }
  }
  cardOpt(deck: DeckId, id: string, key = id): Opt { const c = this.card(id); return { id: key, label: c.title, sub: c.text, card: { deck, id } }; }

  /** a drawn card takes effect or goes to the hand */
  *play(p: Player, deck: DeckId, id: string): Gen {
    const c = this.card(id);
    const held: Held = { uid: this.uid(), id, deck };
    if (c.use !== 'now' && this.yes('secretCards')) {
      this.emit({ t: 'card', p: p.id, deck, id, act: 'draws', only: p.id });
      this.emit({ t: 'log', text: `${p.name} draws ${DECK_NAME[deck]}: ${c.title}`, p: p.id, only: p.id });
      this.emit({ t: 'log', text: `${p.name} draws ${DECK_NAME[deck]} and keeps the card`, p: p.id, but: p.id });
    } else {
      this.played(p, held, 'draws');
      this.log(`${p.name} draws ${DECK_NAME[deck]}: ${c.title}`, p);
    }
    const q = !this.t.redraw && this.worksOf(p, 'redraw')[0];
    if (q && p.cash >= q.fx.cost && (yield* this.yesNo(p, c.title, `${q.c.title}: pay ${usd(q.fx.cost)} to draw another card instead?`, `Pay ${usd(q.fx.cost)}`, 'Keep it', { card: { deck, id } }))) {
      this.t.redraw = true;
      yield* this.charge(p, q.fx.cost, 'bank', q.c.title);
      this.toPile(deck, id);
      const x = this.pull(deck);
      if (x) yield* this.play(p, deck, x);
      return;
    }
    if (c.use !== 'now') {
      p.hand.push(held);
      yield* this.ask({ p: p.id, kind: 'pick', title: c.title, text: c.text, card: { deck, id }, opts: [{ id: 'ok', label: 'Keep it', tone: 'go' }], def: 'ok' });
      return;
    }
    const bad = harmful(c);
    const no = bad ? this.held(p, 'no')[0] : undefined;
    const a = yield* this.ask({ p: p.id, kind: 'pick', title: c.title, text: c.text, card: { deck, id }, opts: [{ id: 'ok', label: 'OK', tone: 'go' }, ...(no ? [{ id: 'no', label: 'Just say NO!', tone: 'bad' as const }] : [])], def: 'ok' });
    if (a === 'no' && (yield* this.sayNo(p, no!, null))) { this.toPile(deck, id); return; }
    if (p.safe && bad) { this.log(`${p.name} is safe in the FBI Safehouse`, p); this.toPile(deck, id); return; }
    // cards with court fees stay with a player, everything else is discarded right away
    const stays = c.fx.some((f) => f.op === 'court' || f.court);
    if (!stays) this.toPile(deck, id);
    const all = this.event('oneForAll', p) && selfOnly(c) ? this.order(p).filter((x) => !x.jail || x === p) : [p];
    for (const x of all) if (!x.out) yield* runFx(this, x, c, held);
    if (stays && !this.s.players.some((x) => x.court.some((k) => k.card?.uid === held.uid))) this.toPile(deck, id);
  }

  /** p uses a NO; others may cancel it. true = the NO works */
  *sayNo(p: Player, h: Held, against: Player | null): Gen<boolean> {
    this.discard(p, h);
    this.played(p, h);
    for (const q of this.others(p)) {
      const y = this.held(q, 'yes')[0];
      if (y && (yield* this.react(q, y, `${p.name} says NO!`, 'Cancel it?', 'Say YES!', 'Let it be'))) return false;
    }
    const n = against && this.held(against, 'no')[0];
    if (n && (yield* this.yesNo(against, `${p.name} says NO!`, 'Cancel it with your own NO?', 'Say NO!', 'Let it be', { secs: this.R('reactSecs'), card: { deck: n.deck, id: n.id } }))) return !(yield* this.sayNo(against, n, p));
    return true;
  }
  /** can the target stop something that is played against them alone? true = blocked */
  *blocked(by: Player, target: Player, what: string): Gen<boolean> {
    if (target.safe) { this.log(`${target.name} is safe in the FBI Safehouse`, target); return true; }
    const n = this.held(target, 'no')[0];
    if (!n || !(yield* this.yesNo(target, `${by.name} plays ${what} against you`, '', 'Just say NO!', 'Let it happen', { secs: this.R('reactSecs'), card: { deck: n.deck, id: n.id } }))) return false;
    return yield* this.sayNo(target, n, by);
  }

  // ------------------------------------------------------------ employees and buildings
  /** active employees with a given ability */
  emps(p: Player, op: string): { h: Held; c: Card; fx: Fx }[] {
    if (op !== 'union' && !p.emps.some((h) => this.cardOf(h).fx.some((f) => f.op === 'union'))) {
      if (this.event('noEmployees', p) || (p.jail && op !== 'noBail')) return [];
    }
    return p.emps.flatMap((h) => { const c = this.cardOf(h); return c.fx.filter((f) => f.op === op).map((fx) => ({ h, c, fx })); });
  }
  /** a copied employee without salary only brings half */
  empN(p: Player, op: string, key = 'amount') { return this.emps(p, op).reduce((a, e) => a + Number(e.fx[key]) * (e.h.copy && !Number(e.c.cost) ? 0.5 : 1), 0); }
  salary(p: Player, e: { h: Held; c: Card }) { return Number(e.c.cost || 0) * (e.h.copy ? 2 : 1) * (this.eventFx('salary', p)?.mult ?? 1); }
  *useEmp(p: Player, e: { h: Held; c: Card }, question: string): Gen<boolean> {
    const n = this.salary(p, e);
    if (p.cash < n || !(yield* this.yesNo(p, e.c.title, question, n ? `Yes, pay ${usd(n)}` : 'Yes', 'No', { card: { deck: 'emp', id: e.c.id } }))) return false;
    yield* this.charge(p, n, 'bank', `Salary: ${e.c.title}`);
    return true;
  }
  disabled(space: string) {
    for (const id in this.s.deeds) { const w = this.s.deeds[id].works; if (w?.target === space && (w.left ?? 0) > 0) return true; }
    return false;
  }
  inspected(group?: string): Player | null {
    const d = group && Object.values(this.s.deeds).find((x) => x.works?.target === 'group:' + group && (x.works.left ?? 0) > 0);
    return d && d.owner ? this.P(d.owner) : null;
  }
  /** the active public works building on a space */
  bldg(space: string): { space: Space; owner: Player; h: NonNullable<Deed['works']>; c: Card } | null {
    const d = this.s.deeds[space];
    if (!d?.works || !d.owner || d.mort || this.disabled(space)) return null;
    return { space: this.sp(space), owner: this.P(d.owner), h: d.works, c: this.card(d.works.id) };
  }
  worksBy(op: string) {
    const out: (NonNullable<ReturnType<Game['bldg']>> & { fx: Fx })[] = [];
    for (const id in this.s.deeds) {
      const w = this.s.deeds[id].works;
      if (!w) continue;
      for (const fx of this.card(w.id).fx) if (fx.op === op) { const b = this.bldg(id); if (b) out.push({ ...b, fx }); }
    }
    return out;
  }
  worksOf(p: Player, op: string) { return this.worksBy(op).filter((w) => w.owner === p); }
  worksPrice(c: Card, x: Space): number { return typeof c.cost === 'string' && c.cost.endsWith('h') ? parseInt(c.cost) * (x.house ?? 0) : Number(c.cost || 0); }

  event(op: string, p?: Player) { return !!this.eventFx(op, p); }
  eventFx(op: string, p?: Player): Fx | undefined { for (const e of this.s.events) if (!p || !e.ignore.includes(p.id)) for (const f of this.card(e.id).fx) if (f.op === op) return f; }
  eventSum(op: string, key: string, p?: Player) { let n = 0; for (const e of this.s.events) if (!p || !e.ignore.includes(p.id)) for (const f of this.card(e.id).fx) if (f.op === op) n += Number(f[key]); return n; }

  // ------------------------------------------------------------ groups, neighbours
  group(id: string) { return this.groups.get(id) ?? []; }
  owned(p: Player, group: string) { return this.group(group).filter((x) => this.s.deeds[x.id]?.owner === p.id).length; }
  majority(p: Player, group?: string) { return !!group && this.owned(p, group) * 2 > this.group(group).length; }
  monopoly(p: Player, group?: string) { return !!group && this.group(group).length > 0 && this.owned(p, group) === this.group(group).length; }
  props(p: Player, kinds: string[] = OWNABLE) {
    const out: string[] = [];
    for (const id in this.s.deeds) if (this.s.deeds[id].owner === p.id && kinds.includes(this.sp(id)?.type)) out.push(id);
    return out;
  }
  unowned(kinds: string[] = OWNABLE) { return Object.keys(this.s.deeds).filter((id) => !this.s.deeds[id].owner && kinds.includes(this.sp(id)?.type)); }
  /** what can be stolen: nothing from a majority or monopoly, transit and utilities always */
  loose(p: Player) { return this.props(p).filter((id) => { const x = this.sp(id); return x.type !== 'prop' || !this.majority(p, x.group); }); }
  side(space: string, track: string) {
    const l = this.tracks.get(track)!.spaces;
    return Math.floor(l.indexOf(space) / (l.length / 4));
  }
  sameSide(a: string, b: string) { return (this.on.get(a) ?? []).some((t) => this.tracks.get(t)!.spaces.includes(b) && this.side(a, t) === this.side(b, t)); }
  /** the group to the left (the next one clockwise) */
  leftGroup(group: string): string | null {
    const g = this.group(group)[0], l = g && this.tracks.get(this.on.get(g.id)?.[0] ?? '')?.spaces;
    if (!l) return null;
    const last = Math.max(...l.map((id, i) => (this.sp(id)?.group === group ? i : -1)));
    for (let k = 1; k < l.length; k++) { const x = this.sp(l[(last + k) % l.length]); if (x?.type === 'prop' && x.group !== group) return x.group!; }
    return null;
  }

  // ------------------------------------------------------------ the game
  *main(): Gen {
    while (!this.s.over) {
      this.onTurn?.();
      const p = this.cur;
      if (!p.out) yield* this.turn(p);
      if (this.s.over) break;
      const l = this.s.players, dir = this.event('reverseTurn') ? -1 : 1;
      let i = l.indexOf(p);
      this.s.dir = dir;
      do { const j = (i + dir + l.length) % l.length; if (dir > 0 ? j < i : j > i) this.s.round++; i = j; } while (l[i].out);
      this.s.turn = l[i].id;
    }
    this.s.phase = 'over';
  }

  *turn(p: Player): Gen {
    this.s.turnNo++;
    this.s.phase = 'start';
    this.s.dice = undefined;
    this.t = freshTurn();
    this.emit({ t: 'banner', title: `${p.name}'s turn`, p: p.id });
    const before = this.census();
    try {
      yield* this.startOfTurn(p);
      if (p.skip > 0) {
        p.skip--;
        const soup = p.soup ? this.gain(p, Math.floor(this.s.pool * p.soup / 100), 'Soup Kitchen', 'pool') : 0;
        this.log(`${p.name} skips this turn${soup ? ` and gets ${usd(soup)} at the Soup Kitchen` : ''}`, p);
        if (!p.skip) p.soup = undefined;
        yield* this.ask({ p: p.id, kind: 'pick', title: 'You skip this turn', opts: [{ id: 'ok', label: 'End turn', tone: 'go' }], def: 'ok' });
        return;
      }
      if (p.start) {
        p.start = false;
        const l = this.c.spaces.filter((x) => (x.type === 'go' || x.type === 'cruise') && this.on.has(x.id));
        const c = yield* this.ask({ p: p.id, kind: 'pick', title: 'Where do you start?', opts: l.map((x) => ({ id: x.id, label: x.name, space: x.id, tone: 'go' })), def: p.pos });
        if (c !== p.pos) this.jump(p, c);
      }
      this.s.phase = 'move';
      if (p.jail) yield* this.jailTurn(p);
      else yield* this.moves(p);
      yield* this.interrupted(p);
      this.s.phase = 'end';
      while ((yield* this.menu(p, false)) !== 'end');
    } catch (e) {
      if (!(e instanceof EndTurn)) throw e;
    }
    // a turn can end in the middle of an effect (jail, bankruptcy): cards that were on the table go to their piles
    const after = this.census();
    for (const [id, n] of before) for (let i = after.get(id) ?? 0; i < n; i++) this.toPile(this.deckOf(id), id);
    this.flush();
  }
  /** how often each card exists in the game right now */
  census(): Map<string, number> {
    const s = this.s, m = new Map<string, number>(), add = (id: string) => { m.set(id, (m.get(id) ?? 0) + 1); };
    for (const k of Object.values(s.piles)) { k.draw.forEach(add); k.out.forEach(add); }
    for (const p of s.players) for (const h of [...p.hand, ...p.vouchers, ...p.roll3, ...p.emps, ...p.works, ...p.court.flatMap((c) => (c.card ? [c.card] : []))]) if (!h.extra) add(h.id);
    for (const id in s.deeds) if (s.deeds[id].works) add(s.deeds[id].works!.id);
    s.removed.forEach(add);
    s.events.forEach((e) => add(e.id));
    return m;
  }
  deckOf(id: string): DeckId { return (Object.keys(this.c.decks) as DeckId[]).find((d) => this.c.decks[d].some((c) => c.id === id)) ?? 'chance'; }

  *startOfTurn(p: Player): Gen {
    p.noRentUntil = false;
    // running times and cooldowns of the player's buildings
    for (const id of this.props(p)) {
      const w = this.s.deeds[id].works;
      if (w?.left) { if (!--w.left) w.target = undefined; } else if (w?.cool) w.cool--;
    }
    const plus = this.empN(p, 'incomePlus');
    let inc = 0;
    for (const w of this.worksOf(p, 'income')) inc += Number(w.fx.amount) + plus;
    this.gain(p, inc, 'Income from public works');
    this.gain(p, this.empN(p, 'poolIncome'), 'Politician', 'pool');
    const grow = this.empN(p, 'investGrow', 'percent');
    if (grow && p.invest && !this.event('investLock', p)) p.invest = Math.round(p.invest * (1 + grow / 100));
    for (const w of this.worksOf(p, 'scam')) {
      const n = Math.min(Number(w.fx.max), Number(w.fx.amount) * p.emps.length);
      const v = n > 0 ? yield* this.pickPlayer(p, w.c.title, `Steal ${usd(n)} from whom?`) : null;
      if (v) yield* this.charge(v, Math.min(n, v.cash), p, w.c.title);
    }
    const q = p.squat;
    if (q) {
      const x = this.sp(q.space);
      if (!x || this.s.deeds[q.space]?.owner) { this.log(`${p.name}'s Squatter has to leave ${this.name(q.space)}`, p); p.squat = undefined; }
      else if (--q.left <= 0) {
        p.squat = undefined;
        this.s.deeds[q.space].owner = p.id;
        this.emit({ t: 'banner', title: `${p.name}'s Squatter claims ${x.name}`, p: p.id });
        yield* this.addCourt(p, { title: `Squatting on ${x.name}`, amount: Math.round((x.price ?? 0) * q.rate / 100) });
      }
    }
  }

  /** an interruption card ends the turn at the next possible moment */
  *interrupted(p: Player): Gen {
    const by = this.t.interrupt;
    if (!by) return;
    this.t.interrupt = null;
    if (yield* this.blocked(this.P(by), p, 'an interruption')) return;
    this.emit({ t: 'banner', title: `${this.P(by).name} interrupts ${p.name}'s turn`, p: by, tone: 'bad' });
    throw new EndTurn('interrupted');
  }

  /** the turn menu, before rolling and after moving. Returns what was chosen, '' = something was done, ask again */
  *menu(p: Player, before: boolean, again?: { n: number; whites: boolean; kept: string }): Gen<string> {
    yield* this.interrupted(p);
    const v: string = yield* this.ask({ p: p.id, kind: 'turn', title: again ? 'Doubles! Roll again' : before ? 'Your turn' : 'Anything else?', text: again ? [again.whites ? 'Only the two white dice.' : '', again.kept ? `${again.kept === 'M' ? 'The move to the next property' : 'The bus'} comes after your last roll.` : '', again.n >= 2 ? 'Another double leads to jail.' : ''].filter(Boolean).join(' ') || undefined : undefined, def: before ? 'roll' : 'end', ...(again?.whites ? { whites: true } : {}) }, () => {
      const o: Opt[] = [];
      if (before) {
        if (p.subway) o.push({ id: 'subway', label: 'Take the subway', sub: 'Move directly to any space', tone: 'go' });
        o.push({ id: 'roll', label: again?.whites ? 'Roll the white dice' : 'Roll the dice', tone: 'go' });
        const cost = this.eventSum('voucherCost', 'amount', p);
        if (!this.t.vouchers && !this.event('noVouchers', p)) for (const h of p.vouchers) o.push({ ...this.cardOpt('travel', h.id, 'v' + h.uid), sub: `Instead of rolling${cost ? `, costs ${usd(cost)}` : ''}`, off: p.cash < cost });
      } else o.push({ id: 'end', label: 'End turn', tone: 'go' });
      for (const h of p.hand) {
        const c = this.card(h.id);
        if (c.use === 'turn' || (c.use === 'court' && this.courtHelp(p, c)) || (before && c.use === 'preroll' && !this.t.loaded)) o.push(this.cardOpt(h.deck, h.id, 'c' + h.uid));
      }
      const emp = (op: string, sub: string, ok = true) => { if (ok) for (const e of this.emps(p, op)) { const n = this.salary(p, e); o.push({ ...this.cardOpt('emp', e.c.id, 'e' + e.h.uid), sub: n ? `${sub} (${usd(n)})` : sub, off: p.cash < n }); } };
      if (before) { emp('fewerDice', 'Roll one white die less', !this.t.fewer); emp('extraDie', 'Roll one more die', !this.t.extra); }
      emp('assassin', 'Remove an employee from the game');
      emp('peekGlobal', 'Look at the next Global Events');
      emp('squat', 'Claim an unowned property', !p.squat && this.unowned().length > 0);
      for (const op of ['disable', 'inspect']) for (const w of this.worksOf(p, op)) if (!w.h.left && !w.h.cool) o.push({ ...this.cardOpt('works', w.c.id, 'w' + w.h.uid), sub: op === 'disable' ? `Disable a property for ${usd(w.fx.cost)}` : `Stop the rent of a group, ${usd(w.fx.cost)} per property`, off: p.cash < w.fx.cost });
      return o;
    });
    if (v === 'interrupt') { yield* this.interrupted(p); return ''; }
    const uid = +v.slice(1);
    if (v === 'roll' || v === 'end' || v === 'subway' || v[0] === 'v') return v;
    if (v[0] === 'c') yield* this.playHeld(p, p.hand.find((h) => h.uid === uid)!);
    if (v[0] === 'e') yield* this.empAction(p, p.emps.find((h) => h.uid === uid)!);
    if (v[0] === 'w') yield* this.worksAction(p, uid);
    return '';
  }

  *playHeld(p: Player, h: Held): Gen {
    const c = this.card(h.id);
    this.played(p, h);
    p.hand.splice(p.hand.indexOf(h), 1);
    try { yield* runFx(this, p, c, h); } finally {
      if (!this.s.players.some((x) => x.court.some((k) => k.card?.uid === h.uid) || x.hand.some((k) => k.uid === h.uid))) this.toPile(h.deck, h.id);
    }
  }

  *empAction(p: Player, h: Held): Gen {
    const c = this.cardOf(h), pay = this.salary(p, { h, c }), wage = `Salary: ${c.title}`;
    for (const f of c.fx) {
      if (f.op === 'fewerDice') { yield* this.charge(p, pay, 'bank', wage); this.t.fewer = 1; this.log(`${p.name} rolls one white die less`, p); }
      if (f.op === 'extraDie') { yield* this.charge(p, pay, 'bank', wage); this.t.extra = 1; this.log(`${p.name} rolls one more die`, p); }
      if (f.op === 'peekGlobal') {
        yield* this.charge(p, pay, 'bank', wage);
        const l = this.s.piles.global.draw.slice(-Number(f.n)).reverse();
        yield* this.ask({ p: p.id, kind: 'pick', title: 'The next Global Events', text: 'From the top of the deck', opts: [...l.map((id, i) => ({ ...this.cardOpt('global', id, 'x' + i), off: true })), { id: 'ok', label: 'Got it', tone: 'go' }], def: 'ok' });
      }
      if (f.op === 'assassin') {
        const hired: Opt[] = this.s.players.flatMap((q) => q.emps.filter((e) => e.uid !== h.uid).map((e) => ({ ...this.cardOpt('emp', e.id, 'u' + e.uid), sub: `works for ${q.name}`, player: q.id })));
        const pile: Opt[] = [...new Set(this.s.piles.emp.draw)].map((id) => ({ ...this.cardOpt('emp', id, 'd' + id), sub: 'in the draw pile' }));
        const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: 'Who has to go?', text: 'You go to jail afterwards.', opts: [{ id: '-', label: 'Never mind' }, ...hired, ...pile], def: '-' });
        if (v === '-') return;
        yield* this.charge(p, pay, 'bank', wage);
        let gone = '';
        if (v[0] === 'd') { gone = v.slice(1); const d = this.s.piles.emp.draw; d.splice(d.indexOf(gone), 1); this.s.removed.push(gone); }
        else for (const q of this.s.players) {
          const k = q.emps.findIndex((e) => 'u' + e.uid === v);
          if (k < 0 || (q !== p && (yield* this.blocked(p, q, c.title)))) continue;
          const [e] = q.emps.splice(k, 1);
          gone = e.id;
          if (!e.extra) this.s.removed.push(gone);
        }
        if (gone) this.emit({ t: 'banner', title: `${this.card(gone).title} is gone for good`, text: `${p.name} hired an Assassin`, p: p.id, tone: 'bad' });
        this.discard(p, h);
        yield* this.jail(p, c.title);
      }
      if (f.op === 'squat') {
        const x = yield* this.pickSpace(p, 'Where does the Squatter go?', `After ${f.turns} of your turns it is yours if nobody owns it by then.`, this.unowned(), [{ id: '-', label: 'Never mind' }]);
        if (!x) return;
        yield* this.charge(p, pay, 'bank', wage);
        p.squat = { space: x, left: Number(f.turns), rate: Number(f.percent) };
        this.log(`${p.name}'s Squatter moves to ${this.name(x)}`, p);
      }
    }
  }

  *worksAction(p: Player, uid: number): Gen {
    const off = [{ id: '-', label: 'Never mind' }];
    for (const w of this.worksOf(p, 'disable')) {
      if (w.h.uid !== uid) continue;
      const x = yield* this.pickSpace(p, w.c.title, `Which property is out of order for ${w.fx.turns} turns?`, Object.keys(this.s.deeds).filter((id) => { const o = this.s.deeds[id].owner; return o && o !== p.id; }), off);
      if (!x) return;
      yield* this.charge(p, w.fx.cost, 'bank', w.c.title);
      if (yield* this.blocked(p, this.P(this.s.deeds[x].owner!), w.c.title)) return;
      Object.assign(w.h, { target: x, left: Number(w.fx.turns), cool: Number(w.fx.cool) });
      this.log(`${this.name(x)} is out of order for ${w.fx.turns} turns`, p, 'bad');
    }
    for (const w of this.worksOf(p, 'inspect')) {
      if (w.h.uid !== uid) continue;
      const cost = (g: string) => this.group(g).length * w.fx.cost;
      const gs = this.c.groups.filter((g) => this.group(g.id).some((x) => this.s.deeds[x.id].owner) && cost(g.id) <= p.cash);
      const v = yield* this.ask({ p: p.id, kind: 'pick', title: w.c.title, text: `No rent there for ${w.fx.turns} turns. What would be due becomes court fees for you.`, opts: [...off, ...gs.map((g) => ({ id: g.id, label: g.name, sub: usd(cost(g.id)), space: this.group(g.id)[0].id }))], def: '-' });
      if (v === '-') return;
      yield* this.charge(p, cost(v), 'bank', w.c.title);
      Object.assign(w.h, { target: 'group:' + v, left: Number(w.fx.turns), cool: Number(w.fx.cool) });
      this.log(`${this.c.groups.find((g) => g.id === v)!.name}: no rent for ${w.fx.turns} turns`, p, 'bad');
    }
  }

  // ------------------------------------------------------------ rolling
  /** all movement of a turn. House rule: doubles come first and are rolled with the two white dice only. What the
   *  speed die showed at first (next property, bus) follows after the last roll. The third double leads to jail */
  *moves(p: Player): Gen {
    const first = this.c.rules.doubles !== 'all';
    let doubles = 0, last: Roll | null = null, kept = '', rolls = 0, again = false;
    const self = this, rest = function* (): Gen { const r = last, k = kept, n = rolls; last = null; kept = ''; rolls = 0; if (r) yield* self.bonus(p, { ...r, speed: k }, n); };
    for (let guard = 0; guard < 20; guard++) {
      let v = '', trip: Trip = 'no';
      do {
        v = '';
        while (!v) v = yield* this.menu(p, true, again ? { n: doubles, whites: first, kept } : undefined);
        if (v[0] === 'v') trip = yield* this.voucher(p, +v.slice(1));
      } while (v[0] === 'v' && trip === 'no');
      if (v[0] === 'v' || v === 'subway') {
        if (v === 'subway') yield* this.subway(p);
        yield* rest();
        again = false;
        if (trip === 'again' || this.more()) continue;
        return;
      }
      p.subway = false;
      this.t.rev = !!p.reverse;
      const whites = again && first, r: Roll = yield* this.roll(p, 2, !whites, kept);
      if (r.triple) {
        this.emit({ t: 'banner', title: 'Triple!', text: `${p.name} moves to any space`, p: p.id });
        this.jump(p, (yield* this.pickSpace(p, 'Triple!', 'Move directly to any space, on any board.', this.everywhere()))!);
        yield* this.land(p, { how: 'direct', roll: r.total, white: r.white, max: true });
        return;
      }
      if (r.doubles) doubles++;
      if (doubles >= 3) { yield* this.jail(p, 'Three doubles in a row'); return; }
      last = r; rolls++;
      if (!whites) kept = r.speed === 'M' || r.speed === 'B' ? r.speed : '';
      const cut = yield* this.moveRoll(p, r);
      if (cut) { last = null; kept = ''; rolls = 0; }
      again = !cut && r.doubles && !this.event('noDoubles', p);
      if (!again || !first) yield* rest();
      yield* this.interrupted(p);
      if (again) {
        this.log(`${p.name} rolled doubles and ${first ? 'rolls the two white dice again' : 'goes again'}`, p);
        this.emit({ t: 'banner', title: 'Doubles!', text: `${p.name} rolls again${doubles === 2 ? ', a third double leads to jail' : ''}`, p: p.id });
        continue;
      }
      if (!this.more()) return;
    }
  }
  /** another turn from a voucher that was used after rolling */
  private more() { return this.t.again > 0 && !!this.t.again--; }
  everywhere() { return [...this.on.keys()]; }

  /** kept: what the speed die showed before. It stays on the table */
  *roll(p: Player, whites: number, speed = true, kept = ''): Gen<Roll> {
    const more = this.eventSum('dice', 'n', p);
    const n = Math.max(1, whites - this.t.fewer + Math.min(0, more));
    const white = Array.from({ length: n }, () => this.die());
    const extra = Array.from({ length: this.t.extra + Math.max(0, more) + (p.extraDice ?? 0) }, () => this.die());
    p.extraDice = 0; this.t.fewer = 0; this.t.extra = 0; this.t.bonusUsed = false;
    const faces = list(this.c.rules.speedFaces);
    const speedDie = () => faces[Math.floor(this.rnd() * faces.length)] ?? '';
    let sp = '';
    if (speed && p.noSpeed) { p.noSpeed--; this.log(`${p.name} rolls without the speed die`, p); } else if (speed) sp = speedDie();
    p.stats.rolls++;
    const show = (why: string) => this.emit({ t: 'dice', p: p.id, white: [...white], speed: sp, extra: [...extra], why, ...(kept && !speed ? { kept } : {}) });
    show('move');
    if (this.t.loaded) {
      this.t.loaded = 0;
      const v = yield* this.ask({ p: p.id, kind: 'pick', title: 'Loaded Die', text: `The other dice show ${[...white.slice(1), sp === 'M' ? 'next property' : sp === 'B' ? 'bus' : sp, ...extra].filter(Boolean).join(', ')}. What does your loaded die show?`, opts: [1, 2, 3, 4, 5, 6].map((d) => ({ id: String(d), label: String(d) })), def: String(white[0]) });
      white[0] = +v;
      show('Loaded Die');
    }
    for (const e of this.emps(p, 'reroll')) {
      const cost = this.salary(p, e);
      const dice = [...white.map((d, i) => ({ id: 'w' + i, label: `White ${d}` })), ...(sp ? [{ id: 's', label: `Speed ${sp === 'M' ? 'next property' : sp === 'B' ? 'bus' : sp}` }] : []), ...extra.map((d, i) => ({ id: 'x' + i, label: `Extra ${d}` }))];
      while (dice.length && p.cash >= cost) {
        const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: e.c.title, text: `Reroll dice for ${usd(cost)} each?`, opts: [{ id: '-', label: 'Keep the roll', tone: 'go' }, ...dice], def: '-', card: { deck: 'emp', id: e.c.id } });
        if (v === '-') break;
        dice.splice(dice.findIndex((d) => d.id === v), 1);
        yield* this.charge(p, cost, 'bank', `Salary: ${e.c.title}`);
        if (v[0] === 'w') white[+v.slice(1)] = this.die(); else if (v[0] === 'x') extra[+v.slice(1)] = this.die(); else sp = speedDie();
        show('reroll');
      }
      break;
    }
    const r = (this.s.dice = this.count(p, white, sp, extra));
    this.log(`${p.name} rolls ${white.join(' + ')}${sp ? ' + ' + (sp === 'M' ? 'next property' : sp === 'B' ? 'bus' : sp) : ''}${extra.length ? ' + ' + extra.join(' + ') : ''}`, p);
    const f = this.eventFx('rollBonus', p), m = this.eventFx('rollMax', p);
    if (f && r.pips === Number(f.total)) this.gain(p, f.amount, 'The Most Common Number');
    if (m && r.pips === 6 * (white.length + extra.length) + (sp ? Math.max(0, ...faces.map((x) => +x || 0)) : 0)) this.gain(p, m.amount, 'The Least Common Number');
    if (p.ins && --p.ins.rolls < 0) p.ins = undefined;
    return r;
  }
  count(p: Player, white: number[], speed: string, extra: number[]): Roll {
    const pips = [...white, ...extra, +speed || 0].reduce((x, y) => x + y, 0);
    const doubles = white.length === 2 && white[0] === white[1];
    return { white, speed, extra, pips, total: pips + Math.floor(this.empN(p, 'plusOne', 'n')), doubles, triple: doubles && +speed === white[0] };
  }

  /** moves by the roll. true = the remaining moves are gone (Hit the Brakes) */
  *moveRoll(p: Player, r: Roll): Gen<boolean> {
    let steps = r.total;
    const m: Move = { how: 'roll', roll: r.total, odd: r.total % 2 === 1, white: r.white };
    const nudge = this.emps(p, 'nudge').find((e) => p.cash >= this.salary(p, e));
    const brakes = this.held(p, 'brakes')[0];
    if (nudge || brakes) {
      const way = this.preview(p, steps, m);
      const opts: Opt[] = [{ id: 'go', label: `Move ${steps}`, sub: this.name(way.at(-1)!), space: way.at(-1), tone: 'go' }];
      if (nudge) for (const d of [-1, 1]) if (steps + d > 0) { const e = this.preview(p, steps + d, m).at(-1)!; opts.push({ id: d > 0 ? 'more' : 'less', label: `Move ${steps + d}`, sub: `${this.name(e)}, Valet ${usd(this.salary(p, nudge))}`, space: e, card: { deck: 'emp', id: nudge.c.id } }); }
      if (brakes && steps > 1) opts.push({ ...this.cardOpt(brakes.deck, brakes.id, 'brake') });
      const v = yield* this.ask({ p: p.id, kind: 'pick', title: `You rolled ${steps}`, opts, def: 'go' });
      if (v === 'more' || v === 'less') { yield* this.charge(p, this.salary(p, nudge!), 'bank', `Salary: ${nudge!.c.title}`); steps += v === 'more' ? 1 : -1; }
      if (v === 'brake') {
        const x = +(yield* this.ask({ p: p.id, kind: 'pick', title: 'Where do you stop?', opts: way.slice(0, -1).map((id, i) => ({ id: String(i + 1), label: this.name(id), sub: `${i + 1} space${i ? 's' : ''}`, space: id })), def: '1' }));
        this.discard(p, brakes);
        this.played(p, brakes);
        yield* this.walk(p, x, m);
        return true;
      }
    }
    yield* this.walk(p, steps, m);
    return false;
  }
  /** the spaces a roll leads over, without moving */
  preview(p: Player, steps: number, m: Move): string[] {
    const { pos, track, transit, bridge } = p, out: string[] = [], dir = p.reverse ? -1 : 1;
    for (let i = 0; i < steps; i++) { const n = this.next(p, dir, m); p.pos = n.pos; p.track = n.track; p.transit = p.bridge = false; out.push(n.pos); }
    Object.assign(p, { pos, track, transit, bridge });
    return out;
  }

  *subway(p: Player): Gen {
    p.subway = false;
    p.reverse = false;
    const x = yield* this.pickSpace(p, 'Subway', 'Move directly to any space.', this.everywhere().filter((id) => id !== p.pos));
    if (!x) return;
    this.jump(p, x);
    yield* this.land(p, { how: 'direct', max: true });
  }

  /** the speed die's bonus move, then perhaps the Chauffeur's */
  *bonus(p: Player, r: Roll, rolls = 1): Gen {
    if (r.speed === 'M' || r.speed === 'B') { yield* this.interrupted(p); yield* this.bonusMove(p, r, r.speed); }
    // the Chauffeur drives once for every roll
    for (let i = 0; i < rolls; i++) for (const e of this.emps(p, 'bonusMove')) {
      if (i) this.t.bonusUsed = false;
      const n = this.salary(p, e);
      if (this.t.bonusUsed || p.cash < n) return;
      this.t.bonusUsed = true;
      const v = yield* this.ask({ p: p.id, kind: 'pick', title: e.c.title, text: `Take a bonus move for ${usd(n)}?`, opts: [{ id: '-', label: 'No', tone: 'go' }, { id: 'M', label: 'Next property' }, { id: 'B', label: 'Bus' }], def: '-', card: { deck: 'emp', id: e.c.id } });
      if (v === '-') return;
      yield* this.charge(p, n, 'bank', `Salary: ${e.c.title}`);
      yield* this.bonusMove(p, r, v);
    }
  }
  *bonusMove(p: Player, r: Roll, kind: string): Gen {
    const m: Move = { how: 'bonus', roll: r.total, odd: r.total % 2 === 1, white: r.white, max: kind === 'M' };
    const bus = kind === 'B', mode = bus ? String(this.c.rules.bus) : 'official', max = this.R('maxVouchers');
    const any = () => this.unowned().length > 0;
    /** where the bonus move leads, seen from here. A turn that goes backwards also has a backwards bonus move */
    const aim = () => {
      const was = p.reverse, free = any();
      if (this.t.rev) p.reverse = true;
      const n = this.reach(p, m, (id) => { const d = this.s.deeds[id]; return bus ? this.sp(id).type === 'draw' : !!d && (free ? !d.owner : d.owner !== p.id && !d.mort); });
      const to = n ? this.preview(p, n, m).at(-1)! : '';
      p.reverse = was;
      return { n, to };
    };
    let used = false;
    const opts = () => {
      const o: Opt[] = [], { n, to } = aim(), left = this.s.piles.travel.draw.length > 0, full = p.vouchers.length >= max, draw = bus && !used && left && !full;
      if (bus && !used) o.push({ id: 'draw', label: 'Take a new travel voucher', sub: !left ? 'The deck is empty' : full ? `You already hold ${max}` : `You hold ${p.vouchers.length} of ${max}`, off: !draw, tone: 'go' });
      if (p.subway) o.push({ id: 'subway', label: 'Take the subway now', sub: 'Move directly to any space', tone: draw ? undefined : 'go' });
      else if (n && (mode !== 'voucher' || !left)) o.push({ id: 'go', label: `Go to ${this.name(to)}`, space: to, sub: bus ? 'The next card space' : any() ? 'The next unowned property' : 'The next property of somebody else', tone: bus && !used ? undefined : 'go' });
      if (!o.some((x) => !x.off)) o.push({ id: '-', label: 'Do nothing' });
      const cost = this.eventSum('voucherCost', 'amount', p);
      if (!used && !this.event('noVouchers', p) && (mode !== 'official' || !this.t.vouchers)) for (const h of p.vouchers) o.push({ ...this.cardOpt('travel', h.id, 'v' + h.uid), sub: [mode === 'official' ? 'Use it first, the bonus move follows' : '', cost ? `Costs ${usd(cost)}` : ''].filter(Boolean).join('. ') || undefined, off: p.cash < cost });
      return o;
    };
    for (let guard = 0; guard < 60; guard++) {
      const on = opts().filter((x) => !x.off);
      let v = on[0].id;
      if (on.length > 1 || v === 'draw') v = yield* this.ask({ p: p.id, kind: 'turn', title: bus ? 'You rolled the bus' : 'Bonus move', text: mode === 'voucher' && !used ? 'Use one of your travel vouchers or take a new one.' : undefined, def: v }, opts);
      if (v === 'interrupt') { yield* this.interrupted(p); continue; }
      if (v[0] === 'v') {
        const trip = yield* this.voucher(p, +v.slice(1));
        if (trip === 'no') continue;
        if (trip === 'again') this.t.again++;
        if (mode !== 'official' || p.out) return;
        used = true;
        continue;
      }
      if (v === 'draw') yield* this.drawTo(p, 'travel');
      if (v === 'subway') yield* this.subway(p);
      if (v === 'go') {
        const { n } = aim();
        if (this.t.rev) p.reverse = true;
        this.log(`${p.name} moves on to the next ${bus ? 'card space' : any() ? 'unowned property' : 'property'}`, p);
        yield* this.walk(p, n, m);
      }
      if (v === '-') this.log(bus ? `${p.name} has no use for the bus` : `${p.name} cannot reach ${any() ? 'an unowned property' : 'a property of somebody else'}`, p);
      return;
    }
  }
  /** steps to the first matching space when following the odd/even rules of a roll, 0 = never */
  reach(p: Player, m: Move, want: (id: string) => boolean): number { return this.preview(p, 220, m).findIndex(want) + 1; }

  // ------------------------------------------------------------ moving
  isStation(id: string) { return (this.on.get(id)?.length ?? 0) > 1; }
  otherSide(type: string, id: string) { return this.c.spaces.find((x) => x.type === type && x.id !== id && this.on.has(x.id)); }
  /** where the next step leads. Tracks change at transit stations, boards at London Bridge */
  next(p: Player, dir: number, m: Move): { pos: string; track: string; crossed: boolean } {
    let { pos, track } = p, crossed = false;
    const byRoll = m.how === 'roll' || m.how === 'bonus';
    if (this.sp(pos)?.type === 'bridge' && (p.bridge || (byRoll && (m.roll ?? 0) >= this.R('bridgeMin') && !this.event('bridgeClosed', p)))) {
      const o = this.otherSide('bridge', pos);
      if (o) { pos = o.id; track = this.on.get(o.id)![0]; crossed = true; }
    }
    if (this.isStation(pos) && (p.transit || (byRoll && !!m.odd === this.event('switchError', p)))) track = this.on.get(pos)!.find((t) => t !== track) ?? track;
    const l = this.tracks.get(track)!.spaces;
    return { pos: l[(l.indexOf(pos) + dir + l.length) % l.length], track, crossed };
  }
  private go(p: Player, pos: string, track: string) {
    p.pos = pos; p.track = track;
    if (this.trail && this.trail.p !== p.id) this.flush();
    this.trail ??= { p: p.id, path: [], tracks: [] };
    this.trail.path.push(pos); this.trail.tracks.push(track);
    if (p.safe && this.sp(pos).group !== p.safe) p.safe = undefined;
  }
  /** moves directly, nothing on the way counts */
  jump(p: Player, pos: string) {
    const ts = this.on.get(pos);
    if (!ts) return;
    this.flush();
    p.pos = pos; p.track = ts.includes(p.track) ? p.track : ts[0]; p.subway = p.transit = p.bridge = false;
    if (p.safe && this.sp(pos).group !== p.safe) p.safe = undefined;
    this.ev.push({ t: 'move', p: p.id, path: [pos], tracks: [p.track], direct: true });
  }
  *toll(p: Player): Gen {
    this.log(`${p.name} crosses London Bridge`, p);
    yield* this.charge(p, this.eventSum('bridgeToll', 'amount', p), 'bank', 'Toll Bridge');
  }

  *walk(p: Player, steps: number, m: Move): Gen {
    const dir = steps < 0 !== (!!p.reverse && m.how !== 'card') ? -1 : 1, n = Math.abs(steps);
    p.reverse = p.subway = false;
    for (let i = 1; i <= n; i++) {
      const t = this.next(p, dir, m);
      p.transit = p.bridge = false;
      if (t.crossed) yield* this.toll(p);
      this.go(p, t.pos, t.track);
      if (i < n) yield* this.pass(p, m, dir);
      if (p.out) return;
    }
    if (n) yield* this.land(p, m);
  }

  /** the shortest way forward to a space, changing tracks and boards where needed */
  route(p: Player, want: (id: string) => boolean, stay = false): { pos: string; track: string }[] | null {
    const key = (a: string, b: string) => a + '|' + b;
    const from = new Map<string, string | null>([[key(p.pos, p.track), null]]);
    let edge = [{ pos: p.pos, track: p.track }];
    while (edge.length) {
      const next: typeof edge = [];
      for (const e of edge) {
        const starts = [e];
        if (!stay) {
          const o = this.sp(e.pos).type === 'bridge' ? this.otherSide('bridge', e.pos) : null;
          if (o) starts.push({ pos: o.id, track: this.on.get(o.id)![0] });
          for (const t of this.on.get(e.pos)!) if (t !== e.track) starts.push({ pos: e.pos, track: t });
        }
        for (const s of starts) {
          const l = this.tracks.get(s.track)!.spaces, pos = l[(l.indexOf(s.pos) + 1) % l.length], k = key(pos, s.track);
          if (want(pos)) {
            const out = [{ pos, track: s.track }];
            for (let b: string | null = key(e.pos, e.track); b && from.get(b); b = from.get(b)!) { const [x, y] = b.split('|'); out.unshift({ pos: x, track: y }); }
            return out;
          }
          if (!from.has(k)) { from.set(k, key(e.pos, e.track)); next.push({ pos, track: s.track }); }
        }
      }
      edge = next;
    }
    return null;
  }

  /** "Advance to ...": forward to the space, collecting income on the way. false = there is no such space */
  *advance(p: Player, want: (id: string) => boolean, m: Move, sameTrackFirst = false): Gen<boolean> {
    p.reverse = p.subway = false;
    for (let guard = 0; guard < 400; guard++) {
      const way = (sameTrackFirst && this.route(p, want, true)) || this.route(p, want);
      if (!way) return false;
      const { pos, track } = way[0];
      if (this.sp(p.pos).type === 'bridge' && this.tracks.get(track)!.board !== this.tracks.get(p.track)!.board) yield* this.toll(p);
      p.transit = p.bridge = false;
      this.go(p, pos, track);
      if (way.length === 1) { yield* this.land(p, m); return true; }
      // a Schlagbaum stops advancing players
      const b = m.how === 'card' ? this.bldg(p.pos) : null, f = b?.c.fx.find((x) => x.op === 'barrier');
      if (b && f && b.owner !== p) {
        if (p.cash < f.cost || !(yield* this.yesNo(p, `${b.c.title} on ${b.space.name}`, `Pay ${b.owner.name} ${usd(f.cost)} to move on, or stop here (rent at most ${usd(f.rent)}).`, `Pay ${usd(f.cost)}`, 'Stop here'))) {
          this.log(`${p.name} is stopped by the ${b.c.title}`, p);
          yield* this.land(p, { ...m, noRent: false, mult: undefined, dice: undefined, cap: Number(f.rent) });
          return true;
        }
        yield* this.charge(p, f.cost, b.owner, b.c.title);
      }
      yield* this.pass(p, m, 1);
      if (p.out) return true;
    }
    return false;
  }

  /** a space is passed */
  *pass(p: Player, m: Move, dir: number): Gen {
    const x = this.sp(p.pos);
    if (CORNERS.includes(x.type) && (dir > 0 || this.yes('payReverse'))) yield* this.income(p, x, m, false);
    if (x.type === 'global') yield* this.drawGlobal(p);
    if (x.type === 'stock' && this.yes('stockPass') && !this.event('noStocks')) this.gain(p, this.c.stocks.reduce((a, s) => a + this.dividend(p, s.id), 0), 'Dividends: passing the Stock Exchange');
    if (x.type === 'employee' && this.emps(p, 'hirePass').length) yield* this.drawTo(p, 'emp', 1, 'Recruiter');
    yield* this.passWorks(p, m);
  }
  *passWorks(p: Player, m: Move): Gen {
    const b = this.bldg(p.pos);
    if (!b) return;
    for (const f of b.c.fx) {
      if (f.op === 'donation') {
        if (b.owner === p) this.gain(p, Math.floor(this.s.pool * f.percent / 100), b.c.title, 'pool');
        else yield* this.charge(p, f.amount, 'pool', b.c.title);
      }
      if (f.op !== 'passToll') continue;
      if (b.owner !== p) {
        let n = Number(f.amount || 0) * this.childCut(p, b.c);
        if (f.dice) n += Number(f.dice) * (yield* this.magic(p, m.roll ?? 0, Number(f.dice), b.c.title));
        yield* this.charge(p, n, b.owner, `${b.c.title} on ${b.space.name}`);
      }
      if (f.then === 'global') yield* this.drawGlobal(p);
      if (f.then === 'roll3') yield* this.drawTo(p, 'roll3', 1, b.c.title);
      if (f.then === 'invest' && p.cash > 0) {
        const n: number = yield* this.ask({ p: p.id, kind: 'number', title: b.c.title, text: 'How much do you add to your investment?', min: 0, max: Math.min(Number(f.extra), p.cash), def: 0, step: 10 });
        if (n) p.invest += yield* this.charge(p, n, 'bank', 'Investment');
      }
    }
  }
  childCut(p: Player, c: Card) { const e = this.emps(p, 'child').find((x) => list(x.fx.at).includes(c.title)); return e ? 1 - Number(e.fx.percent) / 100 : 1; }
  /** Magician: lowers a roll that decides about a payment */
  *magic(p: Player, roll: number, per: number, why: string): Gen<number> {
    const e = this.emps(p, 'magic')[0];
    if (!e || roll <= 0) return roll;
    const base = this.salary(p, e);
    const cost = (k: number) => { let n = 0; for (let i = 0; i < k; i++) n += base + i * Number(e.fx.step); return n; };
    const v = +(yield* this.ask({ p: p.id, kind: 'pick', title: e.c.title, text: `${why}: ${roll} x ${usd(per)} = ${usd(roll * per)}. Lower the roll?`, opts: Array.from({ length: Math.min(Number(e.fx.max), roll) + 1 }, (_, k) => ({ id: String(k), label: k ? `-${k}` : 'No', sub: k ? `costs ${usd(cost(k))}, saves ${usd(k * per)}` : undefined, off: p.cash < cost(k) })), def: '0', card: { deck: 'emp', id: e.c.id } }));
    if (v) yield* this.charge(p, cost(v), 'bank', `Salary: ${e.c.title}`);
    return roll - v;
  }

  /** pay corners and Investment */
  *income(p: Player, x: Space, m: Move, land: boolean): Gen {
    const v = (x.v ?? {}) as Record<string, number>;
    const extra = this.emps(p, 'payCorner').filter((e) => list(e.fx.at).includes(x.type)).reduce((a, e) => a + Number(e.fx.amount) * (e.h.copy ? 0.5 : 1), 0);
    if (x.type === 'investment') {
      if (p.invest) {
        const k = land || this.event('investTriple', p) ? this.R('investLand') : this.R('investPass'), n = p.invest * k;
        p.invest = 0;
        this.gain(p, n, `Investment x${k}`);
      }
      this.gain(p, extra, 'Globetrotter');
      const max = Math.min(p.cash, Math.max(0, this.R('investMax') + this.eventSum('investMax', 'amount', p) + this.empN(p, 'investMax') + (m.extraInvest ?? 0)));
      if (max <= 0) return;
      const n: number = yield* this.ask({ p: p.id, kind: 'number', title: 'Investment', text: `Invest up to ${usd(max)}. You get it back x${this.R('investPass')} when you pass here again and x${this.R('investLand')} when you land here.`, min: 0, max, def: max, step: 10, space: x.id });
      p.invest += yield* this.charge(p, n, 'bank', 'Investment');
      return;
    }
    const roll = m.roll ?? 0;
    let n = 0;
    if (x.type === 'go') n = land ? +v.land : +v.pass;
    if (x.type === 'bonus') n = land || m.max ? +v.land : +v.pass;
    if (x.type === 'payday') n = m.max ? Math.max(+v.odd, +v.even) : m.odd ? +v.odd : +v.even;
    if (x.type === 'cruise') n = m.max ? Math.max(+v.high, +v.mid, +v.low) : roll >= 10 ? +v.high : roll >= 6 ? +v.mid : +v.low;
    this.gain(p, n + extra + this.eventSum('payMore', 'amount', p), x.name);
    if (x.type === 'go' || x.type === 'cruise' || (x.type === 'bonus' && this.yes('bonusWorks'))) {
      yield* this.drawTo(p, 'works', 1, x.name);
      for (const e of this.emps(p, 'worksPlus')) if (this.s.piles.works.draw.length && (yield* this.useEmp(p, e, 'Draw one more Public Works card?'))) yield* this.drawTo(p, 'works', 1, e.c.title);
    }
  }

  // ------------------------------------------------------------ landing
  *land(p: Player, m: Move): Gen {
    this.flush();
    const x = this.sp(p.pos), v = (x.v ?? {}) as Record<string, any>;
    if (this.yes('passOnLand')) yield* this.passWorks(p, m);
    switch (x.type) {
      case 'go': case 'payday': case 'bonus': case 'cruise': case 'investment': {
        yield* this.income(p, x, m, true);
        const e = this.emps(p, 'cornerHop')[0], l = this.c.spaces.filter((y) => CORNERS.includes(y.type) && y.id !== x.id && this.on.has(y.id)).map((y) => y.id);
        if (e && l.length && (yield* this.useEmp(p, e, 'Move directly to another pay corner?'))) this.jump(p, (yield* this.pickSpace(p, e.c.title, 'Which pay corner? You collect nothing there.', l)) ?? p.pos);
        break;
      }
      case 'draw': yield* this.drawCard(p, v.deck as DeckId); break;
      case 'global': yield* this.drawGlobal(p); break;
      case 'gotojail': yield* this.jail(p, x.name); break;
      case 'gain': this.gain(p, +v.amount, x.name); break;
      case 'steal': {
        const t = yield* this.pickPlayer(p, x.name, `Steal ${usd(+v.amount)} from whom?`);
        if (t) yield* this.charge(t, +v.amount, p, x.name);
        break;
      }
      case 'tax': case 'housingtax': yield* this.tax(p, x); break;
      case 'stock': yield* this.stockExchange(p); break;
      case 'tunnel': {
        const o = this.otherSide('tunnel', x.id);
        if (o) { this.log(`${p.name} takes the ${x.name}`, p); this.jump(p, o.id); }
        break;
      }
      case 'subway': p.subway = true; this.log(`${p.name} waits for the subway`, p); break;
      case 'reverse': p.reverse = true; this.t.rev = false; this.log(`${p.name}'s next move goes backwards`, p); break;
      case 'traffic': p.noSpeed = (p.noSpeed ?? 0) + 1; this.log(`${p.name} is stuck in a traffic jam: no speed die next turn`, p, 'bad'); break;
      case 'squeeze': {
        const a = this.die(), b = this.die(), n = a + b, amt = n === 2 || n === 12 ? +v.edge : n <= 4 || n >= 10 ? +v.near : +v.mid;
        this.emit({ t: 'dice', p: p.id, white: [a, b], speed: '', extra: [], why: x.name });
        this.log(`${p.name} rolls ${n} at ${x.name}: everybody pays ${usd(amt)}`, p);
        for (const q of this.others(p)) if (!q.safe) yield* this.charge(q, amt, p, x.name);
        break;
      }
      case 'roll3': yield* this.drawTo(p, 'roll3', 1, x.name); yield* this.playRoll3(p); break;
      case 'employee': {
        let n = 1;
        for (const e of this.emps(p, 'hireTwo')) if (this.s.piles.emp.draw.length > 1 && (yield* this.useEmp(p, e, 'Draw two employees instead of one?'))) { n = 2; break; }
        if (!(yield* this.drawTo(p, 'emp', n))) yield* this.stealEmp(p, x.name);
        break;
      }
      case 'wild': {
        const ds = (list(this.c.rules.wildDecks) as DeckId[]).filter((d) => { const k = this.s.piles[d]; return k && (k.draw.length || k.out.length); });
        if (ds.length) yield* this.drawCard(p, yield* this.ask({ p: p.id, kind: 'pick', title: x.name, text: 'Draw the top card of which deck?', opts: ds.map((id) => ({ id, label: DECK_NAME[id], card: { deck: id, id: '' } })), def: ds[0] }));
        break;
      }
      case 'swap': {
        const t = p.safe ? null : yield* this.pickPlayer(p, x.name, 'With whom?', this.others(p).filter((q) => !q.jail && !q.safe));
        if (t) {
          const a = t.pos, b = p.pos, sub = t.subway;
          this.log(`${p.name} swaps places with ${t.name}`, p);
          this.jump(p, a); this.jump(t, b);
          p.subway = sub;
        }
        break;
      }
      case 'birthday':
        for (const q of this.others(p)) {
          const cold = this.held(q, 'birthday')[0];
          if (cold && (yield* this.react(q, cold, `${p.name} has a birthday`, 'Give nothing?', 'Give nothing', 'Be nice'))) continue;
          let w = 'cash';
          if (q.vouchers.length && p.vouchers.length < this.R('maxVouchers')) w = yield* this.ask({ p: p.id, kind: 'pick', title: `A present from ${q.name}`, opts: [{ id: 'cash', label: usd(+v.amount), tone: 'go' }, ...q.vouchers.map((h) => this.cardOpt('travel', h.id, 'v' + h.uid))], def: 'cash' });
          if (w === 'cash') yield* this.charge(q, +v.amount, p, x.name);
          else { p.vouchers.push(...q.vouchers.splice(q.vouchers.findIndex((h) => 'v' + h.uid === w), 1)); this.log(`${p.name} takes a travel voucher from ${q.name}`, p); }
        }
        break;
      case 'auction': {
        const l = this.unowned();
        if (l.length) { if (!this.event('noAuction')) yield* this.auction((yield* this.pickSpace(p, x.name, 'Which unowned property is auctioned?', l))!, p); else this.log('Auctioneers are on strike'); break; }
        const best = Object.keys(this.s.deeds).filter((id) => { const d = this.s.deeds[id]; return d.owner && d.owner !== p.id && !d.mort; }).map((id) => ({ id, n: this.rent(id, p, m).amount })).sort((a, b) => b.n - a.n)[0];
        if (best) { this.log(`Nothing left to auction: ${p.name} moves to the highest rent`, p); this.jump(p, best.id); yield* this.land(p, { ...m, how: 'direct', noRent: false }); return; }
        break;
      }
      default: if (this.s.deeds[x.id]) yield* this.property(p, x, m);
    }
    yield* this.sideWorks(p);
  }

  /** Paid Car Lanes and Homeless Shelter: they act on a whole side of a track */
  *sideWorks(p: Player): Gen {
    if (p.jail || p.out) return;
    for (const w of this.worksBy('lanes')) {
      if (!this.sameSide(w.space.id, p.pos)) continue;
      const own = w.owner === p;
      if (!own) {
        const n = Number(w.fx.amount);
        const v = p.cash >= n ? yield* this.ask({ p: p.id, kind: 'pick', title: w.c.title, text: `Pay ${w.owner.name} ${usd(n)} or lose the speed die next turn.`, opts: [{ id: 'pay', label: `Pay ${usd(n)}`, tone: 'go' }, { id: 'no', label: 'No speed die' }], def: 'pay' }) : 'no';
        if (v === 'pay') yield* this.charge(p, n, w.owner, w.c.title); else p.noSpeed = (p.noSpeed ?? 0) + 1;
      }
      const price = Number(own ? w.fx.own : w.fx.die), max = Math.min(Number(w.fx.max), Math.floor(p.cash / price));
      if (max <= 0) continue;
      const v = +(yield* this.ask({ p: p.id, kind: 'pick', title: w.c.title, text: `Extra dice for your next turn, ${usd(price)} each?`, opts: Array.from({ length: max + 1 }, (_, i) => ({ id: String(i), label: i ? `${i} extra` : 'No', sub: i ? usd(i * price) : undefined })), def: '0' }));
      if (v) { yield* this.charge(p, v * price, own ? 'bank' : w.owner, w.c.title); p.extraDice = (p.extraDice ?? 0) + v; }
    }
    for (const w of this.worksBy('shelter')) {
      const t = this.tracks.get(this.on.get(w.space.id)![0])!;
      if (w.owner === p || p.track !== t.id) continue;
      const l = t.spaces.filter((id) => this.s.deeds[id]), i = l.indexOf(w.space.id), j = l.indexOf(p.pos);
      if (j >= 0 && Math.min(Math.abs(i - j), l.length - Math.abs(i - j)) <= Number(w.fx.range)) yield* this.charge(w.owner, w.fx.amount, p, w.c.title);
    }
  }

  *tax(p: Player, x: Space): Gen {
    const v = (x.v ?? {}) as Record<string, number>;
    let n = +v.amount || 0;
    if (x.type === 'housingtax') { const c = this.counts(p); n = c.house * +v.house + c.hotel * +v.hotel + c.sky * +v.sky; }
    else if (+v.percent) {
      const pc = Math.round(p.cash * +v.percent / 100);
      if ((yield* this.ask({ p: p.id, kind: 'pick', title: x.name, opts: [{ id: 'pc', label: `${v.percent}% of your cash`, sub: usd(pc) }, { id: 'flat', label: usd(n) }], def: pc < n ? 'pc' : 'flat' })) === 'pc') n = pc;
    }
    for (const w of this.worksOf(p, 'taxCut')) n = Math.floor(n * (1 - w.fx.percent / 100));
    if (n <= 0) { this.log(`${p.name} has nothing to pay at ${x.name}`, p); return; }
    const haven = this.held(p, 'taxspace')[0], fraud = this.emps(p, 'noTax').find((e) => p.cash >= this.salary(p, e));
    if (haven || fraud) {
      const o = yield* this.ask({ p: p.id, kind: 'pick', title: `${x.name}: ${usd(n)}`, opts: [{ id: 'pay', label: `Pay ${usd(n)}` }, ...(haven ? [this.cardOpt(haven.deck, haven.id, 'haven')] : []), ...(fraud ? [{ ...this.cardOpt('emp', fraud.c.id, 'fraud'), sub: `${usd(this.salary(p, fraud))} now, ${usd(fraud.fx.court)} court fees` }] : [])], def: 'pay' });
      if (o === 'haven') { this.discard(p, haven); this.played(p, haven); return; }
      if (o === 'fraud') { yield* this.charge(p, this.salary(p, fraud!), 'bank', `Salary: ${fraud!.c.title}`); yield* this.addCourt(p, { title: 'Tax fraud', amount: Number(fraud!.fx.court) }); return; }
    }
    const mine = this.worksOf(p, 'irs')[0];
    if (mine) { const k = Math.min(n, this.s.pool); n -= k; if (k) this.log(`${p.name} pays ${usd(k)} of the tax out of the Pool`, p); }
    const paid = yield* this.charge(p, n, 'pool', x.name);
    for (const w of this.worksBy('irs')) if (w.owner !== p) this.gain(w.owner, Math.floor(paid * w.fx.tax / 100), w.c.title, 'pool');
  }

  counts(p: Player) {
    const c = { house: 0, hotel: 0, sky: 0, works: 0, transit: 0, prop: 0, open: 0, built: 0, improved: 0, util: 0, transitOwned: 0, emp: p.emps.length, monopoly: 0, share: Object.values(p.stocks).reduce((a, b) => a + b, 0) };
    for (const id of this.props(p)) {
      const d = this.s.deeds[id], x = this.sp(id);
      if (d.houses === 6) c.sky++; else if (d.houses === 5) c.hotel++; else c.house += d.houses;
      if (d.works) c.works++;
      if (d.bldg) c.transit++;
      c.prop++;
      if (!d.mort) c.open++;
      if (d.houses) c.built++;
      if (d.houses || d.works || d.bldg) c.improved++;
      if (x.type === 'utility') c.util++;
      if (TRANSIT.includes(x.type)) c.transitOwned++;
    }
    c.monopoly = this.c.groups.filter((g) => this.monopoly(p, g.id)).length;
    return c;
  }

  // ------------------------------------------------------------ properties
  price(p: Player, x: Space, percent = 100, landing = true) {
    let n = (x.price ?? 0) * percent / 100;
    if (landing) for (const e of this.emps(p, 'buyCut')) n *= 1 - e.fx.percent / 100;
    return Math.round(n + this.eventSum('propCost', 'amount', p));
  }
  give(p: Player, id: string) {
    this.s.deeds[id].owner = p.id;
    this.log(`${p.name} now owns ${this.name(id)}`, p, 'go');
  }

  *property(p: Player, x: Space, m: Move): Gen {
    const d = this.s.deeds[x.id];
    // rulebook: a railroad reached with the dice gives a travel voucher
    if (x.type === 'rail' && m.how === 'roll' && this.yes('railVoucher')) yield* this.drawTo(p, 'travel', 1, x.name);
    if (!d.owner) { if (!m.noBuy) yield* this.offer(p, x, m); return; }
    const mine = d.owner === p.id, owner = this.P(d.owner);
    if (d.mort) { this.log(`${x.name} is mortgaged: no rent`, p); return; }
    if (!mine) { if (m.noRent) this.log(`${p.name} advances to ${x.name} and pays no rent`, p); else yield* this.payRent(p, x, m); }
    if (x.type === 'prop') yield* this.groupWorks(p, x);
    if (p.pos !== x.id || p.jail || p.out || !['cab', 'harbor', 'airport'].includes(x.type) || this.disabled(x.id)) return;
    // travelling between cabs, harbors and airports
    const agent = this.emps(p, 'travelAny').find((e) => p.cash >= this.salary(p, e));
    const targets = (same: boolean) => this.c.spaces.filter((y) => ['cab', 'harbor', 'airport'].includes(y.type) && (y.type === x.type) === same && y.id !== x.id && this.on.has(y.id) && !this.disabled(y.id)).map((y) => y.id);
    const more = agent ? targets(false) : [], fare = this.R(mine ? 'transitFareOwn' : 'transitFare');
    if (p.cash < fare) return;
    const t = yield* this.pickSpace(p, `Travel from ${x.name}?`, `${usd(fare)} to ${mine ? 'the Pool' : owner.name}. You pay no rent there and cannot buy it.`, [...targets(true), ...more], [{ id: '-', label: 'Stay here', tone: 'go' }]);
    if (!t) return;
    if (more.includes(t)) yield* this.charge(p, this.salary(p, agent!), 'bank', `Salary: ${agent!.c.title}`);
    yield* this.charge(p, fare, mine ? 'pool' : owner, 'Travel');
    this.log(`${p.name} travels to ${this.name(t)}`, p);
    this.jump(p, t);
  }

  /** an unowned property: buy or auction */
  *offer(p: Player, x: Space, m: Move): Gen {
    let cost = this.price(p, x, m.price ?? 100);
    const cards = this.held(p, 'buy'), strike = this.event('noAuction');
    const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: x.name, text: 'Nobody owns this yet.', space: x.id, def: strike ? 'pass' : 'auction' }, () => [
      { id: 'buy', label: `Buy for ${usd(cost)}`, tone: 'go', off: p.cash < cost },
      ...cards.map((h) => { const n = Number(this.card(h.id).fx[0]?.amount ?? 0); return { ...this.cardOpt(h.deck, h.id, 'c' + h.uid), sub: n ? `Buy for ${usd(n)}` : 'Take it for free', off: p.cash < n }; }),
      strike ? { id: 'pass', label: 'Leave it', sub: 'Auctioneers are on strike' } : { id: 'auction', label: 'Put it up for auction' },
    ]);
    if (v === 'pass') return;
    if (v === 'auction') { yield* this.auction(x.id, p); return; }
    const h = cards.find((y) => 'c' + y.uid === v);
    if (h) { cost = Number(this.card(h.id).fx[0]?.amount ?? 0); this.discard(p, h); this.played(p, h); }
    // somebody may snatch it away
    for (const q of this.others(p)) {
      const r = this.held(q, 'rival')[0], n = this.price(q, x, 100, false);
      if (!r || q.cash < n || !(yield* this.react(q, r, `${p.name} is buying ${x.name}`, `Buy it yourself for ${usd(n)}?`, 'Buy it', 'No', { space: x.id }))) continue;
      if (yield* this.blocked(q, p, this.card(r.id).title)) continue;
      yield* this.charge(q, n, 'bank', x.name);
      if (!q.out) this.give(q, x.id);
      return;
    }
    yield* this.charge(p, cost, 'bank', x.name);
    this.give(p, x.id);
  }

  /** secret bids; whoever ties for the highest bid adds to it in another round */
  *auction(id: string, by: Player | null): Gen<Player | null> {
    const x = this.sp(id);
    if (this.event('noAuction')) { this.log('Auctioneers are on strike: no auction'); return null; }
    this.emit({ t: 'banner', title: `Auction: ${x.name}`, text: by ? `started by ${by.name}` : undefined, p: by?.id });
    const help: Record<string, number> = {}, bid: Record<string, number> = {};
    for (const q of this.alive) {
      bid[q.id] = 0;
      const h = this.held(q, 'bid')[0], n = h ? Number(this.card(h.id).fx[0].amount) : 0;
      if (h && (yield* this.react(q, h, `Auction: ${x.name}`, `The bank adds ${usd(n)} to your bid.`, 'Use it', 'Not now'))) help[q.id] = n;
    }
    const total = (q: Player) => (bid[q.id] ? bid[q.id] + (help[q.id] ?? 0) : 0);
    let l = this.alive;
    for (let round = 0; l.length; round++) {
      const a = yield* this.askAll(l.map((q) => ({ p: q.id, kind: 'bid' as const, title: `Auction: ${x.name}`, text: round ? `Tie at ${usd(bid[q.id])}! How much do you add?` : 'Your secret bid. The highest bid pays, $0 never wins.', min: 0, max: Math.max(0, q.cash - bid[q.id]), def: 0, space: id, step: 10 })));
      l.forEach((q, i) => { bid[q.id] += a[i]; });
      if (!round) for (const q of l) {
        const e = this.emps(q, 'haggle')[0], n = Number(e?.fx.amount), cost = e ? this.salary(q, e) : 0;
        if (!e || q.cash < cost + bid[q.id]) continue;
        const v = +(yield* this.ask({ p: q.id, kind: 'pick', title: e.c.title, text: `Bids: ${l.map((y) => `${y.name} ${usd(bid[y.id])}`).join(', ')}`, opts: [{ id: '0', label: 'Leave my bid', tone: 'go' }, { id: '1', label: `+${usd(n)}`, sub: `salary ${usd(cost)}`, off: q.cash < cost + bid[q.id] + n }, { id: '-1', label: `-${usd(n)}`, sub: `salary ${usd(cost)}`, off: bid[q.id] < n }], def: '0', secs: this.R('reactSecs') }));
        if (v) { yield* this.charge(q, cost, 'bank', `Salary: ${e.c.title}`); bid[q.id] += v * n; }
      }
      const top = Math.max(...l.map(total));
      l = top > 0 ? l.filter((q) => total(q) === top) : [];
      if (l.length > 1 && round >= 4) l = [l[Math.floor(this.rnd() * l.length)]];
      if (l.length <= 1) break;
    }
    let win: Player | null = l[0] ?? null;
    this.emit({ t: 'bids', space: id, bids: { ...bid }, winner: win?.id ?? null });
    if (!win) { this.log(`Nobody wants ${x.name}`); return null; }
    let pay = bid[win.id];
    for (const q of this.others(win)) {
      const h = this.held(q, 'lost')[0], n = h ? pay + Number(this.card(h.id).fx[0].amount) : 0;
      if (!h || q.cash < n || !(yield* this.react(q, h, 'You lost the auction', `Take ${x.name} for ${usd(n)}?`, 'Rig it', 'No'))) continue;
      if (yield* this.blocked(q, win, this.card(h.id).title)) continue;
      win = q; pay = n;
      break;
    }
    const price = pay;
    if (by && by !== win) for (const e of this.emps(win, 'auctionHelp')) pay = Math.round(pay * (1 - e.fx.percent / 100));
    yield* this.charge(win, pay, 'bank', `Auction: ${x.name}`);
    if (win.out) return null;
    for (const w of this.worksBy('auctionCut')) if (w.owner !== by) this.gain(w.owner, price * w.fx.percent / 100, w.c.title);
    this.give(win, id);
    return win;
  }

  // ------------------------------------------------------------ rent
  /** what landing on a space costs, with the reasons. per = dollars per pip if the dice decide */
  rent(id: string, p: Player | null, m: Partial<Move> = {}): { amount: number; why: string[]; per?: number } {
    const x = this.sp(id), d = this.s.deeds[id], why: string[] = [];
    if (!d?.owner || d.mort || this.disabled(id)) return { amount: 0, why: ['no rent'] };
    const o = this.P(d.owner), mega = this.worksOf(o, 'megaTower')[0];
    let n = 0, per: number | undefined;
    const by = (f: number, t: string) => { n *= f; why.push(t); };
    const cut = (f: number, t: string) => by(1 - f / 100, `${t} -${f}%`);
    if (x.type === 'prop') {
      let lv = d.houses;
      if (this.bldg(id)?.c.fx.some((f) => f.op === 'heritage')) lv = Math.max(...this.group(x.group!).map((y) => this.s.deeds[y.id].houses));
      n = x.rent?.[lv] ?? 0;
      why.push(lv === 0 ? 'no houses' : lv < 5 ? `${lv} house${lv > 1 ? 's' : ''}` : lv === 5 ? 'hotel' : 'skyscraper');
      if (!lv && this.monopoly(o, x.group)) by(this.R('monopolyMult'), `monopoly x${this.R('monopolyMult')}`);
      else if (!lv && this.majority(o, x.group)) by(this.R('majorityMult'), `majority x${this.R('majorityMult')}`);
      const slum = lv ? this.worksBy('slums').find((w) => w.space.group === x.group || this.leftGroup(w.space.group!) === x.group) : undefined;
      if (slum) cut(Number(slum.fx.percent), slum.c.title);
      for (const w of this.worksBy('shelter')) if (w.space.id === id) cut(100, w.c.title); else if (this.sameSide(w.space.id, id)) cut(Number(w.fx.percent), w.c.title);
      const tower = this.worksBy('tower').find((w) => w.space.group === x.group) ?? mega;
      if (tower) by(Number(tower.fx.mult), `${tower.c.title} x${tower.fx.mult}`);
    } else {
      const tab = this.c.tables[x.type as keyof Content['tables']];
      let k = this.props(o, [x.type]).filter((y) => !this.disabled(y)).length;
      for (const f of [...this.emps(o, 'extraOwned'), ...this.worksOf(o, 'extraOwned')]) if (list(f.fx.kinds).includes(x.type)) k++;
      if (p) k -= this.worksOf(p, 'fewer').filter((w) => w.fx.kind === x.type).length;
      if (x.type !== 'utility') k -= this.worksBy('hub').filter((w) => this.sameSide(w.space.id, id)).length;
      k = Math.min(tab.length, k);
      if (k <= 0) return { amount: 0, why: ['counts as none owned'] };
      const word = x.type === 'rail' ? 'railroad' : x.type;
      why.push(`${k} ${k === 1 ? word : word === 'utility' ? 'utilities' : word + 's'}`);
      if (x.type === 'utility' || m.dice) {
        per = m.dice ?? tab[k - 1];
        const roll = m.white?.length === 2 ? m.white[0] + m.white[1] : m.roll ?? 7;
        n = per * roll;
        why.push(`${usd(per)} x ${roll}`);
      } else {
        n = tab[k - 1];
        if (d.bldg || this.worksOf(o, 'allBuildings').length) by(this.R('transitBuildingMult'), `building x${this.R('transitBuildingMult')}`);
        if (x.type !== 'rail') for (const e of this.emps(o, 'transitMult')) by(Number(e.fx.mult), `${e.c.title} x${e.fx.mult}`);
      }
      if (mega) by(Number(mega.fx.mult), `${mega.c.title} x${mega.fx.mult}`);
    }
    if (m.mult) by(m.mult, `card x${m.mult}`);
    if (m.half) by(0.5, 'half');
    if (m.split) by(1 / m.split, `split by ${m.split}`);
    if (p) {
      for (const w of this.worksOf(p, 'rentCut')) cut(Number(w.fx.percent), w.c.title);
      for (const e of this.emps(p, 'rentCut')) cut(Number(e.fx.percent), e.c.title);
      if (TRANSIT.includes(x.type)) for (const e of this.emps(p, 'transitRent')) cut(Number(e.fx.percent), e.c.title);
    }
    if (m.cap !== undefined && n > m.cap) { n = m.cap; why.push(`at most ${usd(m.cap)}`); }
    return { amount: m.half || m.split ? Math.ceil(n) : Math.round(n), why, per };
  }

  *payRent(p: Player, x: Space, m: Move): Gen {
    const o = this.P(this.s.deeds[x.id].owner!), toBank = !!o.jail && this.event('jailRentBank', p);
    if (this.disabled(x.id)) { this.log(`${x.name} is out of order: no rent`, p); return; }
    if (o.jail && !toBank && this.yes('noRentInJail')) { this.log(`${o.name} is in jail: no rent for ${x.name}`, p); return; }
    if (o.skip && o.soup) { this.log(`${o.name} is at the Soup Kitchen: no rent for ${x.name}`, p); return; }
    if (p.noRentUntil) { this.log(`${p.name} is off the grid: no rent`, p); return; }
    if (x.type === 'utility' || m.dice) {
      // paid by the dice: the two white ones of this roll, or two new ones
      let w = m.dice ? undefined : m.white;
      if (w?.length !== 2) { w = [this.die(), this.die()]; this.emit({ t: 'dice', p: p.id, white: [...w], speed: '', extra: [], why: x.name }); }
      const per = this.rent(x.id, p, { ...m, white: w }).per ?? 0;
      m = { ...m, white: undefined, roll: per ? yield* this.magic(p, w[0] + w[1], per, x.name) : w[0] + w[1] };
    }
    const r = this.rent(x.id, p, m);
    let n = r.amount;
    if (n <= 0) { this.log(`No rent on ${x.name} (${r.why.join(', ')})`, p); return; }
    const insp = this.inspected(x.group);
    if (insp) { this.log(`The Housing Inspection stops the rent for ${x.name}: ${usd(n)} court fees for ${insp.name}`, p); yield* this.addCourt(insp, { title: `Housing inspection: ${x.name}`, amount: n }); return; }
    const comp = this.held(p, 'nextrent')[0];
    if (comp) { this.discard(p, comp); this.played(p, comp); return; }
    if (toBank) { yield* this.charge(p, n, 'bank', `Rent for ${x.name} (${o.name} is in jail)`); return; }

    for (;;) {
      const cards = this.held(p, 'rent'), couns = this.emps(p, 'counsellor').find((e) => n > Number(e.fx.over) && p.cash >= this.salary(p, e)), cover = this.cover(p, o, n);
      const v: string = yield* this.ask({
        p: p.id, kind: 'pick', title: `Rent for ${x.name}`, text: r.why.join(', '), space: x.id, amount: n, to: o.id, def: 'pay',
        opts: [
          { id: 'pay', label: `Pay ${usd(n - cover)}`, sub: `to ${o.name}${cover ? `, your insurance covers ${usd(cover)}` : ''}`, tone: 'go' },
          ...cards.map((h) => this.cardOpt(h.deck, h.id, 'c' + h.uid)),
          ...(couns ? [{ ...this.cardOpt('emp', couns.c.id, 'couns'), sub: `${usd(Math.round(n * couns.fx.factor))} court fees instead, salary ${usd(this.salary(p, couns))}` }] : []),
        ],
      });
      if (v === 'pay') break;
      if (v === 'couns') {
        const amount = Math.round(n * couns!.fx.factor);
        yield* this.charge(p, this.salary(p, couns!), 'bank', `Salary: ${couns!.c.title}`);
        this.discard(p, couns!.h);
        p.court.push({ uid: this.uid(), title: `Rent for ${x.name}`, amount, to: o.id });
        this.log(`${p.name} turns the rent into ${usd(amount)} court fees`, p);
        return;
      }
      const h = cards.find((y) => 'c' + y.uid === v)!, c = this.card(h.id), f = c.fx[0];
      this.discard(p, h);
      this.played(p, h);
      if (f.op === 'rentGrid') { p.noRentUntil = true; return; }
      if (f.op === 'rentBank') { this.gain(o, n, `Rent for ${x.name}, paid by the bank`); return; }
      if (f.op === 'rentDeflect' || f.op === 'rentSplit') {
        const share = f.op === 'rentSplit' ? Math.ceil(n * Number(f.percent) / 100) : n;
        const t = yield* this.pickPlayer(p, c.title, `Who pays ${usd(share)}?`, this.others(p).filter((q) => q !== o));
        // with two players left it simply lowers the rent
        if (yield* this.blocked(p, t ?? o, c.title)) continue;
        if (t) yield* this.charge(t, share, o, `Rent for ${x.name}, thanks to ${p.name}`);
        n -= share;
        if (n <= 0) return;
        continue;
      }
      if (yield* this.blocked(p, o, c.title)) continue;
      if (f.op === 'rentCap') { n = Math.min(n, Number(f.amount)); continue; }
      if (f.op === 'rentReverse') { if (yield* this.charge(o, n, p, `Reversed rent for ${x.name}`)) this.hot(o, p); }
      return;
    }
    // somebody else may collect it
    let to = o;
    for (const q of this.others(p)) {
      const h = q !== o ? this.held(q, 'otherrent')[0] : undefined;
      if (!h || !(yield* this.react(q, h, `${p.name} pays ${o.name} ${usd(n)} rent`, 'Collect it yourself?', 'Take it', 'No'))) continue;
      if (yield* this.blocked(q, o, this.card(h.id).title)) continue;
      to = q;
      break;
    }
    const c = this.cover(p, o, n);
    if (c > 0) {
      n -= c;
      this.log(`The insurance covers ${usd(c)} of ${p.name}'s rent`, p);
      this.gain(to, Math.min(Math.floor(c / 3), 1000), 'Insurance Company', 'pool');
      if (p.ins!.rolls <= 0) p.ins = undefined;
    }
    const paid = yield* this.charge(p, n, to, `Rent for ${x.name}`);
    if (!paid || to.out) return;
    p.stats.rentPaid += paid; to.stats.rentGot += paid;
    this.hot(p, to);
    const irs = this.worksBy('irs').find((w) => w.space.group && w.space.group === x.group);
    if (irs) { const t = Math.min(to.cash, Math.round(paid * irs.fx.percent / 100)); to.cash -= t; this.s.pool += t; this.emit({ t: 'money', from: to.id, to: 'pool', amount: t, why: irs.c.title }); }
  }
  /** what an insurance pays of a rent */
  cover(p: Player, owner: Player, n: number) {
    if (!p.ins) return 0;
    const own = this.worksOf(owner, 'groupToll').find((w) => w.fx.then === 'insurance');
    return Math.min(n, Math.round(p.ins.amt * (own ? Number(own.fx.rateOwn) : p.ins.rate)));
  }
  /** Hot Potato wanders with the rent */
  hot(from: Player, to: Player) {
    for (const c of from.court.filter((k) => k.card && this.card(k.card.id).fx.some((f) => f.hot))) { from.court.splice(from.court.indexOf(c), 1); to.court.push(c); this.log(`${to.name} gets the Hot Potato from ${from.name}`, to, 'bad'); }
  }

  /** buildings that act on a whole color group */
  *groupWorks(p: Player, x: Space): Gen {
    for (const { id } of this.group(x.group!)) {
      const b = this.bldg(id);
      for (const f of b?.c.fx ?? []) {
        if (p.jail || p.out || p.pos !== x.id) return;
        if (f.op === 'safehouse') { p.safe = x.group; this.log(`${p.name} is protected by the FBI Safehouse`, p); }
        if (f.op === 'groupAll') for (const q of this.others(b!.owner)) yield* this.charge(q, f.amount, b!.owner, b!.c.title);
        if (f.op === 'groupStock') { yield* this.dividends(null, b!.c.title); if (id === x.id) yield* this.buyStock(p, 1); }
        if (f.op === 'soup' && id === x.id) {
          const v = +(yield* this.ask({ p: p.id, kind: 'pick', title: b!.c.title, text: `Skip turns and collect ${f.percent}% of the Pool each time? You get no rent meanwhile.`, opts: Array.from({ length: Number(f.max) + 1 }, (_, i) => ({ id: String(i), label: i ? `Skip ${i} turn${i > 1 ? 's' : ''}` : 'No' })), def: '0' }));
          if (v) { p.skip += v; p.soup = Number(f.percent); }
        }
        if (f.op === 'groupToll') yield* this.groupToll(p, x, b!, f);
      }
    }
  }
  *groupToll(p: Player, x: Space, b: NonNullable<ReturnType<Game['bldg']>>, f: Fx): Gen {
    const own = b.owner === p, title = b.c.title;
    let n = Number(f.amount || 0);
    if (f.per) n += Number(f.per) * this.s.piles.travel.out.length;
    if (f.house) n += Number(f.house) * this.group(x.group!).reduce((a, y) => a + Math.min(4, this.s.deeds[y.id].houses), 0);
    if (!own) yield* this.charge(p, n * this.childCut(p, b.c), b.owner, `${title} on ${b.space.name}`);
    if (p.out) return;
    switch (f.then) {
      case 'skip': if (!own) { p.skip++; this.log(`${p.name} gets lost in the ${title} and loses the next turn`, p, 'bad'); } break;
      case 'hire': if (!own) yield* this.drawTo(p, 'emp', 1, title); break;
      case 'playroll3': yield* this.drawTo(p, 'roll3', 1, title); yield* this.playRoll3(p); break;
      case 'peek': {
        const l = (Object.keys(this.s.piles) as DeckId[]).filter((k) => this.s.piles[k].draw.length && k !== 'roll3');
        const v: DeckId | '-' = yield* this.ask({ p: p.id, kind: 'pick', title, text: 'Look at the top card of a deck?', opts: [{ id: '-', label: 'No' }, ...l.map((k) => ({ id: k, label: DECK_NAME[k], card: { deck: k, id: '' } }))], def: '-' });
        if (v !== '-') { const id = this.s.piles[v].draw.at(-1)!; yield* this.ask({ p: p.id, kind: 'pick', title: `The next ${DECK_NAME[v]} card`, card: { deck: v, id }, text: this.card(id).text, opts: [{ id: 'ok', label: 'Got it', tone: 'go' }], def: 'ok' }); }
        break;
      }
      case 'peoplemover': {
        const t = yield* this.pickSpace(p, title, 'Move directly to any space on this track? Nothing happens there.', this.tracks.get(p.track)!.spaces.filter((s) => s !== p.pos), [{ id: '-', label: 'Stay here', tone: 'go' }]);
        if (t) this.jump(p, t);
        break;
      }
      case 'voucher': yield* this.usedVoucher(p, title); break;
      case 'metro': {
        const per = Number(own ? f.cornerOwn : f.corner);
        const t = yield* this.pickSpace(p, title, `Advance to any space except a Subway for ${usd(per)} per corner on the way?`, this.everywhere().filter((s) => this.sp(s).type !== 'subway' && s !== p.pos), [{ id: '-', label: 'Stay here', tone: 'go' }]);
        if (!t) break;
        const k = (this.route(p, (s) => s === t) ?? []).filter((w) => { const l = this.tracks.get(w.track)!.spaces; return l.indexOf(w.pos) % (l.length / 4) === 0; }).length;
        yield* this.charge(p, k * per, own ? 'pool' : b.owner, title);
        yield* this.advance(p, (s) => s === t, { how: 'voucher', max: true });
        break;
      }
      case 'insurance': {
        const rolls = Number(f.rolls), max = Math.min(Number(f.max), Math.floor(p.cash / rolls));
        const a: number = max > 0 ? yield* this.ask({ p: p.id, kind: 'number', title, text: `Insure each of your next ${rolls} rolls with how much? You pay ${rolls} times this to the Pool, every dollar covers ${f.rate} dollars of rent.`, min: 0, max, def: 0, step: 50 }) : 0;
        if (a) { yield* this.charge(p, a * rolls, 'pool', title); p.ins = { amt: a, rolls, rate: Number(f.rate) }; }
        break;
      }
      case 'flea': {
        if (!own) {
          if (p.cash < f.price || !(yield* this.yesNo(p, title, `Pay the Pool ${usd(f.price)} and roll a die for a random used card?`, `Pay ${usd(f.price)}`, 'No'))) break;
          yield* this.charge(p, f.price, 'pool', title);
        }
        const map: DeckId[] = ['roll3', 'cc', 'shady', 'shen', 'chance', 'travel'], dice = Array.from({ length: own ? 2 : 1 }, () => this.die());
        this.emit({ t: 'dice', p: p.id, white: dice, speed: '', extra: [], why: title });
        const got: { deck: DeckId; id: string }[] = [];
        for (const k of dice) { const deck = map[k - 1], out = this.s.piles[deck].out; if (out.length) got.push({ deck, id: out.splice(Math.floor(this.rnd() * out.length), 1)[0] }); }
        if (!got.length) { this.log('That discard pile is empty', p); break; }
        const i = got.length > 1 ? +(yield* this.ask({ p: p.id, kind: 'pick', title, text: 'Keep one', opts: got.map((c, k) => this.cardOpt(c.deck, c.id, String(k))), def: '0' })) : 0;
        got.forEach((c, k) => { if (k !== i) this.s.piles[c.deck].out.push(c.id); });
        const c = got[i];
        if (c.deck !== 'travel' && c.deck !== 'roll3') { yield* this.play(p, c.deck, c.id); break; }
        if (c.deck === 'travel' && p.vouchers.length >= this.R('maxVouchers')) { this.toPile('travel', c.id); this.log(`${p.name} cannot hold more travel vouchers`, p); break; }
        const h: Held = { uid: this.uid(), id: c.id, deck: c.deck };
        this.slot(p, c.deck).push(h);
        this.played(p, h, 'gets');
        this.log(`${p.name} finds ${this.card(c.id).title}`, p);
        break;
      }
      case 'college': {
        const price = Number(own ? f.own : f.price);
        for (let i = 0; i < Number(f.max) && p.emps.length && p.cash >= price && this.s.piles.emp.draw.length; i++) {
          const v: string = yield* this.ask({ p: p.id, kind: 'pick', title, text: `Replace an employee for ${usd(price)}?`, opts: [{ id: '-', label: 'Done', tone: 'go' }, ...p.emps.map((h) => this.cardOpt('emp', h.id, 'u' + h.uid))], def: '-' });
          if (v === '-') break;
          yield* this.charge(p, price, own ? 'pool' : b.owner, title);
          yield* this.drawTo(p, 'emp', 1, title);
          this.discard(p, p.emps.find((y) => 'u' + y.uid === v)!);
        }
        break;
      }
      case 'gang': {
        if (p.cash < f.price || !(yield* this.yesNo(p, title, `Pay ${own ? 'the bank' : b.owner.name} ${usd(f.price)} to see ${f.n} Shady Business cards and pick one?`, `Pay ${usd(f.price)}`, 'No'))) break;
        yield* this.charge(p, f.price, own ? 'bank' : b.owner, title);
        const l: string[] = [];
        for (let i = 0; i < Number(f.n); i++) { const c = this.pull('shady'); if (c) l.push(c); }
        if (!l.length) break;
        const v = +(yield* this.ask({ p: p.id, kind: 'pick', title, text: 'Pick one', opts: l.map((id, i) => this.cardOpt('shady', id, String(i))), def: '0' }));
        this.s.piles.shady.draw.push(...l.filter((_, i) => i !== v));
        this.shuffle(this.s.piles.shady.draw);
        yield* this.play(p, 'shady', l[v]);
        break;
      }
      case 'stable': {
        const price = Number(own ? f.own : f.price), horse = this.c.decks.emp.find((c) => c.fx.some((y) => y.op === 'plusOne'));
        if (x.id !== b.space.id || !horse || p.cash < price || (b.h.horses ?? 0) >= Number(f.max)) break;
        if (!(yield* this.yesNo(p, title, `Buy a ${horse.title} for ${usd(price)}? ${horse.text}`, 'Buy it', 'No', { card: { deck: 'emp', id: horse.id } }))) break;
        yield* this.charge(p, price, own ? 'pool' : b.owner, title);
        b.h.horses = (b.h.horses ?? 0) + 1;
        p.emps.push({ uid: this.uid(), id: horse.id, deck: 'emp', extra: true });
        this.log(`${p.name} buys a ${horse.title}`, p);
      }
    }
  }
  *usedVoucher(p: Player, why: string): Gen {
    const out = this.s.piles.travel.out, ids = [...new Set(out)];
    if (!ids.length || p.vouchers.length >= this.R('maxVouchers')) { this.log(`${p.name} cannot take a used travel voucher`, p); return; }
    const v = yield* this.ask({ p: p.id, kind: 'pick', title: why, text: 'Take a used travel voucher', opts: ids.map((id) => this.cardOpt('travel', id)), def: ids[0] });
    out.splice(out.indexOf(v), 1);
    p.vouchers.push({ uid: this.uid(), id: v, deck: 'travel' });
    this.log(`${p.name} takes a used travel voucher: ${this.card(v).title}`, p);
  }

  // ------------------------------------------------------------ travel vouchers
  /** true = the turn goes on as if nothing had moved (Private Jet, or changed one's mind) */
  *voucher(p: Player, uid: number): Gen<Trip> {
    const first = p.vouchers.find((h) => h.uid === uid);
    if (!first) return 'no';
    const F = (h: Held) => this.card(h.id).fx[0], steps = this.c.rules.combine !== 'sum', used = [first];
    const cost = () => this.eventSum('voucherCost', 'amount', p);
    const rest = () => (F(first).combine && !this.event('noVouchers', p) ? p.vouchers.filter((h) => F(h).combine && !used.includes(h)) : []);
    if (steps) {
      // one after the other: each move is finished with everything that happens on its space, then the next voucher may follow
      if (!(yield* this.ride(p, used))) return 'no';
      while (!p.out && !p.jail && rest().length && p.cash >= cost()) {
        const v: string = yield* this.ask({ p: p.id, kind: 'turn', title: 'Play another voucher?', text: `You are on ${this.name(p.pos)}.${p.subway ? ' Another voucher takes you away from the subway.' : p.reverse ? ' Your next move goes backwards, with a voucher too.' : ''}`, def: '-' }, () => [{ id: '-', label: 'No, stay here', tone: 'go' }, ...rest().map((h) => ({ ...this.cardOpt('travel', h.id, 'v' + h.uid), sub: cost() ? `Costs ${usd(cost())}` : undefined, off: p.cash < cost() }))]);
        if (v === 'interrupt') { yield* this.interrupted(p); continue; }
        const h = rest().find((x) => 'v' + x.uid === v);
        if (!h) break;
        if (yield* this.ride(p, [h])) used.push(h);
      }
    } else {
      // rulebook: all of them at once, only the last space counts
      while (rest().length && p.cash >= cost() * (used.length + 1)) {
        const net = used.reduce((a, h) => a + (F(h).op === 'vSteps' ? Number(F(h).n) : 0), 0);
        const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: 'Combine vouchers?', text: `${used.map((h) => this.card(h.id).title).join(' + ')}${net ? ` = ${net > 0 ? '+' : ''}${net}` : ''}`, opts: [{ id: '-', label: 'Go!', tone: 'go' }, ...rest().map((h) => this.cardOpt('travel', h.id, 'v' + h.uid))], def: '-' });
        if (v === '-') break;
        used.push(rest().find((h) => 'v' + h.uid === v)!);
      }
      if (!(yield* this.ride(p, used))) return 'no';
    }
    if (!used.some((h) => F(h).again)) return 'done';
    this.t.vouchers = 0;
    this.log(`${p.name} takes another turn`, p);
    return 'again';
  }
  /** moves with one voucher or several added up. false = never mind, nothing was used */
  *ride(p: Player, used: Held[]): Gen<boolean> {
    const F = (h: Held) => this.card(h.id).fx[0], steps = used.reduce((a, h) => a + (F(h).op === 'vSteps' ? Number(F(h).n) : 0), 0);
    const main = used.find((h) => F(h).op === 'vKind') ?? used[0], f = F(main);
    const l = this.tracks.get(p.track)!.spaces, at = l.indexOf(p.pos), q = l.length / 4, dir = p.reverse ? -1 : 1;
    let l2: string[] | null = null;
    if (f.op === 'vKind') l2 = this.c.spaces.filter((x) => list(f.kinds).includes(x.type) && this.on.has(x.id) && x.id !== p.pos && this.route(p, (y) => y === x.id)).map((x) => x.id);
    if (f.op === 'vTrack') l2 = l.filter((x) => x !== p.pos);
    if (f.op === 'vTransit') l2 = l.filter((x) => this.isStation(x) && x !== p.pos);
    if (f.op === 'vSide') { const n = dir > 0 ? q - (at % q) : at % q || q; l2 = Array.from({ length: n }, (_, i) => l[(at + dir * (i + 1) + l.length) % l.length]); }
    const quiet = f.op === 'vKind' || f.op === 'vTransit';
    const to = l2 ? yield* this.pickSpace(p, this.card(main.id).title, quiet ? 'Where to? You pay no rent there.' : 'Where to?', l2, [{ id: '-', label: 'Never mind' }]) : null;
    if (l2 && !to) return false;
    this.t.vouchers++;
    yield* this.charge(p, this.eventSum('voucherCost', 'amount', p) * used.length, 'bank', 'Fuel Shortage');
    for (const h of used) {
      this.played(p, h);
      const cf = this.held(p, 'voucher')[0], fees = cf ? Number(this.card(cf.id).fx[0].court) : 0;
      if (cf && (yield* this.yesNo(p, this.card(cf.id).title, `Keep ${this.card(h.id).title}? It costs ${usd(fees)} court fees.`, 'Keep it', 'No', { card: { deck: cf.deck, id: cf.id } }))) {
        p.hand.splice(p.hand.indexOf(cf), 1);
        this.played(p, cf);
        yield* this.addCourt(p, { title: this.card(cf.id).title, amount: fees, card: cf });
      } else this.discard(p, h);
      if (F(h).expire) yield* this.expire(p);
    }
    const m: Move = { how: 'voucher', max: true };
    if (f.op === 'vSteps') { if (steps) yield* this.walk(p, steps, m); return true; }
    if (f.op === 'vBridge') { yield* this.advance(p, (x) => this.sp(x).type === 'bridge', m); p.bridge = true; return true; }
    if (dir < 0 && (f.op === 'vSide' || f.op === 'vTrack')) { yield* this.walk(p, (at - l.indexOf(to!) + l.length) % l.length, m); return true; }
    if (quiet && steps) {
      // the harbor or airport is only a stopover
      const way = this.route(p, (x) => x === to)!;
      for (const w of way) { this.go(p, w.pos, w.track); if (w !== way.at(-1)) yield* this.pass(p, m, 1); }
      yield* this.walk(p, steps, m);
    } else yield* this.advance(p, (x) => x === to, quiet ? { ...m, noRent: true, noBuy: true } : m, true);
    if (f.op === 'vTransit') p.transit = true;
    return true;
  }
  *expire(p: Player): Gen {
    for (const q of this.order(p)) {
      if (!q.vouchers.length) continue;
      const k = this.held(q, 'expire')[0];
      if (k && (yield* this.react(q, k, 'All travel vouchers expire', 'Keep yours?', 'Keep them', 'Let them go'))) continue;
      for (const h of [...q.vouchers]) this.discard(q, h);
      this.log(`${q.name}'s travel vouchers expire`, q);
    }
  }

  // ------------------------------------------------------------ jail and court fees
  *jail(p: Player, why: string): Gen {
    if (p.jail || p.out) return;
    const end = () => { if (p.id === this.s.turn) throw new EndTurn('jail'); };
    const others = this.others(p).filter((q) => !q.jail), cards = this.held(p, 'jailing').filter((h) => this.card(h.id).fx[0].op !== 'jailSwap' || others.length);
    if (cards.length) {
      const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: 'You are going to jail', text: why, opts: [{ id: '-', label: 'Go to jail' }, ...cards.map((h) => this.cardOpt(h.deck, h.id, 'c' + h.uid))], def: '-' });
      const h = cards.find((y) => 'c' + y.uid === v);
      if (h) {
        this.discard(p, h);
        this.played(p, h);
        const t = this.card(h.id).fx[0].op === 'jailSwap' ? yield* this.pickPlayer(p, this.card(h.id).title, 'Who goes instead of you?', others) : null;
        if (!t) return end();
        if (!(yield* this.blocked(p, t, this.card(h.id).title))) { yield* this.jail(t, `Instead of ${p.name}`); return end(); }
      }
    }
    this.jump(p, this.c.spaces.find((x) => x.type === 'jail')!.id);
    p.jail = 1; p.stats.jail++; p.reverse = false; p.safe = undefined;
    // fees that depend on something are fixed now
    for (const c of p.court) if (c.per) { c.amount = this.courtAmount(p, c); c.per = undefined; }
    this.emit({ t: 'banner', title: `${p.name} goes to jail`, text: why, p: p.id, tone: 'bad' });
    end();
  }
  courtAmount(p: Player, c: Omit<Court, 'uid'>): number {
    const k = this.counts(p) as Record<string, number>;
    let n = c.amount;
    for (const [key, v] of Object.entries(c.per ?? {})) n += key === 'invest' ? p.invest * Number(v) / 100 : (k[key] ?? 0) * Number(v);
    return Math.round(n);
  }
  lawyer(p: Player) { return this.worksOf(p, 'lawyer').reduce((a, w) => a * (1 - w.fx.percent / 100), 1); }
  courtTotal(p: Player) { const f = this.lawyer(p); return p.court.reduce((a, c) => a + Math.floor(this.courtAmount(p, c) * f), 0); }
  *addCourt(p: Player, c: Omit<Court, 'uid'>): Gen {
    const e = this.emps(p, 'courtPass')[0];
    if (e && this.others(p).length && (yield* this.useEmp(p, e, `${c.title}: ${usd(this.courtAmount(p, c))} court fees. Pass them on to somebody else?`))) {
      const t = yield* this.pickPlayer(p, e.c.title, 'Who gets the court fees?');
      if (t && !(yield* this.blocked(p, t, e.c.title))) p = t;
    }
    p.court.push({ ...c, uid: this.uid() });
    this.log(`${p.name} gets court fees: ${c.title}`, p, 'bad');
  }
  dropCourt(p: Player, c: Court) { const i = p.court.indexOf(c); if (i >= 0) p.court.splice(i, 1); if (c.card) this.toPile(c.card.deck, c.card.id); }
  *payCourt(p: Player): Gen {
    const f = this.lawyer(p);
    for (const c of [...p.court]) {
      const n = Math.floor(this.courtAmount(p, c) * f), to = c.to ? this.P(c.to) : null;
      this.dropCourt(p, c);
      yield* this.charge(p, n, to && !to.out ? to : 'bank', `Court fees: ${c.title}`);
      if (p.out) return;
    }
  }
  /** can this card do something about the court fees? Some only work on fees that came with a card */
  courtHelp(p: Player, c: Card) { return c.fx.some((f) => (f.op === 'courtClear' && f.scope === 'all' ? p.court.length > 0 : p.court.some((x) => x.card))); }
  bail(p: Player) { return this.emps(p, 'noBail').length ? 0 : this.R('bail') + this.others(p).reduce((a, q) => a + this.empN(q, 'bailPlus'), 0); }
  *jailTurn(p: Player): Gen {
    const last = p.jail >= this.R('jailTurns');
    for (;;) {
      const bail = this.bail(p), fees = this.courtTotal(p), total = bail + fees, out = this.held(p, 'injail')[0];
      const v: string = yield* this.ask({ p: p.id, kind: 'turn', title: 'You are in jail', text: `Try ${p.jail} of ${this.R('jailTurns')}`, def: 'roll' }, () => [
        { id: 'roll', label: 'Roll for doubles', sub: last ? `Last try, then ${usd(total)} is due` : fees ? `Doubles save the bail, not the ${usd(fees)} court fees` : undefined, tone: 'go' },
        { id: 'bail', label: `Pay ${usd(total)}`, sub: `Bail ${usd(bail)}${fees ? ` and court fees ${usd(fees)}` : ''}`, off: p.cash < total },
        ...(out ? [{ ...this.cardOpt(out.deck, out.id, 'card') }] : []),
        ...this.held(p, 'court').filter((h) => this.courtHelp(p, this.card(h.id))).map((h) => this.cardOpt(h.deck, h.id, 'h' + h.uid)),
      ]);
      if (v === 'interrupt') { yield* this.interrupted(p); continue; }
      if (v[0] === 'h') { yield* this.playHeld(p, p.hand.find((h) => 'h' + h.uid === v)!); continue; }
      if (v === 'card') { this.discard(p, out!); this.played(p, out!); this.release(p); break; }
      if (v === 'bail') { yield* this.leave(p, bail); break; }
      const a = this.die(), b = this.die();
      this.emit({ t: 'dice', p: p.id, white: [a, b], speed: '', extra: [], why: 'jail' });
      this.log(`${p.name} rolls ${a} + ${b} in jail`, p);
      if (a !== b && !last) { p.jail++; return; }
      yield* this.leave(p, a === b ? 0 : bail);
      const r = (this.s.dice = this.count(p, [a, b], '', []));
      yield* this.moveRoll(p, r);
      return;
    }
    yield* this.moves(p);
  }
  *leave(p: Player, bail: number): Gen {
    const cop = this.worksBy('bail').find((w) => w.owner !== p);
    yield* this.charge(p, bail, cop ? cop.owner : 'pool', 'Bail');
    yield* this.payCourt(p);
    this.release(p);
  }
  release(p: Player) {
    p.jail = 0;
    this.log(`${p.name} is out of jail`, p, 'go');
    const w = this.worksBy('prison')[0];
    if (w) { this.log(`The ${w.c.title} sends ${p.name} to ${w.space.name}`, p); this.jump(p, w.space.id); }
  }

  // ------------------------------------------------------------ stocks
  stock(id: string) { return this.c.stocks.find((s) => s.id === id)!; }
  shares(p: Player, id: string) { return (p.stocks[id] ?? 0) - (p.loans[id] ?? 0); }
  dividend(p: Player, id: string) {
    const x = this.stock(id), n = x ? this.shares(p, id) : 0;
    if (n <= 0) return 0;
    let v = x.div[Math.min(n, x.div.length) - 1] * (this.eventFx('stockSoar', p)?.mult ?? 1);
    for (const m of this.s.divMods) if (m.stock === id) v *= m.factor;
    return Math.ceil(v);
  }
  /** pays dividends; null = all companies (Stock Exchange) */
  *dividends(ids: string[] | null, why: string, mult: (p: Player, id: string) => number = () => 1): Gen {
    if (this.event('noStocks')) { this.log('Public Holiday: no dividends'); return; }
    for (const q of this.order(this.cur)) {
      let n = 0;
      for (const id of ids ?? this.c.stocks.map((s) => s.id)) n += this.dividend(q, id) * mult(q, id);
      const h = n ? this.held(q, 'dividend')[0] : undefined;
      if (h) { n *= Number(this.card(h.id).fx[0].mult); this.discard(q, h); this.played(q, h); }
      this.gain(q, n, `Dividends: ${why}`);
    }
    this.s.divMods = this.s.divMods.filter((m) => (ids && !ids.includes(m.stock)) || --m.left > 0);
  }
  par(id: string, p?: Player) { return this.stock(id).par * (this.eventFx('stockSoar', p)?.mult ?? 1); }
  *buyStock(p: Player, n: number, except: string[] = []): Gen<string[]> {
    const got: string[] = [];
    if (this.event('noStocks')) return got;
    for (let i = 0; i < n; i++) {
      const l = this.c.stocks.filter((s) => this.s.bank[s.id] > 0 && !except.includes(s.id));
      if (!l.length) break;
      const v = yield* this.ask({ p: p.id, kind: 'pick', title: 'Stock Exchange', text: 'Buy a share?', opts: [{ id: '-', label: 'No, thanks' }, ...l.map((s) => ({ id: s.id, label: s.name, sub: `${usd(this.par(s.id, p))}, you own ${p.stocks[s.id] ?? 0}`, off: p.cash < this.par(s.id, p) }))], def: '-' });
      if (v === '-') break;
      yield* this.charge(p, this.par(v, p), 'bank', `Share of ${this.stock(v).name}`);
      p.stocks[v] = (p.stocks[v] ?? 0) + 1; this.s.bank[v]--;
      got.push(v);
      this.log(`${p.name} buys a share of ${this.stock(v).name}`, p);
    }
    return got;
  }
  *stockExchange(p: Player): Gen {
    yield* this.dividends(null, 'Stock Exchange');
    const got = yield* this.buyStock(p, 1), ins = this.held(p, 'stock')[0], e = this.emps(p, 'secondShare')[0];
    if (got.length && ins && (yield* this.react(p, ins, this.card(ins.id).title, 'Buy another share?', 'Yes', 'No', { secs: 0 }))) yield* this.buyStock(p, 1);
    if (got.length && e && (yield* this.useEmp(p, e, 'Buy a second, different share?'))) yield* this.buyStock(p, 1, got);
    for (const q of this.others(p)) { const t = this.emps(q, 'tradeAlong')[0]; if (t && (yield* this.useEmp(q, t, `${p.name} is at the Stock Exchange. Buy a share too?`))) yield* this.buyStock(q, 1, got); }
  }

  // ------------------------------------------------------------ investments
  *changeInvest(p: Player, next: (n: number) => number, why: string): Gen {
    if (p.out) return;
    if (this.event('investLock', p)) { this.log(`Closing Bell: ${p.name}'s investment does not change`, p); return; }
    const old = p.invest, n = Math.max(0, Math.round(next(old)));
    if (n === old) return;
    if (n < old) {
      if (p.safe) { this.log(`${p.name} is safe in the FBI Safehouse`, p); return; }
      const cards = this.held(p, 'investhit'), adv = this.emps(p, 'investGuard').find((e) => p.cash >= this.salary(p, e));
      const v: string = cards.length || adv ? yield* this.ask({ p: p.id, kind: 'pick', title: why, text: `Your investment would drop from ${usd(old)} to ${usd(n)}.`, opts: [{ id: '-', label: 'Let it happen' }, ...cards.map((h) => this.cardOpt(h.deck, h.id, 'c' + h.uid)), ...(adv ? [{ ...this.cardOpt('emp', adv.c.id, 'adv'), sub: `Salary ${usd(this.salary(p, adv))}` }] : [])], def: '-' }) : '-';
      if (v === 'adv') { yield* this.charge(p, this.salary(p, adv!), 'bank', `Salary: ${adv!.c.title}`); this.log(`${adv!.c.title} protects ${p.name}'s investment`, p); return; }
      const h = cards.find((y) => 'c' + y.uid === v);
      if (h) {
        this.discard(p, h);
        this.played(p, h);
        if (this.card(h.id).fx[0].op === 'flipInvest') { p.invest = old + (old - n); this.log(`${p.name}'s investment grows to ${usd(p.invest)} instead`, p, 'go'); }
        return;
      }
    }
    p.invest = n;
    this.log(`${p.name}'s investment: ${usd(old)} to ${usd(n)}`, p, n > old ? 'go' : 'bad');
  }

  // ------------------------------------------------------------ Roll 3
  *playRoll3(p: Player): Gen {
    if (this.event('noRoll3')) { this.log('Illegal Gambling: Roll 3 is not played'); return; }
    const n = Number(this.eventFx('roll3Dice')?.n ?? 3);
    const nums = (h: Held) => list(this.card(h.id).fx[0]?.nums).map(Number);
    yield* this.ask({ p: p.id, kind: 'pick', title: 'Roll Three', text: p.roll3.length ? `Your cards: ${p.roll3.map((h) => this.card(h.id).title).join(' | ')}` : 'You have no Roll 3 card.', opts: [{ id: 'ok', label: 'Roll!', tone: 'go' }], def: 'ok' });
    let d: number[] = [];
    const roll = () => { d = Array.from({ length: n }, () => this.die()).sort(); this.emit({ t: 'dice', p: p.id, white: [...d], speed: '', extra: [], why: 'Roll 3' }); this.log(`Roll 3: ${d.join('-')}`, p); };
    roll();
    const e = this.emps(p, 'reroll3')[0];
    if (e && (yield* this.useEmp(p, e, `You rolled ${d.join('-')}. Roll again?`))) roll();
    const hits = (h: Held) => { const rest = [...d]; return nums(h).filter((x) => { const i = rest.indexOf(x); if (i >= 0) rest.splice(i, 1); return i >= 0; }).length; };
    const pay = (q: Player, k: number) => (k >= 3 ? this.R(q === p ? 'roll3Own' : 'roll3Three') : k === 2 ? this.R('roll3Two') : k === 1 ? this.R('roll3One') : 0);
    const win = (q: Player, min: number) => q.roll3.filter((h) => hits(h) >= min);
    const sum = (q: Player, min: number) => win(q, min).reduce((a, h) => a + pay(q, hits(h)), 0);
    // everybody decides at the same time
    const l = this.order(p).filter((q) => win(q, 1).length);
    const a = yield* this.askAll(l.map((q) => ({
      p: q.id, kind: 'pick' as const, title: `Roll 3: ${d.join('-')}`, text: `Your cards: ${q.roll3.map((h) => `${this.card(h.id).title} (${hits(h)})`).join(' | ')}. Cashed in cards are gone.`,
      opts: [...(win(q, 2).length && win(q, 2).length < win(q, 1).length ? [{ id: '2', label: `Cash in 2 or 3 matches: ${usd(sum(q, 2))}`, tone: 'go' as const }] : []), { id: '1', label: `Cash in everything: ${usd(sum(q, 1))}`, tone: 'go' as const }, { id: '0', label: 'Keep my cards' }],
      def: win(q, 2).length ? (win(q, 2).length < win(q, 1).length ? '2' : '1') : '0', secs: this.R('reactSecs') * 2,
    })));
    for (let i = 0; i < l.length; i++) {
      const q = l[i], min = +a[i];
      if (!min) continue;
      let got = sum(q, min);
      for (const h of win(q, min)) this.discard(q, h);
      for (const o of this.others(q)) {
        const h = this.held(o, 'roll3win')[0], half = h ? Math.floor(got * Number(this.card(h.id).fx[0].percent) / 100) : 0;
        if (!h || !(yield* this.react(o, h, `${q.name} wins ${usd(got)} in Roll 3`, `Take ${usd(half)} of it?`, 'Take it', 'No'))) continue;
        if (yield* this.blocked(o, q, this.card(h.id).title)) continue;
        this.gain(o, half, 'Share of a Roll 3 win');
        got -= half;
        break;
      }
      this.gain(q, got, 'Roll 3');
    }
  }

  // ------------------------------------------------------------ employees
  *stealEmp(p: Player, why: string, optional = false): Gen<boolean> {
    const isUnion = (h: Held) => this.cardOf(h).fx.some((f) => f.op === 'union');
    const l = this.others(p).flatMap((q) => q.emps.filter((h) => !q.emps.some(isUnion) || isUnion(h)).map((h) => ({ q, h })));
    if (!l.length) { this.log('There is no employee to steal', p); return false; }
    const v: string = yield* this.ask({ p: p.id, kind: 'pick', title: why, text: 'Steal which employee?', opts: [...(optional ? [{ id: '-', label: 'Nobody' }] : []), ...l.map(({ q, h }) => ({ ...this.cardOpt('emp', h.id, 'u' + h.uid), sub: `works for ${q.name}`, player: q.id }))], def: optional ? '-' : 'u' + l[0].h.uid });
    const t = l.find(({ h }) => 'u' + h.uid === v);
    if (!t || (yield* this.blocked(p, t.q, why))) return false;
    t.q.emps.splice(t.q.emps.indexOf(t.h), 1);
    p.emps.push(t.h);
    this.log(`${p.name} steals ${this.card(t.h.id).title} from ${t.q.name}`, p);
    return true;
  }

  // ------------------------------------------------------------ global events
  *drawGlobal(p: Player): Gen {
    const id = this.pull('global');
    if (id) yield* this.playGlobal(p, id);
  }
  *playGlobal(p: Player, id: string): Gen {
    const c = this.card(id);
    this.emit({ t: 'card', p: p.id, deck: 'global', id, act: 'draws' });
    this.log(`Global Event: ${c.title}`, p);
    for (const q of this.alive) this.gain(q, this.empN(q, 'newsBonus'), 'Reporter');
    const no = this.held(p, 'no')[0];
    const a = yield* this.ask({ p: p.id, kind: 'pick', title: c.title, text: c.text, card: { deck: 'global', id }, opts: [{ id: 'ok', label: 'OK', tone: 'go' }, ...(no ? [{ id: 'no', label: 'Just say NO!', tone: 'bad' as const }] : [])], def: 'ok' });
    if (a === 'no' && (yield* this.sayNo(p, no, null))) { this.toPile('global', id); return; }
    const ignore: string[] = [];
    if (c.fx.some((f) => f.op !== 'none')) for (const w of this.worksBy('bunker')) {
      if (ignore.includes(w.owner.id) || w.owner.cash < w.fx.cost || !(yield* this.yesNo(w.owner, c.title, `Ignore it in your ${w.c.title} for ${usd(w.fx.cost)}?`, `Pay ${usd(w.fx.cost)}`, 'No', { card: { deck: 'global', id }, secs: this.R('reactSecs') }))) continue;
      yield* this.charge(w.owner, w.fx.cost, 'bank', w.c.title);
      ignore.push(w.owner.id);
    }
    if (c.use === 'now') { this.toPile('global', id); yield* runGlobal(this, p, c, ignore); return; }
    const kept: number[] = [];
    while (this.s.events.length >= this.R('maxEvents')) {
      const l = this.s.events.filter((e) => !kept.includes(e.uid));
      if (!l.length) { this.log(`"${c.title}" finds no free slot`, p); this.toPile('global', id); return; }
      const v = l.length > 1 ? yield* this.ask({ p: p.id, kind: 'pick', title: 'Which Global Event is replaced?', opts: l.map((e) => this.cardOpt('global', e.id, 'x' + e.uid)), def: 'x' + l[0].uid }) : 'x' + l[0].uid;
      const e = l.find((y) => 'x' + y.uid === v)!, title = this.card(e.id).title;
      const pen = this.worksBy('pentagon').find((w) => e.kept < Number(w.fx.times) && w.owner.cash >= w.fx.cost);
      if (pen && (yield* this.yesNo(pen.owner, pen.c.title, `Keep "${title}" for ${usd(pen.fx.cost)}?`, `Pay ${usd(pen.fx.cost)}`, 'No', { card: { deck: 'global', id: e.id }, secs: this.R('reactSecs') }))) { yield* this.charge(pen.owner, pen.fx.cost, 'bank', pen.c.title); e.kept++; kept.push(e.uid); continue; }
      this.s.events.splice(this.s.events.indexOf(e), 1);
      this.toPile('global', e.id);
      this.log(`"${title}" ends`);
    }
    this.s.events.push({ uid: this.uid(), id, kept: 0, ignore });
  }
}
