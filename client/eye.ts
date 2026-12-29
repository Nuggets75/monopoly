import { useLayoutEffect } from 'preact/hooks';
import { project, type Cam } from './cam.ts';
import type { Cell } from './geo.ts';

/** what the camera sees at the moment. Everything that belongs to a place on the table hangs on this and moves along */
export const eye = {
  cam: { x: 0, y: 0, k: 1, r: 0, t: 0, ox: 0, oy: 0 } as Cam, w: 1, h: 1,
  /** the part of the page that is not covered by the players above and the hand below */
  head: 0, foot: 0,
  /** where the dice lie and how big they are */
  dice: null as { x: number; y: number; size: number; /** half of the free middle of the board, if they lie there */ room?: number; tag?: [number, number] } | null, // tag: a free place right below them
  /** middle, turn and width of a deck on the page */
  deck: (_: string): { x: number; y: number; r: number; w: number } | null => null,
  /** puts the Public Work I am holding on a space */
  build: (_: string) => {},
  on: new Set<() => void>(),
};
export const seen = (x: number, y: number) => project(eye.cam, eye.w, eye.h, x, y);
export const moved = () => { for (const f of eye.on) f(); };
/** calls f now and whenever the camera moves */
export function useEye(f: () => void, deps: any[]) { useLayoutEffect(() => { f(); eye.on.add(f); addEventListener('resize', f); return () => { eye.on.delete(f); removeEventListener('resize', f); }; }, deps); }
/** the four corners of a space on the page */
export function corners(c: Cell): [number, number][] {
  const a = c.r * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = i * c.w / 2, y = j * c.h / 2; return seen(c.x + x * cos - y * sin, c.y + x * sin + y * cos); });
}

/** the space that is pointed at in the hand, in a list or on the board */
export const hint = { id: '', on: new Set<() => void>() };
export function point(id: string) { if (hint.id === id) return; hint.id = id; for (const f of hint.on) f(); }
