import { memo } from 'preact/compat';
import type { ComponentChildren } from 'preact';
import type { Content, Deed, Player } from '../shared/types.ts';
import type { View } from '../shared/protocol.ts';
import { spot, type Cell, type Geo, type Rect } from './geo.ts';
import { BACK, HEAD, split, spots, type Spot } from './decks.ts';
import { light, spaceIcon } from './icons.tsx';

const INK = '#111', MINT = '#aee0c8';
const usd = (n: number) => '$' + n.toLocaleString('en-US');

/** breaks a name into lines that fit */
export function lines(s: string, width: number, size: number): string[] {
  const max = width / (size * 0.655), out: string[] = [];
  for (const w of s.split(/\s+/)) {
    const last = out.at(-1);
    if (last !== undefined && (last + ' ' + w).length <= max) out[out.length - 1] = last + ' ' + w; else out.push(w);
  }
  return out;
}
/** lines of text, shrunk when a single word is too long */
function Text({ s, x = 0, y, w, size, weight = 500, fill = INK, font, up = true, lh = 1.16 }: { s: string; x?: number; y: number; w: number; size: number; weight?: number; fill?: string; font?: string; up?: boolean; lh?: number }) {
  const t = up ? s.toUpperCase() : s, l = lines(t, w, size), long = Math.max(...l.map((q) => q.length)), z = Math.min(size, w / (long * 0.67));
  return <text x={x} y={y} font-size={z} font-weight={weight} fill={fill} text-anchor="middle" font-family={font}>{l.map((q, i) => <tspan x={x} dy={i ? z * lh : z * 0.8}>{q}</tspan>)}</text>;
}
const Pic = ({ id, y, s, x = 0, tint, r = 0 }: { id: string; x?: number; y: number; s: number; tint?: string; r?: number }) => (id ? <use href={`#i-${id}`} x={x - s / 2} y={y - s / 2} width={s} height={s} style={{ color: tint ?? INK }} transform={r ? `rotate(${r} ${x} ${y})` : undefined} /> : null);
const Arrow = ({ w, h, c = '#d8171e' }: { w: number; h: number; c?: string }) => <path d={`M${-w / 2} 0l${h * 0.9} ${-h / 2}v${h * 0.3}h${w - h * 1.8}v${-h * 0.3}l${h * 0.9} ${h / 2}l${-h * 0.9} ${h / 2}v${-h * 0.3}h${-(w - h * 1.8)}v${h * 0.3}z`} fill={c} stroke={INK} stroke-width="1.6" stroke-linejoin="round" />;
/** big outlined words on corners */
const Word = ({ s, y, size, fill, w, x = 0, r = 0, font = 'Jost', weight = 900, sw }: { s: string; y: number; size: number; fill: string; w: number; x?: number; r?: number; font?: string; weight?: number; sw?: number }) => {
  const z = Math.min(size, w / (s.length * 0.66));
  return <text x={x} y={y + z * 0.35} font-size={z} font-family={font} font-weight={weight} text-anchor="middle" fill={fill} stroke={INK} stroke-width={sw ?? z * 0.07} paint-order="stroke" stroke-linejoin="round" transform={r ? `rotate(${r} ${x} ${y})` : undefined}>{s}</text>;
};

/** text on the diagonal of a corner space: every line may be as wide as the space is there */
function Dia({ s, y, size, weight = 500, fill = INK, max = 200 }: { s: string; y: number; size: number; weight?: number; fill?: string; max?: number }) {
  const out: string[] = [], lh = size * 1.14, room = (i: number) => Math.min(max, 2 * (121 - Math.max(Math.abs(y + i * lh), Math.abs(y + (i + 1) * lh)))) / (size * 0.62);
  for (const w of s.toUpperCase().split(/\s+/)) { const last = out.at(-1); if (last !== undefined && (last + ' ' + w).length <= room(out.length - 1)) out[out.length - 1] = last + ' ' + w; else out.push(w); }
  return <text y={y} font-size={size} font-weight={weight} fill={fill} text-anchor="middle">{out.map((q, i) => <tspan x="0" dy={i ? lh : size * 0.82}>{q}</tspan>)}</text>;
}

/** the inside of a corner space, drawn on the diagonal */
function Corner({ cell, works }: { cell: Cell; works: boolean }) {
  const { space: s, h: d } = cell, u = d / 180, v = s.v ?? {}, t = s.type;
  const wrap = (kids: ComponentChildren) => <g transform={`rotate(-45) scale(${u})`}>{kids}</g>;
  const small = (y: number, size = 11.5, max = 200) => (s.text ? <Dia s={s.text} y={y} size={size} max={max} /> : null);
  switch (t) {
    case 'go': return <><g transform={`rotate(-45) scale(${u})`}><Dia s={`Collect ${usd(+v.pass)} salary as you pass`} y={-82} size={12} /><Word s="GO" y={2} size={76} fill="#d8171e" w={130} sw={4} /><Pic id="works" x={0} y={50} s={30} /></g><g transform={`translate(0 ${d * 0.385})`}><path d={`M${-d * 0.42} 0l${d * 0.12} ${-d * 0.06}v${d * 0.035}h${d * 0.56}l${d * 0.05} ${-d * 0.035}h${d * 0.1}l${-d * 0.05} ${d * 0.06}l${d * 0.05} ${d * 0.06}h${-d * 0.1}l${-d * 0.05} ${-d * 0.035}h${-d * 0.56}v${d * 0.035}z`} fill="#d8171e" stroke={INK} stroke-width="2.2" stroke-linejoin="round" /></g></>;
    case 'jail': return <g transform={`scale(${u})`}><g transform="translate(22 -22) scale(1.36)"><Pic id="jail" y={0} s={96} /></g><Text s="Just" x={-68} y={-10} w={40} size={14} /><Text s="Visiting" x={14} y={64} w={100} size={15} /></g>;
    case 'gotojail': return wrap(<><Dia s="Go to" y={-80} size={22} weight={600} /><Pic id="police" y={0} s={92} /><Dia s="Jail" y={56} size={24} weight={600} /></>);
    case 'stock': return <g transform={`scale(${u})`}><Word s="EXCHANGE" y={-70} size={25} fill="#e01f26" w={150} /><Word s="STOCK" x={-70} y={16} r={-90} size={25} fill="#e01f26" w={120} /><g transform="translate(16 14) rotate(-45)"><rect x="-56" y="-26" width="112" height="60" fill="#fff" stroke={INK} stroke-width="2.4" />{['American Motors', 'United Railways', 'General Radio', 'National Utilities', 'Allied Steamships', 'Motion Pictures'].map((n, i) => <><text x="-51" y={-16 + i * 9} font-size="7.6" font-weight="600">{n}</text><text x="51" y={-16 + i * 9} font-size="7.6" font-weight="700" text-anchor="end">${150 - i * 10}</text></>)}</g><Text s="List of securities" x={-20} y={-46} w={96} size={10.5} weight={700} /><Pic id="dollar" x={64} y={66} s={30} r={-45} /></g>;
    case 'payday': return wrap(<><Pic id="register" y={-74} s={48} /><Word s="PAY DAY" y={-22} size={40} fill="#e2ac2c" w={170} /><Dia s={`As you pass, collect ${usd(+v.odd)} if you rolled odd or ${usd(+v.even)} if you rolled even`} y={8} size={12} max={150} /></>);
    case 'bridge': return wrap(<><Dia s="London" y={-91} size={17} weight={600} /><Dia s="Bridge" y={-72} size={17} weight={600} /><Pic id="bridge" y={-2} s={96} />{small(47, 11)}</>);
    case 'tunnel': return wrap(<><Dia s="Holland" y={-87} size={17} weight={600} /><Dia s="Tunnel" y={-68} size={17} weight={600} /><Pic id="tunnel" y={1} s={92} />{small(55, 11.5)}</>);
    case 'subway': return wrap(<><Pic id="subway" y={-50} s={78} /><Word s="SUBWAY" y={12} size={40} fill="#e07b22" w={172} />{small(38, 13.5, 110)}</>);
    case 'global': return wrap(<><Dia s="Global" y={-89} size={20} weight={700} fill="#6b2fb0" /><Dia s="Event" y={-68} size={20} weight={700} fill="#6b2fb0" /><Pic id="globe" y={-4} s={82} />{small(46, 12.5)}</>);
    case 'cruise': return <><g transform={`rotate(-45) scale(${u})`}><Pic id="helm" y={-68} s={50} /><Word s="CRUISE" y={-14} size={40} fill="#e98a1f" w={155} /><Dia s={`As you pass collect ${usd(+v.high)} on 10 or more, ${usd(+v.mid)} on 6 to 9, ${usd(+v.low)} on 5 or less`} y={14} size={12} max={140} /></g><Pic id="works" x={d * 0.38} y={-d * 0.38} s={d * 0.13} /></>;
    case 'investment': return wrap(<><Dia s="As you pass collect double your investment, triple if you land here, and invest up to $300" y={-90} size={11.5} /><Word s="INVESTMENT" y={8} size={30} fill="#2f2aa8" w={206} sw={1.6} /><Pic id="chart" y={62} s={56} /></>);
    case 'employee': return wrap(<><Dia s="Draw an" y={-80} size={18} weight={600} /><Pic id="emp" y={-8} s={92} /><Dia s="Employee card" y={46} size={14} weight={600} /></>);
    case 'squeeze': return wrap(<><Pic id="dice2" y={-72} s={54} /><Text s="Squeeze" y={-44} w={120} size={24} weight={500} /><Word s="PLAY" y={-3} size={44} fill="#8a2a6c" w={150} /><Table rows={[['5 to 9', `$${v.mid}`], ['3, 4, 10, 11', `$${v.near}`], ['2 or 12', `$${v.edge}`]]} y={23} head="Collect from each player" /></>);
    case 'roll3': return wrap(<><Pic id="dice3" y={-70} s={56} /><g transform="translate(0 -16)"><Text s="Roll" x={-48} y={-10} w={60} size={24} weight={600} /><Word s="3" y={2} size={58} fill="#2f56b5" w={60} sw={3} /><Text s="Three" x={54} y={-10} w={74} size={24} weight={600} /></g><Table rows={[['1 number', '$50'], ['2 numbers', '$200'], ['3 numbers', '$1000+']]} y={20} head="Matching numbers win" /></>);
    case 'bonus': { const line = (x: number, y: number, n: number, what: string) => <text text-anchor="middle"><tspan x={x} y={y} font-weight="900" font-size="25">{usd(n)}</tspan><tspan x={x} y={y + 11.5} font-weight="600" font-size="10">{what}</tspan></text>;
      return wrap(<><Pic id="dollar" y={0} s={214} />{line(7, -50, +v.pass, 'AS YOU GO PAST')}{line(-6, 54, +v.land, 'WHEN YOU LAND')}<Word s="BONUS" y={0} size={54} fill="#fff" w={190} weight={700} sw={4.5} />{works && <Pic id="works" x={-66} y={36} s={29} />}</>); }
  }
  return wrap(<><Dia s={s.name} y={-80} size={17} weight={600} /><Pic id={spaceIcon(t, s.icon, v.deck)} y={0} s={80} tint={v.tint as string} />{small(48, 11)}</>);
}
const Table = ({ rows, y, head }: { rows: [string, string][]; y: number; head: string }) => <g transform={`translate(0 ${y})`}><rect x="-52" y="0" width="104" height="49" fill="#fff" stroke={INK} stroke-width="2" /><text y="11" text-anchor="middle" font-size="8.4" font-weight="700">{head}</text>{rows.map(([a, b], i) => <><text x="-47" y={22 + i * 11} font-size="8.6">{a}</text><text x="47" y={22 + i * 11} font-size="8.6" font-weight="700" text-anchor="end">{b}</text></>)}</g>;

/** small print at the bottom, at most four lines */
function Note({ s, w, bottom, size }: { s: string; w: number; bottom: number; size: number }) {
  let z = size;
  while (z > size * 0.55 && lines(s, w, z).length > 4) z *= 0.94;
  return <Text s={s} y={bottom - lines(s, w, z).length * z * 1.16} w={w} size={z} />;
}
/** broad pictures get the whole width of a space */
const WIDE = new Set(['harbor', 'cab', 'airport']);
/** one space as printed on the board */
export function Face({ cell, groups, works }: { cell: Cell; groups: Map<string, { color: string; ink?: string }>; /** the Bonus corner gives a Public Works card */ works?: boolean }) {
  const { space: s, w, h } = cell, top = -h / 2, v = s.v ?? {}, big = Math.min(w / 93, h / 180), fs = 13.2 * big, price = s.price !== undefined ? `PRICE ${usd(s.price)}` : '';
  const bar = h * 0.172, pw = w * 0.88;
  let inside: ComponentChildren;
  if (cell.corner) inside = <Corner cell={cell} works={!!works} />;
  else if (cell.station && cell.inner) inside = <Station cell={cell} />;
  else if (s.type === 'prop') inside = <>
    <rect x={-w / 2} y={top} width={w} height={bar} fill={groups.get(s.group ?? '')?.color ?? '#ccc'} stroke={INK} stroke-width="2.4" />
    {s.pw && <Pic id="works" y={top + bar / 2} s={bar * 0.86} />}
    <Text s={s.name} y={top + bar + h * 0.075} w={pw} size={fs} />
  </>;
  else {
    const icon = spaceIcon(s.type, s.icon, v.deck), taxes = s.type === 'tax' && !s.icon, note = s.price === undefined && s.type !== 'draw' && s.type !== 'employee' && s.type !== 'wild' ? s.text : s.type === 'wild' ? 'Draw top card of any deck' : '';
    const nameLines = lines(s.name.toUpperCase(), pw, fs).length;
    inside = <>
      <Text s={s.name} y={top + h * 0.06} w={pw} size={taxes ? fs * 1.35 : fs} weight={taxes ? 600 : 500} />
      {taxes ? <path d={`M0 ${-6 * big}l${5 * big} ${7 * big}l${-5 * big} ${7 * big}l${-5 * big} ${-7 * big}z`} /> : s.type === 'draw' && v.deck !== 'cc' && v.deck !== 'shady'
        ? <Pic id={icon} y={h * 0.09} s={Math.min(w * 1.02, h * 0.62)} tint={v.tint as string} />
        : <Pic id={icon} y={top + h * (0.06 + 0.075 * nameLines) + (note ? h * 0.24 : h * 0.29)} s={WIDE.has(icon) ? w * 0.95 : Math.min(w * 0.76, h * (note ? 0.4 : 0.46))} tint={v.tint as string} />}
      {note && <Note s={note} w={pw * 1.03} bottom={h / 2 - h * 0.045} size={fs * 0.84} />}
    </>;
  }
  return (
    <g transform={`translate(${cell.x} ${cell.y}) rotate(${cell.r})`}>
      <rect x={-w / 2} y={top} width={w} height={h} fill={MINT} stroke={INK} stroke-width="2.4" />
      {inside}
      {price && !(cell.station && cell.inner) && <text y={h / 2 - h * 0.095} font-size={fs * 0.96} font-weight="600" text-anchor="middle">{price}</text>}
    </g>
  );
}
/** one space alone, large and upright */
export function FieldPic({ cell, content, size }: { cell: Cell; content: Content; size: number }) {
  const { w, h } = cell, top = cell.station && cell.inner ? 48 : 3, low = cell.station && cell.inner ? 27 : 3, H = h + top + low, W = w + 6;
  return <svg class="fieldpic" width={size * W / H} height={size} viewBox={`${-W / 2} ${-h / 2 - top} ${W} ${H}`} aria-hidden="true"><Face cell={{ ...cell, x: 0, y: 0, r: 0 }} groups={new Map(content.groups.map((g) => [g.id, g]))} works={content.rules.bonusWorks === true} /></svg>;
}
/** the inner half of a railroad between two tracks */
function Station({ cell }: { cell: Cell }) {
  const { w, h } = cell, out = h / 2 + 24, u = w / 93;
  return <>
    <path d={`M${-w / 2} ${out}V${-h / 2}a${w / 2} ${w / 2 * 0.72} 0 0 1 ${w} 0V${out}`} fill={MINT} stroke={INK} stroke-width="2.4" />
    <Text s="Transit station" y={-h / 2 - 8 * u} w={w * 0.86} size={13 * u} weight={600} />
    <g transform={`translate(0 ${-h / 2 + 36 * u + h * 0.05})`}><Arrow w={w * 0.86} h={20 * u} /></g>
    <Text s="Odd roll: stay" y={-h / 2 + 52 * u + h * 0.05} w={w} size={9.6 * u} />
    <g transform={`translate(${w * 0.27} ${h * 0.19}) rotate(90)`}><Arrow w={h * 0.5} h={20 * u} /></g>
    <Text s="Even roll: change" x={-w * 0.17} y={h * 0.08} w={w * 0.5} size={10.5 * u} />
    <g transform={`translate(${-w * 0.02} ${out - 4})`}>{[0, 1, 2, 3].map((i) => <path d={`M${-(12 + i * 4) * u} ${(i - 3) * 7 * u}h${(24 + i * 8) * u}`} stroke={INK} stroke-width={3 * u} />)}<path d={`M${-10 * u} ${-24 * u}L${-22 * u} 2M${10 * u} ${-24 * u}L${22 * u} 2`} stroke={INK} stroke-width={3 * u} /></g>
  </>;
}

export const RIM = 46;
/** the wooden frame a board lies in */
function Frame({ at, id }: { at: Rect; id: string }) {
  const { w, h } = at, a = -RIM, b = w + RIM, e = h + RIM, side = (p: string, g: string) => <path d={p} fill={`url(#${g}${id})`} />, stops = () => <>{[['0', '#1c0e08'], ['.1', '#6a4028'], ['.32', '#55301e'], ['.7', '#41240f'], ['.9', '#5e3822'], ['1', '#160a05']].map(([o, c]) => <stop offset={o} stop-color={c} />)}</>;
  return <g transform={`translate(${at.x} ${at.y})`}>
    <defs>
      <linearGradient id={'wt' + id} x1="0" y1="0" x2="0" y2="1">{stops()}</linearGradient><linearGradient id={'wb' + id} x1="0" y1="1" x2="0" y2="0">{stops()}</linearGradient>
      <linearGradient id={'wl' + id} x1="0" y1="0" x2="1" y2="0">{stops()}</linearGradient><linearGradient id={'wr' + id} x1="1" y1="0" x2="0" y2="0">{stops()}</linearGradient>
    </defs>
    {[60, 44, 30, 18, 8].map((q) => <rect x={a - q + 8} y={a - q + 22} width={b - a + 2 * q} height={e - a + 2 * q} rx={q + 8} fill="#000" opacity=".1" />)}
    {side(`M${a} ${a}H${b}L${w} 0H0z`, 'wt')}{side(`M${a} ${e}H${b}L${w} ${h}H0z`, 'wb')}{side(`M${a} ${a}V${e}L0 ${h}V0z`, 'wl')}{side(`M${b} ${a}V${e}L${w} ${h}V0z`, 'wr')}
    <path d={`M${a} ${a}L0 0M${b} ${a}L${w} 0M${a} ${e}L0 ${h}M${b} ${e}L${w} ${h}`} stroke="#160a05" stroke-width="1.6" opacity=".8" />
    <rect x={a} y={a} width={b - a} height={e - a} rx="3" fill="none" stroke="#120804" stroke-width="2.5" />
  </g>;
}
/** both boards without anything that moves. Drawn once per content */
export const Boards = memo(function Boards({ geo, content }: { geo: Geo; content: Content }) {
  const groups = new Map(content.groups.map((g) => [g.id, g]));
  const m = geo.mat, places = spots(geo, content), line = split(m);
  return <g>
    {[1, 0].filter((b) => geo.rings[b].length).map((b) => <Frame key={'f' + b} at={geo.boards[b]} id={String(b)} />)}
    <Frame at={m} id="m" />
    {[0, 1].filter((b) => geo.rings[b].length).map((b) => {
      const { x, w } = geo.boards[b], hole = geo.hole[b];
      return <g key={b}>
        <rect x={x} y="0" width={w} height={w} fill="#111" />
        {geo.rings[b].map((r) => <rect x={x + r.x - r.band + 1.5} y={r.x - r.band + 1.5} width={r.size + 2 * r.band - 3} height={r.size + 2 * r.band - 3} fill={r.track.color} stroke={INK} stroke-width="3" />)}
        <rect x={x + hole.x - 2} y={hole.x - 2} width={hole.size + 4} height={hole.size + 4} fill={MINT} stroke={INK} stroke-width="2.4" />
        <Logo x={x + w / 2} y={w / 2} size={b ? Math.max(hole.size * 1.05, 330) : hole.size} />
      </g>;
    })}
    <rect x={m.x} y={m.y} width={m.w} height={m.h} fill={MINT} stroke={INK} stroke-width="3" />
    <path d={`M${line} ${m.y}v${m.h}`} stroke={INK} stroke-width="2.4" />
    {([['Discard piles', m.x, line], ['Global Events', line, m.x + m.w]] as const).map(([t, a, b]) => <text x={(a + b) / 2} y={m.y + HEAD - 2} font-family="Passion One" font-size="29" text-anchor="middle" letter-spacing="1" fill={INK}>{t}</text>)}
    {places.map((q) => <Print key={q.key} s={q} />)}
    {[...geo.cells].sort((a, b) => Number(a.station && a.inner) - Number(b.station && b.inner)).map((c) => <Face key={c.key} cell={c} groups={groups} works={content.rules.bonusWorks === true} />)}
  </g>;
});
/** what is printed under the decks */
const Print = ({ s }: { s: Spot }) => { const b = BACK[s.deck], { w, h } = s, out = s.kind === 'out', mat = out || s.deck === 'global'; return <g transform={`translate(${s.x} ${s.y}) rotate(${s.r})`}>
  <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="5" fill="none" stroke={INK} stroke-width="2.6" stroke-dasharray="0 6.5" stroke-linecap="round" />
  {[-1, 1].flatMap((x) => [-1, 1].map((y) => <circle cx={x * w / 2} cy={y * h / 2} r="3.4" fill={INK} />))}
  <Pic id={b.icon} y={mat ? 0 : -5} s={h * (mat ? 0.72 : 0.68)} tint={b.print} />
  {s.kind !== 'event' && <text y={mat ? h / 2 + 21 : h / 2 - 7} font-size={mat ? 16 : 12.5} font-weight="600" text-anchor="middle">{s.deck !== 'global' ? b.label : out ? 'Used' : 'Draw pile'}</text>}
</g>; };
/** the decks for browsers without 3D */
export function FlatDecks({ list, count, title }: { list: Spot[]; count: (s: Spot) => number; title: (s: Spot) => string }) {
  return <g>{list.map((s) => {
    const n = count(s), w = s.w * 0.9, h = s.h * 0.9, b = BACK[s.deck], lift = Math.min(9, n * 0.12);
    if (!n) return null;
    return <g key={s.key} transform={`translate(${s.x} ${s.y}) rotate(${s.r})`}>
      <rect x={-w / 2 + 2} y={-h / 2 + 3} width={w} height={h} rx="3" fill="#000" opacity=".35" /><rect x={-w / 2} y={-h / 2} width={w} height={h} rx="3" fill="#d9d4c4" stroke={INK} stroke-width="1" />
      <g transform={`translate(${-lift * 0.4} ${-lift})`}><rect x={-w / 2} y={-h / 2} width={w} height={h} rx="3" fill="#f6f3e8" stroke={INK} stroke-width="1" />
        {s.kind === 'draw' ? <><rect x={-w / 2 + 6} y={-h / 2 + 6} width={w - 12} height={h - 12} fill={b.color} /><Pic id={b.icon} y={0} s={h * 0.66} tint={b.tint} /></> : <Text s={title(s)} y={-h * 0.28} w={w * 0.9} size={w * 0.105} weight={700} up={false} />}</g>
    </g>;
  })}</g>;
}
/** the red sign in the middle of a board */
function Logo({ x, y, size }: { x: number; y: number; size: number }) {
  return <g transform={`translate(${x} ${y}) rotate(-24)`}>
    <rect x={-size * 0.25} y={-size * 0.065} width={size * 0.5} height={size * 0.13} fill="#b5161b" stroke={INK} stroke-width="4" />
    <rect x={-size * 0.25 + 6} y={-size * 0.065 + 6} width={size * 0.5 - 12} height={size * 0.13 - 12} fill="none" stroke="#fff" stroke-width="2" />
    <text y={size * 0.032} font-family="Passion One" font-size={size * 0.093} text-anchor="middle" fill="#fff" letter-spacing={size * 0.011}>INSANE</text>
  </g>;
}

const House = ({ x, y, s, c }: { x: number; y: number; s: number; c: string }) => <path transform={`translate(${x} ${y}) scale(${s})`} d="M-9 9V-1L0-9 9-1V9z" fill={c} stroke={INK} stroke-width="2.2" stroke-linejoin="round" />;
/** buildings, owner and mortgage of one space */
export function Marks({ cell, d, owner, flat }: { cell: Cell; d: Deed; owner?: Player; /** also draw the buildings */ flat: boolean }) {
  const { w, h, space: s } = cell, top = -h / 2, bar = h * 0.172, y = top + bar / 2, hs = bar / 25;
  return <g transform={`translate(${cell.x} ${cell.y}) rotate(${cell.r})`}>
    {d.mort && <><rect x={-w / 2 + 1.5} y={top + 1.5} width={w - 3} height={h - 3} fill="#5d6664" opacity=".62" /><g transform={`translate(0 ${h * 0.05}) rotate(-24)`}><rect x={-w * 0.46} y={-w * 0.12} width={w * 0.92} height={w * 0.24} fill="#fff" stroke="#c4161c" stroke-width="3" /><text y={w * 0.055} font-size={w * 0.155} font-weight="700" fill="#c4161c" text-anchor="middle">MORTGAGED</text></g></>}
    {owner && <><rect x={-w / 2 + 4.5} y={top + 4.5} width={w - 9} height={h - 9} fill="none" stroke={owner.color} stroke-width="7" /><rect x={-w / 2 + 8.4} y={top + 8.4} width={w - 16.8} height={h - 16.8} fill="none" stroke={INK} stroke-opacity=".55" stroke-width="1" /></>}
    {flat && d.houses > 0 && d.houses < 5 && Array.from({ length: d.houses }, (_, i) => <House x={(i - (d.houses - 1) / 2) * Math.min(21 * hs, w / 4.3)} y={y} s={hs} c="#12a13f" />)}
    {flat && d.houses === 5 && <g transform={`translate(${s.pw && !d.works ? 0 : 0} ${y}) scale(${hs})`}><path d="M-19 9V-3L-10-9H10L19-3V9z" fill="#e01f26" stroke={INK} stroke-width="2.2" stroke-linejoin="round" /><path d="M-12 1h5v5h-5zM-3 1h6v8h-6zM7 1h5v5H7z" fill="#fff" /></g>}
    {flat && d.houses === 6 && <g transform={`translate(0 ${y - 6}) scale(${hs})`}><path d="M-9 16V-14L0-24l9 10v30z" fill="#aeb9bf" stroke={INK} stroke-width="2.2" stroke-linejoin="round" /><path d="M-4-10v22M4-10v22" stroke="#fff" stroke-width="3" stroke-dasharray="4 3" /></g>}
    {flat && d.bldg && <g transform={`translate(${w * 0.32} ${top + h * 0.3})`}><rect x="-13" y="-13" width="26" height="26" rx="4" fill="#ffd527" stroke={INK} stroke-width="2.4" /><text y="7" font-size="19" font-weight="700" text-anchor="middle">x2</text></g>}
    {flat && d.works && <g transform={`translate(${w * 0.33} ${top + bar + h * 0.3})`}><circle r={w * 0.17} fill={owner?.color ?? '#fff'} stroke={INK} stroke-width="2.6" /><circle r={w * 0.135} fill="#fff" /><use href="#i-works" x={-w * 0.095} y={-w * 0.1} width={w * 0.19} height={w * 0.19} /></g>}
  </g>;
}

/** where everybody stands */
export function standing(geo: Geo, players: Player[]): { p: Player; x: number; y: number; s: number }[] {
  const at = new Map<string, Player[]>(), l = players.filter((p) => !p.out);
  for (const p of l) { const k = `${p.track}:${p.pos}`; at.set(k, [...(at.get(k) ?? []), p]); }
  return l.flatMap((p) => { const cell = geo.at.get(`${p.track}:${p.pos}`) ?? geo.bySpace.get(p.pos)?.[0], there = at.get(`${p.track}:${p.pos}`)!; return cell ? [{ p, ...spot(cell, there.indexOf(p), there.length) }] : []; });
}
/** discs with a letter, only for browsers without WebGL */
export function Discs({ geo, view }: { geo: Geo; view: View }) {
  return <g>{standing(geo, view.players).map(({ p, x, y, s }) => <g key={p.id} class="pawn" style={{ transform: `translate(${x}px, ${y}px)` }}><circle r={s * 0.85} fill={p.color} stroke={INK} stroke-width="4" /><text y={s * 0.32} font-size={s} font-weight="700" text-anchor="middle" fill={light(p.color) ? INK : '#fff'}>{p.name[0]}</text></g>)}</g>;
}
export { light };
