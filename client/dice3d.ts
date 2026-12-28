import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { light, makeRenderer } from './scene.ts';

const PIPS: Record<string, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const faces = new Map<string, T.CanvasTexture>();
function face(v: string, color: string): T.CanvasTexture {
  let t = faces.get(v + color);
  if (t) return t;
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 256;
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  g.fillStyle = g.strokeStyle = '#15171a';
  for (const i of PIPS[v] ?? []) { g.beginPath(); g.arc(64 + (i % 3) * 64, 64 + Math.floor(i / 3) * 64, 25, 0, 7); g.fill(); }
  if (v === 'M') { g.beginPath(); g.moveTo(52, 124); g.lineTo(128, 56); g.lineTo(204, 124); g.lineTo(182, 124); g.lineTo(182, 200); g.lineTo(74, 200); g.lineTo(74, 124); g.fill(); g.strokeStyle = color; g.lineWidth = 15; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(96, 156); g.lineTo(156, 156); g.moveTo(134, 130); g.lineTo(160, 156); g.lineTo(134, 182); g.stroke(); }
  if (v === 'B') { g.beginPath(); g.roundRect(34, 72, 188, 96, 18); g.fill(); g.fillStyle = color; for (const x of [50, 94, 138]) g.fillRect(x, 90, 34, 34); g.fillRect(182, 90, 28, 46); g.fillStyle = '#15171a'; for (const x of [82, 176]) { g.beginPath(); g.arc(x, 172, 24, 0, 7); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(x, 172, 10, 0, 7); g.fill(); g.fillStyle = '#15171a'; } }
  t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  faces.set(v + color, t);
  return t;
}
// which face of the cube shows up, and how to turn it towards the viewer (+z)
const TURN: [number, number, number][] = [[0, -90, 0], [0, 90, 0], [90, 0, 0], [-90, 0, 0], [0, 0, 0], [0, 180, 0]];
const NORMAL = ['3', '4', '2', '5', '1', '6'], SPEED = ['3', 'M', '2', 'B', '1', 'M'];
export interface DieSpec { v: string; color: string; speed?: boolean }

/** throws dice onto a small tray */
export function diceTray(canvas: HTMLCanvasElement): { roll: (l: DieSpec[], ms: number) => void; stop: () => void } | null {
  const r = makeRenderer(canvas);
  if (!r) return null;
  const s = new T.Scene(), c = new T.PerspectiveCamera(20, 1, 0.1, 60), lamp = light(s, r), cubes: { m: T.Mesh; end: T.Quaternion; axis: T.Vector3; spin: number; x: number; from: T.Vector3; late: number }[] = [];
  lamp.position.set(-4, 5, 9);
  Object.assign(lamp.shadow.camera, { left: -8, right: 8, top: 5, bottom: -5, near: 1, far: 24 });
  lamp.shadow.mapSize.set(1024, 1024);
  const floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.ShadowMaterial({ opacity: 0.45 }));
  floor.receiveShadow = true;
  s.add(floor);
  let on = true, run = 0;
  const geo = new RoundedBoxGeometry(1, 1, 1, 4, 0.13);
  return {
    roll: (l, ms) => {
      for (const q of cubes) s.remove(q.m);
      cubes.length = 0;
      const me = ++run, n = l.length, gap = 1.42;
      l.forEach((d, i) => {
        const set = d.speed ? SPEED : NORMAL, k = Math.max(0, set.indexOf(d.v)), m = new T.Mesh(geo, set.map((v) => new T.MeshPhysicalMaterial({ map: face(v, d.color), roughness: 0.38, clearcoat: 0.45, envMapIntensity: 0.75 })));
        m.castShadow = m.receiveShadow = true;
        const [a, b, z] = TURN[k].map((q) => q * Math.PI / 180), end = new T.Quaternion().setFromEuler(new T.Euler(0, 0, (Math.random() - 0.5) * 0.3)).multiply(new T.Quaternion().setFromEuler(new T.Euler(a, b, z)));
        s.add(m);
        cubes.push({ m, end, axis: new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() * 0.4).normalize(), spin: 9 + Math.random() * 7, x: (i - (n - 1) / 2) * gap, from: new T.Vector3(-3.5 - Math.random() * 2, -1.5 + Math.random() * 3, 3 + Math.random() * 2), late: i * 0.05 });
      });
      const w = canvas.clientWidth || 240, h = canvas.clientHeight || 90, px = Math.min(2, devicePixelRatio);
      r.setPixelRatio(px); r.setSize(w, h, false);
      c.aspect = w / h;
      const dist = Math.max(1.75 / 2 / Math.tan(10 * Math.PI / 180), (n * gap + 0.25) / 2 / Math.tan(10 * Math.PI / 180) / c.aspect) + 0.6;
      c.position.set(0, -dist * 0.36, dist * 0.93); c.up.set(0, 1, 0); c.lookAt(0, 0, 0.42);
      c.updateProjectionMatrix();
      const t0 = performance.now(), frame = () => {
        if (!on || me !== run) return;
        const f = ms ? Math.min(1, (performance.now() - t0) / ms) : 1;
        for (const q of cubes) {
          const u = Math.min(1, Math.max(0, (f - q.late) / (1 - q.late - 0.02))), e = 1 - (1 - u) ** 3, hop = Math.abs(Math.cos(u * Math.PI * 2.5)) * (1 - u) ** 1.6;
          q.m.position.set(q.from.x + (q.x - q.from.x) * e, q.from.y * (1 - e), 0.5 + q.from.z * hop + 0.32 * Math.sin(u * Math.PI));
          q.m.quaternion.setFromAxisAngle(q.axis, q.spin * (1 - e)).multiply(q.end);
        }
        r.render(s, c);
        if (f < 1) requestAnimationFrame(frame);
      };
      frame();
    },
    stop: () => { on = false; r.dispose(); r.forceContextLoss(); },
  };
}
