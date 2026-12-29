/** The eraser: whatever it touched is gone, everything else is still there. npm run test:ink */
import { cut, points } from '../shared/ink.ts';

let bad = 0;
const ok = (name: string, x: boolean, info: unknown = '') => { console.log(`${x ? 'ok  ' : 'FAIL'} ${name}${x ? '' : ' ' + JSON.stringify(info)}`); if (!x) bad++; };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
ok('a line far away is not touched', cut([0, 0, 100, 0], [0, 50, 100, 50], 20) === null);
ok('through the middle: two parts', eq(cut([0, 0, 100, 0], [50, -40, 50, 40], 10), [[0, 0, 40, 0], [60, 0, 100, 0]]), cut([0, 0, 100, 0], [50, -40, 50, 40], 10));
ok('one press of the eraser is a disc', eq(cut([0, 0, 100, 0], [50, 0], 10), [[0, 0, 40, 0], [60, 0, 100, 0]]), cut([0, 0, 100, 0], [50, 0], 10));
ok('along the line: nothing is left', eq(cut([0, 0, 50, 0, 100, 0], [-5, 0, 105, 0], 10), []));
ok('one end', eq(cut([0, 0, 50, 0, 100, 0], [100, 0], 10), [[0, 0, 50, 0, 90, 0]]));
ok('a dot', eq(cut([5, 5], [0, 0], 10), []) && cut([50, 5], [0, 0], 10) === null && eq(cut([5, 5, 5, 5], [0, 0], 10), []));
ok('points: only numbers that are on the table', eq(points([1, 2, 'x', 3, 4, null, 5.26, 6, 1e9, 1, 7], 99), [1, 2, 5.5, 6]) && eq(points(null, 9), []));
// chance: every spot of the line is tried, was it touched and is it still there?
const near = (x: number, y: number, p: number[]) => { let m = Infinity; for (let i = 0; i < Math.max(2, p.length - 2); i += 2) { const ax = p[i], ay = p[i + 1], dx = (p[i + 2] ?? ax) - ax, dy = (p[i + 3] ?? ay) - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / n)) : 0; m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy)); } return m; };
let seed = 7, wrong = 0, tried = 0, first: unknown = '';
const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
for (let k = 0; k < 4000; k++) {
  const walk = (n: number) => { const l = [rnd(300), rnd(300)]; for (let i = 1; i < n; i++) l.push(l[l.length - 2] + rnd(81) - 40, l[l.length - 2] + rnd(81) - 40); return l; };
  const l = walk(2 + rnd(9)), e = walk(1 + rnd(5)), r = 5 + rnd(40), left = cut(l, e, r) ?? [l];
  for (let i = 0; i + 3 < l.length; i += 2) for (let t = 0; t <= 1; t += 0.1) {
    const x = l[i] + (l[i + 2] - l[i]) * t, y = l[i + 1] + (l[i + 3] - l[i + 1]) * t, d = near(x, y, e), there = left.some((q) => near(x, y, q) < 0.8);
    tried++;
    // a spot that was wiped can lie on another part of the same line, and rests shorter than 2 are dropped
    if ((d > r + 3 && !there) || (d < r - 3 && left.some((q) => { for (let j = 0; j < q.length; j += 2) if (near(q[j], q[j + 1], e) < r - 1.2) return true; return false; }))) { wrong++; first ||= { l, e, r, x, y, d }; }
  }
}
ok(`${tried} spots after 4000 strokes of the eraser`, !wrong, first);
const big = Array.from({ length: 6000 }, (_, i) => (i % 2 ? Math.sin(i) * 300 : i / 3)), path = Array.from({ length: 128 }, (_, i) => (i % 2 ? Math.cos(i) * 300 : i * 15)), t0 = performance.now();
for (let i = 0; i < 13; i++) cut(big, path, 60);
ok(`a full table is erased in ${Math.round(performance.now() - t0)} ms`, performance.now() - t0 < 400);
console.log(bad ? `${bad} wrong` : 'all fine');
process.exit(bad ? 1 : 0);
