import * as T from 'three';
import { DEPTH, type Cam } from './cam.ts';
import { Dice, type DieSpec } from './dice3d.ts';
import { light, makeRenderer, pieceMesh, pieceShape, shapeNow } from './scene.ts';

export interface Pawn { id: string; token: string; color: string; x: number; y: number; /** radius of the base */ s: number; jail: boolean; on: boolean }
export interface Building { key: string; kind: 'house' | 'hotel' | 'tower' | 'works' | 'station'; x: number; y: number; r: number; s: number; color: string }
/** a deck or a single card: n cards of w x h, the picture lies on top */
export interface Pile { key: string; x: number; y: number; r: number; w: number; h: number; n: number; top: HTMLCanvasElement }
const D = Math.PI / 180, SHEET = 0.3, /** how high a building is held above the board */ HIGH = 70;
interface Man { sig: string; box: T.Group; lean: T.Group; fig: T.Group; ring: T.Group; from: T.Vector3; to: T.Vector3; t0: number; ms: number; high: number; s0: number; s1: number; drop: number }

/** everything that stands on the board, drawn on a transparent layer exactly over the flat board */
export class Table3D {
  private scene = new T.Scene();
  private cam = new T.PerspectiveCamera(30, 1, 50, 9000);
  private tilt = new T.Group();
  private world = new T.Group();
  private lamp: T.DirectionalLight;
  private slant = new T.Matrix4();
  private men = new Map<string, Man>();
  private town = new Map<string, { sig: string; g: T.Group }>();
  private decks = new Map<string, { sig: string; g: T.Group; z: number }>();
  private tops = new Map<HTMLCanvasElement, T.CanvasTexture>();
  private flights: { m: T.Object3D; from: T.Vector3; to: T.Vector3; r: number; back: boolean; t0: number }[] = [];
  private dice = new Dice(() => this.ask());
  /** a building in the hand, and one that was let go and waits for the server */
  private held: { sig: string; g: T.Group; to: T.Vector3; free: boolean; key: string; t: number } | null = null;
  private put: { g: T.Group; key: string; t0: number; from: number } | null = null;
  private falls: { g: T.Group; t0: number }[] = [];
  private edge: T.MeshStandardMaterial[] | null = null;
  private now: Cam = { x: 0, y: 0, k: 1, r: 0, t: 0, ox: 0, oy: 0 };
  private w = 1; private h = 1; private asked = false; private mats = new Map<string, T.Material>();
  private constructor(private r: T.WebGLRenderer) {
    this.lamp = light(this.scene, r);
    this.scene.remove(this.lamp);
    this.scene.add(this.tilt);
    this.tilt.add(this.lamp, this.lamp.target, this.world);
    this.world.add(this.dice.group);
    this.lamp.position.set(-620, 760, 1500);
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.normalBias = 0.6;
    this.lamp.shadow.bias = -0.0004;
    this.lamp.shadow.radius = 3;
    const floor = new T.Mesh(new T.PlaneGeometry(9000, 9000), new T.ShadowMaterial({ opacity: 0.44, depthWrite: false }));
    floor.receiveShadow = true;
    this.tilt.add(floor);
  }
  static make(canvas: HTMLCanvasElement): Table3D | null { const r = makeRenderer(canvas); return r ? new Table3D(r) : null; }
  stop() { this.r.dispose(); this.r.forceContextLoss(); }

  size(w: number, h: number) {
    this.w = w; this.h = h;
    this.r.setPixelRatio(Math.min(2, devicePixelRatio));
    this.r.setSize(w, h, false);
    this.cam.fov = 2 * Math.atan(h / 2 / DEPTH) / D;
    this.cam.aspect = w / h;
    this.cam.position.z = DEPTH;
    const q = Math.max(w, h) * 0.95, c = this.lamp.shadow.camera;
    Object.assign(c, { left: -q, right: q, top: q, bottom: -q, near: 50, far: 4200 });
    c.updateProjectionMatrix();
    this.view(this.now);
  }
  view(c: Cam) {
    this.now = c;
    this.cam.setViewOffset(this.w, this.h, -c.ox, -c.oy, this.w, this.h);
    this.tilt.rotation.x = -c.t * D;
    this.world.rotation.z = -c.r * D;
    this.world.scale.setScalar(c.k);
    this.world.position.set(-c.x, c.y, 0).applyAxisAngle(new T.Vector3(0, 0, 1), -c.r * D).multiplyScalar(c.k);
    // seen from straight above a piece would only be a lid: heights are drawn a little further up, like in a slanted
    // drawing. The foot stays exactly where it is, and so does the shadow
    const up = 0.86 - c.t * 0.0165;
    this.slant.set(1, 0, 0, 0, 0, up, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    for (const m of this.men.values()) { m.lean.matrix.copy(this.slant); m.lean.matrixWorldNeedsUpdate = true; m.box.rotation.z = c.r * D; }
    this.ask();
  }
  /** the plastic of houses and hotels */
  private mat(color: string) { let m = this.mats.get(color); if (!m) this.mats.set(color, (m = new T.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.5 }))); return m; }

  pawns(l: Pawn[], quick: boolean) {
    const t = performance.now();
    for (const [id, m] of this.men) if (!l.some((p) => p.id === id)) { this.world.remove(m.box, m.ring); this.men.delete(id); }
    for (const p of l) {
      const sig = [p.token, p.color, p.jail, p.on].join();
      let m = this.men.get(p.id);
      const to = new T.Vector3(p.x, -p.y, 0);
      if (!m) { const box = new T.Group(), lean = new T.Group(), ring = new T.Group(); lean.matrixAutoUpdate = false; box.add(lean); this.world.add(box, ring); m = { sig: '', box, lean, ring, fig: new T.Group(), from: to.clone(), to: to.clone(), t0: t, ms: 1, high: 0, s0: p.s, s1: p.s, drop: 0 }; this.men.set(p.id, m); }
      if (m.sig !== sig) {
        const man = m, fig = new T.Group(), dress = (g: T.BufferGeometry) => { fig.add(pieceMesh(g)); this.ask(); };
        m.lean.remove(m.fig);
        m.fig = fig;
        fig.rotation.y = -0.5;
        const now = shapeNow(p.token);
        if (now) dress(now); else pieceShape(p.token).then((g) => { if (man.fig === fig) dress(g); }).catch(() => {});
        if (p.jail) this.cage(fig);
        // a ring in the player's colour lies flat on the board under the piece
        m.ring.clear();
        const flat = (a: number, b: number, c: string, o: number, z: number) => { const q = new T.Mesh(new T.RingGeometry(a, b, 56), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false })); q.position.z = z; q.renderOrder = -1; man.ring.add(q); };
        flat(0, 1.02, p.color, 0.42, 0.3); flat(0.9, 1.08, p.color, 1, 0.4); flat(1.08, 1.13, '#111111', 0.85, 0.5);
        if (p.on) flat(1.13, 1.27, '#ffe08a', 1, 0.6);
        m.lean.add(fig);
        m.sig = sig;
      }
      if (!m.to.equals(to) || m.s1 !== p.s) {
        const f = this.at(m, t), d = f.pos.distanceTo(to);
        m.from = f.pos.clone().setZ(0); m.s0 = f.s; m.to = to; m.s1 = p.s; m.t0 = t; m.drop = f.pos.z;
        const far = d > 320;
        m.ms = quick || d < 1 ? 160 : far ? 620 : 150; m.high = d < 30 ? 0 : far ? 170 : 22;
      }
    }
    this.view(this.now);
  }
  private at(m: Man, t: number) {
    const f = Math.min(1, (t - m.t0) / m.ms), e = f < 0.5 ? 2 * f * f : 1 - (2 - 2 * f) ** 2 / 2, pos = m.from.clone().lerp(m.to, m.high > 100 ? e : f);
    pos.z = Math.max(0, 4 * m.high * f * (1 - f) + m.drop * (1 - f) ** 2);
    return { pos, s: m.s0 + (m.s1 - m.s0) * f, done: f >= 1, f };
  }
  private cage(g: T.Group) {
    const bar = new T.MeshStandardMaterial({ color: '#33393d', roughness: 0.4, metalness: 0.7 }), ring = (y: number) => { const q = new T.Mesh(new T.TorusGeometry(1.04, 0.05, 8, 36), bar); q.rotation.x = Math.PI / 2; q.position.y = y; q.castShadow = true; g.add(q); };
    for (let i = 0; i < 10; i++) { const q = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 2.3, 8), bar); q.position.set(Math.sin(i * 36 * D) * 1.04, 1.2, Math.cos(i * 36 * D) * 1.04); q.castShadow = true; g.add(q); }
    ring(0.2); ring(2.35);
  }

  /** quick: nothing falls onto the board */
  buildings(l: Building[], quick: boolean) {
    const keep = new Set(l.map((b) => b.key));
    for (const [k, b] of this.town) if (!keep.has(k)) { this.world.remove(b.g); this.town.delete(k); }
    for (const b of l) {
      const sig = JSON.stringify(b), old = this.town.get(b.key);
      if (old?.sig === sig) continue;
      if (old) this.world.remove(old.g);
      const g = this.house(b);
      g.position.set(b.x, -b.y, 0);
      g.rotation.set(0, 0, -b.r * D);
      g.scale.setScalar(b.s);
      this.world.add(g);
      this.town.set(b.key, { sig, g });
      if (this.put?.key === b.key) { this.world.remove(this.put.g); this.put = null; }
      else if (!old && !quick) { g.position.z = HIGH; this.falls.push({ g, t0: performance.now() }); }
    }
    this.ask();
  }
  /** a building hangs on the mouse. free: there is no place for it here */
  hold(b: Building | null, free = false) {
    const h = this.held, sig = b ? [b.kind, b.color, b.s, free].join() : '';
    if (!b) { if (h) { this.world.remove(h.g); this.held = null; this.ask(); } return; }
    const to = new T.Vector3(b.x, -b.y, free ? HIGH * 1.25 : HIGH * 0.6);
    if (h && h.sig === sig) { h.to = to; h.key = b.key; h.g.rotation.z = -b.r * D; this.ask(); return; }
    const g = this.house(b);
    if (free) g.traverse((q) => { const m = q as T.Mesh; if (m.isMesh) { m.material = (m.material as T.Material).clone(); Object.assign(m.material, { transparent: true, opacity: 0.6 }); } });
    g.position.copy(h ? h.g.position : to); g.rotation.z = -b.r * D; g.scale.setScalar(b.s * (free ? 1.7 : 1.15));
    if (h) this.world.remove(h.g);
    this.world.add(g);
    this.held = { sig, g, to, free, key: b.key, t: performance.now() };
    this.ask();
  }
  /** lets go of it: it falls onto the space and stays there until the server has built it */
  release() {
    const h = this.held;
    if (!h) return;
    h.g.position.set(h.to.x, h.to.y, h.g.position.z); h.g.scale.multiplyScalar(1 / 1.15);
    const mine = (this.put = { g: h.g, key: h.key, t0: performance.now(), from: h.g.position.z });
    this.held = null;
    setTimeout(() => { if (this.put === mine) { this.world.remove(mine.g); this.put = null; this.ask(); } }, 4000);
    this.ask();
  }
  /** the cut edges of a deck: thin lines, once for each direction */
  private edges() {
    return (this.edge ??= [true, false].map((up) => {
      const c = document.createElement('canvas'), g = c.getContext('2d')!;
      c.width = up ? 4 : 64; c.height = up ? 64 : 4;
      g.fillStyle = '#efeadb'; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(60,50,35,${0.18 + (i * 7 % 5) * 0.07})`; if (up) g.fillRect(0, i * 4, 4, 1.4); else g.fillRect(i * 4, 0, 1.4, 4); }
      const t = new T.CanvasTexture(c);
      t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
      return new T.MeshStandardMaterial({ map: t, roughness: 0.9, envMapIntensity: 0.7, emissive: '#fff', emissiveMap: t, emissiveIntensity: 0.3 });
    }));
  }
  private paper(top: HTMLCanvasElement) {
    let t = this.tops.get(top);
    if (!t) { t = new T.CanvasTexture(top); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; this.tops.set(top, t); }
    return t;
  }
  /** n cards on top of each other */
  private cards(w: number, h: number, n: number, top: HTMLCanvasElement) {
    const z = Math.max(1, n) * SHEET, geo = new T.BoxGeometry(w, h, z), uv = geo.attributes.uv as T.BufferAttribute, k = Math.max(1, n) / 16, [v, u] = this.edges();
    for (let i = 0; i < 8; i++) uv.setX(i, uv.getX(i) * k);
    for (let i = 8; i < 16; i++) uv.setY(i, uv.getY(i) * k);
    const m = new T.Mesh(geo, [u, u, v, v, new T.MeshBasicMaterial({ map: this.paper(top), toneMapped: false }), v]);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  /** a picture was finished later than its card */
  repaint(top: HTMLCanvasElement) { const t = this.tops.get(top); if (t) t.needsUpdate = true; this.ask(); }
  piles(l: Pile[]) {
    const keep = new Set(l.filter((p) => p.n > 0).map((p) => p.key));
    for (const [k, d] of this.decks) if (!keep.has(k)) { this.world.remove(d.g); this.decks.delete(k); }
    for (const p of l) {
      if (p.n <= 0) continue;
      const old = this.decks.get(p.key), sig = [p.x, p.y, p.r, p.w, p.h, p.n].join();
      if (old?.sig === sig && old.g.userData.top === p.top) continue;
      if (old) this.world.remove(old.g);
      // nobody stacks cards perfectly: the uppermost ones lie a little askew
      const g = new T.Group(), loose = Math.min(4, p.n), rnd = (i: number) => { const x = Math.sin((p.n - i) * 12.9898 + p.x) * 43758.5453; return x - Math.floor(x) - 0.5; };
      let z = 0;
      const lay = (n: number, i: number) => { const m = this.cards(p.w, p.h, n, p.top), t = n * SHEET; m.position.set(i ? rnd(i) * p.w * 0.02 : 0, i ? rnd(i + 9) * p.h * 0.03 : 0, z + t / 2); m.rotation.z = i ? rnd(i + 5) * 0.05 : 0; z += t; g.add(m); };
      if (p.n > loose) lay(p.n - loose, 0);
      for (let i = loose; i > 0; i--) lay(1, p.n === 1 ? 0 : i);
      g.position.set(p.x, -p.y, 0);
      g.rotation.z = -p.r * D;
      g.userData.top = p.top;
      this.world.add(g);
      this.decks.set(p.key, { sig, g, z });
    }
    this.ask();
  }
  /** the dice roll across the board and stay where they end. from: where the hand is, in degrees */
  roll(l: DieSpec[], x: number, y: number, size: number, from: number, ms: number, still?: DieSpec) { this.dice.throw(l, x, y, size, from * D, ms, still); this.ask(); }
  low(r: number) { return this.dice.low(r * D); }
  pickUp() { this.dice.pickUp(); this.ask(); }
  shake(on: boolean) { this.dice.shaking = on; this.ask(); }
  /** one card goes from its deck to a player's piece, or from the piece to the discard pile */
  deal(p: Pile, to: { x: number; y: number }, back = false, late = 0) {
    const m = this.cards(p.w, p.h, 1, p.top), at = new T.Vector3(p.x, -p.y, (this.decks.get(p.key)?.z ?? 0) + 1), man = new T.Vector3(to.x, -to.y, 60);
    m.position.copy(at); m.rotation.z = -p.r * D; m.visible = false;
    this.world.add(m);
    this.flights.push({ m, from: back ? man : at, to: back ? at : man, r: -p.r * D, back, t0: performance.now() + late });
    this.ask();
  }
  /** models in the board's plane: x to the right, y to the inside of the board, z up. One unit = one board unit */
  private house(b: Building): T.Group {
    const g = new T.Group(), M = (c: string) => this.mat(c === 'main' ? b.color : c), add = (geo: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const q = new T.Mesh(geo, m); q.position.set(x, y, z); q.rotation.set(rx, ry, rz); q.castShadow = q.receiveShadow = true; g.add(q); return q; };
    const gable = (w: number, d: number, wall: number, roof: number, m: T.Material) => { const s = new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, wall); s.lineTo(w / 2 + 1.5, wall); s.lineTo(0, wall + roof); s.lineTo(-w / 2 - 1.5, wall); s.lineTo(-w / 2, wall); const q = new T.ExtrudeGeometry(s, { depth: d - 1, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 2 }); q.translate(0, 0, -d / 2 + 0.5); return add(q, m, 0, 0, 0, Math.PI / 2); };
    const box = (w: number, d: number, h: number, m: T.Material, x: number, y: number, z: number) => add(new T.BoxGeometry(w, d, h), m, x, y, z + h / 2);
    if (b.kind === 'house') { gable(16, 19, 11, 9, M('main')); box(3, 3, 7, M('main'), 4, 3, 14); }
    if (b.kind === 'hotel') { gable(38, 20, 17, 11, M('main')); for (const x of [-13, 0, 13]) box(6, 0.8, 7, M('#fbfaf5'), x, -10.2, 5); box(4, 4, 9, M('main'), 11, 3, 21); }
    if (b.kind === 'tower') { box(20, 20, 48, M('#aeb9bf'), 0, 0, 0); box(14, 14, 10, M('#8d999f'), 0, 0, 48); for (let i = 0; i < 6; i++) box(20.8, 20.8, 2.6, M('#26323c'), 0, 0, 5 + i * 7); add(new T.CylinderGeometry(0.5, 0.8, 16, 8), M('#1b1d20'), 0, 0, 66, Math.PI / 2); }
    if (b.kind === 'works') { box(36, 28, 3, M('#fbfaf5'), 0, 0, 0); box(32, 24, 2.5, M('#e3e7e6'), 0, 0, 3); for (const x of [-12, -4, 4, 12]) for (const y of [-9, 9]) add(new T.CylinderGeometry(1.9, 2.1, 14, 12), M('#fbfaf5'), x, y, 12.5, Math.PI / 2); box(20, 12, 14, M('#c9d0cf'), 0, 0, 5.5); box(34, 26, 2.5, M('#fbfaf5'), 0, 0, 19.5); const r = gable(35, 27, 0.2, 9, M('main')); r.position.z = 22; }
    if (b.kind === 'station') { box(30, 18, 13, M('#f3e3bd'), 0, 0, 0); box(35, 24, 2.5, M('main'), 0, 0, 13); box(12, 10, 9, M('#f3e3bd'), 0, 0, 15.5); const r = gable(13, 11, 0.2, 6, M('main')); r.position.z = 24.5; for (const x of [-9, 0, 9]) box(5, 0.8, 7, M('#26323c'), x, -9.2, 3); }
    return g;
  }

  private ask() { if (!this.asked) { this.asked = true; requestAnimationFrame((t) => this.draw(t)); } }
  private draw(_: number) {
    this.asked = false;
    const t = performance.now();
    let more = false;
    for (const m of this.men.values()) {
      const f = this.at(m, t);
      m.box.position.copy(f.pos);
      m.box.scale.setScalar(f.s);
      m.ring.position.set(f.pos.x, f.pos.y, 0);
      m.ring.scale.setScalar(f.s);
      if (!f.done) more = true;
    }
    this.flights = this.flights.filter((q) => {
      if (t < q.t0) { more = true; return true; }
      q.m.visible = true;
      const f = Math.min(1, (t - q.t0) / 640), g = q.back ? 1 - f : f, e = f < 0.5 ? 2 * f * f : 1 - (2 - 2 * f) ** 2 / 2;
      if (f >= 1) { this.world.remove(q.m); return false; }
      q.m.position.lerpVectors(q.from, q.to, e).setZ(q.from.z + (q.to.z - q.from.z) * e + 190 * Math.sin(Math.PI * f));
      q.m.rotation.z = q.r * (q.back ? e : 1 - e);
      q.m.scale.setScalar(1 - 0.72 * Math.max(0, g - 0.55) / 0.45);
      more = true;
      return true;
    });
    const h = this.held;
    if (h) { h.g.position.lerp(h.to, 1 - Math.exp(-(Math.min(50, t - h.t) + 1) / 45)); h.t = t; if (h.g.position.distanceTo(h.to) > 0.4) more = true; else h.g.position.copy(h.to); }
    if (this.put) { const f = Math.min(1, (t - this.put.t0) / 190); this.put.g.position.z = this.put.from * (1 - f * f); if (f < 1) more = true; }
    this.falls = this.falls.filter((q) => { const f = Math.min(1, (t - q.t0) / 260); q.g.position.z = HIGH * (1 - f * f); if (f < 1) more = true; return f < 1; });
    if (this.dice.frame(t)) more = true;
    this.r.render(this.scene, this.cam);
    if (more) this.ask();
  }
}
