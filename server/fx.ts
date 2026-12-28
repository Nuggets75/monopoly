import type { Card, DeckId, Fx, Held, Opt, Player } from '../shared/types.ts';
import { type Game, type Gen, type Move, CORNERS, TRANSIT, usd } from './engine.ts';
import { nextLevel, transfer } from './manage.ts';

/** building blocks a player would rather avoid: "Just say NO" is offered for them */
const HARM = new Set(['jail', 'insider', 'pay', 'payEach', 'payPer', 'payEachIf', 'taxDividends', 'divFine', 'fire', 'fireAll', 'payChoice', 'skip', 'betrayal', 'stockHalf', 'stockSellAll', 'worksReturnAll', 'taxOrJail', 'unionFee', 'empAll', 'rivals', 'courtPay', 'tip', 'jailBoth', 'allin', 'slots', 'duel']);
/** building blocks that only touch the player who drew the card ("One For All") */
const SELF = new Set(['gain', 'pay', 'payPer', 'advance', 'nearest', 'steps', 'lane', 'lap', 'payCorner', 'pool', 'poolTake', 'hire', 'fire', 'jail', 'skip', 'draw', 'drawOther', 'gainGroups', 'taxDividends', 'insider', 'edge', 'roll3', 'cashOrInvest', 'investFlip', 'worksPick', 'rollAgain', 'slots', 'allin', 'restructure', 'taxOrJail', 'payChoice']);

export function harmful(c: Card) {
  return c.fx.some((f) => HARM.has(f.op) || (f.op === 'court' && !f.who) || (f.op === 'invest' && f.who !== 'other' && (Number(f.percent || 0) < 0 || Number(f.add || 0) < 0)) || (f.op === 'raze' && f.who === 'me') || (f.op === 'anySpace' && f.by === 'left'));
}
export function selfOnly(c: Card) { return c.fx.length > 0 && c.fx.every((f) => SELF.has(f.op) || (f.op === 'invest' && f.who === 'me')); }

const N = (x: unknown) => Number(x || 0);
const list = (s: unknown) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const flip = <T,>(a: T[], f: (x: T) => boolean) => a.filter(f);

function* two(g: Game, p: Player, why: string): Gen<number> {
  const a = g.die(), b = g.die();
  g.emit({ t: 'dice', p: p.id, white: [a, b], speed: '', extra: [], why });
  g.log(`${p.name} rolls ${a + b}`, p);
  return a + b;
}
/** Lawyer on Retainer */
function* lawyered(g: Game, p: Player, why: string): Gen<boolean> {
  const h = g.held(p, 'lawyer')[0];
  return h ? yield* g.react(p, h, why, 'Your lawyer can get you out of this.', 'Call the lawyer', 'No') : false;
}

/** runs the building blocks of a card for one player */
export function* runFx(g: Game, p: Player, c: Card, held: Held): Gen {
  for (const f of c.fx) {
    if (p.out) return;
    yield* one(g, p, c, f, held);
  }
}

function* one(g: Game, p: Player, c: Card, f: Fx, held: Held): Gen {
  const s = g.s, amount = N(f.amount), why = c.title;
  const pick = (title: string, who?: Player[]) => g.pickPlayer(p, c.title, title, who);
  switch (f.op) {
    // ---------------------------------------------------------- money
    case 'gain': {
      if (f.from !== 'pool') { g.gain(p, amount, why); break; }
      const n = g.gain(p, amount, why, 'pool');
      g.gain(p, amount - n, why);
      break;
    }
    case 'pay': yield* g.charge(p, amount, f.to === 'pool' ? 'pool' : 'bank', why); break;
    case 'pool': g.gain(p, Math.ceil(s.pool * N(f.percent) / 100), why, 'pool'); break;
    case 'poolTake': g.gain(p, amount, why, 'pool'); break;
    case 'payEach': for (const q of g.others(p)) yield* g.charge(p, amount, q, why); break;
    case 'getEach': for (const q of g.others(p)) yield* g.charge(q, amount, p, why); break;
    case 'payEachIf': if (g.props(p, [f.kind]).length || N(p.stocks[f.stock])) for (const q of g.others(p)) yield* g.charge(p, amount, q, why); else g.log(`${p.name} is not affected`, p); break;
    case 'tip': for (const q of g.others(p)) if (g.props(q, [f.kind]).length) yield* g.charge(p, amount, q, why); break;
    case 'rivals':
      if (g.props(p, [f.kind]).length) for (const q of g.others(p)) yield* g.charge(p, amount, q, why);
      else for (const q of g.others(p)) if (g.props(q, [f.kind]).length) yield* g.charge(q, amount, p, why);
      break;
    case 'payPer': {
      if (f.union && g.emps(p, 'union').length) { g.log(`${p.name} has the Union Representative and pays nothing`, p); break; }
      const k = g.counts(p) as Record<string, number>;
      const n = Object.keys(k).reduce((a, x) => a + k[x] * N(f[x]), 0);
      if (n) yield* g.charge(p, n, f.to === 'pool' ? 'pool' : 'bank', why); else g.log(`${p.name} has nothing to pay`, p);
      break;
    }
    case 'payChoice': {
      const a = Math.round(p.cash * N(f.percent) / 100), b = g.props(p).length * N(f.prop);
      const v = yield* g.ask({ p: p.id, kind: 'pick', title: why, opts: [{ id: 'a', label: `${f.percent}% of your cash`, sub: usd(a) }, { id: 'b', label: `${usd(f.prop)} per property`, sub: usd(b) }], def: a < b ? 'a' : 'b' });
      yield* g.charge(p, v === 'a' ? a : b, 'pool', why);
      break;
    }
    case 'gainGroups': {
      const k = new Set(g.props(p).map((id) => { const x = g.sp(id); return x.type === 'prop' ? x.group : x.type; })).size;
      g.gain(p, k * amount, why);
      break;
    }
    case 'steal': {
      const t = yield* pick(`Take ${usd(amount)} from whom?`);
      if (t && !(yield* g.blocked(p, t, why)) && !(yield* lawyered(g, t, `${p.name} wants ${usd(amount)} from you`))) yield* g.charge(t, amount, p, why);
      break;
    }
    case 'richest': { const top = Math.max(...g.alive.map((q) => q.cash)); for (const q of g.alive) if (q.cash === top) g.gain(q, amount, why); break; }
    case 'allTransit': for (const q of g.alive) if (TRANSIT.every((k) => g.props(q, [k]).length)) g.gain(q, amount, why); break;
    case 'edge': {
      const t = g.tracks.get(p.track)!, inner = Math.max(...g.c.tracks.filter((x) => x.board === t.board).map((x) => x.ring));
      if (t.ring === 0) yield* g.charge(p, N(f.outer), 'pool', why); else if (t.ring >= inner - 1) g.gain(p, N(f.inner), why);
      break;
    }
    case 'slots': {
      const d = [g.die(), g.die(), g.die()], e = d.filter((x) => x % 2 === 0).length, n = N(f['e' + e]);
      g.emit({ t: 'dice', p: p.id, white: d, speed: '', extra: [], why });
      g.log(`${e} even: ${usd(Math.abs(n))} ${n < 0 ? 'lost' : 'won'}`, p);
      if (n > 0) g.gain(p, n, why); else yield* g.charge(p, -n, 'bank', why);
      break;
    }
    case 'allin': if ((yield* two(g, p, why)) % 2) yield* g.charge(p, amount, 'bank', why); else g.gain(p, amount, why); break;
    case 'roulette': {
      const mine = yield* two(g, p, why);
      for (const q of g.others(p)) if (Math.abs((yield* two(g, q, why)) - mine) <= N(f.range)) yield* g.charge(q, amount, p, why);
      break;
    }
    case 'duel': {
      const t = yield* pick('Against whom?', f.prize === 'jail' ? g.others(p).filter((q) => !q.jail) : undefined);
      if (!t || (yield* g.blocked(p, t, why))) break;
      let a = 0, b = 0;
      do { a = yield* two(g, p, why); b = yield* two(g, t, why); } while (a === b);
      const [win, lose] = a > b ? [p, t] : [t, p];
      g.log(`${win.name} wins against ${lose.name}`, win);
      if (f.prize === 'money') yield* g.charge(lose, amount, win, why);
      if (f.prize === 'jail') yield* g.jail(lose, why);
      if (f.prize === 'property') {
        const x = yield* g.pickSpace(win, why, `Which property do you take from ${lose.name}?`, g.loose(lose));
        if (x) transfer(g, x, win);
      }
      break;
    }

    // ---------------------------------------------------------- moving
    case 'advance': {
      const to = String(f.to), byType = !g.on.has(to), kind = to;
      const board = g.tracks.get(p.track)!.board, onBoard = (id: string) => g.on.get(id)!.some((t) => g.tracks.get(t)!.board === board);
      let want = (id: string) => (byType ? g.sp(id).type === kind : id === to);
      const there = g.everywhere().filter(want);
      if (!there.length) { g.log(`That space is not on this board: ${p.name} draws another card`, p); yield* g.drawCard(p, held.deck); break; }
      // a field that exists on both boards: the one on this board
      if (byType && there.some(onBoard)) { const t = want; want = (id) => t(id) && onBoard(id); }
      const m: Move = { how: 'card', max: true, noRent: g.yes('advanceNoRent') && !f.dice, dice: f.dice ? N(f.dice) : undefined, extraInvest: N(f.invest) };
      if (f.dice && g.yes('advanceNoRent')) m.noRent = true;
      if (f.direct) { g.jump(p, there.find(onBoard) ?? there[0]); yield* g.land(p, m); } else yield* g.advance(p, want, m, true);
      if (f.flag === 'bridge' && g.sp(p.pos).type === 'bridge') p.bridge = true;
      break;
    }
    case 'nearest': {
      const free = (id: string) => !!s.deeds[id] && !s.deeds[id].owner;
      const corner = (id: string) => { const l = g.tracks.get(p.track)!.spaces, i = l.indexOf(id); return i >= 0 && i % (l.length / 4) === 0; };
      const k = String(f.kind);
      const want = (id: string) => { const t = g.sp(id).type; return k === 'corner' ? corner(id) : k === 'unowned' ? free(id) : k === 'transit' ? TRANSIT.includes(t) : k === 'unownedTransit' ? TRANSIT.includes(t) && free(id) : t === k; };
      const m: Move = { how: 'card', max: true, noRent: g.yes('advanceNoRent') && !f.direct, noBuy: !!f.noBuy, mult: f.mult ? N(f.mult) : undefined, dice: f.dice ? N(f.dice) : undefined, price: f.price ? N(f.price) : undefined };
      if (f.direct) {
        const way = g.route(p, want, true) ?? g.route(p, want);
        if (way) { g.jump(p, way.at(-1)!.pos); yield* g.land(p, m); }
      } else if (!(yield* g.advance(p, want, m, true))) g.log(`There is nothing like that left for ${p.name}`, p);
      break;
    }
    case 'steps': yield* g.walk(p, N(f.n), { how: 'card', max: true }); break;
    case 'lane': {
      const t = g.tracks.get(p.track)!, rings = g.c.tracks.filter((x) => x.board === t.board).sort((a, b) => a.ring - b.ring), i = rings.indexOf(t);
      const to = f.dir === 'in' ? rings[i + 1] : f.dir === 'out' ? rings[i - 1] : i === 0 ? rings.at(-1) : i === rings.length - 1 ? rings[0] : undefined;
      if (!to || to === t) { g.log('Nothing happens on this track', p); break; }
      // the same place seen from the middle of the side; what lies beyond a corner ends in the corner
      const q1 = t.spaces.length / 4, q2 = to.spaces.length / 4, at = t.spaces.indexOf(p.pos), side = Math.floor(at / q1);
      const j = Math.max(0, Math.min(q2, (at % q1) - q1 / 2 + q2 / 2));
      const pos = at % q1 === 0 ? to.spaces[side * q2] : to.spaces[(side * q2 + j) % to.spaces.length];
      const same = pos === p.pos;
      p.track = to.id;
      if (same) { g.log(`${p.name} changes to the ${to.name}`, p); break; }
      g.jump(p, pos);
      yield* g.land(p, { how: 'direct', max: true });
      break;
    }
    case 'payCorner': {
      const x = g.tracks.get(p.track)!.spaces.find((id) => CORNERS.includes(g.sp(id).type));
      if (x) yield* g.advance(p, (id) => id === x, { how: 'card', max: g.sp(x).type !== 'cruise', roll: 7 }, true);
      break;
    }
    case 'lap': {
      const l = g.tracks.get(p.track)!.spaces, i = l.indexOf(p.pos), x = l.find((id) => CORNERS.includes(g.sp(id).type));
      g.emit({ t: 'move', p: p.id, path: [...l.slice(i + 1), ...l.slice(0, i + 1)], tracks: l.map(() => p.track) });
      if (x) yield* g.income(p, g.sp(x), { how: 'card', max: true }, false);
      break;
    }
    case 'anySpace': {
      const board = g.tracks.get(p.track)!.board;
      const l = g.everywhere().filter((id) => id !== p.pos && (f.scope !== 'board' || g.on.get(id)!.some((t) => g.tracks.get(t)!.board === board)));
      const by = f.by === 'left' ? g.others(p)[0] ?? p : p;
      const x = yield* g.pickSpace(by, why, by === p ? 'Move directly to which space?' : `Where does ${p.name} go?`, l, undefined, { deck: held.deck, id: held.id });
      if (x) { g.jump(p, x); yield* g.land(p, { how: 'direct', max: true }); }
      break;
    }
    case 'allTo': {
      const x = g.sp(String(f.to)), d = s.deeds[x?.id];
      if (!d) break;
      const all = g.order(p).filter((q) => !q.jail && (q === p || !q.safe));
      for (const q of all) g.jump(q, x.id);
      if (!d.owner) { yield* g.offer(p, x, { how: 'card' }); break; }
      const pay = all.filter((q) => q.id !== d.owner);
      if (!d.mort) for (const q of pay) if (d.owner) yield* g.payRent(q, x, { how: 'direct', half: f.rent === 'half', split: f.rent === 'split' ? pay.length : undefined });
      break;
    }
    case 'rollAgain': {
      const r = yield* g.roll(p, N(f.dice), false);
      if (r.white.length === 3 && r.white.every((x) => x === r.white[0])) {
        const x = yield* g.pickSpace(p, 'Triple!', 'Move directly to any space.', g.everywhere());
        g.jump(p, x!);
        yield* g.land(p, { how: 'direct', max: true });
      } else yield* g.moveRoll(p, r);
      break;
    }
    case 'skip': p.skip += N(f.n); break;
    case 'jail': yield* g.jail(p, why); break;
    case 'jailBoth': {
      const t = yield* pick('Who goes to jail with you?', g.others(p).filter((q) => !q.jail));
      if (t && !(yield* g.blocked(p, t, why))) yield* g.jail(t, why);
      yield* g.jail(p, why);
      break;
    }
    case 'sendJail': {
      const t = yield* pick('Who goes to jail?', g.others(p).filter((q) => !q.jail));
      if (t && !(yield* g.blocked(p, t, why))) yield* g.jail(t, `${why}: ${p.name}`);
      break;
    }
    case 'taxOrJail': {
      const x = g.sp(String(f.to));
      const v = x ? yield* g.ask({ p: p.id, kind: 'pick', title: why, opts: [{ id: 'tax', label: `Go to ${x.name} and pay` }, { id: 'jail', label: 'Go to jail' }], def: 'tax' }) : 'jail';
      if (v === 'jail') yield* g.jail(p, why); else { g.jump(p, x.id); yield* g.tax(p, x); }
      break;
    }

    // ---------------------------------------------------------- stocks
    case 'dividends': {
      const ids = list(f.stocks), own = String(f.own ?? '');
      yield* g.dividends(ids, why, (q) => {
        if (f.both && ids.every((id) => g.shares(q, id) > 0)) return N(f.both);
        if (!own) return 1;
        const ok = own.split('+').every((o) => (o === 'both' ? ids.every((id) => g.shares(q, id) > 0) : s.deeds[o] ? s.deeds[o].owner === q.id : g.props(q, [o]).length > 0));
        return ok ? N(f.ownMult) : 1;
      });
      break;
    }
    case 'divMod': s.divMods.push({ stock: f.stock, factor: N(f.factor), left: N(f.times) }); break;
    case 'divFine': for (const q of g.order(p)) { const n = list(f.stocks).reduce((a, id) => a + g.dividend(q, id), 0); if (n && !(yield* lawyered(g, q, `${why}: ${usd(n)} fine`))) yield* g.charge(q, n, 'pool', why); } break;
    case 'taxDividends': { const n = g.c.stocks.reduce((a, x) => a + g.dividend(p, x.id), 0) * N(f.percent) / 100; if (n) yield* g.charge(p, n, 'pool', why); else g.log(`${p.name} owns no stock`, p); break; }
    case 'insider': {
      const n = g.c.stocks.reduce((a, x) => a + g.dividend(p, x.id), 0);
      if (!g.counts(p).share) { g.log(`${p.name} owns no stock and gets away with it`, p); break; }
      if (yield* lawyered(g, p, `${why}: ${usd(n)} fine and jail`)) break;
      yield* g.charge(p, n, 'pool', why);
      yield* g.jail(p, why);
      break;
    }
    case 'stockHalf': case 'stockSellAll':
      if (g.event('stockSoar') || g.event('noStocks')) { g.log('A Global Event protects all shares'); break; }
      for (const q of g.alive) for (const x of g.c.stocks) {
        const n = N(q.stocks[x.id]), k = f.op === 'stockHalf' ? Math.ceil(n / 2) : n;
        if (!k) continue;
        q.stocks[x.id] = n - k; s.bank[x.id] += k;
        const loans = Math.max(0, N(q.loans[x.id]) - (n - k));
        q.loans[x.id] = N(q.loans[x.id]) - loans;
        if (f.op === 'stockSellAll') g.gain(q, k * x.par - loans * x.par / 2, `${k} ${x.name}`); else g.log(`${q.name} returns ${k} ${x.name}`, q);
      }
      break;
    case 'stockTypes': for (const q of g.alive) g.gain(q, amount * g.c.stocks.filter((x) => N(q.stocks[x.id])).length, why); break;

    // ---------------------------------------------------------- investments
    case 'invest': {
      let who = f.who === 'all' ? g.order(p) : [p];
      if (f.who === 'other') { const t = yield* pick('Whose investment?', g.others(p).filter((q) => q.invest)); if (!t || (yield* g.blocked(p, t, why))) break; who = [t]; }
      for (const q of who) if (q.invest || (!f.only && f.who === 'me')) yield* g.changeInvest(q, (n) => n * (1 + N(f.percent) / 100) + N(f.add), why);
      break;
    }
    case 'cashOrInvest': {
      const v = yield* g.ask({ p: p.id, kind: 'pick', title: why, opts: [{ id: 'cash', label: `Collect ${usd(amount)}`, tone: 'go' }, { id: 'inv', label: `Add ${usd(f.add)} to your investment`, sub: `now ${usd(p.invest)}` }], def: 'cash' });
      if (v === 'cash') g.gain(p, amount, why); else yield* g.changeInvest(p, (n) => n + N(f.add), why);
      break;
    }
    case 'investGain': g.gain(p, p.invest * N(f.percent) / 100, why); break;
    case 'investFlip': { const up = g.rnd() < 0.5; g.log(up ? 'Heads!' : 'Tails!', p); yield* g.changeInvest(p, (n) => (up ? n * 2 : n / 2), why); break; }
    case 'investCopy': { const t = yield* pick('Whose investment?', g.others(p).filter((q) => q.invest)); if (t) yield* g.changeInvest(p, (n) => n + t.invest, why); break; }

    // ---------------------------------------------------------- employees
    case 'hire': yield* g.drawTo(p, 'emp', N(f.n), why); break;
    case 'hireAll': { const l = g.order(p); if (s.piles.emp.draw.length < l.length) g.log('Not enough employees for everybody'); else for (const q of l) yield* g.drawTo(q, 'emp', 1, why); break; }
    case 'fire': for (let i = 0; i < N(f.n); i++) yield* fire(g, p, why); break;
    case 'fireAll': for (const q of g.order(p)) yield* fire(g, q, why); break;
    case 'empAll': for (const q of g.order(p)) yield* g.charge(q, amount * q.emps.length, 'bank', why); break;
    case 'unionFee': {
      const boss = g.alive.find((q) => q.emps.some((h) => g.cardOf(h).fx.some((x) => x.op === 'union')));
      for (const q of f.all ? g.order(p) : [p]) if (q !== boss) yield* g.charge(q, amount * q.emps.length, boss ?? 'bank', why);
      break;
    }
    case 'restructure': {
      const out: Held[] = [];
      while (p.emps.length) {
        const v: string = yield* g.ask({ p: p.id, kind: 'pick', title: why, text: `${out.length} let go so far. You draw as many new employees.`, opts: [{ id: '-', label: 'Done', tone: 'go' }, ...p.emps.map((h) => g.cardOpt('emp', h.id, 'u' + h.uid))], def: '-' });
        if (v === '-') break;
        out.push(...p.emps.splice(p.emps.findIndex((h) => 'u' + h.uid === v), 1));
      }
      if (out.length) yield* g.drawTo(p, 'emp', out.length, why);
      for (const h of out) if (!h.extra) g.toPile('emp', h.id);
      break;
    }
    case 'empSteal': if (yield* g.stealEmp(p, why, true)) yield* g.addCourt(p, { title: why, amount: N(f.court), card: held }); break;

    // ---------------------------------------------------------- properties
    case 'stealProp': {
      const pay = N(f.pay) / 100;
      const l = g.others(p).flatMap((q) => g.loose(q)).filter((id) => p.cash >= pay * N(g.sp(id).price));
      if (!l.length) { g.log('There is no property that can be taken', p); if (c.use !== 'now') p.hand.push(held); break; }
      const x = yield* g.pickSpace(p, why, pay ? `Which property do you buy for ${f.pay}% of its price?` : 'Which property do you take?', l, c.use === 'now' ? undefined : [{ id: '-', label: 'Never mind' }]);
      if (!x) { p.hand.push(held); break; }
      const o = g.P(s.deeds[x].owner!), price = N(g.sp(x).price);
      if (yield* g.blocked(p, o, why)) break;
      if (pay) yield* g.charge(p, pay * price, o, why);
      transfer(g, x, p);
      if (f.court) yield* g.addCourt(p, { title: `${why}: ${g.name(x)}`, amount: Math.round(price * N(f.court) / 100), card: held });
      break;
    }
    case 'swapProp': {
      const mine = g.loose(p), l = g.others(p).flatMap((q) => g.loose(q));
      if (!mine.length || !l.length) { g.log('There is nothing to swap', p); p.hand.push(held); break; }
      const x = yield* g.pickSpace(p, why, 'Which property do you want?', l, [{ id: '-', label: 'Never mind' }]);
      const y = x && (yield* g.pickSpace(p, why, `What do you give for ${g.name(x)}?`, mine, [{ id: '-', label: 'Never mind' }]));
      if (!x || !y) { p.hand.push(held); break; }
      const o = g.P(s.deeds[x].owner!);
      if (yield* g.blocked(p, o, why)) break;
      transfer(g, x, p); transfer(g, y, o);
      break;
    }
    case 'betrayal': {
      const t = g.others(p)[0], l = g.loose(p);
      const x = t && (yield* g.pickSpace(t, why, `Which property do you take from ${p.name}?`, l));
      if (x) transfer(g, x, t); else g.log(`${p.name} has nothing that can be taken`, p);
      break;
    }
    case 'foreclose': {
      const l = g.others(p).flatMap((q) => g.loose(q)).filter((id) => s.deeds[id].mort && p.cash >= N(g.sp(id).price) / 2);
      const x = l.length ? yield* g.pickSpace(p, why, 'Which mortgaged property do you take over?', l, [{ id: '-', label: 'Never mind' }]) : null;
      if (!x) { g.log('Nothing to foreclose', p); p.hand.push(held); break; }
      if (yield* g.blocked(p, g.P(s.deeds[x].owner!), why)) break;
      yield* g.charge(p, N(g.sp(x).price) / 2, 'bank', why);
      transfer(g, x, p);
      break;
    }
    case 'takeCab': {
      const l = g.others(p).flatMap((q) => g.props(q, ['cab']));
      const x = l.length ? yield* g.pickSpace(p, why, 'Which cab company do you take?', l) : null;
      if (x) { if (!(yield* g.blocked(p, g.P(s.deeds[x].owner!), why))) transfer(g, x, p); break; }
      const u = g.unowned(['cab']).filter((id) => p.cash >= g.price(p, g.sp(id), 100, false));
      const y = u.length ? yield* g.pickSpace(p, why, 'Which cab company do you buy?', u, [{ id: '-', label: 'None' }]) : null;
      if (!y) break;
      yield* g.charge(p, g.price(p, g.sp(y), 100, false), 'bank', g.name(y));
      g.give(p, y);
      yield* g.advance(p, (id) => id === y, { how: 'card', max: true, noBuy: true });
      break;
    }
    case 'buyAny': {
      const t = g.tracks.get(p.track)!, outer = g.c.tracks.find((x) => x.board === t.board && x.ring === 0)!;
      const cost = (id: string) => g.price(p, g.sp(id), N(f.percent), false) + N(f.fee);
      const l = g.unowned(f.scope === 'outer' ? ['prop'] : undefined).filter((id) => f.scope !== 'outer' || outer.spaces.includes(id));
      if (!l.length && f.none) { g.gain(p, N(f.none), why); break; }
      const can = l.filter((id) => p.cash >= cost(id));
      const x = can.length ? yield* g.pickSpace(p, why, `Which property do you buy for ${f.percent}% of its price${f.fee ? ` plus ${usd(f.fee)}` : ''}?`, can, [{ id: '-', label: 'None' }]) : null;
      if (!x) { if (c.use !== 'now') p.hand.push(held); break; }
      yield* g.charge(p, cost(x), 'bank', g.name(x));
      g.give(p, x);
      if (f.move) g.jump(p, x);
      break;
    }
    case 'freeHouses': {
      const can = (gid: string) => g.group(gid).filter((x) => s.deeds[x.id].owner === p.id && nextLevel(g, p, x.id, true) > 0);
      const l = g.c.groups.filter((x) => g.majority(p, x.id) && can(x.id).length);
      if (!l.length) { g.log('No group where a free house fits', p); p.hand.push(held); break; }
      const v = yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'In which group?', opts: [{ id: '-', label: 'Never mind' }, ...l.map((x) => ({ id: x.id, label: x.name, sub: `${can(x.id).length} houses`, space: g.group(x.id)[0].id }))], def: '-' });
      if (v === '-') { p.hand.push(held); break; }
      for (const x of can(v)) s.deeds[x.id].houses = nextLevel(g, p, x.id, true);
      g.log(`${p.name} builds for free in ${g.c.groups.find((x) => x.id === v)!.name}`, p, 'go');
      break;
    }
    case 'raze': {
      const who = f.who === 'me' ? [p] : f.who === 'other' ? g.others(p) : g.order(p);
      const l: { q: Player; gid: string }[] = who.flatMap((q) => g.c.groups.filter((x) => g.group(x.id).some((y) => s.deeds[y.id].owner === q.id && s.deeds[y.id].houses)).map((x) => ({ q, gid: x.id })));
      if (!l.length) { g.log('There are no houses to remove', p); break; }
      const opts: Opt[] = l.map(({ q, gid }, i) => ({ id: String(i), label: g.c.groups.find((x) => x.id === gid)!.name, sub: q.name, player: q.id, space: g.group(gid)[0].id }));
      const t = l[l.length > 1 ? +(yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Which color group loses houses?', opts, def: '0' })) : 0];
      if (t.q !== p && (yield* g.blocked(p, t.q, why))) break;
      let lost = 0;
      for (const y of flip(g.group(t.gid), (y) => s.deeds[y.id].owner === t.q.id && s.deeds[y.id].houses > 0)) { s.deeds[y.id].houses--; lost += N(y.house); }
      g.log(`${t.q.name} loses houses in ${g.c.groups.find((x) => x.id === t.gid)!.name}`, t.q, 'bad');
      if (f.court) yield* g.addCourt(p, { title: why, amount: Math.round(lost * N(f.court) / 100), card: held });
      break;
    }
    case 'bomb': case 'worksRaze': {
      const fixed = (id: string) => g.card(s.deeds[id].works!.id).fx.some((x) => x.op === 'slums');
      const opts: Opt[] = [];
      for (const id of Object.keys(s.deeds)) {
        const d = s.deeds[id], o = d.owner && g.P(d.owner);
        if (!o || o === p) continue;
        if (d.works && !fixed(id)) opts.push({ ...g.cardOpt('works', d.works.id, 'w' + id), sub: `${g.name(id)}, ${o.name}`, space: id });
        if (f.op === 'bomb' && d.houses) opts.push({ id: 'h' + id, label: d.houses === 5 ? 'Hotel' : d.houses === 6 ? 'Skyscraper' : 'House', sub: `${g.name(id)}, ${o.name}`, space: id });
        if (f.op === 'bomb' && d.bldg) opts.push({ id: 'b' + id, label: 'Transit building', sub: `${g.name(id)}, ${o.name}`, space: id });
      }
      const v: string = opts.length ? yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Which building?', opts: c.use === 'now' ? opts : [{ id: '-', label: 'Never mind' }, ...opts], def: c.use === 'now' ? opts[0].id : '-' }) : '-';
      if (v === '-') { g.log('No building was removed', p); if (c.use !== 'now') p.hand.push(held); break; }
      const id = v.slice(1), d = s.deeds[id];
      if (yield* g.blocked(p, g.P(d.owner!), why)) break;
      let cost = 0;
      if (v[0] === 'h') d.houses--;
      if (v[0] === 'b') d.bldg = false;
      if (v[0] === 'w') { const w = d.works!; cost = g.worksPrice(g.card(w.id), g.sp(id)); d.works = undefined; if (f.op === 'bomb') s.removed.push(w.id); else g.toPile('works', w.id); }
      g.log(`A building on ${g.name(id)} is gone`, g.P(d.owner!), 'bad');
      yield* g.addCourt(p, { title: why, amount: f.op === 'bomb' ? N(f.court) : Math.round(cost * N(f.court) / 100), card: held });
      break;
    }

    // ---------------------------------------------------------- public works cards
    case 'worksPick': {
      const l: string[] = [];
      for (let i = 0; i < N(f.n); i++) { const x = g.pull('works'); if (x) l.push(x); }
      if (!l.length) break;
      const v = +(yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Keep one', opts: l.map((id, i) => g.cardOpt('works', id, String(i))), def: '0' }));
      p.works.push({ uid: g.uid(), id: l[v], deck: 'works' });
      l.forEach((id, i) => { if (i !== v) g.toPile('works', id); });
      g.log(`${p.name} keeps ${g.card(l[v]).title}`, p);
      break;
    }
    case 'worksReturnAll': for (const q of g.alive) for (const h of [...q.works]) g.discard(q, h); break;
    case 'worksSteal': case 'worksReturn': case 'worksSwap': case 'worksSwapAll': {
      const t = yield* pick('Which player?', g.others(p).filter((q) => q.works.length));
      if (!t) { g.log('Nobody has unbuilt Public Works cards', p); break; }
      if (f.op === 'worksSwap' && !p.works.length) { g.log(`${p.name} has no card to swap`, p); break; }
      if (yield* g.blocked(p, t, why)) break;
      if (f.op === 'worksSwapAll') { [p.works, t.works] = [t.works, p.works]; g.log(`${p.name} and ${t.name} swap their Public Works cards`, p); break; }
      const choose = (title: string, l: Held[]) => g.ask({ p: p.id, kind: 'pick', title: why, text: title, opts: l.map((h) => g.cardOpt('works', h.id, 'u' + h.uid)), def: 'u' + l[0].uid });
      const find = (l: Held[], v: string) => l.findIndex((h) => 'u' + h.uid === v);
      const [h] = t.works.splice(find(t.works, yield* choose(`One of ${t.name}'s cards`, t.works)), 1);
      if (f.op === 'worksReturn') { g.toPile('works', h.id); g.log(`${t.name} loses ${g.card(h.id).title}`, t, 'bad'); break; }
      if (f.op === 'worksSwap') { const [m] = p.works.splice(find(p.works, yield* choose('Which card do you give?', p.works)), 1); t.works.push(m); }
      p.works.push(h);
      g.log(`${p.name} gets ${g.card(h.id).title} from ${t.name}`, p);
      break;
    }

    // ---------------------------------------------------------- court fees
    case 'court': {
      const { op, amount: _a, who, kind, hot, ...per } = f;
      void op; void hot;
      const entry = { title: why, amount, per: Object.keys(per).length ? (per as Record<string, number>) : undefined, card: held };
      let t: Player | null = p;
      const ask = (l: Player[]) => (l.length === 1 ? null : l);
      if (who === 'choose') { t = yield* pick('Who gets the court fees?'); if (t && (yield* g.blocked(p, t, why))) t = null; }
      if (who === 'most') {
        const k = (q: Player) => { const n = g.counts(q); return kind === 'transit' ? n.transitOwned : kind === 'utility' ? n.util : n.works; };
        const top = Math.max(...g.alive.map(k)), l = g.alive.filter((q) => k(q) === top), many = ask(l);
        t = many ? yield* pick('A tie! Who gets the court fees?', many) : l[0];
      }
      if (who === 'vote') {
        const v = yield* g.askAll(g.alive.map((q) => ({ p: q.id, kind: 'pick' as const, title: why, text: `Who gets court fees of ${usd(amount)}?`, card: { deck: held.deck, id: held.id }, opts: g.alive.map((o) => ({ id: o.id, label: o.name, player: o.id })), def: g.others(q)[0]?.id ?? q.id })));
        const n = (q: Player) => v.filter((x) => x === q.id).length, top = Math.max(...g.alive.map(n)), l = g.alive.filter((q) => n(q) === top);
        g.log(`Votes: ${g.alive.map((q) => `${q.name} ${n(q)}`).join(', ')}`);
        t = l.length > 1 ? yield* pick('A tie! You decide.', l) : l[0];
      }
      if (who === 'notmost') { const n = (q: Player) => q.court.filter((x) => x.card).length; if (n(p) > Math.max(0, ...g.others(p).map(n))) { g.log(`${p.name} already has the most court fees`, p); t = null; } }
      if (t) yield* g.addCourt(t, entry);
      break;
    }
    case 'courtPay': for (const q of g.order(p)) yield* g.payCourt(q); break;
    case 'courtClear': {
      yield* g.charge(p, N(f.cost), 'bank', why);
      let l = p.court.filter((x) => f.scope === 'all' || x.card);
      if (f.scope === 'one' && l.length > 1) { const v = yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Which one?', opts: l.map((x) => ({ id: String(x.uid), label: x.title, sub: usd(g.courtAmount(p, x)) })), def: String(l[0].uid) }); l = l.filter((x) => String(x.uid) === v); }
      for (const x of l) g.dropCourt(p, x);
      g.log(l.length ? `${p.name} gets rid of ${l.length} court fee${l.length > 1 ? 's' : ''}` : `${p.name} has no court fees`, p);
      break;
    }
    case 'courtGive': {
      const l = p.court.filter((x) => x.card);
      if (!l.length) { p.hand.push(held); break; }
      const v = l.length > 1 ? yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Which one do you pass on?', opts: l.map((x) => ({ id: String(x.uid), label: x.title, sub: usd(g.courtAmount(p, x)) })), def: String(l[0].uid) }) : String(l[0].uid);
      const t = yield* pick('To whom?');
      if (!t || (yield* g.blocked(p, t, why))) break;
      const x = l.find((y) => String(y.uid) === v)!;
      p.court.splice(p.court.indexOf(x), 1);
      t.court.push(x);
      g.log(`${p.name} passes "${x.title}" on to ${t.name}`, t, 'bad');
      break;
    }

    // ---------------------------------------------------------- cards
    case 'draw': for (let i = 0; i < N(f.n); i++) yield* g.drawCard(p, f.deck as DeckId); break;
    case 'drawOther': { const l = list(f.decks) as DeckId[]; yield* g.drawCard(p, yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'From which deck?', opts: l.map((d) => ({ id: d, label: d === 'cc' ? 'Community Chest' : d === 'shen' ? 'Shenanigans' : d === 'shady' ? 'Shady Business' : 'Chance', card: { deck: d, id: '' } })), def: l[0] })); break; }
    case 'roll3': {
      yield* g.drawTo(p, 'roll3', N(f.n), why);
      const max = Math.min(N(f.buy), Math.floor(p.cash / Math.max(1, N(f.price))));
      const n: number = max > 0 ? yield* g.ask({ p: p.id, kind: 'number', title: why, text: `Buy more Roll 3 cards for ${usd(f.price)} each?`, min: 0, max, def: 0, step: 1 }) : 0;
      if (n) { yield* g.charge(p, n * N(f.price), 'bank', why); yield* g.drawTo(p, 'roll3', n, why); }
      break;
    }
    case 'voucherBack': yield* g.usedVoucher(p, why); break;
    case 'loadedDie': g.t.loaded = 1; g.log(`${p.name} will choose one die`, p); break;
  }
}

function* fire(g: Game, p: Player, why: string): Gen {
  if (!p.emps.length) { g.log(`${p.name} has no employee to let go`, p); return; }
  const v = p.emps.length > 1 ? yield* g.ask({ p: p.id, kind: 'pick', title: why, text: 'Which employee goes back to the deck?', opts: p.emps.map((h) => g.cardOpt('emp', h.id, 'u' + h.uid)), def: 'u' + p.emps[0].uid }) : 'u' + p.emps[0].uid;
  const h = p.emps.find((x) => 'u' + x.uid === v)!;
  g.discard(p, h);
  g.log(`${p.name} lets ${g.card(h.id).title} go`, p);
}

/** Global Events that take effect once */
export function* runGlobal(g: Game, p: Player, c: Card, ignore: string[]): Gen {
  const ok = (q: Player) => !ignore.includes(q.id) && !q.out, s = g.s;
  for (const f of c.fx) {
    if (f.op === 'gainAll') for (const q of g.alive) if (ok(q)) g.gain(q, N(f.amount), c.title);
    if (f.op === 'slide') {
      const l = s.players.filter((q) => !q.out && !q.jail), at = l.map((q) => q.pos), d = N(f.dir) * s.dir;
      l.forEach((q, i) => { if (ok(q)) g.jump(q, at[(i + d + l.length) % l.length]); });
    }
    if (f.op === 'allJail') { for (const q of g.others(g.cur)) if (ok(q)) yield* g.jail(q, c.title); if (ok(g.cur)) yield* g.jail(g.cur, c.title); }
    if (f.op === 'newStaff') {
      const l = g.order(p).filter(ok).map((q) => ({ q, n: q.emps.length }));
      for (const { q } of l) for (const h of [...q.emps]) g.discard(q, h);
      // new staff does not count as hired for the Recruitment Office
      for (const { q, n } of l) for (let i = 0; i < n; i++) { const h = g.take(q, 'emp'); if (h) { g.log(`${q.name} gets ${g.card(h.id).title}`, q); yield* g.hired(q, h); } }
    }
    if (f.op === 'reforms') {
      for (const e of s.events.splice(0)) g.toPile('global', e.id);
      const l: string[] = [];
      for (let i = 0; i < N(f.n); i++) { const x = g.pull('global'); if (x) l.push(x); }
      for (const x of l) yield* g.playGlobal(p, x);
    }
    if (f.op === 'lobby' || f.op === 'oldNews') {
      const pile = f.op === 'lobby' ? s.piles.global.draw : s.piles.global.out;
      const l = [...new Set(pile)].filter((id) => id !== c.id).sort((a, b) => g.card(a).title.localeCompare(g.card(b).title));
      if (!l.length) { g.log('There is no card to pick', p); continue; }
      const v = yield* g.ask({ p: p.id, kind: 'pick', title: c.title, text: 'Which Global Event?', opts: l.map((id) => g.cardOpt('global', id)), def: l[0] });
      pile.splice(pile.indexOf(v), 1);
      if (f.op === 'lobby') g.shuffle(pile);
      yield* g.playGlobal(p, v);
    }
  }
}
