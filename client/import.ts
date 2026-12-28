import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitToken, pack } from '../tokens/bin.ts';

/** one shape out of everything in a model file */
function join(o: T.Object3D): T.BufferGeometry {
  const l: T.BufferGeometry[] = [];
  o.updateMatrixWorld(true);
  o.traverse((x) => { if (x instanceof T.Mesh) { const q = x.geometry.index ? x.geometry.toNonIndexed() : x.geometry, g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(Array.from(q.getAttribute('position').array as ArrayLike<number>), 3)); g.applyMatrix4(x.matrixWorld); l.push(g); } });
  if (!l.length) throw new Error('no shape in this file');
  return mergeGeometries(l);
}
/** fewer triangles for models that were never meant for a game: corners that are close together become one */
function thin(g: T.BufferGeometry, most: number): T.BufferGeometry {
  for (let cells = 170; g.index!.count / 3 > most && cells > 30; cells *= 0.82) {
    const p = g.getAttribute('position'), m = new Map<string, number>(), to: number[] = [], pos: number[] = [], idx: number[] = [], k = cells / 2.1, key = (i: number) => `${Math.round(p.getX(i) * k)},${Math.round(p.getY(i) * k)},${Math.round(p.getZ(i) * k)}`;
    for (let i = 0; i < p.count; i++) { const q = key(i); let n = m.get(q); if (n === undefined) { n = pos.length / 3; m.set(q, n); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } to.push(n); }
    for (let i = 0; i < g.index!.count; i += 3) { const [a, b, c] = [0, 1, 2].map((j) => to[g.index!.getX(i + j)]); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
    g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
  }
  return g;
}
export async function readModel(name: string, data: ArrayBuffer): Promise<T.BufferGeometry> {
  const kind = name.toLowerCase().split('.').pop(), g = kind === 'stl' ? new STLLoader().parse(data).rotateX(-Math.PI / 2) : kind === 'glb' || kind === 'gltf' ? join((await new GLTFLoader().parseAsync(data, '')).scene) : join(new OBJLoader().parse(new TextDecoder().decode(data).replace(/^[lp]\s.*$/gm, '')));
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  return thin(mergeVertices(fitToken(g), 1e-4), 45000);
}
export function encode(g: T.BufferGeometry): string { const b = pack(g); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }
/** turns or resizes a finished piece */
export function change(g: T.BufferGeometry, how: 'turn' | 'tip' | 'bigger' | 'smaller'): T.BufferGeometry {
  const q = new T.BufferGeometry();
  q.setAttribute('position', g.getAttribute('position').clone());
  if (g.index) q.setIndex(g.index.clone());
  if (how === 'turn') q.rotateY(Math.PI / 2);
  if (how === 'tip') q.rotateX(Math.PI / 2);
  if (how === 'bigger') q.scale(1.12, 1.12, 1.12);
  if (how === 'smaller') q.scale(1 / 1.12, 1 / 1.12, 1 / 1.12);
  q.computeBoundingBox();
  q.translate(0, -q.boundingBox!.min.y, 0);
  return mergeVertices(q, 1e-4);
}

export interface Found { name: string; url: string; file: File | null }
/** the tokens in a Tabletop Simulator save: everything in a bag called Tokens and metal models lying on the table */
export function tokensOf(save: any): { name: string; url: string }[] {
  const out: { name: string; url: string }[] = [], seen = new Set<string>();
  const add = (o: any) => { const url = o.CustomMesh?.MeshURL; if (o.Name === 'Custom_Model' && url && !seen.has(url)) { seen.add(url); out.push({ name: String(o.Nickname ?? '').trim() || 'Token', url }); } };
  for (const o of save.ObjectStates ?? []) {
    if (/token|figur|pieces/i.test(o.Nickname ?? '') && o.ContainedObjects) o.ContainedObjects.forEach(add);
    else if (o.CustomMesh?.MaterialIndex === 2 && o.Nickname && !/pyramid/i.test(o.Nickname)) add(o);
  }
  return out;
}
/** Tabletop Simulator keeps downloads under their address without punctuation */
export function findFiles(l: { name: string; url: string }[], files: File[]): Found[] {
  const plain = (s: string) => s.replace(/[^a-zA-Z0-9]/g, ''), by = new Map(files.filter((f) => /\.obj$/i.test(f.name)).map((f) => [f.name.replace(/\.obj$/i, ''), f]));
  return l.map((t) => { const id = t.url.replace(/\/+$/, '').split('/').pop()!, key = plain(id); return { ...t, file: by.get(plain(t.url)) ?? (key.length >= 8 ? [...by].find(([k]) => k.endsWith(key))?.[1] ?? null : null) }; });
}
