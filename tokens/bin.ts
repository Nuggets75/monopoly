import * as T from 'three';

/** a token file: corners as 16-bit numbers and triangles. Standing on y = 0, 32767 = 2.4 units */
export const UNIT = 2.4 / 32767;
export function pack(g: T.BufferGeometry): Uint8Array<ArrayBuffer> {
  const p = g.getAttribute('position'), idx = g.index!, big = p.count > 65535, head = 12, bytes = head + p.count * 6 + (p.count % 2 ? 2 : 0) + idx.count * (big ? 4 : 2), b = new ArrayBuffer(bytes + ((4 - (bytes % 4)) % 4)), v = new DataView(b);
  v.setUint32(0, 0x314b4f54, true); v.setUint32(4, p.count, true); v.setUint32(8, idx.count, true);
  const q = new Int16Array(b, head, p.count * 3);
  for (let i = 0; i < p.count * 3; i++) q[i] = Math.max(-32767, Math.min(32767, Math.round(p.array[i] / UNIT)));
  const at = head + p.count * 6 + (p.count % 2 ? 2 : 0);
  (big ? new Uint32Array(b, at, idx.count) : new Uint16Array(b, at, idx.count)).set(idx.array);
  return new Uint8Array(b);
}
export function unpack(b: ArrayBuffer): T.BufferGeometry {
  const v = new DataView(b), n = v.getUint32(4, true), m = v.getUint32(8, true), big = n > 65535, at = 12 + n * 6 + (n % 2 ? 2 : 0);
  if (v.getUint32(0, true) !== 0x314b4f54) throw new Error('not a token');
  const q = new Int16Array(b, 12, n * 3), p = new Float32Array(n * 3);
  for (let i = 0; i < p.length; i++) p[i] = q[i] * UNIT;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setIndex(new T.BufferAttribute(big ? new Uint32Array(b, at, m) : new Uint16Array(b, at, m), 1));
  return g;
}
/** any mesh becomes a token: in the middle, standing on y = 0, as large as fits on a space */
export function fitToken(g: T.BufferGeometry, size = 1): T.BufferGeometry {
  g.computeBoundingBox();
  const b = g.boundingBox!, c = b.getCenter(new T.Vector3()), w = b.getSize(new T.Vector3()), k = size * Math.min(2.1 / Math.max(w.x, w.z), 1.95 / w.y, 1.75 / Math.cbrt(w.x * w.y * w.z || 1));
  g.translate(-c.x, -b.min.y, -c.z);
  return g.scale(k, k, k);
}
