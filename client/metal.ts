import * as T from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** die-cast metal like the tokens on the real table */
export const pewter = () => new T.MeshStandardMaterial({ color: '#b4b6b6', metalness: 1, roughness: 0.33 });

/** what the metal mirrors: a dark room with warm lamps above and a green table below */
export function studio(r: T.WebGLRenderer): T.Texture {
  const s = new T.Scene(), box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, i = 1) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); s.add(m); };
  const room = new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true })), p = room.geometry.attributes.position, col: number[] = [], a = new T.Color('#6d6a64'), b = new T.Color('#c9c4b8'), g = new T.Color('#2b3f36');
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 20, c = y > 0 ? a.clone().lerp(b, y ** 0.7) : a.clone().lerp(g, (-y) ** 0.4); col.push(c.r, c.g, c.b); }
  room.geometry.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  s.add(room);
  box(9, 0.4, 5, -4, 13, 4, '#fff3dd', 9); box(4, 0.4, 9, 9, 11, -3, '#ffffff', 5); box(0.4, 8, 5, -15, 4, 3, '#e8eeff', 4); box(7, 5, 0.4, 4, 5, 16, '#fff6e8', 3); box(0.4, 5, 3, 15, 2, 6, '#ffe9cc', 2.4);
  box(0.4, 9, 3, -11, 3, -9, '#15110d'); box(0.4, 9, 4, 12, 3, -8, '#15110d'); box(5, 7, 0.4, -7, 2, 14, '#1a1511');
  const e = new T.PMREMGenerator(r), t = e.fromScene(s, 0.02).texture;
  e.dispose();
  return t;
}
/** flat faces with crisp edges, round parts stay round */
export const crisp = (g: T.BufferGeometry) => toCreasedNormals(g, 40 * Math.PI / 180);
