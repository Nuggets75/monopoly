import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILTIN } from '../shared/pieces.ts';
import { ANIMALS } from './animals.ts';
import { fitToken, pack } from './bin.ts';
import { OBJECTS } from './objects.ts';

const dir = process.argv[2], all: Record<string, () => T.BufferGeometry> = { ...OBJECTS, ...ANIMALS };
mkdirSync(dir, { recursive: true });
let sum = 0;
for (const { id } of BUILTIN) {
  if (!all[id]) throw new Error(`no model for ${id}`);
  const b = pack(mergeVertices(fitToken(all[id]()), 1e-4));
  sum += b.length;
  writeFileSync(join(dir, `${id}.bin`), b);
  writeFileSync(join(dir, `${id}.bin.gz`), gzipSync(b, { level: 9 }));
}
console.log(`${BUILTIN.length} pieces, ${(sum / 1e6).toFixed(1)} MB`);
