/** The camera above the table. The board (SVG) and the pieces (WebGL) are both drawn from these numbers. */
export interface Cam { /** the point of the table that is looked at */ x: number; y: number; /** size */ k: number; /** turned, in degrees */ r: number; /** tilted, in degrees */ t: number; /** shift on the screen */ ox: number; oy: number }
export const DEPTH = 2100;
const D = Math.PI / 180;

export const css = (c: Cam, w: number, h: number) => `translate(${w / 2 + c.ox}px, ${h / 2 + c.oy}px) perspective(${DEPTH}px) rotateX(${c.t}deg) scale(${c.k}) rotate(${c.r}deg) translate(${-c.x}px, ${-c.y}px)`;

export function project(c: Cam, w: number, h: number, x: number, y: number): [number, number] {
  const a = c.r * D, dx = (x - c.x) * c.k, dy = (y - c.y) * c.k, px = dx * Math.cos(a) - dy * Math.sin(a), py = dx * Math.sin(a) + dy * Math.cos(a), f = DEPTH / (DEPTH - py * Math.sin(c.t * D));
  return [w / 2 + c.ox + px * f, h / 2 + c.oy + py * Math.cos(c.t * D) * f];
}
export function unproject(c: Cam, w: number, h: number, sx: number, sy: number): [number, number] {
  const a = -c.r * D, u = sx - w / 2 - c.ox, v = sy - h / 2 - c.oy, t = c.t * D, py = v * DEPTH / (DEPTH * Math.cos(t) + v * Math.sin(t)), px = u * (DEPTH - py * Math.sin(t)) / DEPTH;
  return [c.x + (px * Math.cos(a) - py * Math.sin(a)) / c.k, c.y + (px * Math.sin(a) + py * Math.cos(a)) / c.k];
}
/** shows a rectangle of the table as large as possible */
export function fit(x: number, y: number, bw: number, bh: number, r: number, t: number, w: number, h: number, pad: number, foot: number, /** room that is kept free above */ head = 0, /** goes this far to the left if there is room */ left = 0): Cam {
  const c: Cam = { x: x + bw / 2, y: y + bh / 2, k: 1, r, t, ox: 0, oy: 0 }, corners: [number, number][] = [[x, y], [x + bw, y], [x, y + bh], [x + bw, y + bh]];
  const box = () => { const l = corners.map(([a, b]) => project(c, w, h, a, b)), X = l.map((q) => q[0]), Y = l.map((q) => q[1]); return [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)]; };
  let lo = 0.02, hi = 4;
  for (let i = 0; i < 26; i++) { c.k = (lo + hi) / 2; const [a, b, p, q] = box(); if (Math.max(b - a) > w - 2 * pad || q - p > h - 2 * pad - foot - head || c.k * Math.max(bw, bh) * 0.75 * Math.sin(t * D) > DEPTH * 0.8) hi = c.k; else lo = c.k; }
  c.k = lo;
  const [a, b, p, q] = box();
  c.ox = w / 2 - (a + b) / 2 - Math.min(left, Math.max(0, (w - 2 * pad - (b - a)) / 2));
  c.oy = head + (h - foot - head) / 2 - (p + q) / 2;
  return c;
}
export const mix = (a: Cam, b: Cam, f: number): Cam => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * f), r: a.r + (b.r - a.r) * f, t: a.t + (b.t - a.t) * f, ox: a.ox + (b.ox - a.ox) * f, oy: a.oy + (b.oy - a.oy) * f });
