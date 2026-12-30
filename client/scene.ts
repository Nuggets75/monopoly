import * as T from 'three';
import { unpack } from '../tokens/bin.ts';
import { crisp, pewter, studio } from './metal.ts';

export function makeRenderer(canvas?: HTMLCanvasElement, keep = false): T.WebGLRenderer | null {
  try {
    const r = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: keep });
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    r.setClearColor(0, 0);
    return r;
  } catch { return null; }
}
/** the room around the table plus a lamp from the upper left */
export function light(scene: T.Scene, r: T.WebGLRenderer): T.DirectionalLight {
  scene.environment = studio(r);
  const l = new T.DirectionalLight('#fff2dc', 1.9);
  l.position.set(-3, 6, 4);
  l.castShadow = true;
  l.shadow.mapSize.set(1024, 1024);
  Object.assign(l.shadow.camera, { left: -2.6, right: 2.6, top: 2.8, bottom: -2.4, near: 1, far: 16 });
  l.shadow.normalBias = 0.02;
  scene.add(l);
  return l;
}

// ---------------------------------------------------------------- the pieces: one file each, loaded when needed
const files = new Map<string, Promise<T.BufferGeometry>>(), ready = new Map<string, T.BufferGeometry>(), version = new Map<string, string>();
/** tells where the files of the pieces are; a changed file is loaded again */
export function setPieces(l: { id: string; v?: string }[]) { for (const p of l) { if (version.get(p.id) !== (p.v ?? '')) { files.delete(p.id); ready.delete(p.id); shots.delete(p.id); } version.set(p.id, p.v ?? ''); } }
export function pieceShape(id: string): Promise<T.BufferGeometry> {
  let f = files.get(id);
  if (!f) {
    const v = version.get(id);
    f = fetch(v ? `/api/piece/${id}?v=${v}` : `/pieces/${id}.bin`).then(async (r) => { if (!r.ok) throw new Error(String(r.status)); const g = crisp(unpack(await r.arrayBuffer())); g.computeBoundingBox(); ready.set(id, g); return g; }).catch((e) => { files.delete(id); if (id === 'racer') throw e; return pieceShape('racer'); });
    files.set(id, f);
  }
  return f;
}
export const shapeNow = (id: string) => ready.get(id);
let metal: T.MeshStandardMaterial | null = null;
export const theMetal = () => (metal ??= pewter());
export function pieceMesh(g: T.BufferGeometry): T.Mesh { const m = new T.Mesh(g, theMetal()); m.castShadow = m.receiveShadow = true; return m; }

// ---------------------------------------------------------------- still pictures of pieces for lists and buttons
let shop: { r: T.WebGLRenderer; s: T.Scene; c: T.PerspectiveCamera } | null | undefined;
const shots = new Map<string, string>(), waiting: (() => void)[] = [];
const PX = 184;
function open() {
  if (shop !== undefined) return shop;
  const r = makeRenderer(undefined, true);
  if (!r) return (shop = null);
  r.setSize(PX, PX, false);
  const s = new T.Scene(), c = new T.PerspectiveCamera(20, 1, 0.1, 50);
  light(s, r);
  const floor = new T.Mesh(new T.PlaneGeometry(9, 9), new T.ShadowMaterial({ opacity: 0.4 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  s.add(floor);
  return (shop = { r, s, c });
}
/** puts the camera so that the piece fills the picture */
function aim(c: T.PerspectiveCamera, g: T.BufferGeometry, roomy = 1) {
  const b = g.boundingBox!, h = b.max.y, w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z), size = Math.max(h * 0.98 + w * 0.32, w * 1.05) * roomy, d = size / 2 / Math.tan(c.fov * Math.PI / 360);
  c.position.set(0, h * 0.46 + d * 0.44, d * 0.9);
  c.lookAt(0, h * 0.46, 0);
}
function shoot(g: T.BufferGeometry): string {
  const q = open();
  if (!q) return '';
  const m = pieceMesh(g);
  m.rotation.y = -0.62;
  aim(q.c, g);
  q.s.add(m);
  q.r.render(q.s, q.c);
  q.s.remove(m);
  return q.r.domElement.toDataURL('image/png');
}
let busy = false;
function work() {
  const end = performance.now() + 14;
  while (waiting.length && performance.now() < end) waiting.shift()!();
  if (waiting.length) requestAnimationFrame(work); else busy = false;
}
export const shot = (id: string) => shots.get(id);
/** makes the picture when there is time and calls back */
export function wantShot(id: string, done: (url: string) => void): () => void {
  let on = true;
  const have = shots.get(id);
  if (have !== undefined) { done(have); return () => {}; }
  pieceShape(id).then((g) => {
    waiting.push(() => { if (!on) return; let u = shots.get(id); if (u === undefined) { u = shoot(g); shots.set(id, u); } done(u); });
    if (!busy) { busy = true; requestAnimationFrame(work); }
  }).catch(() => {});
  return () => { on = false; };
}

/** one big piece that turns, for choosing */
export function turntable(canvas: HTMLCanvasElement): { set: (id: string, color: string) => void; show: (g: T.BufferGeometry) => void; stop: () => void } | null {
  const r = makeRenderer(canvas);
  if (!r) return null;
  const s = new T.Scene(), c = new T.PerspectiveCamera(20, 1, 0.1, 50), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, spin = new T.Group();
  light(s, r);
  const floor = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: 0.5 })), ring = new T.Mesh(new T.RingGeometry(1.16, 1.27, 72), new T.MeshBasicMaterial({ transparent: true }));
  floor.rotation.x = ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; floor.receiveShadow = true;
  s.add(floor, ring, spin);
  c.position.set(0, 3.5, 7.3); c.lookAt(0, 0.66, 0);
  let on = true, a = -0.62, drag: number | null = null, last = performance.now(), want = '';
  canvas.addEventListener('pointerdown', (e) => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (drag !== null) { a += (e.clientX - drag) * 0.012; drag = e.clientX; } });
  canvas.addEventListener('pointerup', () => { drag = null; });
  const frame = (t: number) => {
    if (!on) return;
    const w = Math.round(canvas.getBoundingClientRect().width * Math.min(2, devicePixelRatio)), dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (w && canvas.width !== w) r.setSize(w, w, false);
    if (drag === null && !calm) a += 0.45 * dt;
    spin.rotation.y = a;
    r.render(s, c);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const show = (g: T.BufferGeometry) => { spin.clear(); spin.add(pieceMesh(g)); };
  return {
    set: (id, color) => { (ring.material as T.MeshBasicMaterial).color.set(color); want = id; pieceShape(id).then((g) => { if (want === id) show(g); }).catch(() => {}); },
    show: (g) => { want = ''; show(g); },
    stop: () => { on = false; r.dispose(); r.forceContextLoss(); },
  };
}
