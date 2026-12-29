import { useEffect, useState } from 'preact/hooks';
import type { Content, Ev, Prompt, State, DeckId } from '../shared/types.ts';
import type { C2S, Can, Lobby, LogLine, Look, RoomBrief, S2C, View, Waiting } from '../shared/protocol.ts';
import { geometry, type Geo } from './geo.ts';
import { BUILTIN, type PieceInfo } from '../shared/pieces.ts';
import { setPieces } from './scene.ts';
import { setSounds, sound } from './sound.ts';

declare const __BUILD__: string;
type Of<T extends string> = Extract<Ev, { t: T }>;
interface Batch { s: View; ev: Ev[]; mine: Prompt[]; wait: Waiting[]; canUndo: boolean; can: Can | null; at: number; fresh?: boolean }
export interface Float { id: number; p: string; amount: number; why: string }
/** a line in the chat window: what happened or what somebody wrote */
export interface Line { n: number; text: string; p?: string; tone?: string; chat?: boolean }
/** something that flies over the table: a deed to its new owner, a card from its deck */
export interface Fly { n: number; p: string; deck?: DeckId; space?: string; from?: string; to: 'seat' | 'do' }
export interface Banner { id: number; title: string; text?: string; p?: string; tone?: string }

/** everything the page knows. Panels read it and call use() to be drawn again */
export const st = {
  on: false, me: '', access: false, stale: false,
  pieces: BUILTIN as PieceInfo[], rooms: [] as RoomBrief[], lobby: null as Lobby | null,
  content: null as Content | null, geo: null as Geo | null,
  /** what is shown: catches up with the server while things are played back */
  s: null as View | null, mine: [] as Prompt[], wait: [] as Waiting[], canUndo: false, can: null as Can | null, got: 0,
  busy: false,
  dice: null as (Of<'dice'> & { rolling: boolean; n: number }) | null,
  spot: null as (Of<'card'> & { n: number }) | null,
  bids: null as (Of<'bids'> & { n: number }) | null,
  banners: [] as Banner[], floats: [] as Float[],
  feed: [] as Line[], fly: [] as Fly[], /** the last steps of the pieces */ trail: [] as { n: number; key: string; c: string }[],
  log: [] as LogLine[], chat: [] as { from: string; text: string; at: number }[],
  looks: new Map<string, Look>(), errors: [] as { id: number; text: string }[],
  /** the space whose card is open, the player whose things are shown */
  open: null as string | null, who: null as string | null, pickSpace: null as ((id: string) => void) | null,
  /** the card of my hand that is held up */
  held: null as number | null,
  /** the Public Works card that is being placed on the board, and the space it is held over. set: chosen without a mouse, still has to be confirmed */
  placing: null as { uid: number; aim: string | null; set?: boolean } | null,
  /** the deck whose used cards are looked at */
  pile: null as DeckId | null,
  /** the open deed was clicked here; the camera shall look at this space */
  from: 'board' as 'board' | 'hand', look: null as string | null,
  moved: '' as string,
};
const subs = new Set<() => void>();
let queued = false;
export function bump() { if (queued) return; queued = true; queueMicrotask(() => { queued = false; for (const f of [...subs]) f(); }); }
export function use() { const [, set] = useState(0); useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []); return st; }

// ---------------------------------------------------------------- this browser
const load = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const rnd = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(''); };
export const self = { secret: load('secret', ''), name: load('name', ''), token: load('token', ''), color: load('color', '#e23b3b'), access: load('access', '') };
if (!self.token) self.token = BUILTIN[Math.floor(Math.random() * BUILTIN.length)].id;
if (self.secret.length < 16) { self.secret = rnd(); keep('secret', self.secret); }
export function saveSelf(x: Partial<typeof self>) { Object.assign(self, x); for (const [k, v] of Object.entries(self)) keep(k, v); if (self.name) hello(); bump(); }
export const remember = { get: load, set: keep };

// ---------------------------------------------------------------- connection
let ws: WebSocket | null = null, tries = 0, want = '';
/** takes the messages that come often and do not concern the rest of the page */
export const quick = { f: (_: S2C): boolean => false };
export const send = (m: C2S) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const hello = () => send({ t: 'hello', secret: self.secret, name: self.name, token: self.token, color: self.color, access: self.access || undefined });
export function goTo(code: string) { want = code; send({ t: 'join', code }); }
export function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { st.on = true; tries = 0; if (self.name) hello(); bump(); };
  ws.onclose = () => { st.on = false; bump(); setTimeout(connect, Math.min(5000, 400 * 2 ** tries++)); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data) as S2C; if (quick.f(m)) return; receive(m); bump(); };
}
let uid = 0;
export function problem(text: string) { const x = { id: ++uid, text }; st.errors.push(x); sound('bad', { gain: 0.35, rate: 1.3 }); setTimeout(() => { st.errors = st.errors.filter((y) => y !== x); bump(); }, 4500); bump(); }

function receive(m: S2C) {
  switch (m.t) {
    case 'you': {
      st.me = m.id; st.access = m.access;
      if (typeof __BUILD__ !== 'undefined' && m.build !== __BUILD__) st.stale = true;
      const code = want || location.hash.slice(1).toUpperCase();
      if (m.id && !m.access && /^[A-Z]{4}$/.test(code)) goTo(code);
      break;
    }
    case 'pieces': st.pieces = m.list; setPieces(m.list); break;
    case 'rooms': st.rooms = m.list; if (!st.lobby && want) { /* the table is gone */ want = ''; } break;
    case 'lobby':
      if (st.lobby && m.lobby && !st.lobby.playing && m.lobby.playing) sound('shuffle');
      st.lobby = m.lobby;
      if (m.lobby) { want = m.lobby.code; if (location.hash.slice(1) !== want) history.replaceState(null, '', '#' + want); }
      else { want = ''; st.s = null; st.chat = []; st.log = []; st.feed = []; st.held = null; st.placing = null; queue.length = 0; st.mine = []; st.open = st.who = null; history.replaceState(null, '', location.pathname); }
      break;
    case 'content': st.content = m.content; setSounds(m.content.rules); st.geo = geometry(m.content); st.looks.clear(); break;
    case 'log': st.log = m.list; st.feed = [...m.list.map((l) => ({ n: ++uid, text: l.text, p: l.p, tone: l.tone })), ...st.feed.filter((l) => l.chat)]; break;
    case 'state': queue.push({ ...m, at: performance.now() }); void run(); break;
    case 'look': st.looks.set(m.look.space, m.look); break;
    case 'chat': if (!st.chat.some((c) => c.at === m.at && c.text === m.text)) { st.chat = [...st.chat, m].slice(-100); st.feed = [...st.feed.slice(-299), { n: ++uid, text: m.text, p: m.from, chat: true }]; if (Date.now() - m.at < 3000 && m.from !== st.me) sound('chat', { gain: 0.6, rate: 1.4 }); } break;
    case 'err': problem(m.text); break;
  }
}

// ---------------------------------------------------------------- playing back what happened
const queue: Batch[] = [];
let running = false;
const still = matchMedia('(prefers-reduced-motion: reduce)');
/** the more is waiting, the faster it goes */
const wait = (ms: number) => { const f = document.hidden ? 0 : queue.length > 6 ? 0.1 : queue.length > 2 ? 0.45 : 1; return f * ms < 4 ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms * f)); };
async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const fresh = queue.findLastIndex((b) => b.fresh);
    if (fresh > 0) queue.splice(0, fresh);
    const b = queue.shift()!;
    if (b.fresh || !st.s) { st.dice = null; st.spot = null; st.bids = null; st.floats = []; for (const e of b.ev) if (e.t === 'log') log(e); }
    else { st.busy = true; st.mine = []; st.can = null; bump(); for (const e of b.ev) { await play(e); if (queue.some((q) => q.fresh)) break; } }
    const before = st.s?.turn, was = st.s?.deeds;
    if (was && !b.fresh) for (const [id, d] of Object.entries(b.s.deeds)) { const o = was[id]?.owner ?? null; if (d.owner && d.owner !== o) fly({ space: id, p: d.owner, from: o ?? undefined, to: 'seat' }); }
    st.s = b.s; st.mine = b.mine; st.wait = b.wait; st.canUndo = b.canUndo; st.can = b.can; st.got = b.at;
    st.busy = queue.length > 0;
    st.looks.clear();
    if (st.open) send({ t: 'look', space: st.open });
    if (b.mine.length && (before !== b.s.turn || b.mine.some((q) => q.kind !== 'turn') || b.fresh)) { if (before !== b.s.turn || document.hidden || b.s.turn !== st.me) sound('turn'); }
    document.title = b.mine.length ? 'Your move: Insane' : 'Insane';
    bump();
  }
  st.busy = false;
  running = false;
  bump();
}
const log = (e: Of<'log'>) => { st.log = [...st.log.slice(-299), { text: e.text, p: e.p, tone: e.tone }]; st.feed = [...st.feed.slice(-299), { n: ++uid, text: e.text, p: e.p, tone: e.tone }]; };
function fly(x: Omit<Fly, 'n'>) { if (still.matches || document.hidden) return; const f = { ...x, n: ++uid }; st.fly = [...st.fly.slice(-9), f]; setTimeout(() => { st.fly = st.fly.filter((y) => y !== f); bump(); }, 1500); }
/** a space a piece has just walked over */
const step = (key: string, c: string) => { const x = { n: ++uid, key, c }; st.trail = [...st.trail.slice(-15), x]; setTimeout(() => { st.trail = st.trail.filter((y) => y !== x); bump(); }, 1500); };
const P = (id: string | null) => st.s?.players.find((p) => p.id === id);
function banner(x: Omit<Banner, 'id'>, ms = 2400) { const b = { ...x, id: ++uid }; st.banners = [...st.banners.slice(-2), b]; setTimeout(() => { st.banners = st.banners.filter((y) => y !== b); bump(); }, ms); }

/** how long the dice roll */
export const ROLL = 1150;
/** the last step of a move is a little heavier */
const LAND = { gain: 1.6, rate: 0.88 };
async function play(e: Ev) {
  const s = st.s as State | null;
  if (!s) return;
  switch (e.t) {
    case 'log': log(e); return;
    case 'dice':
      st.spot = null; st.moved = e.p;
      st.dice = { ...e, rolling: !still.matches, n: ++uid }; sound('dice'); bump();
      if (!still.matches) { await wait(ROLL); if (st.dice) st.dice = { ...st.dice, rolling: false }; bump(); }
      await wait(520);
      return;
    case 'move': {
      const p = P(e.p);
      if (!p) return;
      st.moved = p.id;
      if (e.direct || e.path.length <= 1) { p.pos = e.path.at(-1) ?? p.pos; p.track = e.tracks.at(-1) ?? p.track; if (e.direct) sound('fly'); sound('step', { ...LAND, at: e.direct ? 0.5 : 0 }); bump(); await wait(e.direct ? 620 : 260); return; }
      const ms = Math.max(75, Math.min(190, 2600 / e.path.length));
      for (let i = 0; i < e.path.length; i++) { p.pos = e.path[i]; p.track = e.tracks[i] ?? p.track; step(`${p.track}:${p.pos}`, p.color); sound('step', i === e.path.length - 1 ? LAND : undefined); bump(); await wait(ms); }
      await wait(180);
      return;
    }
    case 'money': {
      const a = P(e.from), b = e.to === 'pool' ? null : P(e.to);
      if (a) { a.cash -= e.amount; float(a.id, -e.amount, e.why); }
      if (b) { b.cash += e.amount; float(b.id, e.amount, e.why); }
      if (e.to === 'pool') s.pool += e.amount;
      if (e.from === 'pool') s.pool = Math.max(0, s.pool - e.amount);
      if (a?.id === st.me || b?.id === st.me || a?.id === s.turn || b?.id === s.turn) {
        const mine = a?.id === st.me || b?.id === st.me, bought = a && !e.to && st.content!.spaces.some((x) => x.price && x.name === e.why), built = a && !e.to && /^(House|Hotel|Skyscraper|Transit building) on /.test(e.why);
        sound(built ? 'build' : bought ? 'buy' : b && (b.id === st.me || !a) ? 'gain' : 'pay', { gain: mine ? 1 : 0.6 });
      }
      bump(); await wait(240);
      return;
    }
    case 'card': {
      const v = s as unknown as View, k = v.piles?.[e.deck], mine = e.p === st.me, x = (st.spot = { ...e, n: ++uid });
      setTimeout(() => { if (st.spot === x) { st.spot = null; bump(); } }, 8000);
      if (k && e.act !== 'plays' && k.draw > 0) v.piles = { ...v.piles, [e.deck]: { ...k, draw: k.draw - 1 } };
      sound(e.act === 'plays' ? 'place' : 'draw');
      if (e.act === 'draws' && mine) fly({ deck: e.deck, p: e.p, to: 'do' });
      bump();
      await wait(e.act === 'gets' ? 950 : e.act === 'draws' && mine ? 420 : 650);
      // a card that is kept goes to its new owner
      if (e.act === 'gets' && st.spot === x) { st.spot = null; fly({ deck: e.deck, p: e.p, from: 'mid', to: 'seat' }); bump(); await wait(260); }
      return;
    }
    case 'banner': {
      const over = /wins!|Game over/.test(e.title);
      if (/builds/.test(e.title)) sound('build'); else if (/^Auction/.test(e.title)) sound('gavel'); else if (over) sound('win'); else if (/goes to jail$/.test(e.title)) sound('jail'); else if (/have a deal$/.test(e.title)) sound('place'); else if (e.tone === 'bad') sound('bad');
      if (/'s turn$/.test(e.title)) { st.spot = null; st.bids = null; st.dice = null; }
      banner(e); bump(); await wait(/'s turn$/.test(e.title) ? 420 : 700);
      return;
    }
    case 'bids': st.bids = { ...e, n: ++uid }; sound('sold'); bump(); await wait(1500); { const x = st.bids; setTimeout(() => { if (st.bids === x) { st.bids = null; bump(); } }, 4000); } return;
  }
}
function float(p: string, amount: number, why: string) { if (!amount) return; const f = { id: ++uid, p, amount, why }; st.floats = [...st.floats.slice(-12), f]; setTimeout(() => { st.floats = st.floats.filter((x) => x !== f); bump(); }, 2600); }

export const usd = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
/** asks the server for the current rent of a space */
export function look(id: string) { if (!st.looks.has(id)) send({ t: 'look', space: id }); return st.looks.get(id); }
