import type { Card, Content, DeckId, Rules } from './types.ts';

/** what the host changes for one game */
export interface LobbyOpts { rules: Rules; off: string[] }

export function withOpts(c: Content, o: LobbyOpts): Content {
  const x = structuredClone(c), off = new Set(o.off);
  for (const [k, v] of Object.entries(o.rules ?? {})) if (k in x.rules && typeof v === typeof x.rules[k]) x.rules[k] = v;
  for (const l of Object.values(x.decks)) for (const k of l) if (off.has(k.id)) k.n = 0;
  return x;
}

// ---------------------------------------------------------------- the admin's changes are kept as differences to the
// built-in content, so an update of the game does not overwrite them and they do not hide its news

type Item = { id: string };
interface ListPatch { set: Item[]; del: string[] }
export interface Patch { name?: string; rules?: Rules; tables?: Content['tables']; lists: Record<string, ListPatch>; decks: Record<string, ListPatch> }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function diffList(a: Item[], b: Item[]): ListPatch {
  const old = new Map(a.map((x) => [x.id, x])), now = new Set(b.map((x) => x.id));
  return { set: b.filter((x) => !same(x, old.get(x.id))), del: a.filter((x) => !now.has(x.id)).map((x) => x.id) };
}
function patchList<T extends Item>(a: T[], p?: ListPatch): T[] {
  if (!p) return a;
  const set = new Map(p.set.map((x) => [x.id, x as T])), del = new Set(p.del);
  const out = a.filter((x) => !del.has(x.id)).map((x) => set.get(x.id) ?? x), have = new Set(out.map((x) => x.id));
  return [...out, ...(p.set as T[]).filter((x) => !have.has(x.id))];
}
const LISTS = ['groups', 'tracks', 'spaces', 'stocks'] as const;

export function diff(def: Content, c: Content): Patch {
  const rules = Object.fromEntries(Object.entries(c.rules).filter(([k, v]) => v !== def.rules[k]));
  return {
    name: c.name !== def.name ? c.name : undefined, rules, tables: same(def.tables, c.tables) ? undefined : c.tables,
    lists: Object.fromEntries(LISTS.map((k) => [k, diffList(def[k], c[k])])),
    decks: Object.fromEntries(Object.keys(def.decks).map((k) => [k, diffList(def.decks[k as DeckId], c.decks[k as DeckId])])),
  };
}
export function patch(def: Content, p: Patch | null): Content {
  const c = structuredClone(def);
  if (!p) return c;
  if (p.name) c.name = p.name;
  Object.assign(c.rules, Object.fromEntries(Object.entries(p.rules ?? {}).filter(([k]) => k in c.rules)));
  if (p.tables) c.tables = { ...c.tables, ...p.tables };
  for (const k of LISTS) (c as any)[k] = patchList((c as any)[k], p.lists?.[k]);
  for (const k of Object.keys(c.decks) as DeckId[]) c.decks[k] = patchList<Card>(c.decks[k], p.decks?.[k]);
  return c;
}

/** problems that would break a game; empty = fine */
export function problems(c: Content): string[] {
  const e: string[] = [];
  const ids = new Set<string>();
  for (const x of c.spaces) {
    if (ids.has(x.id)) e.push(`Two spaces have the id "${x.id}"`);
    ids.add(x.id);
    if (x.type === 'prop') {
      if (!x.rent || x.rent.length !== 7 || x.rent.some((n) => !Number.isFinite(n) || n < 0)) e.push(`${x.name}: seven rents are needed`);
      if (!c.groups.some((g) => g.id === x.group)) e.push(`${x.name}: the color group is missing`);
    }
    if (x.price !== undefined && !(x.price >= 0)) e.push(`${x.name}: the price is not a number`);
  }
  for (const t of c.tracks) {
    if (t.spaces.length % 4) e.push(`${t.name}: the number of spaces has to be a multiple of 4`);
    for (const id of t.spaces) if (!ids.has(id)) e.push(`${t.name}: unknown space "${id}"`);
  }
  const on = new Set(c.tracks.flatMap((t) => t.spaces));
  for (const x of c.spaces) if (!on.has(x.id)) e.push(`${x.name} is on no track`);
  for (const t of c.tracks) if (new Set(t.spaces).size !== t.spaces.length) e.push(`${t.name}: a space is on it twice`);
  if (!c.spaces.some((x) => x.type === 'jail')) e.push('There has to be a jail');
  const cards = new Set<string>();
  for (const [d, l] of Object.entries(c.decks)) for (const k of l) {
    if (!k.id || cards.has(k.id)) e.push(`Deck ${d}: the id "${k.id}" is used twice`);
    cards.add(k.id);
    if (!k.title?.trim()) e.push(`Deck ${d}: a card has no title`);
    if (!Number.isInteger(k.n) || k.n < 0) e.push(`${k.title}: the number of copies is wrong`);
  }
  for (const s of c.stocks) if (s.div.length < s.shares) e.push(`${s.name}: a dividend for every number of shares is needed`);
  return e;
}
