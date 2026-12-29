import { render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DECK_LABEL, opDef, opsFor, SPACE_TYPES, USES, type Param } from '../shared/schema.ts';
import { diff, problems } from '../shared/setup.ts';
import type { Card, Content, DeckId, Fx, Group, Space, Stock } from '../shared/types.ts';
import { Boards, Face } from './board.tsx';
import { DeedCard, GameCard } from './cards.tsx';
import { geometry, type Cell } from './geo.ts';
import { hasIcon, Icon, ICON_NAMES, spaceIcon, Sprites } from './icons.tsx';
import { Logo } from './lobby-logo.tsx';
import { Pieces } from './admin-pieces.tsx';
import { RuleForm } from './rules.tsx';
import { RULES } from '../shared/content.ts';
import { SOUNDS, soundRule } from '../shared/sounds.ts';
import { sound } from './sound.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const copy = <T,>(x: T): T => structuredClone(x);
const usd = (n: number) => '$' + n.toLocaleString('en-US');
const OWN = ['prop', 'rail', 'cab', 'harbor', 'airport', 'utility'];
const newId = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

interface Server { content: Content; def: Content; versions: { rev: number; at: number; note: string }[]; games: { code: string; names: string[] }[] }
let code = '';
try { code = sessionStorage.getItem('admin') ?? ''; } catch { /* private window */ }
async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api/admin/' + path, { method: body ? 'POST' : 'GET', headers: { 'x-admin-code': code, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'The server does not answer' }));
  if (!r.ok) throw Object.assign(new Error(j.error ?? 'Failed'), { status: r.status });
  return j;
}

type Tab = 'sounds' | 'pieces' | 'cards' | 'prices' | 'board' | 'rules' | 'stocks' | 'changes' | 'versions';
const TABS: [Tab, string][] = [['cards', 'Cards'], ['prices', 'Prices and rents'], ['board', 'Board'], ['rules', 'Rules'], ['stocks', 'Stocks and transit'], ['pieces', 'Pieces'], ['sounds', 'Sounds'], ['changes', 'Changes'], ['versions', 'Versions']];
interface Props { c: Content; def: Content; saved: Content; edit: (f: (c: Content) => void) => void }

// ---------------------------------------------------------------- small inputs
const Num = ({ v, set, min = 0, w = 92, changed, label }: { v: number | undefined; set: (n: number | undefined) => void; min?: number; w?: number; changed?: boolean; label?: string }) => (
  <input type="number" class={changed ? 'chg' : ''} style={{ width: w }} aria-label={label} value={v ?? ''} min={min} onInput={(e) => { const x = e.currentTarget.value; set(x === '' ? undefined : +x); }} onWheel={(e) => e.currentTarget.blur()} />
);
const Row = ({ label, help, children }: { label: string; help?: string; children: ComponentChildren }) => <label class="arow"><span>{label}{help && <small>{help}</small>}</span>{children}</label>;

function ParamField({ c, k, p, v, set }: { c: Content; k: string; p: Param; v: any; set: (v: any) => void }) {
  const none = p.opt ? <option value="">-</option> : null;
  let el: ComponentChildren;
  if (p.type === 'num') el = <Num v={v === undefined || v === '' ? undefined : Number(v)} min={-99999} set={(n) => set(n === undefined && !p.opt ? 0 : n)} />;
  else if (p.type === 'bool') el = <input type="checkbox" class="switch" checked={!!v} onChange={(e) => set(e.currentTarget.checked || undefined)} />;
  else if (p.type === 'space') el = <select value={v ?? ''} onChange={(e) => set(e.currentTarget.value)}>{none}{!c.spaces.some((x) => x.id === v) && <option value={v}>{v} (not on the board)</option>}{[...c.spaces].sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option value={x.id}>{x.name}{x.name === 'Chance' || c.spaces.filter((y) => y.name === x.name).length > 1 ? ` (${x.id})` : ''}</option>)}</select>;
  else if (p.type === 'stock') el = <select value={v ?? ''} onChange={(e) => set(e.currentTarget.value || undefined)}>{none}{c.stocks.map((x) => <option value={x.id}>{x.name}</option>)}</select>;
  else if (p.type === 'stocks') { const l = String(v ?? '').split(',').filter(Boolean); el = <span class="decks">{c.stocks.map((x) => <label class={'chip' + (l.includes(x.id) ? ' on' : '')}><input type="checkbox" checked={l.includes(x.id)} onChange={() => set(c.stocks.map((y) => y.id).filter((y) => (y === x.id ? !l.includes(y) : l.includes(y))).join(','))} />{x.name}</label>)}</span>; }
  else if (p.type === 'deck') el = <select value={v ?? ''} onChange={(e) => set(e.currentTarget.value)}>{none}{(Object.keys(DECK_LABEL) as DeckId[]).map((d) => <option value={d}>{DECK_LABEL[d]}</option>)}</select>;
  else if (p.type === 'pick') el = <select value={v ?? ''} onChange={(e) => { const x = e.currentTarget.value; set(x === '' ? undefined : typeof v === 'number' ? Number(x) : x); }}>{(p.opt || v === undefined) && <option value="">-</option>}{Object.entries(p.opts!).map(([a, b]) => <option value={a}>{b}</option>)}</select>;
  else el = <input value={v ?? ''} onInput={(e) => set(e.currentTarget.value || undefined)} />;
  return <Row key={k} label={p.label}>{el}</Row>;
}

// ---------------------------------------------------------------- cards
function Cards({ c, def, saved, edit, go }: Props & { go: { deck: DeckId; id: string } | null }) {
  const [deck, setDeck] = useState<DeckId>(go?.deck ?? 'chance'), [id, setId] = useState(go?.id ?? ''), [f, setF] = useState(''), [only, setOnly] = useState('all');
  const base = new Map(def.decks[deck].map((k) => [k.id, k])), was = new Map(saved.decks[deck].map((k) => [k.id, k]));
  const list = c.decks[deck].filter((k) => (k.title + ' ' + k.text).toLowerCase().includes(f.toLowerCase()) && (only === 'all' || (only === 'off' ? k.n === 0 : only === 'own' ? k.own : !same(k, base.get(k.id)))));
  const card = c.decks[deck].find((k) => k.id === id);
  const set = (x: Partial<Card>) => edit((y) => { const k = y.decks[deck].find((z) => z.id === id)!; Object.assign(k, x); for (const q of Object.keys(k) as (keyof Card)[]) if (k[q] === undefined) delete k[q]; });
  const add = (k: Card) => { edit((y) => { const l = y.decks[deck], i = l.findIndex((z) => z.id === id); l.splice(i < 0 ? l.length : i + 1, 0, k); }); setId(k.id); };
  const total = c.decks[deck].reduce((a, k) => a + k.n, 0);
  return <div class="cols">
    <section class="col cardlist">
      <nav class="decknav">{(Object.keys(c.decks) as DeckId[]).map((d) => <button class={d === deck ? 'on' : ''} onClick={() => { setDeck(d); setId(''); }}><span class="script">{DECK_LABEL[d]}</span><small>{c.decks[d].reduce((a, k) => a + k.n, 0)} cards</small></button>)}</nav>
      <div class="bar"><input value={f} placeholder="Search title or text" onInput={(e) => setF(e.currentTarget.value)} /><select value={only} onChange={(e) => setOnly(e.currentTarget.value)}><option value="all">All cards</option><option value="own">Added by your group</option><option value="changed">Changed here</option><option value="off">Switched off</option></select><button onClick={() => add({ id: newId(deck), title: 'New card', text: '', n: 1, use: { works: 'build', emp: 'emp', global: 'stay', travel: 'move', roll3: 'roll3' }[deck as 'emp'] ?? 'now', fx: [{ op: opsFor(deck)[0][0] }], own: true, ...(deck === 'works' ? { cost: 200, tradable: true } : deck === 'emp' ? { cost: 0, tradable: true } : {}) })}>New card</button></div>
      <p class="hint">{list.length} different cards shown, {total} in the deck.</p>
      <div class="rows">{list.map((k) => <div key={k.id} class={'crow' + (k.id === id ? ' on' : '') + (k.n ? '' : ' off')}><button class="t" onClick={() => setId(k.id)}><b>{k.title}</b><small>{k.text}</small></button>{!same(k, was.get(k.id)) ? <em class="mark new">unsaved</em> : !same(k, base.get(k.id)) ? <em class="mark">changed</em> : null}<label title="Copies in the deck">x<Num w={58} v={k.n} set={(n) => edit((y) => { y.decks[deck].find((z) => z.id === k.id)!.n = Math.max(0, Math.round(n ?? 0)); })} label={`Copies of ${k.title}`} /></label></div>)}</div>
    </section>
    <section class="col editor">{card ? <CardEditor key={card.id} c={c} deck={deck} card={card} base={base.get(card.id)} set={set} add={add} del={() => { edit((y) => { y.decks[deck] = y.decks[deck].filter((z) => z.id !== id); }); setId(''); }} /> : <p class="hint big">Choose a card on the left to change its text, numbers and effects.</p>}</section>
  </div>;
}
function CardEditor({ c, deck, card, base, set, add, del }: { c: Content; deck: DeckId; card: Card; base?: Card; set: (x: Partial<Card>) => void; add: (k: Card) => void; del: () => void }) {
  const ops = opsFor(deck), [note, setNote] = useState('');
  const setFx = (i: number, x: Fx | null) => set({ fx: x ? card.fx.map((f, j) => (j === i ? x : f)) : card.fx.filter((_, j) => j !== i) });
  const param = (i: number, k: string, v: any, p: Param) => {
    const f = { ...card.fx[i], [k]: v }, old = card.fx[i][k];
    if (v === undefined) delete f[k];
    let text = card.text;
    // the number is usually in the text, too
    if (p.type === 'num' && typeof old === 'number' && typeof v === 'number' && old !== v) {
      const forms = [Math.abs(old).toLocaleString('en-US'), String(Math.abs(old))], re = new RegExp(`(?<![\\d,.])(${forms.join('|')})(?![\\d]|,\\d)`, 'g'), hits = [...text.matchAll(re)];
      if (hits.length === 1) { text = text.replace(re, Math.abs(v).toLocaleString('en-US')); setNote(`The text now says ${Math.abs(v).toLocaleString('en-US')}, too.`); } else setNote(hits.length ? 'This number is in the text more than once: please check the text.' : 'Please check that the text still fits.');
    }
    set({ fx: card.fx.map((x, j) => (j === i ? f : x)), text });
  };
  const uses = deck === 'global' ? { stay: 'In effect until discarded', now: 'Immediately, then discarded' } : ['works', 'emp', 'travel', 'roll3'].includes(deck) ? null : USES;
  return <div class="edit">
    <div class="preview"><GameCard card={card} deck={deck} rules={c.rules} /></div>
    <Row label="Title"><input value={card.title} onInput={(e) => set({ title: e.currentTarget.value })} /></Row>
    <Row label="Text"><textarea rows={4} value={card.text} onInput={(e) => set({ text: e.currentTarget.value })} /></Row>
    <div class="pair"><Row label="Copies in the deck"><Num v={card.n} set={(n) => set({ n: Math.max(0, Math.round(n ?? 0)) })} /></Row>
      {(deck === 'works' || deck === 'emp') && <Row label={deck === 'works' ? 'Cost to build' : 'Salary per use'} help={deck === 'works' ? 'A number, or 3h for three houses of the color group' : undefined}><input style={{ width: 92 }} value={String(card.cost ?? 0)} onInput={(e) => { const v = e.currentTarget.value.trim(); set({ cost: /^\d+$/.test(v) ? +v : v }); }} /></Row>}
      <Row label="May be traded"><input type="checkbox" class="switch" checked={!!card.tradable} onChange={(e) => set({ tradable: e.currentTarget.checked || undefined })} /></Row></div>
    {uses && <Row label="When it works"><select value={card.use} onChange={(e) => set({ use: e.currentTarget.value })}>{Object.entries(uses).map(([k, v]) => <option value={k}>{v}</option>)}</select></Row>}
    <h3>What it does</h3>
    {card.fx.map((f, i) => { const d = opDef(deck, f.op); return <fieldset key={i} class="fx"><div class="row"><select value={f.op} onChange={(e) => { const op = e.currentTarget.value, n: Fx = { op }; for (const [k, p] of Object.entries(opDef(deck, op)?.p ?? {})) if (f[k] !== undefined) n[k] = f[k]; else if (!p.opt) n[k] = p.type === 'num' ? 100 : p.type === 'pick' ? Object.keys(p.opts!)[0] : p.type === 'space' ? 'go' : p.type === 'deck' ? 'chance' : p.type === 'stock' ? c.stocks[0]?.id : p.type === 'stocks' ? c.stocks.map((x) => x.id).join(',') : ''; setFx(i, n); }}>{!d && <option value={f.op}>{f.op}</option>}{ops.map(([k, o]) => <option value={k}>{o.label}</option>)}</select><button onClick={() => setFx(i, null)}>Remove</button></div>
      {Object.entries(d?.p ?? {}).map(([k, p]) => <ParamField key={k} c={c} k={k} p={p} v={f[k]} set={(v) => param(i, k, v, p)} />)}
    </fieldset>; })}
    {note && <p class="note">{note}</p>}
    <div class="row wrap"><button onClick={() => set({ fx: [...card.fx, { op: ops[0][0], ...(ops[0][1].p?.amount ? { amount: 100 } : {}) }] })}>Add an effect</button><button onClick={() => add({ ...copy(card), id: newId(deck), title: card.title + ' (copy)', own: true })}>Duplicate</button>{base && !same(base, card) && <button onClick={() => set({ ...copy(base), cost: base.cost, tradable: base.tradable, own: base.own })}>Back to the original</button>}<button class="bad" onClick={del}>Delete card</button></div>
    <p class="hint">Effects run from top to bottom. To take a card out for a while, set its copies to 0.</p>
  </div>;
}

// ---------------------------------------------------------------- prices and rents
const LV = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel', 'Skyscraper'];
function Prices({ c, def, edit }: Props) {
  const [sel, setSel] = useState<string[]>([]), [what, setWhat] = useState('rent'), [by, setBy] = useState(110), [round, setRound] = useState(5);
  const base = new Map(def.spaces.map((x) => [x.id, x])), groups = c.groups;
  const on = (id: string) => !sel.length || sel.includes(id);
  const apply = () => edit((y) => { const f = (n: number) => Math.max(0, Math.round(n * by / 100 / round) * round); for (const x of y.spaces) if (x.type === 'prop' && on(x.group!)) { if (what === 'price') x.price = f(x.price ?? 0); if (what === 'house') x.house = f(x.house ?? 0); if (what === 'rent') x.rent = x.rent!.map((n) => (n < round * 2 ? Math.max(1, Math.round(n * by / 100)) : f(n))); if (what === 'built') x.rent = x.rent!.map((n, i) => (i ? f(n) : n)); } });
  const cell = (x: Space, get: (s: Space) => number | undefined, put: (s: Space, n: number) => void, label: string) => <td><Num w={72} v={get(x)} changed={get(x) !== (base.get(x.id) ? get(base.get(x.id)!) : undefined)} label={`${x.name}: ${label}`} set={(n) => edit((y) => put(y.spaces.find((z) => z.id === x.id)!, n ?? 0))} /></td>;
  return <div class="page">
    <div class="tool"><b>Change many at once</b>
      <select value={what} onChange={(e) => setWhat(e.currentTarget.value)}><option value="rent">All rents</option><option value="built">Rents with houses only</option><option value="price">Prices</option><option value="house">House prices</option></select>
      <span>to</span><Num v={by} set={(n) => setBy(n ?? 100)} w={76} /><span>%, rounded to</span><select value={round} onChange={(e) => setRound(+e.currentTarget.value)}>{[1, 5, 10, 25, 50].map((n) => <option value={n}>${n}</option>)}</select>
      <span>in {sel.length ? `${sel.length} color group${sel.length > 1 ? 's' : ''}` : 'all color groups'}</span><button onClick={apply}>Apply</button>
      <p class="hint">Tick color groups below to limit this. Changed numbers are highlighted.</p></div>
    <div class="tablewrap"><table class="grid"><thead><tr><th>Property</th><th>Price</th><th>House</th>{LV.map((l) => <th>{l}</th>)}</tr></thead>
      {groups.map((g) => { const l = c.spaces.filter((x) => x.group === g.id); return <tbody key={g.id}><tr class="ghead"><th colSpan={10}><label><input type="checkbox" checked={sel.includes(g.id)} onChange={() => setSel(sel.includes(g.id) ? sel.filter((x) => x !== g.id) : [...sel, g.id])} /><i class="swatch" style={{ background: g.color }} />{g.name}</label></th></tr>
        {l.map((x) => <tr key={x.id}><td class="n">{x.name}</td>{cell(x, (s) => s.price, (s, n) => { s.price = n; }, 'price')}{cell(x, (s) => s.house, (s, n) => { s.house = n; }, 'house')}{LV.map((lv, i) => cell(x, (s) => s.rent?.[i], (s, n) => { s.rent![i] = n; }, lv))}</tr>)}</tbody>; })}
      <tbody><tr class="ghead"><th colSpan={10}>Transit and utilities (their rents are under Stocks and transit)</th></tr>{c.spaces.filter((x) => OWN.includes(x.type) && x.type !== 'prop').map((x) => <tr key={x.id}><td class="n">{x.name}</td>{cell(x, (s) => s.price, (s, n) => { s.price = n; }, 'price')}<td colSpan={8} /></tr>)}</tbody>
    </table></div>
  </div>;
}

// ---------------------------------------------------------------- board
function Board({ c, def, edit }: Props) {
  const geo = useMemo(() => geometry(c), [c.tracks, c.spaces, c.groups]), [key, setKey] = useState(''), [swap, setSwap] = useState(false), [b, setB] = useState(0);
  const cell = geo.at.get(key), x = cell?.space, groups = new Map(c.groups.map((g) => [g.id, g]));
  const click = (k: Cell) => {
    if (swap && cell && k.key !== cell.key) {
      edit((y) => { const at = (q: Cell) => { const t = y.tracks.find((z) => z.id === q.track.id)!; return [t, t.spaces.indexOf(q.space.id)] as const; }; const [t1, i1] = at(cell), [t2, i2] = at(k); if (t1.spaces.includes(k.space.id) && t1 !== t2) return; [t1.spaces[i1], t2.spaces[i2]] = [t2.spaces[i2], t1.spaces[i1]]; });
      setKey(`${k.track.id}:${cell.space.id}`); setSwap(false); return;
    }
    setKey(k.key); setSwap(false);
  };
  const put = (f: (s: Space) => void) => edit((y) => f(y.spaces.find((z) => z.id === x!.id)!));
  const fresh = () => { const id = newId('space'); edit((y) => { const t = y.tracks.find((z) => z.id === cell!.track.id)!; t.spaces[t.spaces.indexOf(x!.id)] = id; if (!y.tracks.some((z) => z.spaces.includes(x!.id))) y.spaces = y.spaces.filter((z) => z.id !== x!.id); y.spaces.push({ id, name: 'New space', type: 'rest', text: '' }); }); setKey(`${cell!.track.id}:${id}`); };
  const type = (t: string) => put((s) => { s.type = t; if (OWN.includes(t)) { s.price ??= 200; delete s.v; } else { delete s.price; delete s.house; delete s.rent; delete s.group; delete s.pw; const want = SPACE_TYPES[t]?.v; s.v = want ? Object.fromEntries(Object.keys(want).map((k) => [k, s.v?.[k] ?? (k === 'deck' ? 'chance' : 100)])) : undefined; if (!s.v) delete s.v; } if (t === 'prop') { s.group ??= c.groups[0].id; s.house ??= 100; s.rent ??= [10, 50, 150, 450, 625, 750, 1250]; } });
  const base = def.spaces.find((z) => z.id === x?.id);
  return <div class="cols">
    <section class="col boardcol"><div class="bar"><button class={b === 0 ? 'on' : ''} onClick={() => setB(0)}>Board 1</button><button class={b === 1 ? 'on' : ''} onClick={() => setB(1)}>Board 2</button><span class="hint">{swap ? 'Click the space to swap places with.' : 'Click a space to change it.'}</span></div>
      <svg class={'mini' + (swap ? ' swap' : '')} viewBox={`${geo.boards[b].x} 0 ${geo.boards[b].w || 1} ${geo.boards[b].h || 1}`}><Boards geo={geo} content={c} />{geo.cells.filter((k) => k.board === b).map((k) => <rect key={k.key} class={k.key === key ? 'sel' : ''} x={-k.w / 2} y={-k.h / 2} width={k.w} height={k.h} transform={`translate(${k.x} ${k.y}) rotate(${k.r})`} onClick={() => click(k)}><title>{k.space.name}</title></rect>)}</svg></section>
    <section class="col editor">{x && cell ? <div class="edit">
      <div class="preview two"><svg viewBox={`${-cell.w / 2 - 4} ${-cell.h / 2 - 4} ${cell.w + 8} ${cell.h + 8}`} height="220"><Face works={c.rules.bonusWorks === true} cell={{ ...cell, x: 0, y: 0, r: 0, station: false }} groups={groups} /></svg>{x.price !== undefined && <DeedCard content={c} space={x} />}</div>
      <Row label="Name"><input value={x.name} onInput={(e) => put((s) => { s.name = e.currentTarget.value; })} /></Row>
      <Row label="Kind of space"><select value={x.type} onChange={(e) => type(e.currentTarget.value)}>{Object.entries(SPACE_TYPES).map(([k, t]) => <option value={k}>{t.label}</option>)}</select></Row>
      {x.type === 'prop' && <><Row label="Color group"><select value={x.group} onChange={(e) => put((s) => { s.group = e.currentTarget.value; })}>{c.groups.map((g) => <option value={g.id}>{g.name}</option>)}</select></Row><Row label="Public Works can be built here"><input type="checkbox" class="switch" checked={!!x.pw} onChange={(e) => put((s) => { s.pw = e.currentTarget.checked; })} /></Row></>}
      {OWN.includes(x.type) && <Row label="Price"><Num v={x.price} set={(n) => put((s) => { s.price = n ?? 0; })} /></Row>}
      {x.type === 'prop' && <><Row label="House price"><Num v={x.house} set={(n) => put((s) => { s.house = n ?? 0; })} /></Row><div class="rentline">{LV.map((l, i) => <label>{l}<Num w={76} v={x.rent?.[i]} set={(n) => put((s) => { s.rent![i] = n ?? 0; })} /></label>)}</div></>}
      {Object.entries(SPACE_TYPES[x.type]?.v ?? {}).map(([k, l]) => <Row key={k} label={l}>{k === 'deck' ? <select value={String(x.v?.deck)} onChange={(e) => put((s) => { s.v = { ...s.v, deck: e.currentTarget.value }; })}>{['chance', 'cc', 'shen', 'shady'].map((d) => <option value={d}>{DECK_LABEL[d as DeckId]}</option>)}</select> : <Num v={Number(x.v?.[k] ?? 0)} set={(n) => put((s) => { s.v = { ...s.v, [k]: n ?? 0 }; })} />}</Row>)}
      {x.type === 'draw' && (x.v?.deck === 'chance' || x.v?.deck === 'shen') && <Row label="Color of the sign"><input type="color" value={String(x.v?.tint ?? '#d8171e')} onInput={(e) => put((s) => { s.v = { ...s.v!, tint: e.currentTarget.value }; })} /></Row>}
      {x.type !== 'prop' && <><Row label="Text on the space"><textarea rows={2} value={x.text ?? ''} onInput={(e) => put((s) => { s.text = e.currentTarget.value || undefined; })} /></Row>
        <Row label="Picture"><span class="pics"><button class={!x.icon ? 'on' : ''} title="Standard" onClick={() => put((s) => { delete s.icon; })}>{spaceIcon(x.type, undefined, x.v?.deck) ? <Icon id={spaceIcon(x.type, undefined, x.v?.deck)} size={26} /> : 'none'}</button>{ICON_NAMES.filter((i) => hasIcon(i)).map((i) => <button class={x.icon === i ? 'on' : ''} title={i} onClick={() => put((s) => { s.icon = i; })}><Icon id={i} size={26} /></button>)}</span></Row></>}
      <div class="row wrap"><button onClick={() => setSwap(!swap)}>{swap ? 'Cancel swapping' : 'Swap with another space'}</button><button onClick={fresh}>Replace by a new space</button>{base && !same(base, x) && <button onClick={() => edit((y) => { y.spaces = y.spaces.map((z) => (z.id === x.id ? copy(base) : z)); })}>Back to the original</button>}</div>
      <p class="hint">Rules that depend on the kind of space (what happens when you land there) come with the kind. The number of spaces per track is fixed.</p>
    </div> : <><p class="hint big">Click a space on the board.</p><h3>Color groups</h3><Groups c={c} edit={edit} /></>}</section>
  </div>;
}
const Groups = ({ c, edit }: { c: Content; edit: Props['edit'] }) => <div class="groups">{c.groups.map((g: Group) => <div class="row"><input type="color" value={g.color} aria-label={`Color of ${g.name}`} onInput={(e) => edit((y) => { y.groups.find((z) => z.id === g.id)!.color = e.currentTarget.value; })} /><input value={g.name} aria-label="Name" onInput={(e) => edit((y) => { y.groups.find((z) => z.id === g.id)!.name = e.currentTarget.value; })} /><small>{c.spaces.filter((x) => x.group === g.id).length} properties</small></div>)}</div>;

// ---------------------------------------------------------------- stocks and transit
const TAB: Record<string, string> = { rail: 'Railroads: rent $', cab: 'Cab companies: rent $', harbor: 'Harbors: rent $', airport: 'Airports: rent $', utility: 'Utilities: times the roll' };
function Stocks({ c, def, edit }: Props) {
  return <div class="page">
    <h3>Stocks</h3>
    <div class="tablewrap"><table class="grid"><thead><tr><th>Stock</th><th>Color</th><th>Price</th><th>Shares</th>{[1, 2, 3, 4, 5].map((n) => <th>Pays with {n}</th>)}</tr></thead><tbody>{c.stocks.map((s: Stock, i) => { const o = def.stocks.find((x) => x.id === s.id); const put = (f: (x: Stock) => void) => edit((y) => f(y.stocks[i])); return <tr key={s.id}><td><input value={s.name} aria-label="Name" onInput={(e) => put((x) => { x.name = e.currentTarget.value; })} /></td><td><input type="color" value={s.color} onInput={(e) => put((x) => { x.color = e.currentTarget.value; })} /></td><td><Num w={76} v={s.par} changed={s.par !== o?.par} set={(n) => put((x) => { x.par = n ?? 0; })} /></td><td><Num w={60} v={s.shares} changed={s.shares !== o?.shares} set={(n) => put((x) => { x.shares = Math.max(1, Math.min(12, Math.round(n ?? 1))); while (x.div.length < x.shares) x.div.push(Math.round(x.par / 10 * (x.div.length + 1) ** 2)); })} /></td>{s.div.map((d, k) => <td><Num w={76} v={d} changed={d !== o?.div[k]} set={(n) => put((x) => { x.div[k] = n ?? 0; })} /></td>)}</tr>; })}</tbody></table></div>
    <h3>Rent by number owned</h3>
    <div class="tablewrap"><table class="grid"><tbody>{(Object.keys(TAB) as (keyof Content['tables'])[]).map((k) => <tr><th>{TAB[k]}</th>{c.tables[k].map((n, i) => <td><small>{i + 1}</small><Num w={76} v={n} changed={n !== def.tables[k][i]} set={(v) => edit((y) => { y.tables[k][i] = v ?? 0; })} /></td>)}</tr>)}</tbody></table></div>
  </div>;
}

// ---------------------------------------------------------------- what is different from the built-in content
function Sounds({ c, def, edit }: Props) {
  return <div class="page sounds"><p class="hint">Click a recording to hear and choose it, then save. Everybody at the table hears the same ones.</p>
    {Object.entries(SOUNDS).map(([id, s]) => { const k = soundRule(id), now = String(c.rules[k]); return <div class={'rule' + (now !== def.rules[k] ? ' changed' : '')} key={id}>
      <span class="what">{s.label}</span>
      <span class="how">{[...Object.entries(s.opts).map(([o, x]): [string, string] => [o, x.name]), ['off', 'Silent'] as [string, string]].map(([o, name]) => <button class={'chip' + (now === o ? ' on' : '')} aria-pressed={now === o} onClick={() => { if (o !== 'off') sound(id, { pick: o }); if (now !== o) edit((y) => { y.rules[k] = o; }); }}>{name}</button>)}</span>
    </div>; })}
  </div>;
}

function Changes({ c, def, edit, open }: Props & { open: (deck: DeckId, id: string) => void }) {
  const p = diff(def, c), LIST: Record<string, string> = { groups: 'Color groups', tracks: 'Order of the spaces', spaces: 'Spaces', stocks: 'Stocks' };
  const rows: ComponentChildren[] = [];
  const says = (a: any, b: any): string => { if (!a) return 'new'; const l: string[] = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) l.push(typeof b[k] === 'object' || typeof a[k] === 'object' ? { fx: 'effect', rent: 'rents', v: 'numbers', spaces: 'order', div: 'dividends' }[k] ?? k : `${{ n: 'copies', text: 'text', use: 'when' }[k] ?? k}${k === 'text' ? '' : `: ${a[k] ?? '-'} to ${b[k] ?? '-'}`}`); return l.join(', '); };
  const rules = Object.keys(p.rules ?? {});
  if (rules.length) rows.push(<div><h3>Rules</h3>{rules.map((k) => <div class="crow"><span class="t"><b>{RULES[k]?.label ?? k}</b><small>{String(def.rules[k])} to {String(c.rules[k])}</small></span><button onClick={() => edit((y) => { y.rules[k] = def.rules[k]; })}>Undo</button></div>)}</div>);
  for (const d of Object.keys(def.decks) as DeckId[]) { const q = p.decks[d]; if (q.set.length + q.del.length) rows.push(<div><h3>{DECK_LABEL[d]}</h3>{(q.set as Card[]).map((k) => { const o = def.decks[d].find((x) => x.id === k.id); return <div class="crow"><button class="t" onClick={() => open(d, k.id)}><b>{k.title}</b><small>{says(o, k)}</small></button><button onClick={() => edit((y) => { y.decks[d] = o ? y.decks[d].map((x) => (x.id === k.id ? copy(o) : x)) : y.decks[d].filter((x) => x.id !== k.id); })}>{o ? 'Undo' : 'Delete'}</button></div>; })}{q.del.map((id) => { const o = def.decks[d].find((x) => x.id === id)!; return <div class="crow off"><span class="t"><b>{o.title}</b><small>deleted</small></span><button onClick={() => edit((y) => { y.decks[d].push(copy(o)); })}>Bring back</button></div>; })}</div>); }
  for (const k of Object.keys(LIST) as ('groups' | 'tracks' | 'spaces' | 'stocks')[]) { const q = p.lists[k]; if (q.set.length) rows.push(<div><h3>{LIST[k]}</h3>{(q.set as any[]).map((x) => { const o = (def[k] as any[]).find((z) => z.id === x.id); return <div class="crow"><span class="t"><b>{x.name}</b><small>{says(o, x)}</small></span>{o && <button onClick={() => edit((y) => { (y as any)[k] = (y[k] as any[]).map((z) => (z.id === x.id ? copy(o) : z)); })}>Undo</button>}</div>; })}</div>); }
  if (p.tables) rows.push(<div><h3>Rent by number owned</h3><div class="crow"><span class="t"><b>Changed</b></span><button onClick={() => edit((y) => { y.tables = copy(def.tables); })}>Undo</button></div></div>);
  return <div class="page changes"><p class="hint">Everything that is different from the built-in version (your save from May 2026). Your changes stay when the game is updated.</p>{rows.length ? rows : <p class="hint big">Nothing changed so far.</p>}</div>;
}

function Versions({ s, load, c }: { s: Server; load: (c: Content, what: string) => void; c: Content }) {
  const file = useRef<HTMLInputElement>(null), [err, setErr] = useState('');
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 1)], { type: 'application/json' })); a.download = `insane-content-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  return <div class="page"><div class="row wrap"><button onClick={download}>Download everything as a file</button><button onClick={() => file.current!.click()}>Load a file</button><input ref={file} type="file" accept=".json" hidden onChange={async (e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; try { const x = JSON.parse(await f.text()); if (!x.decks || !x.spaces || !x.rules) throw 0; setErr(''); load(x, `file ${f.name}`); } catch { setErr('This is not a file from this page.'); } }} /><button onClick={() => load(copy(s.def), 'the original version')}>Back to the original version</button></div>
    {err && <p class="note">{err}</p>}
    <h3>Saved versions</h3><p class="hint">Loading a version only puts it into the editor. It counts once you save.</p>
    <div class="rows">{s.versions.length ? s.versions.map((v) => <div class="crow"><span class="t"><b>Version {v.rev}</b><small>{new Date(v.at).toLocaleString()}{v.note ? `: ${v.note}` : ''}</small></span><button onClick={async () => { const r = await api<{ content: Content }>(`version/${v.rev}`); load(r.content, `version ${v.rev}`); }}>Load</button></div>) : <p class="hint">Nothing saved yet.</p>}</div></div>;
}

// ---------------------------------------------------------------- the page
function Admin() {
  const [s, setS] = useState<Server | null>(null), [c, setC] = useState<Content | null>(null), [tab, setTab] = useState<Tab>('cards'), [err, setErr] = useState(''), [said, setSaid] = useState(''), [note, setNote] = useState(''), [live, setLive] = useState(false), [go, setGo] = useState<{ deck: DeckId; id: string } | null>(null), [typed, setTyped] = useState('');
  const past = useRef<Content[]>([]);
  const enter = async () => { try { const r = await api<Server>('content'); setS(r); setC(r.content); setErr(''); try { sessionStorage.setItem('admin', code); } catch { /* private window */ } } catch (e: any) { if (code) setErr(e.message); } };
  useEffect(() => { if (code) void enter(); }, []);
  const dirty = !!s && !!c && !same({ ...s.content, rev: 0 }, { ...c, rev: 0 });
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f); }, [dirty]);
  if (!s || !c) return <main class="home"><form class="sheet" onSubmit={(e) => { e.preventDefault(); code = typed.trim(); void enter(); }}><Logo sub="behind the scenes" /><label class="field">Admin code<input type="password" autofocus value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></label>{err && <p class="note">{err}</p>}<button class="opt go big"><span class="label">Open</span></button><p class="hint">Without a code of your own, the server prints one in its log when it starts.</p></form></main>;
  const edit: Props['edit'] = (f) => { past.current = [...past.current.slice(-60), c]; const n = copy(c); f(n); setC(n); setSaid(''); };
  const load = (x: Content, what: string) => { past.current.push(c); setC({ ...copy(s.def), ...x }); setSaid(`Loaded: ${what}. Save to use it.`); };
  const save = async () => {
    const bad = problems(c);
    if (bad.length) { setErr(bad.slice(0, 4).join('. ')); return; }
    try { const r = await api<{ content: Content; versions: Server['versions'] }>('content', { content: c, note, live }); setS({ ...s, ...r }); setC(r.content); setErr(''); setNote(''); setSaid(live && s.games.length ? 'Saved. Running games switch at the start of the next turn.' : 'Saved. New games use it.'); } catch (e: any) { setErr(e.message); }
  };
  const props = { c, def: s.def, saved: s.content, edit };
  return <div class="admin">
    <header class="top"><b class="mark">INSANE</b><nav>{TABS.map(([k, t]) => <button class={tab === k ? 'on' : ''} onClick={() => { setTab(k); setGo(null); }}>{t}</button>)}</nav><i class="grow" /><a href="/">To the game</a></header>
    <main>{tab === 'cards' && <Cards key={go?.id ?? ''} {...props} go={go} />}{tab === 'prices' && <Prices {...props} />}{tab === 'board' && <Board {...props} />}{tab === 'rules' && <div class="page"><p class="hint">The standard for new tables. Hosts can still change every rule for one game.</p><RuleForm rules={c.rules} base={s.def.rules} set={(k, v) => edit((y) => { y.rules[k] = v; })} /></div>}{tab === 'pieces' && <Pieces api={api} />}{tab === 'sounds' && <Sounds {...props} />}{tab === 'stocks' && <Stocks {...props} />}{tab === 'changes' && <Changes {...props} open={(deck, id) => { setGo({ deck, id }); setTab('cards'); }} />}{tab === 'versions' && <Versions s={s} c={c} load={load} />}</main>
    <footer class="savebar">{err ? <p class="note">{err}</p> : <p>{said || (dirty ? 'You have unsaved changes.' : 'Everything is saved.')}</p>}<i class="grow" />
      <button disabled={!past.current.length} onClick={() => { setC(past.current.pop()!); setSaid(''); }}>Undo</button>
      <input value={note} placeholder="Note for this version" maxLength={120} onInput={(e) => setNote(e.currentTarget.value)} />
      {s.games.length > 0 && <label class="chip"><input type="checkbox" checked={live} onChange={(e) => setLive(e.currentTarget.checked)} />also in running games ({s.games.map((g) => g.code).join(', ')})</label>}
      <button class="opt go" disabled={!dirty} onClick={() => void save()}>Save</button></footer>
  </div>;
}
void usd;
render(<><Sprites /><Admin /></>, document.getElementById('app')!);
