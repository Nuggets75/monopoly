import { useEffect, useState } from 'preact/hooks';
import { ART } from './art.ts';
import { shot, wantShot } from './scene.ts';

export const hasIcon = (id: string) => id in ART;
export const ICON_NAMES = Object.keys(ART);

/** all symbols once per page */
export function Sprites() {
  const all = Object.entries(ART).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 100 100">${v}</symbol>`).join('');
  return <svg width="0" height="0" style="position:absolute" aria-hidden="true" dangerouslySetInnerHTML={{ __html: all }} />;
}
export const Icon = ({ id, size = 24, tint, cls }: { id: string; size?: number | string; tint?: string; cls?: string }) => <svg class={cls} width={size} height={size} style={{ color: tint }} aria-hidden="true"><use href={`#i-${id}`} /></svg>;

export const light = (c: string) => { const n = parseInt(c.slice(1, 7), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140; };
/** a player's piece: a picture of the metal token on his colour. Without a colour only the token */
export function Piece({ token, color, size = 28 }: { token: string; color?: string; size?: number }) {
  const [url, set] = useState(shot(token) ?? '');
  useEffect(() => { set(shot(token) ?? ''); return wantShot(token, set); }, [token]);
  const img = url && <img src={url} width={size} height={size} alt="" draggable={false} />;
  return color ? <span class="coin" style={{ width: size, height: size, '--c': color } as any}>{img}</span> : <span class="token" style={{ width: size, height: size }}>{img}</span>;
}

/** which picture a space shows */
export function spaceIcon(type: string, icon?: string, deck?: unknown): string {
  if (icon === 'bars') return 'cuffs';
  if (icon && icon in ART) return icon;
  if (type === 'draw') return deck === 'cc' ? 'chest' : String(deck);
  return ({ rail: 'rail', cab: 'cab', harbor: 'harbor', airport: 'airport', employee: 'emp', global: 'globe', wild: 'wild', auction: 'gavel', gain: 'dollar', steal: 'mask', housingtax: 'housetax', birthday: 'gift', swap: 'swap', traffic: 'traffic', reverse: 'uturn', stock: 'stock', squeeze: 'dice2', roll3: 'dice3', subway: 'subway', tunnel: 'tunnel', bridge: 'bridge', gotojail: 'police', jail: 'jail', bonus: 'dollar', payday: 'register', cruise: 'helm', investment: 'chart' } as Record<string, string>)[type] ?? '';
}
