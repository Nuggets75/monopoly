import type { Content, DeckId, Ev, Prompt } from '../shared/types.ts';
import type { Can, Lobby, LogLine, Look, S2C, SeatInfo, View, Waiting } from '../shared/protocol.ts';
import { withRules } from '../shared/content.ts';
import { type LobbyOpts, withOpts } from '../shared/setup.ts';
import { cut, type Line, LINES, MOST, points } from '../shared/ink.ts';
import { DECK_NAME, Game, OWNABLE, TRANSIT } from './engine.ts';
import { botAct } from './bot.ts';
import { houseCost, transitCost, worksCost, worksError, whyNot } from './manage.ts';
import type { Store } from './store.ts';

export interface Conn { id: string; send(m: S2C): void }
type Entry = [pid: string, id: number, v: any]; // id -1 = an action outside of the questions
interface Chapter { snap: string; journal: Entry[] }

const BOTS = ['Ada', 'Bruno', 'Clara', 'Dora', 'Emil', 'Fritz', 'Greta', 'Hugo'];
export const COLORS = ['#e23b3b', '#f08a1d', '#f2c51d', '#35a84b', '#1fb5ad', '#2f6fde', '#8a4fd8', '#ec5fa3', '#f4f1e8', '#8a5a3a'];

/** one table: lobby, running game, saves. The rules live in the Game, this only feeds it */
export class Room {
  seats: SeatInfo[] = [];
  opts: LobbyOpts = { rules: {}, off: [] };
  game: Game | null = null;
  content: Content;
  at = Date.now();
  private conns = new Map<string, Set<Conn>>();
  /** the last turns: state at their start and everything that was answered since */
  private book: Chapter[] = [];
  private timers = new Map<number, { t: NodeJS.Timeout; until: number }>();
  private botTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private next: Content | null = null;
  private logs: LogLine[] = [];
  private chats: { from: string; text: string; at: number }[] = [];
  /** what was drawn on the table, the oldest first. Not a part of the game: undo leaves it alone */
  private ink: Line[] = [];
  private parts = Date.now();

  constructor(public code: string, public host: string, private store: Store) { this.content = store.content; }

  // ------------------------------------------------------------ people
  add(c: Conn, who: { name: string; token: string; color: string }): string | null {
    let seat = this.seats.find((s) => s.id === c.id);
    if (!seat) {
      if (this.game) return 'This game has already started';
      if (this.seats.length >= 10) return 'The table is full';
      seat = { id: c.id, ...who, online: true };
      this.seats.push(seat);
    }
    if (!this.game) Object.assign(seat, who, this.free(who, c.id));
    seat.online = true;
    const l = this.conns.get(c.id) ?? new Set();
    l.add(c);
    this.conns.set(c.id, l);
    this.lobby();
    if (!this.game) c.send({ t: 'content', content: this.store.content });
    else { c.send({ t: 'content', content: this.game.c }); c.send({ t: 'log', list: this.logs.filter((l) => mayRead(l, c.id)) }); c.send({ t: 'ink', list: this.ink }); this.state([], c, true); }
    for (const m of this.chats.slice(-30)) c.send({ t: 'chat', ...m });
    return null;
  }
  /** no two players with the same color or token */
  private free(who: { token: string; color: string }, id: string) {
    const o = this.seats.filter((s) => s.id !== id);
    const pick = (l: string[], v: string, k: 'token' | 'color') => (o.some((s) => s[k] === v) ? l.find((x) => !o.some((s) => s[k] === x)) ?? v : v);
    const tokens = this.store.pieces().map((p) => p.id);
    return { token: pick(tokens, tokens.includes(who.token) ? who.token : tokens[0], 'token'), color: pick(COLORS, who.color, 'color') };
  }
  drop(c: Conn) {
    const l = this.conns.get(c.id);
    l?.delete(c);
    if (l?.size) return;
    this.conns.delete(c.id);
    const s = this.seats.find((x) => x.id === c.id);
    if (s) s.online = false;
    this.lobby();
  }
  /** leaves for good (only before the game starts) */
  remove(id: string) {
    if (!this.game) this.seats = this.seats.filter((s) => s.id !== id);
    if (this.host === id && !this.game) this.host = this.seats.find((s) => !s.bot)?.id ?? id;
    this.lobby();
  }
  get empty() { return !this.conns.size; }
  get people() { return this.seats.filter((s) => !s.bot); }
  private anyPiece() { const l = this.store.pieces().filter((p) => !this.seats.some((s) => s.token === p.id)); return l[Math.floor(Math.random() * l.length)]?.id ?? 'racer'; }
  bot() {
    if (this.game || this.seats.length >= 10) return;
    const id = 'bot' + Math.random().toString(36).slice(2, 8), name = BOTS.find((n) => !this.seats.some((s) => s.name === n)) ?? 'Bot';
    this.seats.push({ id, name, bot: true, online: true, ...this.free({ token: this.anyPiece(), color: COLORS[this.seats.length % COLORS.length] }, id) });
    this.lobby();
  }

  // ------------------------------------------------------------ talking to the browsers
  send(id: string, m: S2C) { this.conns.get(id)?.forEach((c) => c.send(m)); }
  all(m: S2C) { for (const id of this.conns.keys()) this.send(id, m); }
  lobbyInfo(): Lobby { return { code: this.code, host: this.host, seats: this.seats, opts: this.opts, playing: !!this.game }; }
  lobby() { this.all({ t: 'lobby', lobby: this.lobbyInfo() }); }
  chat(from: string, text: string) { const m = { from, text: text.slice(0, 300), at: Date.now() }; this.chats.push(m); this.chats.splice(0, this.chats.length - 100); this.all({ t: 'chat', ...m }); }

  // ------------------------------------------------------------ drawing on the table
  draw(pid: string, m: { n: unknown; w: unknown; pts: unknown; end?: unknown }) {
    const p = this.game?.P(pid), pts = points(m.pts, 600), id = `${pid}-${String(m.n).replace(/[^a-z0-9]/gi, '').slice(0, 16)}`, old = this.ink.findLast((l) => l.id === id);
    if (!p || !pts.length || (old && old.pts.length > 6000)) return;
    const line: Line = old ?? { id, p: pid, c: p.color, w: Math.max(2, Math.min(60, Number(m.w) || 10)), pts: [] };
    if (!old) this.ink.push(line);
    line.pts.push(...pts);
    this.all({ t: 'draw', line: { ...line, pts }, end: !!m.end });
    let sum = this.ink.reduce((a, l) => a + l.pts.length, 0), n = 0;
    while (n < this.ink.length - 1 && (sum > MOST || this.ink.length - n > LINES)) sum -= this.ink[n++].pts.length;
    if (n) this.all({ t: 'cut', list: this.ink.splice(0, n).map((l) => [l.id, []]) });
    this.save();
  }
  /** everybody may wipe away everything, whoever drew it */
  erase(pid: string, m: { r: unknown; pts: unknown }) {
    const path = points(m.pts, 128), r = Math.max(2, Math.min(120, Number(m.r) || 20)), list: [string, Line[]][] = [];
    if (!this.game?.P(pid) || !path.length) return;
    this.ink = this.ink.flatMap((l) => {
      const left = cut(l.pts, path, r + l.w / 2);
      if (!left) return [l];
      // somebody may still be drawing this line: its end keeps the name, so that the next points go there
      const parts = left.map((pts, i) => ({ ...l, id: i === left.length - 1 && pts.at(-1) === l.pts.at(-1) && pts.at(-2) === l.pts.at(-2) ? l.id : `${l.id.split('~')[0]}~${(this.parts++).toString(36)}`, pts }));
      list.push([l.id, parts]);
      return parts;
    });
    if (list.length) { this.all({ t: 'cut', list }); this.save(); }
  }
  wipe(pid: string, all: boolean) {
    if (!this.game || (all && pid !== this.host)) return;
    this.ink = all ? [] : this.ink.filter((l) => l.p !== pid);
    this.all({ t: 'ink', list: this.ink });
    this.save();
  }

  private view(pid: string): View {
    const g = this.game!, { seed: _seed, piles, ...s } = g.s, secret = g.yes('secretCards') && !s.over;
    // a card in an offer is shown to the one who gets the offer
    const shown = new Set(secret ? s.trades.filter((t) => t.to === pid).flatMap((t) => t.give.hand) : []);
    return {
      ...s,
      players: secret ? s.players.map((p) => (p.id === pid ? p : { ...p, hand: p.hand.map((h) => (shown.has(h.uid) ? h : { ...h, id: '' })) })) : s.players,
      piles: Object.fromEntries((Object.keys(piles) as DeckId[]).map((k) => [k, { draw: piles[k].draw.length, out: piles[k].out }])),
      extra: Object.fromEntries(g.s.players.map((p) => [p.id, { worth: g.worth(p), bail: g.bail(p), court: g.courtTotal(p) }])),
    };
  }
  private state(ev: Ev[], only?: Conn, fresh = false) {
    const g = this.game!, secret = g.yes('secretCards');
    const open = g.open.filter((q) => !g.answered(q.id));
    const left = (q: Prompt) => { const t = this.timers.get(q.id); return t ? Math.max(0, t.until - Date.now()) : undefined; };
    // others only learn that somebody is thinking, not about which card
    const wait: Waiting[] = open.map((q) => ({ p: q.p, kind: q.kind, title: q.secs ? 'may react' : q.kind === 'bid' ? 'is bidding' : q.kind === 'turn' || (secret && q.card) ? '' : q.title, left: left(q) }));
    const canUndo = this.book.some((b) => b.journal.length > 0);
    const see = (id: string): Ev[] => (secret ? ev.flatMap((e) => (e.t === 'log' ? (mayRead(e, id) ? e : []) : e.t === 'card' && e.only && e.only !== id ? { ...e, id: '' } : e)) : ev);
    const to = (id: string): S2C => ({ t: 'state', s: this.view(id), ev: see(id), mine: open.filter((q) => q.p === id).map((q) => ({ ...q, left: left(q) })), wait, canUndo, can: this.can(id), fresh });
    if (only) only.send(to(only.id)); else for (const id of this.conns.keys()) this.send(id, to(id));
  }

  private can(pid: string): Can | null {
    const g = this.game!, p = g.P(pid);
    if (!p || p.out || g.s.turn !== pid || !g.open.some((q) => q.p === pid && q.kind === 'turn' && !g.answered(q.id))) return null;
    const out: Can = { build: {}, transit: {}, works: Object.fromEntries(p.works.map((h) => [h.uid, []])) };
    for (const id of g.props(p)) {
      const x = g.sp(id), d = g.s.deeds[id];
      if (x.type === 'prop') { const err = whyNot(g, p, id); out.build[id] = { cost: err ? Number(x.house) : houseCost(g, p, id), err: err ?? undefined }; }
      else if (TRANSIT.includes(x.type) && !d.bldg && !d.mort) out.transit[id] = transitCost(g, p, id);
      if (x.pw && !d.works) for (const h of p.works) out.works[h.uid].push({ space: id, cost: worksCost(g, p, h.id, id), err: worksError(g, p, h, id) ?? undefined });
    }
    return out;
  }

  // ------------------------------------------------------------ the game
  start(): string | null {
    if (this.game) return 'Already running';
    if (this.seats.length < 2) return 'You need at least 2 players';
    this.content = withOpts(this.store.content, this.opts);
    const g = Game.create(this.content, this.seats.map(({ id, name, token, color, bot }) => ({ id, name, token, color, bot })), (Math.random() * 2 ** 31) | 0, this.code);
    g.s.started = Date.now();
    this.book = [];
    this.logs = [];
    this.all({ t: 'content', content: this.content });
    this.all({ t: 'log', list: [] });
    this.ink = [];
    this.all({ t: 'ink', list: [] });
    this.attach(g);
    g.begin();
    this.lobby();
    this.push();
    return null;
  }
  /** connects a game to this room */
  private attach(g: Game) {
    this.game = g;
    g.onTurn = () => {
      if (this.next) {
        g.c = this.content = this.next;
        this.next = null;
        g.index();
        adapt(g);
        this.book = [];
        this.all({ t: 'content', content: g.c });
      }
      this.book.push({ snap: JSON.stringify(g.s), journal: [] });
      this.book.splice(0, this.book.length - 12);
    };
  }
  /** rebuilds the game from the last chapter. If the answers no longer fit, the turn starts again */
  private rebuild() {
    const b = this.book.at(-1)!;
    const load = () => {
      const g = new Game(this.content, JSON.parse(b.snap));
      g.begin();
      for (const [p, id, v] of b.journal) { const e = id < 0 ? g.act(p, v) : g.answer(p, id, v); if (e) throw new Error(e); }
      return g;
    };
    let g: Game;
    try { g = load(); } catch (e) { console.error(`${this.code}: replaying failed, back to the start of the turn:`, e); b.journal = []; g = load(); }
    g.ev = [];
    this.attach(g);
  }

  answer(pid: string, id: number, v: any): string | null { return this.enter([pid, id, v]); }
  act(pid: string, a: any): string | null {
    if (a?.a === 'tool' && pid !== this.host) return 'Only the host can use the table tools';
    return this.enter([pid, -1, a]);
  }
  private enter(e: Entry): string | null {
    const g = this.game;
    if (!g) return 'No game is running';
    const b = this.book.at(-1)!;
    b.journal.push(e);
    let err: string | null;
    try { err = e[1] < 0 ? g.act(e[0], e[2]) : g.answer(e[0], e[1], e[2]); } catch (x) {
      // a bug in a rule must not end the evening: back to where everything was fine
      console.error(`${this.code}:`, x, JSON.stringify(e));
      b.journal.splice(b.journal.indexOf(e), 1);
      this.book = this.book.slice(0, this.book.indexOf(b) + 1);
      this.rebuild();
      this.push(true);
      return 'Something went wrong with this, the game is back at the step before. The host can put things right with the table tools.';
    }
    if (err) { const i = b.journal.indexOf(e); if (i >= 0) b.journal.splice(i, 1); return err; }
    this.push();
    return null;
  }
  /** takes back the last thing a human did */
  undo(): string | null {
    if (!this.game) return 'No game is running';
    const human = (id: string) => !this.seats.find((s) => s.id === id)?.bot;
    for (let done = false; !done;) {
      const b = this.book.at(-1);
      if (!b || (!b.journal.length && this.book.length < 2)) { if (!b) return 'Nothing to undo'; break; }
      if (!b.journal.length) { this.book.pop(); continue; }
      done = human(b.journal.pop()![0]);
    }
    this.rebuild();
    this.game!.log('The host takes back the last step', null, 'host');
    this.push(true);
    return null;
  }
  /** answers for somebody who is away */
  poke(id: string): string | null {
    const g = this.game, q = g?.open.find((x) => x.p === id && !g.answered(x.id));
    if (!q) return 'Nobody waits for this player';
    if (q.kind === 'debt') { const p = g!.P(id); if (p.cash >= q.amount!) return this.answer(id, q.id, 'pay'); return 'This player has to raise money first. Use the table tools or wait.'; }
    return this.answer(id, q.id, q.def ?? q.opts?.find((o) => !o.off)?.id);
  }

  /** after every change: tell everybody, start timers, let bots play, save */
  private push(fresh = false) {
    const g = this.game!;
    this.at = Date.now();
    this.clocks(fresh);
    const ev = g.ev;
    g.ev = [];
    for (const e of ev) if (e.t === 'log') this.logs.push({ text: e.text, p: e.p, tone: e.tone, only: e.only, but: e.but });
    this.logs.splice(0, this.logs.length - 300);
    this.state(ev, undefined, fresh);
    this.bots(ev);
    this.save();
  }
  /** starts the time limit of new questions, true if there was one */
  private clocks(fresh = false): boolean {
    const g = this.game!, open = new Set(g.open.filter((q) => !g.answered(q.id)).map((q) => q.id));
    let started = false;
    for (const [id, t] of this.timers) if (!open.has(id) || fresh) { clearTimeout(t.t); this.timers.delete(id); }
    for (const q of g.open) if (q.secs && open.has(q.id) && !this.timers.has(q.id)) {
      const ms = q.secs * 1000 + 3000;
      this.timers.set(q.id, { until: Date.now() + ms, t: setTimeout(() => { this.timers.delete(q.id); this.answer(q.p, q.id, q.def); }, ms) });
      started = true;
    }
    return started;
  }
  private bots(ev: Ev[]) {
    if (this.botTimer) return;
    const g = this.game!, q = g.open.find((x) => !g.answered(x.id) && this.seats.find((s) => s.id === x.p)?.bot);
    if (!q || g.s.over || this.empty) return;
    const moves = ev.reduce((a, e) => a + (e.t === 'move' ? Math.min(12, e.path.length) * 150 : e.t === 'dice' ? 900 : 0), 0);
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      const h = this.game;
      if (!h) return;
      const x = h.open.find((y) => !h.answered(y.id) && this.seats.find((s) => s.id === y.p)?.bot);
      if (!x) return;
      // the bot plays through the same door as everybody else
      const real = { answer: h.answer, act: h.act };
      h.answer = (p, id, v) => this.enterRaw(real, [p, id, v]);
      h.act = (p, a) => this.enterRaw(real, [p, -1, a]);
      try { botAct(h, x.p, Math.random); } catch (e) { console.error(`${this.code} bot:`, e); this.poke(x.p); } finally { h.answer = real.answer; h.act = real.act; }
      this.push();
    }, 650 + moves);
  }
  private enterRaw(real: Pick<Game, 'answer' | 'act'>, e: Entry): string | null {
    const g = this.game!, b = this.book.at(-1)!;
    b.journal.push(e);
    const err = e[1] < 0 ? real.act.call(g, e[0], e[2]) : real.answer.call(g, e[0], e[1], e[2]);
    if (err) { const i = b.journal.indexOf(e); if (i >= 0) b.journal.splice(i, 1); }
    return err;
  }
  /** somebody is at the table (again): after a restart of the server the time limits have to start again too */
  wake() { if (!this.game) return; if (this.clocks()) this.state([]); this.bots([]); }

  /** new content from the admin panel, from the next turn on */
  refit(c: Content) { if (this.game) this.next = withOpts(c, this.opts); }

  look(pid: string, id: string): Look | null {
    const g = this.game, x = g?.sp(id), d = g?.s.deeds[id];
    if (!g || !x || !d || !OWNABLE.includes(x.type)) return null;
    const p = g.P(pid), r = g.rent(id, d.owner === pid ? null : p ?? null);
    return { space: id, rent: r.amount, why: r.why, per: r.per };
  }

  // ------------------------------------------------------------ saving
  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.saveNow(); }, 1500);
  }
  saveNow() {
    if (!this.game) return;
    try { this.store.saveGame(this.code, { v: 1, code: this.code, host: this.host, seats: this.seats, opts: this.opts, at: this.at, content: this.content, book: this.book.slice(-4), chats: this.chats.slice(-30), logs: this.logs, ink: this.ink }); } catch (e) { console.error(`${this.code}: could not save`, e); }
  }
  static load(d: any, store: Store): Room {
    const r = new Room(d.code, d.host, store);
    r.seats = d.seats.map((s: SeatInfo) => ({ ...s, online: !!s.bot }));
    r.opts = d.opts; r.at = d.at; r.content = withRules(d.content); r.book = d.book; r.chats = d.chats ?? []; r.logs = d.logs ?? []; r.ink = d.ink ?? [];
    r.rebuild();
    return r;
  }
  stop() { for (const t of this.timers.values()) clearTimeout(t.t); if (this.botTimer) clearTimeout(this.botTimer); if (this.saveTimer) clearTimeout(this.saveTimer); this.game = null; }
}

const mayRead = (l: { only?: string; but?: string }, id: string) => (!l.only || l.only === id) && l.but !== id;

/** fits a running game to changed content: new and removed cards, new properties */
function adapt(g: Game) {
  const have = g.census();
  for (const deck of Object.keys(g.c.decks) as DeckId[]) {
    const k = (g.s.piles[deck] ??= { draw: [], out: [] });
    for (const c of g.c.decks[deck]) {
      let n = have.get(c.id) ?? 0;
      for (; n < c.n; n++) k.draw.push(c.id);
      for (const l of [k.draw, k.out]) for (let i; n > c.n && (i = l.indexOf(c.id)) >= 0; n--) l.splice(i, 1);
    }
    k.draw = k.draw.filter((id) => g.cards.has(id));
    k.out = k.out.filter((id) => g.cards.has(id));
    g.shuffle(k.draw);
  }
  for (const x of g.c.spaces) if (OWNABLE.includes(x.type)) g.s.deeds[x.id] ??= { owner: null, houses: 0, mort: false };
  for (const id of Object.keys(g.s.deeds)) if (!g.on.has(id) || !OWNABLE.includes(g.sp(id).type)) delete g.s.deeds[id];
  for (const p of g.s.players) {
    for (const deck of Object.keys(DECK_NAME) as DeckId[]) { const l = g.slot(p, deck); l.splice(0, l.length, ...l.filter((h) => g.cards.has(h.id))); }
    if (!g.on.get(p.pos)?.includes(p.track)) { const at = g.on.has(p.pos) ? p.pos : g.c.tracks[0].spaces[0]; p.pos = at; p.track = g.on.get(at)![0]; }
  }
  g.log('The host has changed the cards or rules', null, 'host');
}
