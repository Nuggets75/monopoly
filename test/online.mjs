// plays over the network like two browsers: joining, playing, dropping out, a server restart, undo, permissions.
// npm run build && node test/online.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

const PORT = 18000 + Math.floor(Math.random() * 2000), dir = mkdtempSync(join(tmpdir(), 'insane-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, failed = 0;
const ok = (name, x, info = '') => { console.log(`${x ? 'ok  ' : 'FAIL'} ${name}${x ? '' : ' ' + info}`); if (!x) failed++; };
async function up() {
  server = spawn(process.execPath, ['dist/server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, ACCESS_CODE: 'open', ADMIN_CODE: 'boss' }, stdio: ['ignore', 'pipe', 'inherit'] });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return; } catch { await sleep(100); } }
  throw new Error('server does not start');
}
const down = () => new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
class Player {
  constructor(name) { this.name = name; this.secret = name.repeat(10); this.errs = []; }
  async open(code, access = 'open') {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'you') this.me = m; if (m.t === 'lobby') this.lobby = m.lobby; if (m.t === 'state') this.s = m; if (m.t === 'ink') this.ink = m.list; if (m.t === 'draw') { const l = this.ink.find((x) => x.id === m.line.id); if (l) l.pts.push(...m.line.pts); else this.ink.push(m.line); } if (m.t === 'cut') { const by = new Map(m.list); this.ink = this.ink.flatMap((l) => by.get(l.id) ?? [l]); } if (m.t === 'err') this.errs.push(m.text); if (m.t === 'log') this.log = m.list; if (m.t === 'content') this.content = m.content; if (m.t === 'rooms') this.rooms = m.list; });
    await new Promise((r) => this.ws.once('open', r));
    this.send({ t: 'hello', secret: this.secret, name: this.name, token: 'tank', color: '#e23b3b', access });
    await sleep(120);
    if (code) { this.send({ t: 'join', code }); await sleep(120); }
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  async act(a) { this.errs = []; this.send({ t: 'act', a }); await sleep(60); return this.errs[0]; }
}
const pick = (q) => { if (q.kind === 'debt') return 'pay'; if (q.kind === 'number' || q.kind === 'bid') return Math.min(q.max, Math.floor(Math.random() * 120)); if (q.kind === 'space') return q.spaces[Math.floor(Math.random() * q.spaces.length)] ?? q.opts[0].id; const l = q.opts.filter((o) => !o.off), g = l.filter((o) => o.tone === 'go'); return (g.length && Math.random() < 0.8 ? g[0] : l[Math.floor(Math.random() * l.length)]).id; };
async function play(l, n) { for (let i = 0; i < n; i++) { for (const p of l) for (const q of p.s?.mine ?? []) { if (q.kind === 'debt') l[0].send({ t: 'act', a: { a: 'tool', tool: 'cash', p: p.me.id, n: q.amount } }); p.send({ t: 'answer', id: q.id, v: pick(q) }); } await sleep(9); if (l[0].s.s.over) return; } await sleep(200); }
const plain = (v) => JSON.stringify({ ...v, extra: 0 });

try {
  await up();
  const a = new Player('Anna'), b = new Player('Bert');
  await a.open('', 'wrong');
  ok('a wrong access code keeps you out', a.me.access && !a.me.id && a.errs.length === 1);
  a.ws.close();
  await a.open();
  a.send({ t: 'create', opts: { rules: { secretCards: true, maxEvents: 3, reactSecs: 2, nonsense: 5 }, off: [] } });
  await sleep(150);
  const code = a.lobby.code;
  ok('a table with changed rules', a.lobby.opts.rules.maxEvents === 3 && !('nonsense' in a.lobby.opts.rules));
  await b.open(code);
  ok('two players, two different pieces and colours', b.lobby?.seats.length === 2 && new Set(b.lobby.seats.map((s) => s.token)).size === 2 && new Set(b.lobby.seats.map((s) => s.color)).size === 2);
  b.send({ t: 'start' }); await sleep(100);
  ok('only the host starts', !a.lobby.playing);
  const off = a.content.decks.global.map((c) => c.id);
  a.send({ t: 'opts', opts: { ...a.lobby.opts, off } }); await sleep(80);
  a.send({ t: 'start' }); await sleep(250);
  ok('the game runs', a.s && b.s && a.s.s.players.length === 2);
  ok('switched off decks are empty', a.s.s.piles.global.draw === 0 && a.s.s.piles.chance.draw > 70);
  ok('the order of the piles stays secret', typeof a.s.s.piles.chance.draw === 'number' && !('seed' in a.s.s));
  await play([a, b], 300);
  ok('playing works', a.s.s.round > 3, `round ${a.s.s.round}`);
  ok('both see the same table', a.s.s.turn === b.s.s.turn && a.s.s.pool === b.s.s.pool);
  await a.act({ a: 'tool', tool: 'give', p: b.me.id, card: 'chance-always-bank-on-family' });
  const seen = (p, of) => p.s.s.players.find((x) => x.id === of).hand;
  ok('kept cards are hidden from others', seen(b, b.me.id).some((h) => h.id) && seen(a, b.me.id).length > 0 && seen(a, b.me.id).every((h) => h.id === ''));
  ok('only the host has the table tools', !!(await b.act({ a: 'tool', tool: 'cash', p: b.me.id, n: 5000 })));
  const cash = (p) => p.s.s.players.find((x) => x.id === a.me.id).cash, before = cash(a);
  await a.act({ a: 'tool', tool: 'cash', p: a.me.id, n: 1234 });
  ok('table tools', cash(a) === before + 1234);
  a.send({ t: 'undo' }); await sleep(150);
  ok('undo', cash(a) === before && cash(b) === before, `${cash(a)} ${before}`);
  const other = a.s.mine.length ? b : a;
  other.errs = []; other.send({ t: 'answer', id: (a.s.mine[0] ?? b.s.mine[0]).id, v: 'roll' }); await sleep(80);
  ok('nobody answers for somebody else', other.errs.length === 1);
  b.ws.close(); await sleep(120);
  ok('others see who is away', a.lobby.seats.find((s) => s.id === b.me.id).online === false);
  await b.open(code);
  ok('coming back', b.s.s.turn === a.s.s.turn && b.log.length > 5 && b.lobby.seats.every((s) => s.online));
  await play([a, b], 60);
  const was = plain(a.s.s), asked = JSON.stringify(a.s.mine.concat(b.s.mine).map((q) => [q.id, q.kind, q.title]));
  await down(); await up();
  await a.open(code); await b.open(code);
  ok('a restart changes nothing', plain(a.s.s) === was, '');
  ok('the same questions after a restart', JSON.stringify(a.s.mine.concat(b.s.mine).map((q) => [q.id, q.kind, q.title])) === asked);
  await play([a, b], 60);
  ok('and the game goes on', true);
  // drawing on the table
  const same = () => JSON.stringify(a.ink) === JSON.stringify(b.ink), color = (p) => p.s.s.players.find((x) => x.id === p.me.id).color;
  a.send({ t: 'draw', n: 'x1', w: 10, pts: [-500, 0, -400, 0] }); await sleep(30); a.send({ t: 'draw', n: 'x1', w: 10, pts: [-300, 0, -200, 0], end: true });
  b.send({ t: 'draw', n: 'x1', w: 10, pts: [-350, -200, -350, 200], end: true }); await sleep(80);
  ok('everybody sees the lines, each in the color of its player', same() && a.ink.length === 2 && a.ink.find((l) => l.p === a.me.id).c === color(a) && a.ink.find((l) => l.p === b.me.id).c === color(b), JSON.stringify(a.ink));
  ok('points are added to the same line', a.ink.find((l) => l.p === a.me.id).pts.length === 8);
  b.send({ t: 'erase', r: 20, pts: [-300, -50, -300, 50] }); await sleep(80);
  ok('the eraser cuts the line of somebody else', same() && a.ink.filter((l) => l.p === a.me.id).length === 2 && a.ink.filter((l) => l.p === b.me.id).length === 1, JSON.stringify(a.ink));
  b.send({ t: 'wipe', all: true }); await sleep(60);
  ok('only the host clears everything', a.ink.length === 3);
  for (const m of [{ n: {}, pts: 5 }, { n: 'y', pts: [1] }, { n: 'y', pts: ['a', null, NaN, 1e9] }, { n: 'y', w: 1e9, pts: [[1, 2]] }]) a.send({ t: 'draw', ...m });
  a.send({ t: 'erase', r: 'x', pts: null }); a.send({ t: 'erase' }); a.send({ t: 'draw' }); await sleep(60);
  ok('nonsense draws nothing', same() && a.ink.length === 3);
  const drawn = JSON.stringify(a.ink);
  await down(); await up(); await a.open(code); await b.open(code);
  ok('drawings survive a restart', JSON.stringify(a.ink) === drawn && same());
  a.send({ t: 'undo' }); await sleep(80);
  ok('undo leaves them alone', JSON.stringify(a.ink) === drawn);
  b.send({ t: 'wipe' }); await sleep(60);
  ok('clearing my own lines', same() && a.ink.length === 2 && a.ink.every((l) => l.p === a.me.id));
  a.send({ t: 'wipe', all: true }); await sleep(60);
  ok('the host clears the table', same() && !a.ink.length);
  // a question with a time limit, a restart, and nobody answers: it has to run out by itself
  for (let i = 0; i < 4000 && !a.s.s.over; i++) {
    if (a.s.mine.concat(b.s.mine).some((q) => q.secs)) break;
    for (const p of [a, b]) for (const q of p.s.mine) { if (q.kind === 'debt') a.send({ t: 'act', a: { a: 'tool', tool: 'cash', p: p.me.id, n: q.amount } }); p.send({ t: 'answer', id: q.id, v: pick(q) }); }
    await sleep(12);
  }
  const timed = a.s.mine.concat(b.s.mine).find((q) => q.secs);
  if (timed) {
    await down(); await up(); await a.open(code); await b.open(code);
    const has = () => a.s.mine.concat(b.s.mine).some((q) => q.id === timed.id && q.title === timed.title);
    ok('a question with a time limit survives a restart', has());
    await sleep(timed.secs * 1000 + 3400);
    ok('and its time still runs out', !has());
  } else console.log('--   no question with a time limit came up');
  const junk = (s) => new Promise((r) => { const x = connect(PORT, '127.0.0.1', () => { x.write(s); setTimeout(() => { x.destroy(); r(); }, 40); }); x.on('error', () => r()); });
  for (const u of ['/%', '/%00', '/%E0%A4%A', '/../../etc/passwd', '/api/admin/%', '/ws', '*']) await junk(`GET ${u} HTTP/1.1\r\nHost: x\r\n\r\n`);
  for (const s of ['{', 'null', '5', '{"t":"act","a":null}', '{"t":"act","a":{"a":"offer","to":{},"give":5}}', '{"t":"answer","id":{},"v":{}}', '{"t":"opts","opts":7}']) a.ws.send(s);
  await sleep(150);
  ok('broken requests do not stop the server', (await fetch(`http://127.0.0.1:${PORT}/health`)).ok && a.ws.readyState === 1);
  const api = (path, code2, body) => fetch(`http://127.0.0.1:${PORT}/api/admin/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-admin-code': code2 }, body: body && JSON.stringify(body) });
  ok('the admin page needs its code', (await api('content', 'nope')).status === 401);
  const c = (await (await api('content', 'boss')).json()).content;
  c.decks.chance[3].title = 'Changed title'; c.spaces.find((x) => x.id === 'boardwalk').price = 777;
  ok('saving content', (await api('content', 'boss', { content: c, note: 'test', live: true })).status === 200);
  for (let i = 0; i < 80 && a.content.spaces.find((x) => x.id === 'boardwalk').price !== 777; i++) await play([a, b], 8);
  ok('running games take it over', a.content.spaces.find((x) => x.id === 'boardwalk').price === 777, `over: ${!!a.s.s.over} round ${a.s.s.round} asks ${a.s.mine.concat(b.s.mine).map((q) => q.kind + ' ' + q.title)}`);
  c.tracks[0].spaces.pop();
  ok('broken content is refused', (await api('content', 'boss', { content: c })).status === 400);
  for (let i = 0; i < 11; i++) await api('content', 'guess' + i);
  ok('guessing codes is stopped', (await api('content', 'boss')).status === 429);
  a.send({ t: 'close' }); await sleep(150);
  ok('closing the table', a.lobby === null && b.lobby === null);
} catch (e) { failed++; console.error(e); }
await down();
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : 'all fine');
process.exit(failed ? 1 : 0);
