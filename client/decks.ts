/** the decks that lie on the boards: where, in which colours, and the pictures of their cards */
import type { Content, DeckId } from '../shared/types.ts';
import { DECK_LABEL } from '../shared/schema.ts';
import { ART } from './art.ts';
import { GAP, SIZE, type Geo } from './geo.ts';

export const BACK: Record<DeckId, { color: string; icon: string; tint?: string; label: string; /** the tint of the printed symbol */ print?: string }> = {
  chance: { color: '#f08a24', icon: 'chance', tint: '#fff', print: '#d8171e', label: 'Chance' },
  cc: { color: '#6fbcd6', icon: 'chest', label: 'Community Chest' },
  shen: { color: '#6cbf4a', icon: 'shen', tint: '#fff', print: '#0a8a34', label: 'Shenanigans' },
  shady: { color: '#7b7d7c', icon: 'shady', label: 'Shady Business' },
  roll3: { color: '#28aeb2', icon: 'dice3', label: 'Roll Three' },
  travel: { color: '#cbc566', icon: 'bus', label: 'Travel Vouchers' },
  works: { color: '#d67a78', icon: 'works', label: 'Public Works' },
  emp: { color: '#a48ad8', icon: 'emp', label: 'Employees' },
  global: { color: '#8a3fc0', icon: 'globe', label: 'Global Events' },
};
export interface Spot { key: string; deck: DeckId; /** a place for an active Global Event */ slot?: number; x: number; y: number; r: number; w: number; h: number }
const ROUND: DeckId[] = ['works', 'chance', 'shady', 'roll3', 'emp', 'cc', 'shen', 'travel'];

/** eight decks around the middle of the first board, the Global Events and the active ones in the middle of the second */
export function spots(geo: Geo, content: Content): Spot[] {
  const a = geo.hole[0].size, w = a * 0.25, out: Spot[] = ROUND.map((deck, i) => {
    const t = i * 45, p = [[0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]][i], q = a * 0.355 * (t % 90 ? 0.86 : 1);
    return { key: deck, deck, x: SIZE / 2 + p[0] * q, y: SIZE / 2 + p[1] * q, r: t % 90 ? (p[0] * p[1] > 0 ? -45 : 45) : p[0] ? -90 * p[0] : 0, w, h: w * 0.62 };
  });
  if (geo.rings[1].length) {
    const s = geo.hole[1].size, n = 1 + Math.max(0, Math.min(5, Number(content.rules.maxEvents) || 0)), ew = Math.min(s * 0.3, (s * 0.96) / (n * 1.06));
    for (let i = 0; i < n; i++) out.push({ key: i ? 'event' + i : 'global', deck: 'global', slot: i ? i - 1 : undefined, x: SIZE + GAP + SIZE / 2 + (i - (n - 1) / 2) * ew * 1.06, y: SIZE / 2 + s * 0.3, r: 0, w: ew, h: ew * 0.62 });
  }
  return out;
}

const W = 640, H = 397, done = new Map<string, HTMLCanvasElement>();
/** a card drawn once onto a canvas. ready is called when symbols and fonts are in */
function sheet(key: string, paint: (g: CanvasRenderingContext2D) => Promise<unknown>, ready: () => void): HTMLCanvasElement {
  let c = done.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = W; c.height = H;
    done.set(key, c);
    const g = c.getContext('2d')!;
    g.fillStyle = '#f6f3e8'; g.fillRect(0, 0, W, H);
    void paint(g).then(ready, () => {});
  }
  return c;
}
const picture = (icon: string, tint = '#111') => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="400" height="400" color="${tint}">${ART[icon]}</svg>`); });

export function backOf(deck: DeckId, ready: () => void): HTMLCanvasElement {
  const b = BACK[deck];
  return sheet(deck, async (g) => {
    g.fillStyle = b.color; g.fillRect(24, 24, W - 48, H - 48);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 4; g.strokeRect(44, 44, W - 88, H - 88);
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 2.5; g.strokeRect(24, 24, W - 48, H - 48);
    const i = await picture(b.icon, b.tint);
    g.drawImage(i, W / 2 - 132, H / 2 - 132, 264, 264);
  }, ready);
}
export function faceOf(id: string, title: string, text: string, deck: DeckId, ready: () => void): HTMLCanvasElement {
  return sheet(`${id}|${title}|${text}`, async (g) => {
    await Promise.all(['400 60px "Passion One"', '500 30px Jost', '400 50px Yellowtail'].map((f) => document.fonts.load(f)));
    g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(20, 20, W - 40, H - 40);
    g.fillStyle = '#111'; g.textAlign = 'center';
    g.font = '400 44px Yellowtail'; g.fillText(DECK_LABEL[deck], W / 2, H - 42);
    const wrap = (s: string, max: number) => { const l: string[] = []; for (const w of s.split(' ')) { const t = l.length ? l[l.length - 1] + ' ' + w : w; if (l.length && g.measureText(t).width <= max) l[l.length - 1] = t; else l.push(w); } return l; };
    g.font = '400 54px "Passion One"';
    let y = 84;
    for (const l of wrap(title, W - 90)) { g.fillText(l, W / 2, y); y += 50; }
    let z = 34, body: string[];
    do { z -= 2; g.font = `500 ${z}px Jost`; body = wrap(text, W - 96); } while (z > 16 && y + body.length * z * 1.24 > H - 84);
    y += Math.max(0, (H - 90 - y - body.length * z * 1.24) / 2) + z * 0.4;
    for (const l of body) { g.fillText(l, W / 2, y); y += z * 1.24; }
  }, ready);
}
