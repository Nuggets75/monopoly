import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { picture } from './decks.ts';

export type DieColor = 'white' | 'red' | 'blue';
export interface DieSpec { v: string; color: DieColor; speed?: boolean }
export const PLASTIC: Record<DieColor, { body: string; ink: string }> = { white: { body: '#f4f1e8', ink: '#141414' }, red: { body: '#c4151c', ink: '#fff' }, blue: { body: '#1b55c4', ink: '#fff' } };

// ---------------------------------------------------------------- the faces
const PIPS: Record<string, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const PX = 256;
const sheet = (paint: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = c.height = PX; paint(c.getContext('2d')!); return new T.CanvasTexture(c); };
const pips = (v: string, f: (x: number, y: number) => void) => { for (const i of PIPS[v] ?? []) f(PX / 2 + ((i % 3) - 1) * 62, PX / 2 + (Math.floor(i / 3) - 1) * 62); };
const faces = new Map<string, T.Material>();
function face(v: string, color: DieColor, ready: () => void): T.Material {
  let m = faces.get(v + color) as T.MeshPhysicalMaterial | undefined;
  if (m) return m;
  const { body, ink } = PLASTIC[color];
  const map = sheet((g) => {
    g.fillStyle = body; g.fillRect(0, 0, PX, PX);
    g.fillStyle = ink;
    pips(v, (x, y) => { g.beginPath(); g.arc(x, y, 25, 0, 7); g.fill(); });
  });
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  // the pips are drilled into the plastic
  const bump = sheet((g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, PX, PX); pips(v, (x, y) => { const r = g.createRadialGradient(x, y, 4, x, y, 28); r.addColorStop(0, '#000'); r.addColorStop(0.75, '#555'); r.addColorStop(1, '#fff'); g.fillStyle = r; g.beginPath(); g.arc(x, y, 28, 0, 7); g.fill(); }); });
  // a dull body under a thin clear coat: bright edges, but the lamp never washes out the pips
  m = new T.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 2.4, roughness: 0.62, specularIntensity: 0.06, clearcoat: 0.4, clearcoatRoughness: 0.06, envMapIntensity: 0.62 });
  faces.set(v + color, m);
  if (v === 'B' || v === 'M') void picture(v === 'B' ? 'bus' : 'run', ink, body).then((i) => { const c = map.image as HTMLCanvasElement; c.getContext('2d')!.drawImage(i, 22, 22, 212, 212); map.needsUpdate = true; ready(); }, () => {});
  return m;
}
// the sides of a cube in the order of three.js: right, left, back, front, top, bottom
const SIDE = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => new T.Vector3(x, y, z));
const NORMAL = ['3', '4', '2', '5', '1', '6'], SPEED = ['3', 'M', '2', 'B', '1', 'M'];

// ---------------------------------------------------------------- the throw
interface Body { p: T.Vector3; v: T.Vector3; q: T.Quaternion; w: T.Vector3; path: number[] }
const STEP = 1 / 240, G = 52, R = 0.13, CORNER = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new T.Vector3(x, y, z).multiplyScalar(0.5 - R))));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** cubes with an edge of 1 fall onto a table at z = 0 and tumble until they lie still. The way of each is kept, seven numbers per step */
function tumble(n: number): { l: Body[]; steps: number; far: number } {
  const l: Body[] = Array.from({ length: n }, (_, i) => ({ p: new T.Vector3(rnd(-0.3, 0.3) - (i % 2) * 0.9, (i - (n - 1) / 2) * 1.25 + rnd(-0.2, 0.2), rnd(2.2, 3.4)), v: new T.Vector3(rnd(9, 12.5), rnd(-1.6, 1.6), rnd(-3, 1)), q: new T.Quaternion().random(), w: new T.Vector3(rnd(-9, 9), rnd(10, 22), rnd(-8, 8)), path: [] }));
  const r = new T.Vector3(), u = new T.Vector3(), t = new T.Vector3(), x = new T.Vector3(), dq = new T.Quaternion();
  /** a push j along d at the place r from the middle. A cube turns equally easily around every axis: 1 / I = 6 */
  const push = (b: Body, d: T.Vector3, j: number) => { b.v.addScaledVector(d, j); b.w.addScaledVector(x.crossVectors(r, d), 6 * j); };
  const up = new T.Vector3(0, 0, 1);
  let quiet = 0, steps = 0;
  for (; steps < 240 * 2.6 && quiet < 14; steps++) {
    let speed = 0;
    for (const b of l) {
      b.v.z -= G * STEP;
      for (let k = 0; k < 3; k++) for (const c of CORNER) {
        r.copy(c).applyQuaternion(b.q); r.z -= R;
        const deep = -(b.p.z + r.z);
        if (deep < 0) continue;
        u.crossVectors(b.w, r).add(b.v);
        if (u.z < 0) {
          x.crossVectors(r, up);
          const j = -(1 + (u.z < -2.2 && !k ? 0.42 : 0)) * u.z / (1 + 6 * x.lengthSq());
          push(b, up, j);
          t.set(u.x, u.y, 0);
          const s = t.length();
          if (s > 1e-4) { t.divideScalar(-s); x.crossVectors(r, t); push(b, t, Math.min(0.3 * j, s / (1 + 6 * x.lengthSq()))); }
        }
        if (deep > 0.004) b.p.z += (deep - 0.004) * 0.12;
      }
    }
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
      const a = l[i], b = l[k], d = u.subVectors(b.p, a.p), s = d.length();
      if (s > 1.32 || s < 1e-4) continue;
      d.divideScalar(s);
      const rel = t.subVectors(b.v, a.v).dot(d);
      if (rel < 0) { a.v.addScaledVector(d, rel * 0.65); b.v.addScaledVector(d, -rel * 0.65); a.w.add(x.set(rnd(-2, 2), rnd(-2, 2), rnd(-2, 2))); }
      const gap = (1.32 - s) * 0.1; a.p.x -= d.x * gap; a.p.y -= d.y * gap; b.p.x += d.x * gap; b.p.y += d.y * gap;
    }
    for (const b of l) {
      b.v.multiplyScalar(0.9992); b.w.multiplyScalar(0.9975);
      b.p.addScaledVector(b.v, STEP);
      const w = b.w.length();
      if (w > 1e-5) b.q.premultiply(dq.setFromAxisAngle(x.copy(b.w).divideScalar(w), w * STEP)).normalize();
      b.path.push(b.p.x, b.p.y, b.p.z, b.q.x, b.q.y, b.q.z, b.q.w);
      speed = Math.max(speed, b.v.lengthSq() + b.w.lengthSq() * 0.2, b.p.z > 0.56 ? 1 : 0);
    }
    quiet = speed < 0.05 ? quiet + 1 : 0;
  }
  let far = 0;
  for (const a of l) for (const b of l) far = Math.max(far, a.p.distanceTo(b.p));
  return { l, steps, far };
}

/** dice that are thrown onto the board and stay there until they are picked up */
export class Dice {
  readonly group = new T.Group();
  private cubes: { m: T.Mesh; path: number[]; turn: T.Quaternion }[] = [];
  private steps = 1; private t0 = 0; private ms = 0; private size = 1; private gone = 0;
  private geo = new RoundedBoxGeometry(1, 1, 1, 6, R + 0.01);
  private up = new T.Vector3(0.3, 0.2, 1).normalize(); private a = new T.Quaternion(); private b = new T.Quaternion();
  /** they jump a little, as if in the hand */
  shaking = false;
  constructor(private ready: () => void) {}
  /** x, y: where they shall end up. from: the direction the hand comes from, in radians. still: a die that stays on the table */
  throw(l: DieSpec[], x: number, y: number, size: number, from: number, ms: number, still?: DieSpec) {
    this.clear(); this.shaking = false;
    if (!l.length) return;
    // some throws end with a die far away or take too long: the best of a few counts
    let best = tumble(l.length), score = Infinity;
    for (let i = 0; i < 10; i++) { const c = i ? tumble(l.length) : best, s = Math.max(0, c.far - 1.5 - l.length * 0.42) * 3 + Math.max(0, c.steps / 240 - 1.7) * 4 + Math.max(0, 0.95 - c.steps / 240) * 3 + c.l.filter((b) => Math.abs(b.p.z - 0.5) > 0.03).length * 50; if (s < score) { score = s; best = c; } if (!score) break; }
    const mid = best.l.reduce((a, b) => a.add(b.p), new T.Vector3()).divideScalar(l.length);
    this.steps = best.steps; this.ms = ms; this.t0 = performance.now(); this.size = size; this.gone = 0;
    this.group.position.set(x, -y, 0);
    this.group.rotation.z = from + Math.PI;
    this.group.scale.setScalar(size);
    const put = (d: DieSpec, path: number[], up: number) => {
      const set = d.speed ? SPEED : NORMAL, want = Math.max(0, set.indexOf(d.v)), m = new T.Mesh(this.geo, set.map((v) => face(v, d.color, this.ready)));
      m.castShadow = m.receiveShadow = true;
      // the cube is turned inside its own shape so that the right number ends on top. Its way stays the same
      this.cubes.push({ m, path, turn: new T.Quaternion().setFromUnitVectors(SIDE[want], SIDE[up]) });
      this.group.add(m);
    };
    best.l.forEach((b, i) => {
      const up = SIDE.reduce((k, s, j) => (this.high(s, b.q) > this.high(SIDE[k], b.q) ? j : k), 0);
      for (let k = 0; k < b.path.length; k += 7) { b.path[k] -= mid.x; b.path[k + 1] -= mid.y; }
      put(l[i], b.path, up);
    });
    if (still) {
      // it lies where the others never come near it
      let at = [0, 2], far = -1;
      for (let a = 0; a < 24; a++) {
        const p = [Math.cos(a * Math.PI / 12) * 2, Math.sin(a * Math.PI / 12) * 2];
        let n = 9;
        for (const b of best.l) for (let k = 0; k < b.path.length; k += 7 * 6) if (b.path[k + 2] < 1.8) n = Math.min(n, Math.hypot(b.path[k] - p[0], b.path[k + 1] - p[1]));
        if (n > far) { far = n; at = p; }
      }
      const q = new T.Quaternion().setFromAxisAngle(SIDE[4], -this.group.rotation.z + (Math.random() - 0.5) * 0.8), one = [at[0], at[1], 0.5, q.x, q.y, q.z, q.w], path: number[] = [];
      for (let k = 0; k < this.steps; k++) path.push(...one);
      put(still, path, 4);
    }
  }
  /** how far below the middle the last die ends up, seen by somebody who has turned the table by r */
  low(r: number): number {
    const g = this.group.rotation.z, c = Math.cos(g), s = Math.sin(g);
    return this.cubes.reduce((m, q) => { const x = q.path.at(-7)!, y = q.path.at(-6)!; return Math.max(m, ((x * c - y * s) * Math.sin(r) - (x * s + y * c) * Math.cos(r)) * this.size); }, 0);
  }
  private high(s: T.Vector3, q: T.Quaternion) { return new T.Vector3().copy(s).applyQuaternion(q).z; }
  pickUp() { if (this.cubes.length && !this.gone) this.gone = performance.now(); }
  clear() { for (const c of this.cubes) this.group.remove(c.m); this.cubes = []; }
  /** moves the dice, true while there is something to move */
  frame(t: number): boolean {
    if (!this.cubes.length) return false;
    const f = this.ms ? Math.min(1, (t - this.t0) / this.ms) : 1, at = f * (this.steps - 1), i = Math.min(this.steps - 1, Math.floor(at)), k = Math.min(this.steps - 1, i + 1), u = at - i, out = this.gone ? Math.min(1, (t - this.gone) / 220) : 0;
    if (out >= 1) { this.clear(); return false; }
    this.group.scale.setScalar(this.size * Math.min(1, 0.4 + (this.ms ? (t - this.t0) / 90 : 1)) * (1 - out * 0.6));
    this.group.position.z = out * 160;
    this.cubes.forEach((c, n) => {
      const p = c.path, a = i * 7, b = k * 7;
      c.m.position.set(p[a] + (p[b] - p[a]) * u, p[a + 1] + (p[b + 1] - p[a + 1]) * u, p[a + 2] + (p[b + 2] - p[a + 2]) * u);
      c.m.quaternion.copy(this.a.fromArray(p, a + 3)).slerp(this.b.fromArray(p, b + 3), u).multiply(c.turn);
      if (this.shaking && f >= 1) { const w = t / 95 + n * 2.1; c.m.position.z += 0.34 * Math.abs(Math.sin(w)); c.m.quaternion.premultiply(this.a.setFromAxisAngle(this.up, Math.sin(w * 0.7) * 0.16)); }
    });
    return f < 1 || !!this.gone || this.shaking;
  }
}
