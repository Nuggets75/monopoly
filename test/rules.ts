// every house rule, employee, Public Works building, lasting event and kept card in the situation it is made for: npm run test:rules
import { defaultContent } from '../shared/content.ts';
import type { DeckId, Player, Prompt } from '../shared/types.ts';
import { Game, type Move } from '../server/engine.ts';
import { runFx } from '../server/fx.ts';

let failed = 0, n = 0;
const ok = (name: string, x: unknown, info: unknown = '') => { n++; if (!x) { failed++; console.log(`FAIL ${name} ${JSON.stringify(info)}`); } };
const eq = (name: string, a: unknown, b: unknown, info: unknown = '') => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b, info });
type Want = Record<string, any>;
class W {
  g: Game; me: Player; b: Player; c: Player; d: Player; asked: Prompt[] = []; logs: string[] = []; dice: number[] = [];
  constructor(rules: Record<string, any> = {}, players = 4) {
    const c = defaultContent();
    Object.assign(c.rules, { startVouchers: 0, startRoll3: 0, speedFaces: '' }, rules);
    this.g = Game.create(c, ['Ann', 'Ben', 'Cat', 'Dan'].slice(0, players).map((name, i) => ({ id: 'p' + i, name, token: 'car', color: '#fff', bot: false })), 3, 'x');
    const p = this.g.s.players;
    [this.me, this.b, this.c, this.d] = p as [Player, Player, Player, Player];
    for (const q of p) q.cash = 5000;
    this.g.die = () => this.dice.shift() ?? 3;
    (this.g as any).gen = (function* () { yield []; })();
  }
  get s() { return this.g.s; }
  id(deck: DeckId, title: string) { const k = this.g.c.decks[deck].find((x) => x.title === title); if (!k) throw new Error(`${deck}: no card ${title}`); return k.id; }
  hold(p: Player, deck: DeckId, title: string) { const id = this.id(deck, title), l = this.s.piles[deck].draw, i = l.indexOf(id); if (i >= 0) l.splice(i, 1); const h = { uid: this.g.uid(), id, deck }; this.g.slot(p, deck).push(h); return h; }
  top(deck: DeckId, title: string) { const id = this.id(deck, title), l = this.s.piles[deck].draw; l.splice(l.indexOf(id), 1); l.push(id); }
  event(title: string) { const id = this.id('global', title), l = this.s.piles.global.draw; l.splice(l.indexOf(id), 1); this.s.events.push({ uid: this.g.uid(), id, kept: 0, ignore: [] }); }
  group(name: string) { return this.g.c.spaces.filter((x) => x.group === this.g.c.groups.find((q) => q.name === name)!.id).map((x) => x.id); }
  type(t: string) { return this.g.c.spaces.filter((x) => x.type === t && this.g.on.has(x.id)).map((x) => x.id); }
  own(p: Player, ids: string[], houses = 0) { for (const id of ids) Object.assign(this.s.deeds[id], { owner: p.id, houses }); }
  build(p: Player, id: string, title: string) { this.s.deeds[id].owner = p.id; const c = this.id('works', title); this.s.deeds[id].works = { uid: this.g.uid(), id: c, deck: 'works' }; }
  at(p: Player, id: string) { p.pos = id; p.track = this.g.on.get(id)![0]; }
  /** stands so many steps before a space on its track */
  before(p: Player, id: string, k: number) { const t = this.g.on.get(id)![0], l = this.g.c.tracks.find((x) => x.id === t)!.spaces; p.track = t; p.pos = l[(l.indexOf(id) - k + l.length) % l.length]; }
  /** runs a piece of the game. want: title (or its beginning) of a question -> id or label of the answer */
  run(gen: Generator<any, any, any>, want: Want = {}): any {
    this.asked = []; let out: any;
    const self = this, g = this.g;
    (g as any).gen = (function* () { try { out = yield* gen; } catch (e: any) { if (!/EndTurn/.test(e?.constructor?.name ?? '')) throw e; out = 'end'; } })();
    (g as any).step(undefined);
    for (let i = 0; i < 200 && g.open.length; i++) {
      const q = g.open.find((x) => !g.answered(x.id))!;
      self.asked.push(q);
      const k = Object.keys(want).find((x) => q.title.startsWith(x)), w = k === undefined ? undefined : typeof want[k] === 'function' ? want[k](q) : Array.isArray(want[k]) ? want[k].shift() : want[k];
      let v: any = w;
      if (q.opts && w !== undefined) v = q.opts.find((o) => o.id === w || o.label === w || (o.card && g.card(o.card.id).title === w))?.id ?? w;
      if (v === undefined) v = q.kind === 'number' || q.kind === 'bid' ? q.min ?? 0 : q.kind === 'space' ? q.opts?.[0]?.id ?? q.spaces![0] : q.kind === 'debt' ? 'pay' : (q.opts!.find((o) => !o.off && o.tone === 'go') ?? q.opts!.find((o) => !o.off))!.id;
      const e = g.answer(q.p, q.id, v);
      if (e) throw new Error(`${e}: ${v} on ${JSON.stringify(q).slice(0, 400)}`);
    }
    for (const e of g.ev as any[]) if (e.t === 'log') this.logs.push(e.text);
    g.ev = [];
    return out;
  }
  /** money of everybody and the Pool, before and after */
  money(f: () => void) { const a = this.s.players.map((p) => p.cash), o = this.s.pool; f(); return [...this.s.players.map((p, i) => p.cash - a[i]), this.s.pool - o]; }
  land(p: Player, id: string, m: Partial<Move> = {}, want: Want = {}) { this.at(p, id); return this.run(this.g.land(p, { how: 'roll', roll: 6, odd: false, white: [3, 3], ...m } as Move), want); }
  walk(p: Player, k: number, want: Want = {}, m: Partial<Move> = {}) { return this.run(this.g.walk(p, k, { how: 'roll', roll: k, odd: k % 2 === 1, white: [1, k - 1], ...m } as Move), want); }
  title(re: RegExp) { return this.asked.find((q) => re.test(q.title)); }
}
export { W, ok, eq };
const X = (name: string, f: () => void) => { try { f(); } catch (e: any) { ok(name, false, (e.stack ?? String(e)).split('\n').slice(0, 3).join(' ')); } };
/** the effect of a card, as if just drawn */
const play = (w: W, deck: DeckId, title: string) => runFx(w.g, w.me, w.g.card(w.id(deck, title)), { uid: 0, id: w.id(deck, title), deck });

// ---------------------------------------------------------------- house rules
X('house rules: building', () => {
  const w = new W(), g = w.g, l = w.group('Orange');
  w.s.turn = w.me.id;
  const menu = () => { (g as any).gen = g.menu(w.me, true); (g as any).step(undefined); }, build = (id: string) => g.act(w.me.id, { a: 'build', space: id });
  w.own(w.me, l.slice(0, 2)); menu();
  ok('no majority: no house', !!build(l[0]), build(l[0]));
  w.own(w.me, l.slice(0, 3)); menu();
  eq('majority: one house', build(l[0]), null);
  ok('1 house per property and turn', !!build(l[0]));
  eq('but another property in the same turn', build(l[1]), null);
  for (const id of l.slice(0, 3)) Object.assign(w.s.deeds[id], { houses: l.length === 4 ? 3 : 2, built: undefined }); w.s.turnNo++;
  ok('houses are limited by the properties owned', !!build(l[0]), [w.s.deeds[l[0]].houses, l.length]);
  w.own(w.me, l, 4); w.s.turnNo++;
  eq('hotel in a monopoly', build(l[0]), null); eq('hotel is level 5', w.s.deeds[l[0]].houses, 5);
  for (const id of l) w.s.deeds[id].houses = 5; w.s.turnNo++;
  ok('no skyscrapers', !!build(l[0]), build(l[0]));
});
X('house rules: skyscraper on', () => { const w = new W({ skyscrapers: true }), g = w.g, l = w.group('Orange'); w.s.turn = w.me.id; w.own(w.me, l, 5); (g as any).gen = g.menu(w.me, true); (g as any).step(undefined); eq('skyscraper when the rule is on', g.act(w.me.id, { a: 'build', space: l[0] }), null); });
X('house rules: wild card', () => { const w = new W(); w.top('chance', 'Loan Matures!'); w.land(w.me, w.type('wild')[0]); const q = w.asked.find((x) => /deck/.test(x.text ?? ''))!; ok('wild card offers no employees and no Public Works', q && !q.opts!.some((o) => /emp|works/.test(o.id)) && q.opts!.length === 6, q?.opts?.map((o) => o.id)); });
X('house rules: events', () => { const w = new W(); for (const t of ['Toll Bridge', 'School Zone', 'Bull Market!']) { w.top('global', t); w.run(w.g.drawGlobal(w.me)); } eq('at most two events, the oldest goes', w.s.events.map((e) => w.g.card(e.id).title), ['School Zone', 'Bull Market!']); });
X('house rules: advance to', () => { const w = new W(); w.own(w.b, ['boardwalk']); w.at(w.me, 'go'); const m = w.money(() => w.run(play(w, 'chance', 'Advance to Boardwalk'))); eq('"advance to" cards: no rent', m[1], 0); const v = new W({ advanceNoRent: false }); v.own(v.b, ['boardwalk']); v.at(v.me, 'parkplace' in v.s.deeds ? 'parkplace' : 'go'); const k = v.money(() => v.run(play(v, 'chance', 'Advance to Boardwalk'))); eq('with the rule off rent is due', k[1], 50, v.logs); });
X('house rules: jail', () => { const w = new W(); w.own(w.b, ['boardwalk']); w.b.jail = 1; eq('no rent for players in jail', w.money(() => w.land(w.me, 'boardwalk'))[1], 0); const v = new W({ noRentInJail: false }); v.own(v.b, ['boardwalk']); v.b.jail = 1; eq('with the rule off they get it', v.money(() => v.land(v.me, 'boardwalk'))[1], 50); });
X('house rules: stock exchange', () => {
  const w = new W(), id = w.g.c.stocks[0].id, st = w.g.c.stocks[0]; w.me.stocks[id] = 1; w.b.stocks[id] = 2;
  eq('landing pays everybody', w.money(() => w.land(w.me, w.type('stock')[0], {}, { 'Stock Exchange': '-' })).slice(0, 2), [st.div[0], st.div[1]], w.asked.map((q) => q.title));
  const v = new W(); v.me.stocks[id] = 1; v.b.stocks[id] = 2; v.before(v.me, v.type('stock')[0], 1);
  const m = v.money(() => v.walk(v.me, 2, {}, { odd: true, roll: 3 })); ok('passing pays only the own dividends', m[0] >= st.div[0] - 500 && m[1] === 0 && v.logs.length >= 0, m);
});
X('house rules: vouchers', () => { const w = new W(); for (let i = 0; i < 5; i++) w.g.take(w.me, 'travel'); w.run(w.g.drawTo(w.me, 'travel')); eq('at most five vouchers', w.me.vouchers.length, 5); });
X('pay corners', () => {
  const pass = (type: string, m: any, land = false) => { const w = new W(); w.at(w.me, w.type(type)[0]); const got = w.money(() => w.run(w.g.income(w.me, w.g.sp(w.me.pos), { how: 'roll', ...m }, land)))[0]; return [got, w.me.works.length]; };
  eq('GO: 200 and a Public Works card', pass('go', { roll: 6, odd: false }), [200, 1]);
  eq('Pay Day, odd: 300', pass('payday', { roll: 5, odd: true }), [300, 0]); eq('Pay Day, even: 400', pass('payday', { roll: 6, odd: false }), [400, 0]);
  eq('Bonus passing: 250 and a Public Works card', pass('bonus', { roll: 6 }), [250, 1]); eq('Bonus landing: 300', pass('bonus', { roll: 6 }, true), [300, 1]);
  eq('Cruise, 5: 300', pass('cruise', { roll: 5 })[0], 300); eq('Cruise, 9: 200', pass('cruise', { roll: 9 })[0], 200); eq('Cruise, 10: 100', pass('cruise', { roll: 10 }), [100, 1]);
  const v = new W(); v.me.invest = 100; eq('Investment passing: twice', v.money(() => v.run(v.g.income(v.me, v.g.sp(v.type('investment')[0]), { how: 'roll', roll: 6 } as any, false)))[0], 200); v.me.invest = 100; eq('Investment landing: three times', v.money(() => v.run(v.g.income(v.me, v.g.sp(v.type('investment')[0]), { how: 'roll', roll: 6 } as any, true)))[0], 300);
});
X('rent levels', () => {
  const w = new W(), l = w.group('Orange'), x = w.g.sp(l[0]);
  w.own(w.b, [l[0]]); eq('single: base rent', w.g.rent(l[0], w.me, {} as any).amount, x.rent![0]);
  w.own(w.b, l.slice(0, 3)); eq('majority: twice', w.g.rent(l[0], w.me, {} as any).amount, x.rent![0] * 2);
  w.own(w.b, l); eq('monopoly: three times', w.g.rent(l[0], w.me, {} as any).amount, x.rent![0] * 3);
  for (let h = 1; h <= 5; h++) { w.s.deeds[l[0]].houses = h; eq(`level ${h}`, w.g.rent(l[0], w.me, {} as any).amount, x.rent![h]); }
  const r = w.type('rail'); w.own(w.b, r.slice(0, 3)); eq('three railroads', w.g.rent(r[0], w.me, {} as any).amount, (w.g.c.tables as any).rail[2]);
  w.s.deeds[r[0]].bldg = true; eq('own building doubles', w.g.rent(r[0], w.me, {} as any).amount, (w.g.c.tables as any).rail[2] * 2);
  const u = w.type('utility'); w.own(w.b, u.slice(0, 2)); eq('two utilities: 10 times the dice', w.money(() => w.land(w.me, u[0], { white: [2, 4] }))[1], 60);
});

// ---------------------------------------------------------------- employees
const E = (title: string, f: (w: W) => void) => X('employee ' + title, () => { const w = new W(); w.hold(w.me, 'emp', title); f(w); });
const corner = (title: string, type: string, base: number, plus: number) => E(title, (w) => { w.at(w.me, w.type(type)[0]); const a = w.money(() => w.run(w.g.income(w.me, w.g.sp(w.me.pos), { how: 'roll', roll: 6, odd: false } as any, false)))[0]; eq(`${title}: ${type}`, a, base + plus); });
corner('Chief Financial Officer', 'go', 200, 50); corner('Chief Financial Officer', 'cruise', 200, 50); corner('Capitalist', 'payday', 400, 100); corner('Capitalist', 'bonus', 250, 100); corner('Globetrotter', 'cruise', 200, 100); corner('Globetrotter', 'investment', 0, 100);
E('Bank Manager', (w) => { w.own(w.me, ['boardwalk']); w.s.deeds.boardwalk.mort = true; w.s.turn = w.me.id; (w.g as any).gen = w.g.menu(w.me, true); (w.g as any).step(undefined); eq('no fee', w.money(() => w.g.act(w.me.id, { a: 'unmortgage', space: 'boardwalk' }))[0], -200); const v = new W(); v.own(v.me, ['boardwalk']); v.s.deeds.boardwalk.mort = true; v.s.turn = v.me.id; (v.g as any).gen = v.g.menu(v.me, true); (v.g as any).step(undefined); eq('fee without him', v.money(() => v.g.act(v.me.id, { a: 'unmortgage', space: 'boardwalk' }))[0], -220); });
const turnOf = (w: W) => { w.s.turn = w.me.id; (w.g as any).gen = w.g.menu(w.me, true); (w.g as any).step(undefined); };
E('Foreman', (w) => { const l = w.group('Orange'); w.own(w.me, l); turnOf(w); eq('house 10% off', w.money(() => w.g.act(w.me.id, { a: 'build', space: l[0] }))[0], -Math.round(w.g.sp(l[0]).house! * 0.9)); });
E('Transit Head', (w) => { const r = w.type('cab'); w.own(w.me, r.slice(0, 1)); turnOf(w); eq('transit building 25% off', w.money(() => w.g.act(w.me.id, { a: 'transit', space: r[0] }))[0], -113); });
E('Building Firm Owner', (w) => { const id = w.g.c.spaces.find((x) => x.pw)!.id; w.own(w.me, [id]); const h = w.hold(w.me, 'works', 'Zoo'); turnOf(w); eq('works 25% off plus salary', w.money(() => w.g.act(w.me.id, { a: 'works', uid: h.uid, space: id }))[0], -(300 * 0.75 + 50)); });
E('Receptionist', (w) => { const l = w.group('Orange'); w.own(w.me, l, 3); turnOf(w); const e = w.g.act(w.me.id, { a: 'build', space: l[0] }); eq('hotel from three houses', [e, w.s.deeds[l[0]].houses], [null, 5]); });
E('Horse', (w) => { eq('+1', w.g.count(w.me, [2, 3], '', []).total, 6); });
E('Tax Frauder', (w) => { const m = w.money(() => w.land(w.me, 'luxurytax' in Object.fromEntries(w.type('tax').map((x) => [x, 1])) ? 'luxurytax' : w.type('tax')[0], {}, { 'Luxury Tax': 'Tax Frauder', 'Income Tax': ['flat', 'Tax Frauder'], 'Import Tariff': 'Tax Frauder' })); eq('only the salary', m[0], -20, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); eq('court fees', w.me.court.map((c) => c.amount), [100]); });
E('Investor', (w) => { w.land(w.me, w.type('investment')[0]); eq('invest 400', w.title(/^Investment/)!.max, 400); });
E('Defence Attorney', (w) => { w.run(w.g.addCourt(w.me, { title: 'Test', amount: 100 }), { 'Defence Attorney': (q: Prompt) => (q.opts!.some((o) => o.id === w.b.id) ? w.b.id : 'y') }); ok('passed on', w.me.court.length + w.s.players.filter((p) => p !== w.me && p.court.length).length === 1, [w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)]), w.me.court.length]); });
E('Union Representative', (w) => { w.hold(w.me, 'emp', 'Horse'); w.event('Employees Strike!'); eq('works during a strike', w.g.empN(w.me, 'plusOne', 'n'), 1); const v = new W(); v.hold(v.me, 'emp', 'Horse'); v.event('Employees Strike!'); eq('without him nobody works', v.g.empN(v.me, 'plusOne', 'n'), 0); });
E('Human Resources', (w) => { w.land(w.me, w.type('employee')[0], {}, { 'Human Resources': 'y' }); eq('two employees', w.me.emps.length, 3, w.asked.map((q) => q.title)); });
E('Politician', (w) => { w.s.pool = 100; eq('10 from the Pool', w.money(() => w.run(w.g.startOfTurn(w.me))), [10, 0, 0, 0, -10]); });
E('Hedge Fund Manager', (w) => { w.me.invest = 300; w.run(w.g.startOfTurn(w.me)); eq('2% more', w.me.invest, 306); });
E('Regular Employee', (w) => { const id = w.g.c.spaces.find((x) => x.pw)!.id; w.build(w.me, id, 'Stadium'); eq('stadium + 5', w.money(() => w.run(w.g.startOfTurn(w.me)))[0], 55); });
E('Conductor', (w) => { const r = w.type('rail'); w.own(w.me, r.slice(0, 1)); eq('one railroad more', w.g.rent(r[0], w.b, {} as any).amount, (w.g.c.tables as any).rail[1]); });
E('Utilitarian', (w) => { const r = w.type('utility'); w.own(w.me, r.slice(0, 1)); eq('one utility more', w.g.rent(r[0], w.b, { white: [1, 1] } as any).per, (w.g.c.tables as any).utility[1]); });
E('Transit Overseer', (w) => { const r = w.type('harbor'); w.own(w.me, r.slice(0, 1)); eq('twice', w.g.rent(r[0], w.b, {} as any).amount, (w.g.c.tables as any).harbor[0] * 2); });
E('Travel Guru', (w) => { const r = w.type('harbor'); w.own(w.b, r.slice(0, 1)); eq('20% off', w.g.rent(r[0], w.me, {} as any).amount, Math.round((w.g.c.tables as any).harbor[0] * 0.8)); });
E('Shrewd Shopper', (w) => { w.own(w.b, ['boardwalk']); eq('10% off', w.g.rent('boardwalk', w.me, {} as any).amount, 45); });
E('Reporter', (w) => { w.top('global', 'Toll Bridge'); eq('100 for an event', w.money(() => w.run(w.g.drawGlobal(w.b)))[0], 100); });
E('Lottery Owner', (w) => { w.hold(w.me, 'roll3', '1-2-3'); w.dice = [6, 6, 6, 1, 2, 3]; w.land(w.me, w.type('roll3')[0], {}, { 'Lottery Owner': 'y' }); ok('may roll again', w.asked.some((q) => /Lottery Owner|again/i.test(q.title + q.text + q.opts?.map((o) => o.label).join())), w.asked.map((q) => [q.title, q.text, q.opts?.map((o) => o.label)])); });
E('Real Estate Agent', (w) => { const l = w.group('Orange'); w.own(w.me, l, 1); turnOf(w); eq('60%', w.money(() => w.g.act(w.me.id, { a: 'unbuild', space: l[0] }))[0], w.g.sp(l[0]).house! * 0.6); });
E('Travel Agent', (w) => { const r = w.type('cab'); w.own(w.b, r.slice(0, 1)); const h = w.type('harbor')[0]; const m = w.money(() => w.land(w.me, r[0], {}, { 'Travel from': h })); eq('cab to harbor', [w.me.pos, m[0]], [h, -((w.g.c.tables as any).cab[0] + 75 + 50)]); });
E('Contractor', (w) => { w.at(w.me, 'go'); w.run(w.g.income(w.me, w.g.sp('go'), { how: 'roll', roll: 6 } as any, false), { Contractor: 'y' }); eq('two works', w.me.works.length, 2, w.asked.map((q) => q.title)); });
E('Investment Advisor', (w) => { w.me.invest = 200; w.run(play(w, 'shen', 'Risky Investment Fails'), { 'Risky Investment Fails': 'adv' }); eq('protected', w.me.invest, 200, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
E('Realtor', (w) => { const l = w.group('Orange'); w.own(w.b, l); w.s.turn = w.b.id; (w.g as any).gen = w.g.menu(w.b, true); (w.g as any).step(undefined); eq('20% of the price', w.money(() => w.g.act(w.b.id, { a: 'build', space: l[0] }))[0], w.g.sp(l[0]).house! * 0.2); });
E('Appraiser', (w) => { eq('10% off', w.money(() => w.land(w.me, 'boardwalk', {}, { Boardwalk: 'buy' }))[0], -360); });
E('Prosecutor', (w) => { eq('bail + 50', w.g.bail(w.b), w.g.R('bail') + 50); eq('not his own', w.g.bail(w.me), w.g.R('bail')); });
E('Bribed Guard', (w) => { eq('no bail', w.g.bail(w.me), 0); });
E('Recruiter', (w) => { w.before(w.me, w.type('employee')[0], 1); w.walk(w.me, 2); ok('employee when passing', w.me.emps.length === 2, w.me.emps.length); });
E('Public Transit Executive', (w) => { w.run(w.g.drawTo(w.me, 'travel'), { 'Public Transit Executive': 'y' }); eq('two vouchers', w.me.vouchers.length, 2, w.asked.map((q) => q.title)); });
E('Auctioneer', (w) => { eq('auction help', w.money(() => w.run(w.g.auction('boardwalk', w.b), { Auction: (q: Prompt) => (q.p === w.me.id ? 200 : 0) }))[0], -160); });
E('Haggler', (w) => { const m = w.money(() => w.run(w.g.auction('boardwalk', w.b), { Auction: (q: Prompt) => (q.p === w.me.id ? 100 : q.p === w.b.id ? 120 : 0), Haggler: (q: Prompt) => q.opts!.find((o) => /150|\+|more|raise/i.test(o.label))?.id })); eq('raises after the bids', [w.s.deeds.boardwalk.owner === w.me.id, m[0]], [true, -185], w.asked.map((q) => [q.title, q.opts?.map((o) => o.label)])); });
E('Valet', (w) => { w.at(w.me, 'stcharles'); const to = w.g.preview(w.me, 5, { how: 'roll', roll: 4, odd: false } as any).at(-1); eq('one more', (w.run(w.g.moveRoll(w.me, w.g.count(w.me, [2, 2], '', [])), { 'You rolled': 'more' }), w.logs.some((x) => x.includes(w.g.name(to!))) || w.me.pos === to), true, [to, w.me.pos, w.logs]); });
E('Chauffeur', (w) => { w.at(w.me, 'go'); w.run(w.g.bonus(w.me, w.g.count(w.me, [1, 2], '', [])), { Chauffeur: 'M' }); ok('goes to the next property', w.me.pos !== 'go' && !!w.s.deeds[w.me.pos], w.me.pos); });
E('Tour Guide', (w) => { w.dice = [1, 1, 5]; const r = w.run(w.g.roll(w.me, 2), { 'Tour Guide': ['w0', '-'] }); eq('rerolls one die for 100', [r.white, w.me.cash], [[5, 1], 4900]); });
E('Mechanic', (w) => { turnOf(w); const o = w.g.open[0].opts!.find((x) => x.card && w.g.card(x.card.id).title === 'Mechanic'); ok('offered before rolling', !!o); });
E('Saboteur', (w) => { turnOf(w); ok('offered before rolling', w.g.open[0].opts!.some((x) => x.card && w.g.card(x.card.id).title === 'Saboteur')); });
E('Clairvoyant', (w) => { w.top('chance', 'Loan Matures!'); const at = w.s.piles.chance.draw.length; w.run(w.g.drawCard(w.me, 'chance'), { Clairvoyant: 'y', 'Which card goes back': '0' }); const l = w.s.piles.chance.draw; ok('two seen, one back', l.length === at - 1 && w.asked.some((q) => /goes back/.test(q.title)), [at, l.length, w.asked.map((q) => q.title)]); });
E('Manager', (w) => { w.land(w.me, w.type('bonus')[0], {}, { Manager: (q: Prompt) => q.spaces?.find((x) => x === 'go') ?? 'y' }); ok('hops to another pay corner', w.asked.some((q) => /Manager/.test(q.title)), [w.me.pos, w.asked.map((q) => q.title)]); });
E('Stockbroker', (w) => { const a = w.g.c.stocks[0].id, b = w.g.c.stocks[1].id; w.land(w.me, w.type('stock')[0], {}, { 'Stock Exchange': [a, b], Stockbroker: (q: Prompt) => (q.opts!.some((o) => o.id === b) ? b : 'y') }); eq('two shares', [w.me.stocks[a], w.me.stocks[b]], [1, 1], w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
E('Wall Street Trader', (w) => { const a = w.g.c.stocks[0].id, b = w.g.c.stocks[1].id; w.land(w.b, w.type('stock')[0], {}, { 'Stock Exchange': [a, b], 'Wall Street Trader': (q: Prompt) => (q.opts!.some((o) => o.id === b) ? b : 'y') }); eq('buys along', w.me.stocks[b], 1, w.asked.map((q) => [q.p, q.title, q.opts?.map((o) => o.id)])); });
E('A Child', (w) => { const id = w.g.c.spaces.find((x) => x.pw)!.id; w.build(w.b, id, 'Zoo'); w.at(w.me, id); eq('75% of the Zoo toll', w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id))))[0], -150); });
E('Bankruptcy Counsellor', (w) => { const l = w.group('Dark Blue'); w.own(w.b, l, 5); w.me.cash = 9000; const r = w.g.rent('boardwalk', w.me, {} as any).amount; w.land(w.me, 'boardwalk', {}, { 'Rent for': r > 2000 ? 'couns' : 'pay' }); if (r > 2000) eq('court fees instead', w.me.court.length, 1); });
E('Conspiracy Theorist', (w) => { const h = w.me.emps[0]; w.run(w.g.empAction(w.me, h)); eq('shows five', w.title(/next Global Events/)?.opts?.filter((o) => o.card).length, 5); });
E('Assassin', (w) => { const o = w.hold(w.b, 'emp', 'Lout'), h = w.me.emps[0]; w.s.turn = w.me.id; w.run(w.g.empAction(w.me, h), { 'Who has to go': 'u' + o.uid }); eq('gone, jail', [w.b.emps.length, w.me.jail > 0, w.me.emps.length], [0, true, 0]); });
E('Magician', (w) => { const u = w.type('utility'); w.own(w.b, u.slice(0, 1)); const m = w.money(() => w.land(w.me, u[0], { white: [3, 3] }, { Magician: '2' })); eq('lowers the dice by 2', [m[0], m[1]], [-(4 * (w.g.c.tables as any).utility[0] + 50 + 75), 4 * (w.g.c.tables as any).utility[0]]); });
E('Squatter', (w) => { const h = w.me.emps[0]; w.run(w.g.empAction(w.me, h), { 'Where does the Squatter go': 'boardwalk' }); for (let i = 0; i < 5; i++) w.run(w.g.startOfTurn(w.me)); eq('his after five turns', [w.s.deeds.boardwalk.owner === w.me.id, w.me.court[0]?.amount], [true, 800], w.asked.map((q) => q.title)); });
E('Stunt Double', (w) => { const o = w.hold(w.b, 'emp', 'Shrewd Shopper'), h = w.me.emps[0]; w.run(w.g.hired(w.me, h), { 'Stunt Double': (q: Prompt) => q.opts!.find((x) => x.card)!.id }); w.own(w.b, ['boardwalk']); void o; eq('copies the rent cut', w.g.rent('boardwalk', w.me, {} as any).amount, 45); });

// ---------------------------------------------------------------- Public Works
const PW = defaultContent().spaces.filter((x) => x.pw).map((x) => x.id), pw = PW[0];
const B = (title: string, f: (w: W, id: string) => void, id = pw) => X('works ' + title, () => { const w = new W(); w.build(w.b, id, title); f(w, id); });
const toll = (title: string, n: number, more?: (w: W, id: string) => void, want: Want = {}) => B(title, (w, id) => { w.at(w.me, id); const m = w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id)), want)); eq(`${title}: toll`, [m[0], m[1]], [-n, n], w.asked.map((q) => q.title)); more?.(w, id); });
const passes = (title: string, n: number, more?: (w: W) => void, want: Want = {}) => B(title, (w, id) => { w.at(w.me, id); const m = w.money(() => w.run(w.g.passWorks(w.me, { how: 'roll', roll: 7 } as any), want)); eq(`${title}: passing`, m[1], n, w.asked.map((q) => q.title)); more?.(w); });
for (const t of ['Windmill', 'Water Tower', 'Landfill', 'Sewage Plant']) X('works ' + t, () => { const w = new W(), u = w.type('utility'); w.own(w.b, u.slice(0, 3)); w.build(w.me, pw, t); eq(`${t}: one utility less`, w.g.rent(u[0], w.me, { white: [1, 1] } as any).per, (w.g.c.tables as any).utility[1]); });
X('works Steel Mill', () => { const w = new W(), u = w.type('rail'); w.own(w.b, u.slice(0, 3)); w.build(w.me, pw, 'Steel Mill'); eq('one railroad less', w.g.rent(u[0], w.me, {} as any).amount, (w.g.c.tables as any).rail[1]); });
B('Prison', (w, id) => { w.at(w.me, 'jail'); w.me.jail = 1; w.run((function* () { w.g.release(w.me); })()); eq('leaves jail to the Prison', w.me.pos, id); });
for (const [t, k] of [['Factory', 10], ['Large Factory', 25], ['Stadium', 50], ['Quarry', 75], ['Space Station', 100]] as const) B(t, (w) => eq(`${t}: income`, w.money(() => w.run(w.g.startOfTurn(w.b)))[1], k));
X("works Lawyer's Office", () => { const w = new W(); w.build(w.me, pw, "Lawyer's Office"); w.me.court.push({ uid: 1, title: 'x', amount: 300 }); eq('half court fees', w.g.courtTotal(w.me), 150); });
passes('News Outlet', 50, (w) => ok('and an event', w.logs.some((x) => /Global Event/.test(x)))); passes('Bank', 100, (w) => ok('and invest', w.asked.some((q) => q.kind === 'number' && q.max === 100))); passes('Lottery Vendor', 50, (w) => eq('and a Roll 3 card', w.me.roll3.length, 1)); passes('Tourist Trap', 150); passes('Toll Booth', 140);
B('Donation Box', (w, id) => { w.s.pool = 400; w.at(w.me, id); eq('150 to the Pool', w.money(() => w.run(w.g.passWorks(w.me, {} as any))), [-150, 0, 0, 0, 150]); w.s.pool = 400; w.at(w.b, id); eq('25% for the owner', w.money(() => w.run(w.g.passWorks(w.b, {} as any)))[1], 100); });
X('works Real Estate Firm', () => { const w = new W(), l = w.group('Orange'); w.own(w.me, l); const id = l.find((y) => w.g.sp(y).pw)!; w.build(w.me, id, 'Real Estate Firm'); turnOf(w); eq('20% off', w.money(() => w.g.act(w.me.id, { a: 'build', space: l[0] }))[0], -w.g.sp(l[0]).house! * 0.8); });
B('Call Center', (w, id) => { w.at(w.me, id); const m = w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id)))); eq('all pay 50', m.slice(0, 4), [-50, 150, -50, -50]); });
B('Police Station', (w) => { w.me.jail = 1; w.at(w.me, 'jail'); w.s.turn = w.me.id; const m = w.money(() => w.run(w.g.leave(w.me, 100))); eq('bail goes to the owner', [m[0], m[1]], [-100, 100]); });
toll("Psychic's Office", 100, (w) => ok('looks at a card', w.asked.length > 0)); toll('Hedge Maze', 50, (w) => eq('loses a turn', w.me.skip, 1)); toll('Park', 100); toll('Zoo', 200); toll('School', 300); toll('Employment Center', 200, (w) => eq('and an employee', w.me.emps.length, 1)); toll('High Stakes Lounge', 100, (w) => ok('plays Roll 3', w.logs.some((x) => /Roll 3:/.test(x)), w.logs), { 'Roll 3:': '0' });
B('Condo Development', (w, id) => { const l = w.g.group(w.g.sp(id).group!).map((x) => x.id); w.own(w.b, l, 2); w.s.deeds[l[0]].houses = 5; w.at(w.me, id); eq('25 a house, hotels count 4', w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id))))[1], 25 * ((l.length - 1) * 2 + 4)); });
B('Bus Depot', (w, id) => { for (let i = 0; i < 4; i++) w.s.piles.travel.out.push(w.s.piles.travel.draw.pop()!); w.at(w.me, id); eq('5 for each used voucher', w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id))))[1], 20); eq('may take one', w.me.vouchers.length + w.s.piles.travel.out.length, 4); });
B('Peoplemover', (w, id) => { w.at(w.me, id); w.run(w.g.groupWorks(w.me, w.g.sp(id)), { Peoplemover: (q: Prompt) => q.spaces?.[3] ?? 'y' }); ok('moves on the track', w.me.pos !== id, w.asked.map((q) => [q.title, q.spaces?.length, q.opts?.map((o) => o.id)])); });
B('Metro Line', (w, id) => { w.at(w.me, id); w.run(w.g.groupWorks(w.me, w.g.sp(id)), { 'Metro Line': (q: Prompt) => q.spaces?.[5] ?? 'y' }); ok('advances', w.me.pos !== id, w.asked.map((q) => [q.title, q.spaces?.length])); });
toll('Insurance Company', 150, (w) => ok('insurance offered', w.asked.some((q) => q.kind === 'number'))); toll('College', 75); toll('Gang Hideout', 150, undefined, { 'Gang Hideout': (q: Prompt) => q.opts!.at(q.opts![0].tone === 'go' ? -1 : 0)!.id }); toll('Stables', 50, undefined, { Stables: (q: Prompt) => q.opts!.find((o) => o.tone !== 'go')!.id }); toll('Flea Market', 150, undefined, { 'Flea Market': (q: Prompt) => q.opts!.find((o) => o.tone !== 'go')!.id });
B('Insurance Company', (w, id) => { w.at(w.me, id); w.run(w.g.groupWorks(w.me, w.g.sp(id)), { 'Insurance Company': 100 }); eq('300 to the Pool', w.s.pool, 300, w.me.ins); w.own(w.c, ['boardwalk'], 1); const m = w.money(() => w.land(w.me, 'boardwalk')); ok('covers 300 of 200 rent', m[0] === 0 && m[2] > 0, [m, w.asked.map((q) => [q.title, q.opts?.map((o) => o.label)])]); });
for (const [t, k, i] of [['Department of Motor Vehicles', 'cab', 1], ['Train Station', 'rail', 1], ['Nuclear Power Plant', 'utility', 1]] as const) B(t, (w) => { const l = w.type(k); w.own(w.b, l.slice(0, 1)); const r = w.g.rent(l[0], w.me, { white: [1, 1] } as any); eq(`${t}: one more`, k === 'utility' ? r.per : r.amount, (w.g.c.tables as any)[k][i]); });
B('Department of Transportation', (w) => { const l = w.type('harbor'); w.own(w.b, l.slice(0, 1)); eq('counts as built', w.g.rent(l[0], w.me, {} as any).amount, (w.g.c.tables as any).harbor[0] * 2); });
B('Auction House', (w) => { eq('20% of the bid', w.money(() => w.run(w.g.auction('boardwalk', w.me), { Auction: (q: Prompt) => (q.p === w.me.id ? 200 : 0) }))[1], 40); });
X('works Tax Office', () => { const w = new W(); w.build(w.me, pw, 'Tax Office'); eq('half the tax', w.money(() => w.land(w.me, 'incometax', {}, { 'Income Tax': 'flat' }))[0], -100); });
B('Stock Exchange', (w, id) => { const st = w.g.c.stocks[0]; w.c.stocks[st.id] = 1; w.at(w.me, id); eq('dividends for everybody', w.money(() => w.run(w.g.groupWorks(w.me, w.g.sp(id))))[2], st.div[0]); ok('and a share', w.asked.some((q) => /share/i.test(q.text ?? '')), w.asked.map((q) => q.title)); });
B('Heritage Site', (w, id) => { const l = w.g.group(w.g.sp(id).group!).map((x) => x.id), o = l.find((x) => x !== id)!; w.own(w.b, l); w.s.deeds[o].houses = 3; eq('as many houses as the best', w.g.rent(id, w.me, {} as any).amount, w.g.sp(id).rent![3]); });
X('works Embassy', () => { const w = new W(); w.build(w.me, pw, 'Embassy'); w.own(w.b, ['boardwalk']); eq('20% off', w.g.rent('boardwalk', w.me, {} as any).amount, 40); });
X('works Quality Assurance Firm', () => { const w = new W(); w.build(w.me, pw, 'Quality Assurance Firm'); w.top('chance', 'Holiday Bonus!'); w.top('chance', 'Investor Pulls Out'); const m = w.money(() => w.run(w.g.drawCard(w.me, 'chance'), { 'Investor Pulls Out': (q: Prompt) => q.opts!.find((o) => /250/.test(o.label + o.sub) || o.id !== 'ok')?.id, 'Quality Assurance Firm': 'y' })); eq('another card for 250', m[0], 50, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id + o.label)])); });
B('Recruitment Office', (w) => { eq('200 when anybody hires', w.money(() => w.run(w.g.drawTo(w.me, 'emp')))[1], 200); });
B('Tower', (w, id) => { const l = w.g.group(w.g.sp(id).group!).map((x) => x.id); w.own(w.b, l, 1); eq('twice', w.g.rent(id, w.me, {} as any).amount, w.g.sp(id).rent![1] * 2); });
B('Monopoly Tower', (w) => { for (const g of ['Orange', 'Dark Blue', 'Red', 'Yellow', 'Green']) w.own(w.b, w.group(g), 1); eq('twice everywhere', w.g.rent('boardwalk', w.me, {} as any).amount, w.g.sp('boardwalk').rent![1] * 2, w.g.c.groups.length); });
B('FBI Safehouse', (w, id) => { w.at(w.me, id); w.run(w.g.groupWorks(w.me, w.g.sp(id))); eq('protected', w.me.safe, w.g.sp(id).group); });
X('works Fire Station', () => { const w = new W(); w.build(w.me, pw, 'Fire Station'); w.own(w.b, ['boardwalk']); w.run(w.g.worksAction(w.me, w.s.deeds[pw].works!.uid), { 'Fire Station': 'boardwalk' }); eq('out of order for 450', [w.g.disabled('boardwalk'), w.me.cash], [true, 4550]); eq('no rent', w.money(() => w.land(w.c, 'boardwalk'))[1], 0); });
X('works Housing Inspection Firm', () => { const w = new W(); w.build(w.me, pw, 'Housing Inspection Firm'); w.own(w.b, ['boardwalk']); w.run(w.g.worksAction(w.me, w.s.deeds[pw].works!.uid), { 'Housing Inspection Firm': w.g.sp('boardwalk').group }); eq('no rent, court fees', [w.money(() => w.land(w.c, 'boardwalk'))[1], w.me.court.length], [0, 1], w.asked.map((q) => q.title)); });
B('The Slums', (w, id) => { const l = w.g.group(w.g.sp(id).group!).map((x) => x.id); w.own(w.b, l, 2); eq('half the rent', w.g.rent(id, w.me, {} as any).amount, Math.round(w.g.sp(id).rent![2] / 2)); });
X('works The Pentagon', () => { const w = new W(); w.build(w.b, pw, 'The Pentagon'); w.event('Toll Bridge'); w.event('School Zone'); w.top('global', 'Bull Market!'); w.run(w.g.drawGlobal(w.me), { 'The Pentagon': 'y', Which: 'Toll Bridge' }); ok('keeps an event', w.s.events.some((e) => w.g.card(e.id).title === 'Toll Bridge') && w.b.cash < 5000, w.asked.map((q) => q.title)); });
B('Schlagbaum', (w, id) => { w.before(w.me, id, 2); const t = w.g.c.tracks.find((x) => x.id === w.me.track)!.spaces, to = t[(t.indexOf(id) + 3) % t.length]; w.run(w.g.advance(w.me, (x) => x === to, { how: 'card', noRent: true } as any), { Schlagbaum: 'n' }); eq('stopped', w.me.pos, id, [to, w.asked.map((q) => q.title)]); });
B('Paid Car Lanes', (w, id) => { w.at(w.me, id); w.run(w.g.sideWorks(w.me), { 'Paid Car Lanes': ['no', '0'] }); eq('loses the speed die', w.me.noSpeed, 1); w.run(w.g.sideWorks(w.me), { 'Paid Car Lanes': ['pay', '2'] }); eq('two extra dice', w.me.extraDice, 2); });
X('works Soup Kitchen', () => { const w = new W(); w.build(w.b, pw, 'Soup Kitchen'); w.at(w.me, pw); w.run(w.g.groupWorks(w.me, w.g.sp(pw)), { 'Soup Kitchen': '2' }); eq('two turns', w.me.skip, 2); });
B('Homeless Shelter', (w, id) => { w.at(w.me, id); eq('75 for the visitor', w.money(() => w.run(w.g.sideWorks(w.me))).slice(0, 2), [75, -75]); });
B('Public Transport Hub', (w, id) => { const t = w.g.on.get(id)![0], r = w.type('rail').concat(w.type('cab'), w.type('harbor'), w.type('airport')).filter((x) => w.g.sameSide(id, x)); if (r.length) { const k = w.g.sp(r[0]).type; w.own(w.c, w.type(k).slice(0, 2)); w.own(w.c, [r[0]]); const h = w.type(k).filter((x) => w.s.deeds[x].owner === w.c.id).length; eq('one less', w.g.rent(r[0], w.me, {} as any).amount, h > 1 ? (w.g.c.tables as any)[k][h - 2] : 0, [t, r]); } });
X('works Personal Bunker', () => { const w = new W(); w.build(w.me, pw, 'Personal Bunker'); w.top('global', 'Panama Papers'); w.run(w.g.drawGlobal(w.b), { 'Panama Papers': (q: Prompt) => (q.opts!.some((o) => o.id === 'y') ? 'y' : 'ok') }); eq('stays out of jail', [w.me.jail, w.b.jail > 0, w.me.cash], [0, true, 4750], w.asked.map((q) => q.title)); });
B('IRS Office', (w, id) => { const l = w.g.group(w.g.sp(id).group!).map((x) => x.id); w.own(w.b, l, 1); const r = w.g.sp(id).rent![1], m = w.money(() => w.land(w.me, id)); eq('25% to the Pool', [m[0], m[4]], [-r, Math.round(r / 4)], m); const k = w.money(() => w.land(w.me, 'incometax', {}, { 'Income Tax': 'flat' })); eq('half of the taxes', k[1], 100); });
X('works Scam Call Center', () => { const w = new W(); w.build(w.me, pw, 'Scam Call Center'); w.hold(w.me, 'emp', 'Lout'); w.hold(w.me, 'emp', 'Horse'); eq('10 from somebody', w.money(() => w.run(w.g.startOfTurn(w.me)))[0], 10); });

// ---------------------------------------------------------------- lasting events
const V = (title: string, f: (w: W) => void) => X('event ' + title, () => { const w = new W({ maxEvents: 4 }); w.event(title); f(w); });
V('Stock Market SOARS!', (w) => { const st = w.g.c.stocks[0]; w.me.stocks[st.id] = 1; eq('dividends doubled', w.g.dividend(w.me, st.id), st.div[0] * 2); });
V('Bull Market!', (w) => { w.land(w.me, w.type('investment')[0]); eq('400', w.title(/^Investment/)!.max, 400); }); V('Bear Market', (w) => { w.land(w.me, w.type('investment')[0]); eq('200', w.title(/^Investment/)!.max, 200); });
V('The Most Common Number', (w) => { w.dice = [4, 4]; eq('100 for 8', w.money(() => w.run(w.g.roll(w.me, 2)))[0], 100); }); V('The Least Common Number', (w) => { w.dice = [6, 6]; eq('500 for the highest', w.money(() => w.run(w.g.roll(w.me, 2)))[0], 500); });
V('London Bridge Is Falling Down', (w) => { const br = w.type('bridge')[0]; w.at(w.me, br); eq('stays on the board', w.g.next(w.me, 1, { how: 'roll', roll: 9 } as any).crossed, false); }); X('bridge', () => { const w = new W(); w.at(w.me, w.type('bridge')[0]); eq('crossed from 7', [6, 7].map((roll) => w.g.next(w.me, 1, { how: 'roll', roll } as any).crossed), [false, true]); });
V('Safety Inspections', (w) => { w.own(w.me, [pw]); const h = w.hold(w.me, 'works', 'Zoo'); turnOf(w); eq('150 more', w.money(() => w.g.act(w.me.id, { a: 'works', uid: h.uid, space: pw }))[0], -450); });
V('Property Demand Rises!', (w) => eq('20 more', w.g.price(w.me, w.g.sp('boardwalk')), 420));
V('Police Crackdown!', (w) => { w.own(w.b, ['boardwalk']); w.b.jail = 1; eq('rent to the bank', w.money(() => w.land(w.me, 'boardwalk')), [-50, 0, 0, 0, 0]); });
V('Overtime!', (w) => { const h = w.hold(w.me, 'emp', 'Mechanic'); eq('salary doubled', w.g.salary(w.me, { h, c: w.g.cardOf(h) }), 200); });
V('Hyperinflation!', (w) => { w.at(w.me, 'go'); eq('100 more', w.money(() => w.run(w.g.income(w.me, w.g.sp('go'), { how: 'roll', roll: 6 } as any, false)))[0], 300); }); V('Tight Budgets', (w) => { w.at(w.me, 'go'); eq('100 less', w.money(() => w.run(w.g.income(w.me, w.g.sp('go'), { how: 'roll', roll: 6 } as any, false)))[0], 100); });
V('One For All', (w) => { eq('everybody', w.money(() => { w.top('chance', 'Loan Matures!'); w.run(w.g.drawCard(w.me, 'chance')); }).slice(0, 4), [300, 300, 300, 300]); });
V('Fuel Shortage!', (w) => { const h = w.hold(w.me, 'travel', 'Free Cab Fare: Ahead 1'); w.at(w.me, 'incometax'); w.before(w.me, 'incometax', 2); eq('100 for a voucher', w.money(() => w.run(w.g.voucher(w.me, h.uid)))[0] <= -100, true); });
V('Railroad Switch Error', (w) => { w.at(w.me, 'reading'); const t = w.me.track; eq('odd changes, even stays', [5, 6].map((roll) => w.g.next(w.me, 1, { how: 'roll', roll, odd: roll % 2 === 1 } as any).track !== t), [true, false]); }); X('stations', () => { const w = new W(); w.at(w.me, 'reading'); const t = w.me.track; eq('odd stays, even changes', [5, 6].map((roll) => w.g.next(w.me, 1, { how: 'roll', roll, odd: roll % 2 === 1 } as any).track !== t), [false, true]); });
V('Toll Bridge', (w) => { eq('200', w.money(() => w.run(w.g.toll(w.me)))[0], -200); });
V('Insane Investments!', (w) => { w.me.invest = 100; w.at(w.me, w.type('investment')[0]); eq('three times when passing', w.money(() => w.run(w.g.income(w.me, w.g.sp(w.me.pos), { how: 'roll', roll: 6 } as any, false)))[0], 300); });
V('Auctioneers on Strike!', (w) => { w.land(w.me, 'boardwalk', {}, { Boardwalk: 'pass' }); ok('no auction', !w.asked.some((q) => q.kind === 'bid') && !w.asked[0].opts!.some((o) => o.id === 'auction')); });
V('Heavy Traffic', (w) => { eq('one white die', w.run(w.g.roll(w.me, 2)).white.length, 1); }); V('Ludicrous Speed!', (w) => { eq('one more die', w.run(w.g.roll(w.me, 2)).extra.length, 1); });
V('Double Trouble', (w) => { w.top('chance', 'Loan Matures!'); w.top('chance', 'Holiday Bonus!'); eq('two cards', w.money(() => w.run(w.g.drawCard(w.me, 'chance')))[0], 600); });
V('Public Holiday', (w) => { const st = w.g.c.stocks[0]; w.me.stocks[st.id] = 1; w.land(w.me, w.type('stock')[0]); ok('nothing at the exchange', w.me.cash === 5000 && !w.asked.length, [w.me.cash, w.asked.map((q) => q.title)]); });
V('Illegal Gambling!', (w) => { w.hold(w.me, 'roll3', '1-2-3'); w.dice = [1, 2, 3]; eq('no Roll 3', w.money(() => w.land(w.me, w.type('roll3')[0]))[0], 0); });
V('Dice Up Your Sleeves!', (w) => { w.land(w.me, w.type('roll3')[0]); ok('four dice', w.logs.some((x) => /Roll 3: \d-\d-\d-\d/.test(x)), w.logs); });
V('Missed the Bus!', (w) => { w.hold(w.me, 'travel', 'Private Jet'); turnOf(w); ok('no vouchers', !w.g.open[0].opts!.some((o) => o.id[0] === 'v')); });
V('Construction Holiday', (w) => { const l = w.group('Orange'); w.own(w.me, l); turnOf(w); ok('no building', !!w.g.act(w.me.id, { a: 'build', space: l[0] })); });
V('Closing Bell', (w) => { w.me.invest = 100; w.run(play(w, 'shen', 'Risky Investment Pays Off')); eq('locked', w.me.invest, 100); });
V('Reverse, Reverse!', (w) => { w.run(play(w, 'chance', 'Loan Matures!')); });
V('School Zone', (w) => { w.dice = [2, 2, 1, 2]; w.s.turn = w.me.id; w.at(w.me, 'go'); w.run(w.g.moves(w.me)); eq('no second roll', w.logs.filter((x) => / rolls /.test(x)).length, 1, w.logs); });

// ---------------------------------------------------------------- cards that are kept
const rentCard = (deck: DeckId, title: string, want: number[], more: Want = {}) => X('kept ' + title, () => { const w = new W(); w.own(w.b, ['boardwalk'], 1); w.hold(w.me, deck, title); eq(title, w.money(() => w.land(w.me, 'boardwalk', {}, { 'Rent for': [title, 'pay'], [title]: w.c.id, ...more })).slice(0, 3), want, w.asked.map((q) => [q.title, q.opts?.map((o) => o.label)])); });
rentCard('chance', 'Deflect Rent!', [0, 200, -200]); rentCard('cc', 'REVERSE RENT!', [200, -200, 0]); rentCard('cc', 'The Rent Is Too Darn High!', [-50, 50, 0]); rentCard('shen', 'RENT DODGE!', [0, 0, 0]); rentCard('shady', 'Check Fraud!', [0, 200, 0]); rentCard('shady', 'Off The Grid', [0, 0, 0]); rentCard('shady', 'Split The Bill!', [-100, 200, -100]); rentCard('chance', 'Comped Room', [0, 0, 0]);
X('kept Fatal Heart Attack', () => { const w = new W(); w.hold(w.me, 'chance', 'Fatal Heart Attack!'); eq('loses nothing', w.money(() => w.run(w.g.charge(w.me, 1000, 'bank', 'x'), { 'You are about': 'y' }))[0], 0); });
X('kept Cunning Disguise', () => { const w = new W(); w.own(w.b, ['boardwalk'], 1); w.hold(w.c, 'chance', 'Cunning Disguise'); eq('takes the rent of others', w.money(() => w.land(w.me, 'boardwalk', {}, { 'Cunning Disguise': 'y', Cat: 'y', Ben: 'y', Ann: 'y', Dan: 'y' })).slice(0, 3), [-200, 0, 200], w.asked.map((q) => [q.p, q.title, q.opts?.map((o) => o.id)])); });
X('kept Just Say NO', () => { const w = new W(); w.hold(w.me, 'chance', 'Just Say "NO"!'); w.top('chance', 'Investor Pulls Out'); eq('ignores a card', w.money(() => w.run(w.g.drawCard(w.me, 'chance'), { 'Investor Pulls Out': 'no' }))[0], 0, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
X('kept Free Samples', () => { const w = new W(), h = w.hold(w.me, 'cc', 'Free Samples'); eq('free', [w.money(() => w.land(w.me, 'boardwalk', {}, { Boardwalk: 'c' + h.uid }))[0], w.s.deeds.boardwalk.owner === w.me.id], [0, true]); });
X('kept Bargain Business', () => { const w = new W(), h = w.hold(w.me, 'cc', 'BARGAIN BUSINESS!'); eq('100', w.money(() => w.land(w.me, 'boardwalk', {}, { Boardwalk: 'c' + h.uid }))[0], -100); });
X('kept Deal Buster', () => { const w = new W(); w.hold(w.b, 'cc', 'Deal Buster'); w.land(w.me, 'boardwalk', {}, { Boardwalk: 'buy', Ann: 'y', Ben: 'y', Cat: 'y', Dan: 'y' }); eq('bought by the other', w.s.deeds.boardwalk.owner === w.b.id, true, w.asked.map((q) => [q.p, q.title])); });
X('kept Always Bank on Family', () => { const w = new W(); w.hold(w.me, 'chance', 'Always Bank on Family'); w.run(w.g.auction('boardwalk', w.b), { Auction: (q: Prompt) => (q.kind === 'pick' ? 'y' : q.p === w.me.id ? 60 : q.p === w.b.id ? 100 : 0) }); eq('wins with 60 + 100', [w.s.deeds.boardwalk.owner === w.me.id, w.me.cash], [true, 4940], w.asked.map((q) => [q.p, q.title, q.opts?.map((o) => o.label)])); });
X('kept Rigged Auction', () => { const w = new W(); w.hold(w.me, 'cc', 'Rigged Auction'); w.run(w.g.auction('boardwalk', w.b), { Auction: (q: Prompt) => (q.p === w.b.id ? 100 : 0), 'Rigged': 'y', 'You lost': 'y', Ben: 'y', Ann: 'y', Cat: 'y', Dan: 'y' }); eq('wins for 101', [w.s.deeds.boardwalk.owner === w.me.id, w.me.cash], [true, 4899], w.asked.map((q) => [q.p, q.title, q.opts?.map((o) => o.label)])); });
X('kept jail cards', () => { const jail = (deck: DeckId, title: string) => { const w = new W(); w.hold(w.me, deck, title); w.at(w.me, 'boardwalk'); w.s.turn = w.me.id; w.run(w.g.jail(w.me, 'x'), { 'You are going to jail': title, [title]: w.c.id }); return [w.me.jail > 0, w.c.jail > 0, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])]; }; const a = jail('shady', 'Avoid Jail!'), b = jail('shen', 'Courtroom Turnabout'); eq('Avoid Jail!', a.slice(0, 2), [false, false], a[2]); eq('Courtroom Turnabout: somebody else', [b[0]], [false], b[2]); });
X('kept Relocate to Tax Haven', () => { const w = new W(); w.hold(w.me, 'shen', 'Relocate to Tax Haven'); eq('no tax', w.money(() => w.land(w.me, 'incometax', {}, { 'Income Tax': ['flat', 'haven'] }))[0], 0); });
X('kept Cold Shoulder', () => { const w = new W(); w.hold(w.b, 'shen', 'Cold Shoulder'); eq('gives nothing', w.money(() => w.land(w.me, w.type('birthday')[0], {}, { Ann: 'y', Ben: 'y', Cat: 'y', Dan: 'y' })).slice(0, 4), [200, 0, -100, -100], w.asked.map((q) => q.title)); });
X('kept Stock Surge', () => { const w = new W(), st = w.g.c.stocks[0]; w.me.stocks[st.id] = 1; w.hold(w.me, 'shen', 'Stock Surge!'); eq('dividends twice, once', [w.money(() => w.run(w.g.dividends([st.id], 'x')))[0], w.money(() => w.run(w.g.dividends([st.id], 'x')))[0]], [st.div[0] * 2, st.div[0]]); });
X('kept Short the Market', () => { const w = new W(); w.me.invest = 200; w.hold(w.me, 'chance', 'Short the Market!'); w.run(play(w, 'shen', 'Bank Error'), { 'Short the Market!': 'y', 'Bank Error': 'Short the Market!' }); eq('gains instead', w.me.invest, 300, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
X('kept Safe Investment', () => { const w = new W(); w.me.invest = 200; w.hold(w.me, 'shen', 'Safe Investment'); w.run(play(w, 'shen', 'Bank Error'), { 'Safe Investment': 'y', 'Bank Error': 'Safe Investment' }); eq('stays', w.me.invest, 200, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
X('kept Insider Trading', () => { const w = new W(), a = w.g.c.stocks[0].id; w.hold(w.me, 'cc', 'Insider Trading'); w.land(w.me, w.type('stock')[0], {}, { 'Stock Exchange': a, 'Insider Trading': (q: Prompt) => (q.opts!.some((o) => o.id === a) ? a : 'y') }); eq('two shares', Object.values(w.me.stocks).reduce((x, y) => x + y, 0), 2, w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
X('kept Lawyer on Retainer', () => { const w = new W(), st = w.g.c.stocks[0]; w.me.stocks[st.id] = 1; w.hold(w.me, 'cc', 'Lawyer on Retainer'); w.at(w.me, 'boardwalk'); w.run(play(w, 'chance', 'Caught Insider Trading!'), { 'Caught Insider': 'y', 'Lawyer': 'y' }); eq('neither fine nor jail', [w.me.cash, w.me.jail], [5000, 0], w.asked.map((q) => q.title)); });
X('kept Hit the Brakes', () => { const w = new W(); w.hold(w.me, 'shady', 'Hit the Brakes!'); w.at(w.me, 'stcharles'); const way = w.g.preview(w.me, 5, { how: 'roll', roll: 5, odd: true } as any); eq('stops earlier', [w.run(w.g.moveRoll(w.me, w.g.count(w.me, [2, 3], '', [])), { 'You rolled': 'brake', 'Where do you stop': '2' }), w.me.pos], [true, way[1]]); });
X('Hit the Brakes and doubles', () => { const w = new W({ speedFaces: 'M' }); w.hold(w.me, 'shady', 'Hit the Brakes!'); w.s.turn = w.me.id; w.at(w.me, 'stcharles'); w.dice = [2, 2]; w.run(w.g.moves(w.me), { 'You rolled': 'brake', 'Where do you stop': '1' }); ok('no second roll and no next property', w.logs.filter((x) => / rolls /.test(x)).length === 1 && !w.logs.some((x) => /moves on/.test(x)), w.logs); });
X('kept Counterfeit Voucher', () => { const w = new W(); w.hold(w.me, 'shady', 'Counterfeit Voucher'); const h = w.hold(w.me, 'travel', 'Private Jet'); w.at(w.me, 'boardwalk'); w.run(w.g.voucher(w.me, h.uid), { 'Counterfeit': 'y', 'Private Jet': (q: Prompt) => q.spaces?.[0] ?? 'y' }); eq('the voucher stays', [w.me.vouchers.length, w.me.court.length], [1, 1], w.asked.map((q) => [q.title, q.opts?.map((o) => o.id)])); });
X('kept Share in Their Good Fortune', () => { const w = new W(); w.hold(w.b, 'cc', 'Share in Their Good Fortune'); w.hold(w.me, 'roll3', '1-2-3'); w.dice = [1, 2, 3]; const m = w.money(() => w.land(w.me, w.type('roll3')[0], {}, { 'Share': 'y', Ann: 'y', Ben: 'y', Cat: 'y', Dan: 'y' })); ok('half', m[1] > 0 && Math.abs(m[0] - m[1]) <= 1, [m, w.asked.map((q) => [q.p, q.title, q.opts?.map((o) => o.label)])]); });
const TURN = (deck: DeckId, title: string, prep: (w: W) => void, check: (w: W, m: number[]) => [unknown, unknown], want: Want = {}) => X('played ' + title, () => { const w = new W(); const h = w.hold(w.me, deck, title); w.s.turn = w.me.id; w.at(w.me, 'boardwalk'); prep(w); const m = w.money(() => w.run(w.g.playHeld(w.me, h), { [title]: (q: Prompt) => (q.kind === 'space' ? q.spaces![0] : q.opts?.find((o) => o.id === w.b.id)?.id ?? q.opts?.find((o) => o.id !== '-' && !o.off)?.id), Which: (q: Prompt) => q.spaces?.[0], ...want })), [a, b] = check(w, m); eq(title, a, b, [m, w.logs, w.asked.map((q) => [q.title, q.opts?.slice(0, 5).map((o) => o.id), q.spaces?.length])]); });
TURN('chance', 'Excellent Accounting', (w) => { w.s.pool = 700; }, (w, m) => [[m[0], w.s.pool], [700, 0]]); TURN('chance', 'See You In Court!', () => {}, (_, m) => [[m[0], m[1]], [250, -250]]);
TURN('chance', "Buyer's Market!", () => {}, (w, m) => [[m[0] < 0, Object.values(w.s.deeds).filter((d) => d.owner === w.me.id).length], [true, 1]]);
TURN('chance', 'Foreclosed Property Sale!', (w) => { w.own(w.b, ['boardwalk']); w.s.deeds.boardwalk.mort = true; }, (w, m) => [[w.s.deeds.boardwalk.owner === w.me.id, m[0]], [true, -200]]);
TURN('chance', 'Zero Dollars Down!', (w) => { w.own(w.me, w.group('Orange')); }, (w, m) => [[w.group('Orange').every((id) => w.s.deeds[id].houses === 1), m[0]], [true, 0]]);
TURN('chance', "A Property? I'll Steal It! No One Will Ever Know!", (w) => { w.own(w.b, ['boardwalk']); }, (w) => [w.s.deeds.boardwalk.owner === w.me.id, true]); TURN('cc', 'HOSTILE TAKEOVER', (w) => { w.own(w.b, ['boardwalk']); }, (w) => [w.s.deeds.boardwalk.owner === w.me.id, true]); TURN('shady', 'Slick Move', (w) => { w.own(w.b, ['boardwalk']); }, (w) => [w.s.deeds.boardwalk.owner === w.me.id, true]);
TURN('cc', 'Elected District Attorney', () => {}, (w) => [w.b.jail > 0, true]); TURN('shen', 'Investment Pays Dividends', (w) => { w.me.invest = 300; }, (_, m) => [m[0], 150]);
TURN('shady', 'Strong-armed Deal', (w) => { w.own(w.b, ['boardwalk']); w.own(w.me, ['arctic']); }, (w) => [[w.s.deeds.boardwalk.owner === w.me.id, w.s.deeds.arctic.owner === w.b.id], [true, true]]);
TURN('shady', 'Hostile Takeover!', (w) => { w.own(w.b, ['boardwalk']); }, (w, m) => [[w.s.deeds.boardwalk.owner === w.me.id, m[0], m[1]], [true, -800, 800]]);
TURN('shady', 'Dirty Bomb!', (w) => { w.own(w.b, ['boardwalk'], 1); }, (w) => [[w.s.deeds.boardwalk.houses, w.me.court[0]?.amount], [0, 500]]); TURN('shady', 'Crash the Market!', (w) => { w.b.invest = 300; }, (w) => [w.b.invest, 0]);
const COURT = (deck: DeckId, title: string, left: number, cash = 0) => TURN(deck, title, (w) => { for (const t of ['Sued!', 'Bribery Scandal!']) { const id = w.id('shady', t), l = w.s.piles.shady.draw; l.splice(l.indexOf(id), 1); w.me.court.push({ uid: w.g.uid(), title: t, amount: 100, card: { uid: w.g.uid(), id, deck: 'shady' } }); } }, (w, m) => [[w.me.court.length, m[0]], [left, cash]]);
COURT('shady', 'Public Defender', 1); COURT('shady', 'Bribed Official!', 0); COURT('shady', 'Framed!', 1); COURT('shen', 'Retrial!', 0, -100);
X('court cards are only offered when they help', () => { const w = new W(); for (const t of ['Public Defender', 'Bribed Official!', 'Framed!']) w.hold(w.me, 'shady', t); w.hold(w.me, 'shen', 'Retrial!'); w.me.court.push({ uid: 9001, title: 'Tax fraud', amount: 100 }); turnOf(w); eq('only Retrial! helps against a fee without a card', w.g.open[0].opts!.filter((o) => o.card).map((o) => w.g.card(o.card!.id).title), ['Retrial!']); });
// changing one's mind or having no target must not cost the card
for (const deck of ['chance', 'cc', 'shen', 'shady'] as const) for (const k of defaultContent().decks[deck].filter((x) => x.use === 'turn')) X('never mind ' + k.title, () => {
  for (const rich of [false, true]) {
    const w = new W(), h = w.hold(w.me, deck, k.title); w.s.turn = w.me.id; w.at(w.me, 'boardwalk');
    if (rich) { w.own(w.b, ['boardwalk', 'reading']); w.own(w.b, w.group('Red'), 1); w.own(w.me, ['arctic']); w.own(w.me, w.group('Orange')); w.s.deeds.reading.mort = true; w.b.invest = 100; w.me.invest = 100; w.s.pool = 100; } else for (const id of Object.keys(w.s.deeds)) if (k.fx[0].op === 'buyAny') w.s.deeds[id].owner = w.me.id;
    let could = false;
    w.run(w.g.playHeld(w.me, h), new Proxy({}, { ownKeys: () => [''], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }), get: () => (q: Prompt) => { const o = q.opts?.find((x) => x.id === '-'); if (o) could = true; return o?.id; } }) as any);
    const lost = !w.me.hand.some((x) => x.uid === h.uid);
    if (could) ok(`${k.title}: "Never mind" keeps the card${rich ? '' : ' (no target)'}`, !lost, w.asked.map((q) => [q.title, q.spaces?.length])); else if (!rich && lost && w.logs.some((x) => /^No|cannot|nothing/i.test(x))) ok(`${k.title}: no target keeps the card`, false, w.logs);
  }
});
X('Loaded Die', () => { const w = new W(), h = w.hold(w.me, 'chance', 'Loaded Die'); w.s.turn = w.me.id; w.run(w.g.playHeld(w.me, h)); w.dice = [1, 5]; eq('white die of choice', w.run(w.g.roll(w.me, 2), { 'Loaded Die': '6' }).white, [6, 5]); });

console.log(failed ? `${failed} of ${n} FAILED` : `all ${n} fine`);
if (failed) process.exitCode = 1;
