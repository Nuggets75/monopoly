import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { C2S, RoomBrief, S2C } from '../shared/protocol.ts';
import type { LobbyOpts } from '../shared/setup.ts';
import { COLORS, Room, type Conn } from './room.ts';
import { Store } from './store.ts';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ === 'undefined' ? 'dev' : __BUILD__;
const PORT = Number(process.env.PORT ?? 8080), DATA = process.env.DATA_DIR ?? './data', ACCESS = process.env.ACCESS_CODE ?? '';
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const KEEP_DAYS = 60;

mkdirSync(DATA, { recursive: true });
const ADMIN = process.env.ADMIN_CODE || (() => {
  const f = join(DATA, 'admin-code.txt');
  try { const c = readFileSync(f, 'utf8').trim(); if (c) return c; } catch { /* first start */ }
  const c = randomBytes(9).toString('base64url');
  writeFileSync(f, c + '\n');
  return c;
})();
const hash = (s: string) => createHash('sha256').update(s).digest();
const equal = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

const store = new Store(DATA);
const rooms = new Map<string, Room>();
for (const d of store.games()) {
  if (Date.now() - d.at > KEEP_DAYS * 864e5) { store.dropGame(d.code); continue; }
  try { rooms.set(d.code, Room.load(d, store)); } catch (e) { console.error(`Could not load game ${d.code}:`, e); }
}
if (rooms.size) console.log(`${rooms.size} saved game(s) loaded`);

/** ten wrong codes in ten minutes from one address, then a pause */
const wrong = new Map<string, number[]>();
const locked = (ip: string) => (wrong.get(ip) ?? []).filter((t) => Date.now() - t < 6e5).length >= 10;
const fail = (ip: string) => wrong.set(ip, [...(wrong.get(ip) ?? []).filter((t) => Date.now() - t < 6e5), Date.now()]);
/** behind a reverse proxy everybody would look like the same address, so ask it who it is */
const ipOf = (r: IncomingMessage) => String(r.headers['x-real-ip'] ?? String(r.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()) || String(r.socket.remoteAddress ?? '');

// ---------------------------------------------------------------- web pages and the admin's API
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.map': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.md': 'text/plain; charset=utf-8' };
const json = (res: ServerResponse, code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
async function body(req: IncomingMessage): Promise<any> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > 8e6) throw new Error('too large'); parts.push(c as Buffer); }
  return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
}
async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const ip = ipOf(req);
  if (locked(ip)) return json(res, 429, { error: 'Too many wrong codes. Try again in ten minutes.' });
  if (!equal(String(req.headers['x-admin-code'] ?? ''), ADMIN)) { fail(ip); return json(res, 401, { error: 'Wrong admin code' }); }
  if (path === 'content' && req.method === 'GET') return json(res, 200, { content: store.content, def: store.def, versions: store.versions(), games: [...rooms.values()].filter((r) => r.game).map((r) => ({ code: r.code, names: r.seats.map((s) => s.name) })) });
  if (path === 'content' && req.method === 'POST') {
    const b = await body(req);
    const bad = store.save(b.content, String(b.note ?? ''));
    if (bad) return json(res, 400, { error: bad.slice(0, 8).join('\n') });
    if (b.live) for (const r of rooms.values()) r.refit(store.content);
    return json(res, 200, { content: store.content, versions: store.versions() });
  }
  if (path === 'pieces' && req.method === 'GET') return json(res, 200, { list: store.pieces(true), hidden: store.hiddenPieces() });
  if (path === 'pieces' && req.method === 'POST') {
    const b = await body(req);
    let bad: string | null = null;
    if (b.save) bad = store.savePiece(String(b.save.id), text(b.save.name, 40), b.save.data ? Buffer.from(String(b.save.data), 'base64') : null);
    if (b.drop) store.dropPiece(String(b.drop).replace(/[^a-z0-9-]/g, ''));
    if (Array.isArray(b.hidden)) store.hidePieces(b.hidden.map(String));
    if (bad) return json(res, 400, { error: bad });
    for (const c of clients) if (c.id) c.send({ t: 'pieces', list: store.pieces() });
    return json(res, 200, { list: store.pieces(true), hidden: store.hiddenPieces() });
  }
  const v = path.match(/^version\/(\d+)$/);
  if (v && req.method === 'GET') { const c = store.version(+v[1]); return c ? json(res, 200, { content: c }) : json(res, 404, { error: 'No such version' }); }
  return json(res, 404, { error: 'Not found' });
}

const server = createServer((req, res) => {
  let path: string;
  try { path = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; } // an address like /% must not stop the server
  if (path.includes('\0')) { res.writeHead(400).end(); return; }
  if (path === '/health') { res.writeHead(200).end('ok'); return; }
  if (path.startsWith('/api/admin/')) { api(req, res, path.slice(11)).catch((e) => json(res, 400, { error: String(e.message ?? e) })); return; }
  const own = path.match(/^\/api\/piece\/(own-[a-z0-9]+)$/);
  if (own) { const b = store.pieceFile(own[1]); if (!b) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=31536000' }).end(b); return; }
  let file = join(PUBLIC, normalize(path).replace(/^([/\\]|\.\.)+/, ''));
  try { if (!file.startsWith(PUBLIC) || !statSync(file).isFile()) throw 0; } catch { if (extname(path)) { res.writeHead(404).end(); return; } file = join(PUBLIC, /^\/admin\/?$/.test(path) ? 'admin.html' : 'index.html'); }
  const hashed = /\.(woff2|bin|mp3)$/.test(file), zip = /\.(js|css|svg|html|bin)$/.test(file) && /\bgzip\b/.test(String(req.headers['accept-encoding'])) && existsSync(file + '.gz');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=604800' : 'no-cache', 'x-content-type-options': 'nosniff', ...(zip ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : {}) });
  createReadStream(zip ? file + '.gz' : file).on('error', () => res.destroy()).pipe(res);
});

// ---------------------------------------------------------------- players
interface Client extends Conn { ws: WebSocket; room: Room | null; who: { name: string; token: string; color: string }; alive: boolean; ip: string }
const clients = new Set<Client>();
const code = () => { const l = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; for (;;) { const c = Array.from({ length: 4 }, () => l[Math.floor(Math.random() * l.length)]).join(''); if (!rooms.has(c)) return c; } };
const text = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const opts = (o: any): LobbyOpts => ({ rules: Object.fromEntries(Object.entries(o?.rules ?? {}).filter(([k, v]) => k in store.content.rules && ['number', 'string', 'boolean'].includes(typeof v))) as LobbyOpts['rules'], off: Array.isArray(o?.off) ? o.off.map(String).slice(0, 1000) : [] });

function roomList(c: Client): RoomBrief[] {
  return [...rooms.values()].filter((r) => (r.game ? r.seats.some((s) => s.id === c.id) : !r.empty)).sort((a, b) => b.at - a.at)
    .map((r) => ({ code: r.code, host: r.seats.find((s) => s.id === r.host)?.name ?? '', names: r.seats.map((s) => s.name), playing: !!r.game, round: r.game?.s.round ?? 0, mine: r.seats.some((s) => s.id === c.id), at: r.at }));
}
const lists = () => { for (const c of clients) if (c.id && !c.room) c.send({ t: 'rooms', list: roomList(c) }); };
function leave(c: Client, forGood = false) {
  const r = c.room;
  if (!r) return;
  c.room = null;
  r.drop(c);
  if (forGood || !r.game) r.remove(c.id);
  if (!r.game && !r.people.length) { r.stop(); rooms.delete(r.code); }
  c.send({ t: 'lobby', lobby: null });
}
function enter(c: Client, r: Room) {
  if (c.room === r) return;
  leave(c);
  const err = r.add(c, c.who);
  if (err) { c.send({ t: 'err', text: err }); c.send({ t: 'rooms', list: roomList(c) }); return; }
  c.room = r;
  r.wake();
}

function handle(c: Client, m: C2S) {
  if (m.t === 'hello') {
    if (ACCESS && !equal(String(m.access ?? ''), ACCESS)) { if (m.access) fail(c.ip); c.send({ t: 'you', id: '', build: BUILD, access: true }); if (m.access) c.send({ t: 'err', text: locked(c.ip) ? 'Too many wrong codes. Try again in ten minutes.' : 'Wrong access code' }); return; }
    if (String(m.secret).length < 16) return;
    c.id = hash('player:' + m.secret).toString('hex').slice(0, 12);
    c.who = { name: text(m.name, 20) || 'Player', token: store.pieces().some((p) => p.id === m.token) ? m.token : store.pieces()[0]?.id ?? 'racer', color: COLORS.includes(m.color) ? m.color : COLORS[0] };
    c.send({ t: 'pieces', list: store.pieces() });
    c.send({ t: 'you', id: c.id, build: BUILD, access: false });
    if (c.room && !c.room.game) c.room.add(c, c.who);
    else if (!c.room) c.send({ t: 'rooms', list: roomList(c) });
    lists();
    return;
  }
  if (!c.id) return;
  const r = c.room, host = r?.host === c.id;
  const say = (e: string | null | undefined) => { if (e) c.send({ t: 'err', text: e }); };
  switch (m.t) {
    case 'create': { leave(c); const x = new Room(code(), c.id, store); x.opts = opts(m.opts); rooms.set(x.code, x); enter(c, x); lists(); break; }
    case 'join': { const x = rooms.get(text(m.code, 8).toUpperCase()); if (x) { enter(c, x); lists(); } else say('There is no table with this code'); break; }
    case 'leave': leave(c); c.send({ t: 'rooms', list: roomList(c) }); lists(); break;
    case 'opts': if (r && host && !r.game) { r.opts = opts(m.opts); r.lobby(); } break;
    case 'kick': if (r && host && !r.game && m.id !== c.id) { for (const x of clients) if (x.id === m.id && x.room === r) leave(x, true); r.remove(m.id); lists(); } break;
    case 'bot': if (r && host) r.bot(); break;
    case 'start': if (r && host) { say(r.start()); lists(); } break;
    case 'close': if (r && host) { for (const x of [...clients]) if (x.room === r) { x.room = null; x.send({ t: 'lobby', lobby: null }); } r.stop(); rooms.delete(r.code); store.dropGame(r.code); lists(); } break;
    case 'answer': say(r?.answer(c.id, Number(m.id), m.v)); break;
    case 'act': if (m.a && typeof m.a === 'object') say(r?.act(c.id, m.a)); break;
    case 'poke': if (r && host) say(r.poke(String(m.id))); break;
    case 'undo': if (r && host) say(r.undo()); break;
    case 'draw': r?.draw(c.id, m); break;
    case 'erase': r?.erase(c.id, m); break;
    case 'wipe': r?.wipe(c.id, !!m.all); break;
    case 'look': { const l = r?.look(c.id, String(m.space)); if (l) c.send({ t: 'look', look: l }); break; }
    case 'chat': { const s = String(m.text ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 300); /* shown as plain text, so <3 may stay */ if (r && s) r.chat(c.id, s); break; }
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1e6, perMessageDeflate: { threshold: 2048 } });
wss.on('connection', (ws, req) => {
  const c: Client = { ws, id: '', room: null, who: { name: '', token: '', color: '' }, alive: true, ip: ipOf(req), send: (m: S2C) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); } };
  clients.add(c);
  if (locked(c.ip)) c.send({ t: 'err', text: 'Too many wrong codes. Try again in ten minutes.' });
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (d) => { if (locked(c.ip) && !c.id) return; let m: any; try { m = JSON.parse(String(d)); } catch { return; } if (!m || typeof m !== 'object') return; try { handle(c, m); } catch (e) { console.error('message:', e); } });
  ws.on('close', () => { clients.delete(c); const r = c.room; c.room = null; if (r) { r.drop(c); if (!r.game) setTimeout(() => { if (!r.game && r.empty) { r.stop(); rooms.delete(r.code); lists(); } }, 60000); } });
  ws.on('error', () => ws.close());
});
setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 30000);

// one broken request or a bug in one table must not end the evening for everybody
server.on('error', (e) => { console.error(e); process.exit(1); });
process.on('uncaughtException', (e) => console.error('unexpected:', e));
process.on('unhandledRejection', (e) => console.error('unexpected:', e));
const stop = () => { for (const r of rooms.values()) r.saveNow(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.listen(PORT, () => {
  console.log(`Insane board game server on :${PORT} (data: ${DATA}${ACCESS ? ', access code required' : ''})`);
  console.log(process.env.ADMIN_CODE ? 'Admin page: /admin (code from ADMIN_CODE)' : `Admin page: /admin - admin code: ${ADMIN} (kept in ${join(DATA, 'admin-code.txt')}; set ADMIN_CODE to choose your own)`);
});
