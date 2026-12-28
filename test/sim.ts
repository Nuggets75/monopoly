// Bots play whole games; after every turn the state is checked for lost cards, wrong owners and so on.
import { defaultContent, RULES } from '../shared/content.ts';
import { diff, patch, problems } from '../shared/setup.ts';
import { Game } from '../server/engine.ts';
import { botAct } from '../server/bot.ts';
import type { Content, DeckId, State } from '../shared/types.ts';

/** JSON with sorted keys, so that two equal states give the same text */
const canon = (o: any): any => (Array.isArray(o) ? o.map(canon) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, canon(o[k])])) : o);
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let a = Math.imul(seed ^ (seed >>> 15), 1 | seed); a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a; return ((a ^ (a >>> 14)) >>> 0) / 4294967296; };

export function checkState(c: Content, s: State): string[] {
  const bad: string[] = [];
  const count: Record<string, number> = {};
  const add = (id: string) => { count[id] = (count[id] ?? 0) + 1; };
  for (const d of Object.keys(s.piles) as DeckId[]) { s.piles[d].draw.forEach(add); s.piles[d].out.forEach(add); }
  for (const p of s.players) {
    for (const h of [...p.hand, ...p.vouchers, ...p.roll3, ...p.emps, ...p.works, ...p.court.flatMap((k) => (k.card ? [k.card] : []))]) if (!h.extra) add(h.id);
    if (!Number.isInteger(p.cash) || p.cash < 0) bad.push(`${p.name} cash ${p.cash}`);
    if (!Number.isInteger(p.invest) || p.invest < 0) bad.push(`${p.name} invest ${p.invest}`);
    if (!c.tracks.find((t) => t.id === p.track)?.spaces.includes(p.pos)) bad.push(`${p.name} at ${p.pos} not on ${p.track}`);
    if (p.vouchers.length > 5 + 0) bad.push(`${p.name} has ${p.vouchers.length} vouchers`);
    for (const k of p.court) if (!Number.isFinite(k.amount)) bad.push(`court ${k.title}`);
  }
  for (const [id, d] of Object.entries(s.deeds)) {
    if (d.works) add(d.works.id);
    if (d.owner && s.players.find((p) => p.id === d.owner)?.out !== undefined && s.players.find((p) => p.id === d.owner)!.out) bad.push(`${id} owned by a bankrupt player`);
    if (!d.owner && (d.houses || d.works || d.mort)) bad.push(`${id} unowned but built`);
    if (d.houses < 0 || d.houses > 6 || !Number.isInteger(d.houses)) bad.push(`${id} houses ${d.houses}`);
  }
  s.removed.forEach(add);
  s.events.forEach((e) => add(e.id));
  for (const cs of Object.values(c.decks)) for (const k of cs) if ((count[k.id] ?? 0) !== k.n) bad.push(`${k.id}: ${count[k.id] ?? 0} instead of ${k.n}`);
  for (const x of c.stocks) { const n = s.bank[x.id] + s.players.reduce((a, p) => a + (p.stocks[x.id] ?? 0), 0); if (n !== x.shares) bad.push(`stock ${x.id}: ${n}`); for (const p of s.players) if ((p.loans[x.id] ?? 0) > (p.stocks[x.id] ?? 0)) bad.push(`${p.name} loans ${x.id}`); }
  if (s.pool < 0 || !Number.isInteger(s.pool)) bad.push(`pool ${s.pool}`);
  return bad;
}

export interface Result { turns: number; over: boolean; seen: Set<string>; steps: number }
export function simulate(c: Content, players: number, seed: number, maxTurns: number, replay = false): Result {
  const r = rng(seed * 7919 + 13), seen = new Set<string>();
  const g = Game.create(c, Array.from({ length: players }, (_, i) => ({ id: 'p' + i, name: 'Bot ' + (i + 1), token: 'car', color: '#fff', bot: true })), seed, 'sim');
  let snap = '', journal: [string, number, any][] = [], problem: string[] = [];
  g.onTurn = () => { problem = checkState(c, g.s); snap = JSON.stringify(g.s); journal = []; };
  const answer = g.answer.bind(g), act = g.act.bind(g);
  g.answer = (p, id, v) => { const at = journal.length; journal.push([p, id, v]); const j = journal, e = answer(p, id, v); if (e && j === journal) journal.splice(at, 1); return e; };
  g.act = (p, a) => { const at = journal.length; journal.push([p, -1, a]); const j = journal, e = act(p, a); if (e && j === journal) journal.splice(at, 1); return e; };
  g.begin();
  let steps = 0;
  while (!g.s.over && g.s.turnNo < maxTurns) {
    if (++steps > 400000) throw new Error('endless game');
    if (problem.length) throw new Error(`turn ${g.s.turnNo}: ${problem.slice(0, 5).join('; ')}`);
    const l = g.open.filter((q) => !g.answered(q.id));
    if (!l.length) throw new Error('nobody is asked anything');
    for (const e of g.ev) if (e.t === 'card') seen.add(e.deck + ':' + e.id + ':' + e.act);
    g.ev = [];
    if (replay && steps % 997 === 0) {
      const h = new Game(c, JSON.parse(snap));
      h.begin();
      for (const [p, id, v] of journal) { const e = id < 0 ? h.act(p, v) : h.answer(p, id, v); if (e) throw new Error(`replay: ${e} ${JSON.stringify([p, id, v])} open ${JSON.stringify(h.open).slice(0, 300)} journal ${JSON.stringify(journal).slice(-600)}`); }
      const a = JSON.stringify(canon(h.s)), b = JSON.stringify(canon(g.s));
      if (a !== b) { let i = 0; while (a[i] === b[i]) i++; throw new Error(`replay differs: ${a.slice(Math.max(0, i - 80), i + 60)} <> ${b.slice(Math.max(0, i - 80), i + 60)}`); }
    }
    botAct(g, l[Math.floor(r() * l.length)].p, r);
  }
  return { turns: g.s.turnNo, over: !!g.s.over, seen, steps };
}

/** content as a wild admin would leave it: other rules, prices, places and decks */
export function mess(seed: number): Content {
  const c = defaultContent(), r = rng(seed * 104729 + 7), any = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
  for (const [k, d] of Object.entries(RULES)) if (r() < 0.3) c.rules[k] = typeof d.def === 'boolean' ? !d.def : d.opts ? any(d.opts) : k === 'wildDecks' ? any(['chance', 'chance,emp,works,global', 'travel,roll3', '']) : k === 'speedFaces' ? any(['1,2,3,M,M,B', 'M,B', '1,1,1']) : typeof d.def === 'number' ? Math.max(['houses', 'hotels', 'jailTurns', 'maxVouchers'].includes(k) ? 1 : 0, Math.round(d.def * any([0, 0.5, 1, 2, 3]))) : d.def;
  if (Number(c.rules.maxVouchers) > 5) c.rules.maxVouchers = 5;
  for (const l of Object.values(c.decks)) for (const k of l) { if (r() < 0.12) k.n = 0; else if (r() < 0.08) k.n = 3; }
  const empty = any(Object.values(c.decks)); if (r() < 0.4) for (const k of empty) k.n = 0;
  for (let i = 0; i < 12; i++) { const t = any(c.tracks), a = Math.floor(r() * t.spaces.length), b = Math.floor(r() * t.spaces.length); [t.spaces[a], t.spaces[b]] = [t.spaces[b], t.spaces[a]]; }
  for (let i = 0; i < 8; i++) { const t = any(c.tracks), a = Math.floor(r() * t.spaces.length), old = t.spaces[a]; if (c.spaces.find((x) => x.id === old)!.type === 'jail') continue; const id = `new${i}`, type = any(['rest', 'prop', 'cab', 'gain', 'wild', 'stock', 'global']); t.spaces[a] = id; if (!c.tracks.some((q) => q.spaces.includes(old))) c.spaces = c.spaces.filter((x) => x.id !== old); c.spaces.push({ id, name: `New ${i}`, type, ...(type === 'prop' ? { group: any(c.groups).id, price: 200, house: 100, rent: [10, 50, 150, 450, 625, 750, 1250], pw: r() < 0.5 } : type === 'cab' ? { price: 300 } : type === 'gain' ? { v: { amount: 50 } } : {}) }); }
  for (const x of c.spaces) if (x.rent && r() < 0.2) x.rent = x.rent.map((n) => Math.round(n * 1.5));
  const bad = problems(c);
  if (bad.length) throw new Error('mess: ' + bad.join('; '));
  // what the server does with it: only differences are stored
  return patch(defaultContent(), JSON.parse(JSON.stringify(diff(defaultContent(), c))));
}

const args = process.argv.slice(2);
if (args[0] === 'mess') { let bad = 0, turns = 0; const n = Number(args[1] ?? 100), from = Number(args[2] ?? 0), msgs = new Set<string>(); for (let i = from; i < from + n; i++) try { turns += simulate(mess(i), 2 + (i % 7), i + 1, 400, i % 3 === 0).turns; } catch (e: any) { bad++; const k = String(e.stack).split('\n').slice(0, 6).join('\n'), m = k.replace(/\d+/g, '#').slice(0, 200); if (!msgs.has(m)) console.log(`game ${i}:`, k); msgs.add(m); } console.log(`${n} games with changed content, ${turns} turns, ${bad} failed`); if (bad) process.exit(1); }
if (args[0] === 'one') console.log(simulate(defaultContent(), 2 + ((+args[1] - 1) % 7), +args[1], 1200, true).turns);
if (args[0] === 'run') {
  const c = defaultContent(), n = Number(args[1] ?? 200), from = Number(args[2] ?? 0), max = Number(args[3] ?? 1200), seen = new Set<string>();
  let over = 0, turns = 0, fails = 0, steps = 0;
  const msgs: Record<string, number> = {};
  const t0 = Date.now();
  for (let i = from; i < from + n; i++) {
    try {
      const x = simulate(c, 2 + (i % 7), i + 1, max, i % 3 === 0);
      over += +x.over; turns += x.turns; steps += x.steps; x.seen.forEach((k) => seen.add(k));
    } catch (e: any) { fails++; const k = String(e.stack).split('\n').slice(0, 5).join('\n'); const m = k.replace(/\d+/g, '#').slice(0, 300); if (!msgs[m]) console.log(`game ${i + 1}:`, k); msgs[m] = (msgs[m] ?? 0) + 1; }
  }
  console.log(`${n} games, ${over} finished, ${turns} turns, ${steps} answers, ${fails} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const all = Object.entries(c.decks).flatMap(([d, l]) => l.map((k) => [d, k] as const));
  const never = all.filter(([d, k]) => ![...seen].some((x) => x.startsWith(d + ':' + k.id + ':')));
  console.log('cards never seen:', never.map(([d, k]) => `${d}/${k.title}`).join(', ') || 'none');
  const kept = all.filter(([d, k]) => ['chance', 'cc', 'shen', 'shady', 'travel'].includes(d) && k.use !== 'now' && !seen.has(`${d}:${k.id}:plays`));
  console.log('kept cards never played:', kept.map(([d, k]) => `${d}/${k.title} (${k.use})`).join(', ') || 'none');
  if (fails) process.exit(1);
}
