import type { Prompt } from '../shared/types.ts';
import { type Game, TRANSIT } from './engine.ts';
import { houseCost, nextLevel, transitCost, worksCost, worksError } from './manage.ts';

/** A simple player for trying things out. rnd only decides what the bot does, not what the dice show. */
export function botAct(g: Game, pid: string, rnd: () => number): void {
  const p = g.P(pid), q = g.open.find((x) => x.p === pid && !g.answered(x.id));
  if (!p) return;
  if (!q) return;
  if (q.kind === 'turn' && g.s.turn === pid && !p.jail && rnd() < 0.5) manage(g, pid, rnd);
  for (const t of g.s.trades.filter((x) => x.to === pid)) g.act(pid, { a: rnd() < 0.3 ? 'accept' : 'decline', id: t.id });
  if (g.s.turn !== pid && g.held(p, 'interrupt').length && rnd() < 0.2 && !g.act(pid, { a: 'interrupt' })) return;
  const v = choose(g, q, rnd);
  const err = g.answer(pid, q.id, v);
  if (err) { const e2 = g.answer(pid, q.id, q.def); if (e2) throw new Error(`bot stuck: ${err} / ${e2} on ${JSON.stringify(q).slice(0, 400)}`); }
}

function manage(g: Game, pid: string, rnd: () => number) {
  const p = g.P(pid), keep = 400;
  for (const id of g.props(p)) {
    const d = g.s.deeds[id], x = g.sp(id);
    if (d.mort && p.cash > 1500) g.act(pid, { a: 'unmortgage', space: id });
    if (x.type === 'prop' && nextLevel(g, p, id) && p.cash - houseCost(g, p, id) > keep) g.act(pid, { a: 'build', space: id });
    if (TRANSIT.includes(x.type) && !d.bldg && p.cash - transitCost(g, p, id) > keep) g.act(pid, { a: 'transit', space: id });
    if (x.pw && !d.works) for (const h of [...p.works]) if (!worksError(g, p, h, id) && p.cash - worksCost(g, p, h.id, id) > keep) { g.act(pid, { a: 'works', uid: h.uid, space: id }); break; }
  }
  if (rnd() < 0.06) {
    const o = g.others(p)[Math.floor(rnd() * (g.alive.length - 1))], a = g.loose(p), b = o ? g.loose(o) : [];
    if (o && a.length && b.length) g.act(pid, { a: 'offer', to: o.id, give: { props: [a[0]], cash: Math.floor(rnd() * Math.min(300, p.cash)) }, get: { props: [b[0]] } });
  }
  if (rnd() < 0.03) for (const st of g.c.stocks) if (g.shares(p, st.id) > 0) { g.act(pid, { a: 'loan', stock: st.id }); break; }
}

function choose(g: Game, q: Prompt, rnd: () => number): any {
  const p = g.P(q.p);
  if (q.kind === 'debt') {
    raise(g, q.p, q.amount!);
    return p.cash >= q.amount! ? 'pay' : 'bankrupt';
  }
  if (q.kind === 'bid') { const worth = (g.sp(q.space!)?.price ?? 100) * (0.3 + rnd() * 0.9); return Math.max(0, Math.min(q.max!, Math.round(worth / 10) * 10)); }
  if (q.kind === 'number') return rnd() < 0.6 ? Math.min(q.def ?? 0, q.max!) : Math.floor(rnd() * (q.max! - q.min! + 1)) + q.min!;
  if (q.kind === 'space') { const l = [...q.spaces!, ...(q.opts ?? []).map((o) => o.id)]; return l[Math.floor(rnd() * l.length)]; }
  const l = q.opts!.filter((o) => !o.off);
  const go = l.filter((o) => o.tone === 'go');
  if (go.length && rnd() < (q.kind === 'turn' ? 0.7 : 0.6)) return go[0].id;
  return l[Math.floor(rnd() * l.length)].id;
}

function raise(g: Game, pid: string, need: number) {
  const p = g.P(pid);
  for (let i = 0; i < 60 && p.cash < need; i++) {
    let done = false;
    for (const id of g.props(p)) {
      const d = g.s.deeds[id];
      for (const a of d.houses ? ['unbuild'] : d.bldg ? ['untransit'] : !d.mort ? ['mortgage'] : d.works ? ['unworks'] : []) if (!g.act(pid, { a, space: id })) done = true;
      if (p.cash >= need) return;
    }
    for (const st of g.c.stocks) while (p.cash < need && !g.act(pid, { a: 'loan', stock: st.id })) done = true;
    if (!done) return;
  }
}
