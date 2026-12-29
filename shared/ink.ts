/** Lines that are drawn on the table around the boards. Points are x, y, x, y in the measure of the table */
export interface Line { id: string; /** who drew it */ p: string; c: string; w: number; pts: number[] }
/** how far from the first board one can draw */
export const FAR = 4200;
/** all lines together: numbers and pieces. The oldest go first when there are more */
export const MOST = 80000, LINES = 3000;

const round = (n: number) => Math.round(n * 2) / 2;
/** points as they came from a browser, without anything that is not a point */
export function points(l: unknown, max: number): number[] {
  if (!Array.isArray(l)) return [];
  const out: number[] = [];
  for (let i = 0; i + 1 < l.length && out.length < max; i += 2) {
    const x = l[i], y = l[i + 1];
    if (typeof x === 'number' && typeof y === 'number' && Math.abs(x) <= FAR + 1800 && Math.abs(y) <= FAR + 1800) out.push(round(x), round(y));
  }
  return out;
}

type Span = [number, number];
/** which part of p + t * d (t from 0 to 1) is closer than r to a point */
function disc(px: number, py: number, dx: number, dy: number, cx: number, cy: number, r: number): Span | null {
  const fx = px - cx, fy = py - cy, a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
  if (a < 1e-9) return c < 0 ? [0, 1] : null;
  const q = b * b - 4 * a * c;
  if (q <= 0) return null;
  const s = Math.sqrt(q), t0 = Math.max(0, (-b - s) / (2 * a)), t1 = Math.min(1, (-b + s) / (2 * a));
  return t0 < t1 ? [t0, t1] : null;
}
/** the same for everything that a disc touches on its way from a to b. This shape has no dents, so it is always one part */
function sweep(px: number, py: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number, r: number): Span | null {
  if (Math.max(px, px + dx) < Math.min(ax, bx) - r || Math.min(px, px + dx) > Math.max(ax, bx) + r || Math.max(py, py + dy) < Math.min(ay, by) - r || Math.min(py, py + dy) > Math.max(ay, by) + r) return null;
  let lo = 2, hi = -1;
  const add = (s: Span | null) => { if (s) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]); } };
  add(disc(px, py, dx, dy, ax, ay, r));
  const ux = bx - ax, uy = by - ay, n = Math.hypot(ux, uy);
  if (n > 1e-6) {
    add(disc(px, py, dx, dy, bx, by, r));
    // the strip between the two discs: along it from 0 to n, across it from -r to r
    let t0 = 0, t1 = 1;
    for (const [o, d, from, to] of [[((px - ax) * ux + (py - ay) * uy) / n, (dx * ux + dy * uy) / n, 0, n], [((px - ax) * -uy + (py - ay) * ux) / n, (dx * -uy + dy * ux) / n, -r, r]]) {
      if (Math.abs(d) < 1e-9) { if (o <= from || o >= to) t1 = -1; continue; }
      const a = (from - o) / d, b = (to - o) / d;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 < t1) add([t0, t1]);
  }
  return hi > lo ? [lo, hi] : null;
}
/** what is left of a line after an eraser of radius r went along a path. null: it was not touched */
export function cut(l: number[], path: number[], r: number): number[][] | null {
  if (path.length < 2 || l.length < 2) return null;
  const box = (q: number[]) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let i = 0; i < q.length; i += 2) { a = Math.min(a, q[i]); b = Math.max(b, q[i]); c = Math.min(c, q[i + 1]); d = Math.max(d, q[i + 1]); } return [a, b, c, d]; };
  const [a, b, c, d] = box(l), [e, f, g, h] = box(path);
  if (a > f + r || b < e - r || c > h + r || d < g - r) return null;
  const hits = (px: number, py: number, dx: number, dy: number): Span[] => {
    const out: Span[] = [];
    for (let i = 0; i < Math.max(2, path.length - 2); i += 2) { const s = sweep(px, py, dx, dy, path[i], path[i + 1], path[i + 2] ?? path[i], path[i + 3] ?? path[i + 1], r); if (s) out.push(s); }
    return out.sort((x, y) => x[0] - y[0]);
  };
  if (l.length < 4) return hits(l[0], l[1], 0, 0).length ? [] : null;
  const left: number[][] = [];
  let now: number[] = [], touched = false;
  const flush = () => { if (now.length >= 4) { let n = 0; for (let i = 2; i < now.length; i += 2) n += Math.hypot(now[i] - now[i - 2], now[i + 1] - now[i - 1]); if (n > 2) left.push(now); } now = []; };
  for (let i = 0; i + 3 < l.length; i += 2) {
    const px = l[i], py = l[i + 1], dx = l[i + 2] - px, dy = l[i + 3] - py, gone = hits(px, py, dx, dy);
    if (gone.length) touched = true;
    const keep = (s: number, t: number) => { if (t - s < 1e-6) return; if (s > 0) flush(); if (!now.length) now.push(round(px + dx * s), round(py + dy * s)); now.push(round(px + dx * t), round(py + dy * t)); if (t < 1) flush(); };
    let at = 0;
    for (const [s, t] of gone) { if (s > at) keep(at, s); at = Math.max(at, t); }
    if (at < 1) keep(at, 1); else flush();
  }
  flush();
  return touched ? left : null;
}
