// the bus and combined travel vouchers, step by step: npm run test:vouchers
import { defaultContent } from '../shared/content.ts';
import type { Player, Prompt } from '../shared/types.ts';
import { Game } from '../server/engine.ts';
import { checkState } from './sim.ts';

let failed = 0;
const ok = (name: string, x: unknown, info: unknown = '') => { console.log(`${x ? 'ok  ' : 'FAIL'} ${name}${x ? '' : ' ' + JSON.stringify(info)}`); if (!x) failed++; };
const PLUS1 = 'Free Cab Fare: Ahead 1', BACK1 = 'Free Cab Fare: Back 1', PLUS2 = 'Free Cab Fare: Ahead 2', PLUS3 = 'Free Cab Fare: Ahead 3', JET = 'Private Jet', BUS = 'Bus Ticket';

class Table {
  g: Game; p: Player; asked: string[] = []; log: string[] = []; dice: string[] = [];
  constructor(rules: Record<string, any>, at: string, vouchers: string[], dice: number[] = [], more?: (t: Table) => void) {
    const c = defaultContent();
    Object.assign(c.rules, { startVouchers: 0, startRoll3: 0, speedFaces: 'B' }, rules);
    this.g = Game.create(c, ['Ann', 'Ben'].map((name, i) => ({ id: 'p' + i, name, token: 'car', color: '#fff', bot: false })), 5, 'x');
    const g = this.g;
    this.p = g.cur;
    g.jump(this.p, at);
    for (const v of vouchers) this.give(v);
    g.die = () => dice.shift() ?? 3;
    more?.(this);
    g.begin();
    this.read();
  }
  give(title: string) {
    const id = this.g.c.decks.travel.find((c) => c.title === title)!.id, l = this.g.s.piles.travel.draw;
    l.splice(l.indexOf(id), 1);
    this.p.vouchers.push({ uid: this.g.uid(), id, deck: 'travel' });
  }
  read() { for (const e of this.g.ev as any[]) { if (e.t === 'log') this.log.push(e.text); if (e.t === 'dice') this.dice.push(`${e.white.join('+')}${e.speed && '+' + e.speed}${e.kept ? ' kept ' + e.kept : ''}`); } this.g.ev = []; }
  get q(): Prompt { return this.g.open[0]; }
  get titles() { return this.q.opts!.map((o) => (o.off ? '(' : '') + (o.card ? this.g.card(o.card.id).title : o.label) + (o.off ? ')' : '')); }
  say(v: any) { const e = this.g.answer(this.q.p, this.q.id, v); this.read(); if (e) throw new Error(`${e}: ${v} on ${JSON.stringify(this.q)}`); }
  use(title: string) { const o = this.q.opts!.find((x) => x.card && this.g.card(x.card.id).title === title); if (!o) throw new Error(`no ${title} in ${this.titles}`); this.say(o.id); }
  /** answers everything else simply until one of these questions comes up */
  to(...want: string[]) {
    for (let i = 0; i < 60; i++) {
      const q = this.q;
      if (want.includes(q.title)) return this;
      this.asked.push(q.title);
      if (q.kind === 'bid' || q.kind === 'number') this.say(0);
      else if (q.kind === 'space') this.say(q.spaces![0]);
      else if (q.kind === 'debt') this.say('pay');
      else this.say((q.opts!.find((o) => !o.off && o.tone === 'go') ?? q.opts!.find((o) => !o.off))!.id);
    }
    throw new Error('never asked ' + want + ', but ' + this.asked);
  }
  check() { const bad = checkState(this.g.c, this.g.s); if (bad.length) ok('state', false, bad); }
}
/** Chance only has a card that moves nobody */
const calm = (x: Table) => { x.g.s.piles.chance.draw = [x.g.c.decks.chance.find((c) => c.title === 'New Investor!')!.id]; };
const MENU = 'Your turn', AFTER = 'Anything else?', RIDE = 'You rolled the bus', NEXT = 'Play another voucher?';

const AGAIN = 'Doubles! Roll again';
{ // doubles come first and only with the white dice, the next property after the last roll
  const t = new Table({ speedFaces: 'M' }, 'go', [], [2, 2, 1, 2], calm);
  t.to(MENU).say('roll');
  t.to(AGAIN);
  ok('doubles: roll again before the next property', !t.asked.includes('Bonus move') && !t.log.some((x) => /moves on to the next/.test(x)) && t.dice.join() === '2+2+M', [t.asked, t.dice]);
  ok('doubles: it says what still comes', /two white dice.*next property comes after/.test(t.q.text ?? ''), t.q.text);
  t.say('roll'); t.to(AFTER);
  ok('doubles: the second roll is without the speed die', t.dice.join() === '2+2+M,1+2 kept M' && t.g.s.dice!.total === 3, t.dice);
  ok('doubles: then once to the next property', t.log.filter((x) => /moves on to the next/.test(x)).length === 1 && t.log.findIndex((x) => /moves on to the next/.test(x)) > t.log.findIndex((x) => / rolls 1 \+ 2$/.test(x)), t.log);
}
{ // a number on the speed die counts for the first roll only
  const t = new Table({ speedFaces: '2' }, 'go', [], [3, 3, 1, 2], calm), l: number[] = [];
  t.to(MENU).say('roll'); l.push(t.g.s.dice!.total);
  t.to(AGAIN).say('roll'); l.push(t.g.s.dice!.total);
  t.to(AFTER);
  ok('3 and 3 and a red 2 move 8, then 1 and 2 move 3', l.join() === '8,3', [l, t.dice]);
}
{ // the third double: jail, the turn is over and the next property is lost
  const t = new Table({ speedFaces: 'M' }, 'go', [], [1, 1, 2, 2, 3, 3], calm);
  t.to(MENU).say('roll'); t.to(AGAIN).say('roll'); t.to(AGAIN);
  ok('the second double warns', /leads to jail/.test(t.q.text ?? ''), t.q.text);
  t.say('roll');
  ok('the third double leads to jail and ends the turn', t.p.jail > 0 && t.g.s.turn !== t.p.id && !t.log.some((x) => /moves on to the next/.test(x)), [t.p.jail, t.g.s.turn, t.log]);
}
{ // three of a kind: any space on both boards
  const t = new Table({ speedFaces: '2' }, 'go', [], [2, 2], calm);
  t.to(MENU).say('roll');
  const boards = new Set(t.q.spaces?.map((id) => t.g.c.tracks.find((k) => k.spaces.includes(id))!.board));
  ok('triple: choose any space on any board', t.q.title === 'Triple!' && boards.size === 2 && t.q.spaces!.length === t.g.on.size, [t.q.title, boards.size, t.q.spaces?.length]);
  t.say('mayfair' in Object.fromEntries(t.q.spaces!.map((x) => [x, 1])) ? 'mayfair' : t.q.spaces!.at(-1)); t.to(AFTER);
  ok('triple: the turn is over afterwards', !t.asked.includes(AGAIN) && t.dice.length === 1, [t.asked, t.dice]);
}
{ // the way it was, as a setting
  const t = new Table({ speedFaces: 'M', doubles: 'all' }, 'go', [], [2, 2, 1, 2], calm);
  t.to(MENU).say('roll'); t.to(AGAIN);
  ok('setting "all": next property after every roll', t.log.filter((x) => /moves on to the next/.test(x)).length === 1, t.log);
  t.say('roll'); t.to(AFTER);
  ok('setting "all": all dice again', t.dice.join() === '2+2+M,1+2+M', t.dice);
}
{ // an empty deck: the used cards are shuffled in, for every deck that has a discard pile
  for (const deck of ['chance', 'cc', 'shen', 'shady', 'roll3', 'travel', 'global'] as const) {
    const t = new Table({}, 'arctic', []), k = t.g.s.piles[deck], all = [...k.draw];
    k.out = all.slice(0, 5); k.draw = all.slice(5, 6);
    const one = t.g.pull(deck); t.read();
    ok(`${deck}: the last card empties the deck and the five used cards become the new one`, one === all[5] && t.g.s.piles[deck].out.length === 0 && [...t.g.s.piles[deck].draw].sort().join() === all.slice(0, 5).sort().join() && t.log.some((x) => /is empty\. Its 5 used cards are shuffled in/.test(x)), [t.g.s.piles[deck], t.log.at(-1)]);
  }
  const t = new Table({}, 'arctic', []), k = t.g.s.piles.chance; k.draw = []; k.out = [];
  ok('no cards at all is no problem', t.g.pull('chance') === null);
}
{ // the example: one forward, do the space, one back, do the space
  const t = new Table({}, 'arctic', [PLUS1, BACK1, BUS]), cash = t.p.cash;
  t.to(MENU).use(PLUS1);
  t.to(NEXT);
  ok('one forward lands on Income Tax and pays it', t.p.pos === 'incometax' && t.p.cash < cash, [t.p.pos, t.p.cash]);
  ok('only vouchers that can be combined are offered', t.titles.join() === `No, stay here,${BACK1}`, t.titles);
  t.use(BACK1);
  t.to(AFTER);
  ok('one back lands on Arctic Avenue, which can be bought', t.p.pos === 'arctic' && t.g.s.deeds.arctic.owner === t.p.id, [t.p.pos, t.asked]);
  ok('the other voucher is still there', t.p.vouchers.length === 1);
  t.check();
}
{ // three in a row, stopping in between
  const t = new Table({}, 'go', [PLUS1, PLUS2, PLUS3]);
  t.to(MENU).use(PLUS1); t.to(NEXT).use(PLUS2); t.to(NEXT);
  ok('every space of a chain counts', ['mediterranean', 'baltic'].every((x) => t.g.s.deeds[x].owner === t.p.id) && t.p.pos === 'baltic', t.p.pos);
  t.say('-'); t.to(AFTER);
  ok('stopping keeps the rest', t.p.vouchers.length === 1);
}
{ const t = new Table({}, 'marvin', [PLUS1, PLUS2]), id = t.p.id; t.to(MENU).use(PLUS1); t.to(MENU); ok('Go To Jail ends the chain', t.p.jail > 0 && t.g.s.turn !== id && t.p.vouchers.length === 1, [t.p.jail, t.p.pos]); }
{ const t = new Table({}, 'go', [BUS, PLUS1]); t.to(MENU).use(BUS); t.to(AFTER); ok('a voucher without "Can be combined" stands alone', !t.asked.includes(NEXT) && t.p.vouchers.length === 1); }
{ const t = new Table({}, 'go', [PLUS1, PLUS2], [], (x) => { const d = x.g.s.piles.global.draw, id = x.g.c.decks.global.find((c) => c.title === 'Fuel Shortage!')!.id; d.splice(d.indexOf(id), 1); x.g.s.events.push({ id, uid: 999, kept: 0, ignore: [] } as any); }), cash = t.p.cash; t.to(MENU).use(PLUS1); t.to(NEXT).use(PLUS2); t.to(AFTER); const spent = cash - t.p.cash - t.g.sp('mediterranean').price! - t.g.sp('baltic').price!; ok('Fuel Shortage costs $100 for each', spent === 200, spent); }
{ const t = new Table({}, 'go', [JET, PLUS1]); t.to(MENU).use(JET); t.to(NEXT).use(PLUS1); t.to(MENU, AFTER); ok('Private Jet with another voucher, then another turn', t.q.title === MENU && t.titles[0] === 'Roll the dice' && t.g.s.turn === t.p.id, [t.q.title, t.titles]); }
{ const t = new Table({ combine: 'sum' }, 'arctic', [PLUS3, BACK1]), cash = t.p.cash; t.to(MENU).use(PLUS3); t.to('Combine vouchers?').use(BACK1); t.to(AFTER); ok('rulebook way: only the sum counts', t.p.pos === 'reading' && t.p.cash === cash - 200, [t.p.pos, cash - t.p.cash]); }

{ // the bus
  const t = new Table({}, 'go', [PLUS1, PLUS2], [1, 2]);
  t.to(MENU).say('roll'); t.to(RIDE);
  ok('the bus: a new voucher or one of yours', t.titles.join() === `Take a new travel voucher,${PLUS1},${PLUS2}`, t.titles);
  t.use(PLUS1); t.to(NEXT).use(PLUS2); t.to(AFTER);
  ok('using vouchers for the bus, one by one, no new one', t.p.pos === 'reading' && !t.p.vouchers.length, [t.p.pos, t.p.vouchers.length]);
  t.check();
}
{ const t = new Table({}, 'go', [PLUS1], [1, 2]); t.to(MENU).say('roll'); t.to(RIDE).say('draw'); t.to(AFTER); ok('taking a new one', t.p.pos === 'baltic' && t.p.vouchers.length === 2, [t.p.pos, t.p.vouchers.length]); }
{ const t = new Table({}, 'go', [], [1, 2]); t.to(MENU).say('roll'); t.to(RIDE); ok('nothing in hand: only a new one', t.titles.join() === 'Take a new travel voucher', t.titles); }
{ const t = new Table({}, 'go', [BUS, BUS, BUS, BUS, BUS], [1, 2]); t.to(MENU).say('roll'); t.to(RIDE); ok('with 5 vouchers: use one or do nothing', t.titles[0] === '(Take a new travel voucher)' && t.titles[1] === 'Do nothing', t.titles); t.say('-'); t.to(AFTER); ok('doing nothing', t.p.vouchers.length === 5); }
{ const t = new Table({}, 'go', [BUS], [1, 2], (x) => { x.g.c.decks.travel.forEach((c) => { c.n = 0; }); x.g.s.piles.travel.draw = []; }); t.to(MENU).say('roll'); t.to(RIDE); ok('empty deck: to the next card space or use one', t.titles.length === 3 && t.titles[1].startsWith('Go to Chance'), t.titles); }
{ const t = new Table({}, 'go', [JET], [1, 2]); t.to(MENU).say('roll'); t.to(RIDE).use(JET); t.to(MENU, AFTER); ok('Private Jet for the bus: another turn', t.q.title === MENU && t.g.s.turn === t.p.id, t.q.title); }
{ const t = new Table({}, 'go', [BUS], [1, 2]); t.to(MENU).say('roll'); t.to(RIDE).use(BUS); t.say('-'); ok('changing your mind leads back to the bus', t.q.title === RIDE && t.p.vouchers.length === 1, t.q.title); }
{ const t = new Table({ bus: 'any' }, 'go', [BUS], [1, 2], calm); t.to(MENU).say('roll'); t.to(RIDE); ok('all three ways', t.titles.length === 3 && t.titles[1].startsWith('Go to'), t.titles); t.say('go'); t.to(AFTER); ok('to the next card space', t.p.pos === 'chance3', t.p.pos); }
{ const t = new Table({ bus: 'official' }, 'go', [PLUS1], [1, 2], calm); t.to(MENU).say('roll'); t.to(RIDE).use(PLUS1); t.to(AFTER); ok('rulebook way: voucher first, then on to a card space', t.p.pos === 'chance3' && !t.p.vouchers.length, [t.p.pos, t.p.vouchers.length]); }
{ const t = new Table({ speedFaces: 'M' }, 'go', [PLUS1], [1, 2]); t.to(MENU).say('roll'); t.to('Bonus move'); ok('next property: named, vouchers before it', t.titles[0].startsWith('Go to Arctic') && t.titles.length === 2, t.titles); t.use(PLUS1); t.to('Bonus move', AFTER); ok('then the bonus move', t.q.title === AFTER && t.p.pos === 'reading', [t.q.title, t.p.pos]); }
{ const t = new Table({}, 'florida', [], [], (x) => { x.g.jump(x.p, x.g.c.spaces.find((s) => s.type === 'reverse')!.id); }); const at = t.p.track, l = t.g.tracks.get(at)!.spaces, i = l.indexOf(t.p.pos); t.g.jump(t.p, l[(i - 3 + l.length) % l.length]); t.g.die = () => [1, 2][k++ % 2]; let k = 0; t.to(MENU).say('roll'); t.to(RIDE).say('draw'); ok('Reverse Direction still counts after a voucher was drawn', t.p.reverse === true, [t.p.pos, t.p.reverse]); }
{ const s = defaultContent().spaces.find((x) => x.type === 'subway')!.id; const t = new Table({}, 'go', [], []); const tr = t.g.on.get(s)![0], l = t.g.tracks.get(tr)!.spaces; t.g.jump(t.p, l[(l.indexOf(s) - 3 + l.length) % l.length]); let k = 0; t.g.die = () => [1, 2][k++ % 2]; t.to(MENU).say('roll'); t.to(RIDE); ok('on the Subway: ride now or take a voucher', t.titles.join() === 'Take a new travel voucher,Take the subway now', [t.p.pos, t.titles]); t.say('draw'); t.to(AFTER); ok('the subway waits for the next turn', t.p.subway === true); }

// ---- house rules of the board
{ const t = new Table({}, 'go', [], [2, 5]); t.g.jump(t.p, 'arctic'); t.to(MENU).say('roll'); t.to(RIDE); ok('the test moves the piece', t.p.pos !== 'arctic', t.p.pos); }
for (const on of [false, true]) { const t = new Table({ railVoucher: on, speedFaces: '' }, 'baltic', [], [1, 2]); t.to(MENU).say('roll'); t.to(AFTER); ok(on ? 'official: a railroad gives a voucher' : 'a transit station gives no voucher', t.p.pos === 'reading' && t.p.vouchers.length === (on ? 1 : 0), [t.p.pos, t.p.vouchers.length]); }
for (const on of [true, false]) for (const land of [true, false]) { const l = new Table({}, 'go', []).g.tracks.get('inner')!.spaces, at = l.indexOf('bonus'), t = new Table({ bonusWorks: on, speedFaces: '' }, l[(at - (land ? 3 : 2) + l.length) % l.length], [], [], (x) => { let k = 0; x.g.die = () => [1, 2][k++ % 2]; }), cash = t.p.cash; t.to(MENU).say('roll'); ok(`Bonus, ${land ? 'landing' : 'passing'}: ${on ? 'a' : 'no'} Public Works card`, t.p.works.length === (on ? 1 : 0) && t.p.cash === cash + (land ? 300 : 250), [t.p.pos, t.p.works.length, t.p.cash - cash]); }

console.log(failed ? `${failed} FAILED` : 'all fine');
if (failed) process.exit(1);
