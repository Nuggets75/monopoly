import type { Content, Space, Track } from '../shared/types.ts';

/** the first board is SIZE wide. The second one gets as big as its spaces need, so that they are as large as on the first */
export const SIZE = 1800, GAP = 132;
export interface Rect { x: number; y: number; w: number; h: number }
export interface Cell { key: string; space: Space; track: Track; board: number; ring: number; x: number; y: number; w: number; h: number; r: number; side: number; corner: boolean; station: boolean; /** a transit station that leads outwards from here */ inner: boolean }
export interface Ring { track: Track; x: number; size: number; d: number; band: number }
export interface Geo { cells: Cell[]; at: Map<string, Cell>; bySpace: Map<string, Cell[]>; rings: Ring[][]; /** the empty middle of each board, from the edge of the board */ hole: { x: number; size: number }[]; /** where the boards lie */ boards: Rect[]; /** the board for discard piles and Global Events */ mat: Rect; width: number; height: number }

export function geometry(c: Content): Geo {
  const spaces = new Map(c.spaces.map((x) => [x.id, x]));
  const g: Geo = { cells: [], at: new Map(), bySpace: new Map(), rings: [[], []], hole: [], boards: [], mat: { x: 0, y: 0, w: 0, h: 0 }, width: 0, height: 0 };
  const count = new Map<string, number>();
  for (const t of c.tracks) for (const id of t.spaces) count.set(id, (count.get(id) ?? 0) + 1);
  let full = SIZE, wide = 93;
  for (const board of [0, 1]) {
    const l = c.tracks.filter((t) => t.board === board).sort((a, b) => a.ring - b.ring);
    const small = board === 1 && g.rings[0].length > 0, d = small ? g.rings[0][0].d : l.length >= 3 ? 181 : l.length === 2 ? 266 : 300, band = small ? g.rings[0][0].band : l.length >= 3 ? 17 : 19;
    if (small) full = Math.max(2 * l.length * (d + band) + 260, ...l.map((t, i) => 2 * i * (d + band) + 2 * band + 2 * d + (t.spaces.length / 4 - 1) * wide * (i ? 0.95 : 1)));
    g.boards.push({ x: board * (SIZE + GAP), y: 0, w: l.length ? full : 0, h: l.length ? full : 0 });
    if (!l.length) { g.hole.push({ x: 0, size: 0 }); continue; }
    let x = band;
    for (const t of l) {
      const size = full - 2 * x, n = Math.max(1, t.spaces.length / 4), cw = (size - 2 * d) / Math.max(1, n - 1), x1 = x + size, off = board * (SIZE + GAP);
      if (!board && !g.rings[0].length) wide = cw;
      g.rings[board].push({ track: t, x, size, d, band });
      t.spaces.forEach((id, i) => {
        const space = spaces.get(id);
        if (!space) return;
        const side = Math.floor(i / n), j = i % n, corner = j === 0, along = d + (j - 0.5) * cw, mid = d / 2;
        const p = corner ? [[x1 - mid, x1 - mid], [x + mid, x1 - mid], [x + mid, x + mid], [x1 - mid, x + mid]][side]
          : [[x1 - along, x1 - mid], [x + mid, x1 - along], [x + along, x + mid], [x1 - mid, x + along]][side];
        const cell: Cell = { key: `${t.id}:${id}`, space, track: t, board, ring: t.ring, x: p[0] + off, y: p[1], w: corner ? d : cw, h: d, r: side * 90, side, corner, station: (count.get(id) ?? 1) > 1, inner: false };
        g.cells.push(cell);
        g.at.set(cell.key, cell);
        const o = g.bySpace.get(id) ?? [];
        cell.inner = o.length > 0;
        o.push(cell);
        g.bySpace.set(id, o);
      });
      x += d + band;
    }
    g.hole.push({ x, size: full - 2 * x });
  }
  const b = g.boards[1], y = b.h ? b.h + GAP : 0, w = Math.max(1180, b.w);
  g.mat = { x: SIZE + GAP, y, w, h: Math.max(400, Math.min(470, SIZE - y)) };
  g.width = g.mat.x + w;
  g.height = Math.max(SIZE, y + g.mat.h);
  return g;
}

/** where piece number i of n stands on a space, and how big its base may be */
export function spot(cell: Cell, i: number, n: number): { x: number; y: number; s: number } {
  const h = cell.h * (cell.corner ? 0.86 : 0.7), w = cell.w * (cell.corner ? 0.86 : 0.94), top = cell.corner ? -h / 2 : -cell.h / 2 + cell.h * 0.2, big = cell.h * 0.222;
  let best = { s: 0, c: 1, r: 1 };
  for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c), s = Math.min(big, w / c / 2.1, h / r / 2.1); if (s > best.s + 0.01) best = { s, c, r }; }
  const row = Math.floor(i / best.c), inRow = Math.min(best.c, n - row * best.c), step = Math.min(w / best.c, best.s * 2.5), down = Math.min(h / best.r, best.s * 2.5);
  const lx = ((i % best.c) - (inRow - 1) / 2) * step, ly = top + h / 2 + (row - (best.r - 1) / 2) * down, a = cell.r * Math.PI / 180;
  return { x: cell.x + lx * Math.cos(a) - ly * Math.sin(a), y: cell.y + lx * Math.sin(a) + ly * Math.cos(a), s: best.s };
}
