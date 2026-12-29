import { useEffect, useRef, useState } from 'preact/hooks';
import { defaultContent } from '../shared/content.ts';
import type { LobbyOpts } from '../shared/setup.ts';
import { Boards } from './board.tsx';
import { geometry, SIZE } from './geo.ts';
import type { PieceKind } from '../shared/pieces.ts';
import { Icon, Piece } from './icons.tsx';
import { turntable } from './scene.ts';
import { CardSwitches, RuleForm } from './rules.tsx';
import { Logo } from './lobby-logo.tsx';
import { goTo, remember, saveSelf, self, send, st, use } from './store.ts';

export const COLORS = ['#e23b3b', '#f08a1d', '#f2c51d', '#35a84b', '#1fb5ad', '#2f6fde', '#8a4fd8', '#ec5fa3', '#f4f1e8', '#8a5a3a'];
const saved = (): LobbyOpts => { try { const o = JSON.parse(remember.get('opts', '')); return { rules: o.rules ?? {}, off: o.off ?? [] }; } catch { return { rules: {}, off: [] }; } };

const back = defaultContent(), backGeo = geometry(back);
/** the board on the table behind the start page */
const Behind = () => <svg class="behind" viewBox={`-60 -60 ${SIZE + 120} ${SIZE + 120}`} aria-hidden="true"><Boards geo={backGeo} content={back} /></svg>;

/** the chosen piece, large and turning */
export function Showcase({ token, color, name }: { token: string; color: string; name?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), table = useRef<ReturnType<typeof turntable>>(null), [flat, setFlat] = useState(false);
  useEffect(() => { table.current = turntable(ref.current!); if (!table.current) setFlat(true); return () => table.current?.stop(); }, []);
  useEffect(() => { table.current?.set(token, color); }, [token, color]);
  return flat ? <Piece token={token} color={color} size={150} /> : <canvas ref={ref} aria-label={name} title="Drag to turn" />;
}
export function You() {
  const s = use(), list = s.pieces, seat = s.lobby?.seats.find((p) => p.id === s.me), token = seat?.token ?? (list.some((p) => p.id === self.token) ? self.token : list[0].id), color = seat?.color ?? self.color, mine = list.find((p) => p.id === token) ?? list[0];
  const kinds = [...new Set(list.map((p) => p.kind))], [tab, setKind] = useState<PieceKind | null>(null), kind = tab && kinds.includes(tab) ? tab : mine.kind, others = s.lobby?.seats.filter((p) => p.id !== s.me) ?? [];
  const any = () => { const l = list.filter((t) => t.id !== token && !others.some((o) => o.token === t.id)), t = l[Math.floor(Math.random() * l.length)]; if (t) { setKind(t.kind); saveSelf({ token: t.id }); } };
  return <div class="you">
    <div class="me"><div class="show"><Showcase token={token} color={color} name={mine.name} /><b>{mine.name}</b></div>
      <div class="fields"><label class="field">Your name<input value={self.name} maxLength={20} placeholder="Name" onChange={(e) => saveSelf({ name: e.currentTarget.value.trim() })} /></label>
        <div class="field" role="radiogroup" aria-label="Your color"><span>Your color</span><div class="colors">{COLORS.map((c) => { const o = others.find((p) => p.color === c); return <button role="radio" aria-checked={color === c} aria-label={c} disabled={!!o} title={o ? `Taken by ${o.name}` : ''} class={color === c ? 'on' : ''} style={{ background: c }} onClick={() => saveSelf({ color: c })} />; })}</div></div></div></div>
    <div class="picker" role="radiogroup" aria-label="Your piece"><div class="kinds">{kinds.map((k) => <button class={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{k}<small>{list.filter((p) => p.kind === k).length}</small></button>)}<button class="link" onClick={any}>Surprise me</button></div>
      <div class="tokens">{list.filter((t) => t.kind === kind).map((t) => { const o = others.find((p) => p.token === t.id); return <button key={t.id} role="radio" aria-checked={token === t.id} disabled={!!o} title={o ? `${t.name}: taken by ${o.name}` : t.name} class={token === t.id ? 'on' : ''} onClick={() => saveSelf({ token: t.id })}><Piece token={t.id} size={68} /><span>{t.name}</span></button>; })}</div></div>
  </div>;
}

export function Home() {
  const s = use(), [code, setCode] = useState(''), ready = !!self.name && !!s.me;
  const when = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 90 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
  return <main class="home"><Behind /><div class="sheet">
    <Logo />
    <You />
    <div class="start">
      <button class="opt go big" disabled={!ready} onClick={() => send({ t: 'create', opts: saved() })}><span class="label">Host a table</span></button>
      <form onSubmit={(e) => { e.preventDefault(); if (code.length === 4) goTo(code); }}><input value={code} maxLength={4} placeholder="Code" aria-label="Code of the table" onInput={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-Z]/g, ''))} /><button class="opt plain" disabled={!ready || code.length < 4}>Join</button></form>
    </div>
    {!self.name && <p class="hint">Enter your name first.</p>}
    {s.rooms.length > 0 && <div class="tables"><h3>Tables</h3>{s.rooms.map((r) => <button key={r.code} class="table" disabled={!ready} onClick={() => goTo(r.code)}><b>{r.code}</b><span>{r.names.join(', ')}<small>{r.playing ? `Round ${r.round}, last played ${when(r.at)}` : `${r.host} is setting up`}</small></span><em>{r.playing ? 'Continue' : r.mine ? 'Back' : 'Join'}</em></button>)}</div>}
  </div></main>;
}

export function Gate() {
  const [code, setCode] = useState('');
  return <main class="home"><Behind /><form class="sheet" onSubmit={(e) => { e.preventDefault(); saveSelf({ access: code, name: self.name || 'Player' }); }}><Logo /><label class="field">Access code<input type="password" value={code} autofocus onInput={(e) => setCode(e.currentTarget.value)} /></label><button class="opt go big"><span class="label">Enter</span></button></form></main>;
}

/** browsers only have a clipboard on https and localhost. A plain http address needs the old way */
async function copy(s: string): Promise<boolean> {
  try { if (navigator.clipboard) { await navigator.clipboard.writeText(s); return true; } } catch { /* not allowed: the old way */ }
  const t = document.createElement('textarea');
  t.value = s; t.style.cssText = 'position:fixed;opacity:0';
  document.body.append(t); t.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { t.remove(); }
}
export function LobbyView() {
  const s = use(), l = s.lobby!, host = l.host === s.me, [tab, setTab] = useState<'rules' | 'cards'>('rules'), [copied, setCopied] = useState(false), c = s.content;
  const set = (o: LobbyOpts) => { l.opts = o; remember.set('opts', JSON.stringify(o)); send({ t: 'opts', opts: o }); };
  const link = `${location.origin}/#${l.code}`, base = c?.rules ?? {}, rules = { ...base, ...l.opts.rules }, n = Object.keys(l.opts.rules).filter((k) => l.opts.rules[k] !== base[k]).length;
  return <main class="lobby">
    <section class="sheet seats">
      <Logo sub="set up the table" />
      <div class="code"><span>Code</span><b>{l.code}</b><button onClick={() => { void copy(link).then((x) => { if (!x) { prompt('Copy this link', link); return; } setCopied(true); setTimeout(() => setCopied(false), 1800); }); }}>{copied ? 'Copied' : 'Copy link'}</button></div>
      <div class="people">{l.seats.map((p) => <div key={p.id} class={p.online ? '' : 'away'}><Piece token={p.token} color={p.color} size={42} /><span>{p.name}<small>{[p.id === l.host ? 'Host' : '', p.bot ? 'Computer' : '', p.online ? '' : 'away'].filter(Boolean).join(', ')}</small></span>{host && p.id !== s.me && <button onClick={() => send({ t: 'kick', id: p.id })}>Remove</button>}</div>)}</div>
      {host && l.seats.length < 10 && <button class="link" onClick={() => send({ t: 'bot' })}>Add a computer player</button>}
      {host ? <button class="opt go big" disabled={l.seats.length < 2} onClick={() => send({ t: 'start' })}><span class="label">{l.seats.length < 2 ? 'Waiting for players' : 'Start the game'}</span></button> : <p class="hint">{l.seats.find((p) => p.id === l.host)?.name} starts the game.</p>}
      <You />
      <button class="link" onClick={() => send({ t: 'leave' })}>Leave the table</button>
    </section>
    <section class="sheet setup">
      <nav class="tabs"><button class={tab === 'rules' ? 'on' : ''} onClick={() => setTab('rules')}>House rules{n > 0 && <em>{n} changed</em>}</button><button class={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>Cards{l.opts.off.length > 0 && <em>{l.opts.off.length} off</em>}</button>{host && (n > 0 || l.opts.off.length > 0) && <button class="link" onClick={() => set({ rules: {}, off: [] })}>Back to standard</button>}</nav>
      <div class="scroll">{!c ? <p class="hint">Loading...</p> : tab === 'rules' ? <RuleForm rules={rules} base={base} set={host ? (k, v) => { const r = { ...l.opts.rules, [k]: v }; if (v === base[k]) delete r[k]; set({ ...l.opts, rules: r }); } : undefined} /> : <CardSwitches content={c} off={l.opts.off} set={host ? (off) => set({ ...l.opts, off }) : undefined} />}</div>
    </section>
  </main>;
}
export { Icon, st };
