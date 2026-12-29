import { render, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { press } from './press.ts';
import { Chat, Flights, Hand, Moves, Over, Owner, Pops, Top } from './hud.tsx';
import { Sprites } from './icons.tsx';
import { Gate, Home, LobbyView } from './lobby.tsx';
import { Action, Belongings, Events, Log, OpenSpace, Players } from './panels.tsx';
import { setVolume, volume } from './sound.ts';
import { Stage } from './stage.tsx';
import { bump, connect, send, st, use } from './store.ts';
import { ink, take } from './draw.tsx';
import { GameOver, PilesDialog, RulesDialog, Tools } from './tools.tsx';
import { TradeDialog } from './trade.tsx';

/** phones and small windows have no room for windows on the table */
function useSmall() { const q = '(max-width:920px), (max-height:520px)', [on, set] = useState(matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []); return on; }
function Game() {
  const s = use(), v = s.s!, host = s.lobby?.host === s.me, small = useSmall(), [box, setBox] = useState<'' | 'tools' | 'rules' | 'trade'>(''), [to, setTo] = useState<string | undefined>(), trade = (x?: string) => { setTo(x); setBox('trade'); };
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBox(''); s.open = null; s.pile = null; s.held = null; s.pickSpace = null; s.placing = null; if (ink.tool) take(''); bump(); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  // a card that is open goes away with a click anywhere. On the board the click does nothing else, a button does its work as well
  useEffect(() => {
    let last = -1e9;
    const shut = () => { st.open = null; st.held = null; bump(); };
    const click = (e: MouseEvent) => {
      const gap = e.timeStamp - last;
      last = e.timeStamp;
      const t = e.target as Element, o = st.open, h = st.held, from = st.from, control = !!t.closest('button,input,a,select,label');
      if ((o === null && h === null) || press.drag) return;
      if (!document.querySelector('.pop:not(.yours),.opened')) { st.open = st.held = null; return; } // nothing to be seen, so nothing to close
      // the second half of a double click: it has just opened, so it stays
      const again = e.detail > 1 || gap < 250;
      if (t.closest('.pop:not(.yours),.opened')) { if (!control && !again) shut(); return; }
      if (t.closest('.stage') && !control && !t.closest('.overlay,.offline,rect.pick') && !st.pickSpace) { e.stopPropagation(); if (!again) shut(); return; }
      if (again) { if (t.closest('.mini-card')) e.stopPropagation(); return; }
      setTimeout(() => { if (st.open === o && st.held === h && st.from === from) shut(); });
    };
    addEventListener('click', click, true);
    return () => removeEventListener('click', click, true);
  }, []);
  // after a click the keys belong to the table again, not to the button
  useEffect(() => { const f = (e: MouseEvent) => { if (e.detail > 0) (document.activeElement as HTMLElement | null)?.closest('button')?.blur(); }; addEventListener('click', f); return () => removeEventListener('click', f); }, []);
  const boxes = <>
    {box === 'tools' && <Tools close={() => setBox('')} />}
    {box === 'rules' && <RulesDialog close={() => setBox('')} />}
    {box === 'trade' && <TradeDialog to={to} close={() => setBox('')} />}
    {s.pile && <PilesDialog deck={s.pile} host={host} />}
    {v.over && !s.busy && <GameOver />}
  </>;
  if (small) return <Small host={host} open={setBox} trade={trade}>{boxes}</Small>;
  return <div class="room">
    <Stage wide />
    <Over />
    <Pops />
    <Top host={host} open={setBox} trade={trade} />
    <Hand onTrade={() => trade()} />
    <Chat /><Moves /><Owner onTrade={trade} />
    <Flights />
    {boxes}
  </div>;
}
function Small({ host, open, trade, children }: { host: boolean; open: (x: 'tools' | 'rules') => void; trade: (to?: string) => void; children: ComponentChildren }) {
  const s = use(), v = s.s!, [pane, setPane] = useState<'do' | 'mine' | 'all' | 'log'>('do'), [vol, setVol] = useState(volume()), [sure, setSure] = useState(false);
  useEffect(() => { if (s.mine.length) setPane('do'); }, [s.mine[0]?.id]);
  return <div class={'game pane-' + pane}>
    <header class="top">
      <b class="mark">INSANE</b><span>Round {v.round}</span><span>Table {s.lobby?.code}</span>
      <i class="grow" />
      {host && <><button disabled={!s.canUndo} onClick={() => send({ t: 'undo' })} title="Take back the last step of the game">Undo</button><button onClick={() => open('tools')}>Table tools</button></>}
      <button onClick={() => open('rules')}>Rules and cards</button>
      <label class="vol" title="Volume">Sound<input type="range" min={0} max={1} step={0.05} value={vol} onInput={(e) => { setVol(+e.currentTarget.value); setVolume(+e.currentTarget.value); }} /></label>
      {sure ? <><button class="bad" onClick={() => send({ t: 'leave' })}>Leave now</button><button onClick={() => setSure(false)}>Stay</button></> : <button onClick={() => { setSure(true); setTimeout(() => setSure(false), 4000); }}>Leave</button>}
    </header>
    <aside class="left"><Players /><Events /><Log /></aside>
    <Stage />
    <aside class="right"><Action /><Belongings onTrade={trade} /></aside>
    <OpenSpace />
    <nav class="panes">{([['do', 'Your turn'], ['mine', 'Yours'], ['all', 'Players'], ['log', 'Log']] as const).map(([k, t]) => <button class={pane === k ? 'on' : ''} onClick={() => setPane(k)}>{t}{k === 'do' && s.mine.length > 0 && <i class="dot" />}</button>)}</nav>
    {children}
  </div>;
}

function App() {
  const s = use();
  return <>
    <Sprites />
    {s.access ? <Gate /> : !s.lobby ? <Home /> : !s.lobby.playing || !s.s || !s.geo ? <LobbyView /> : <Game />}
    <div class="errors" role="alert">{s.errors.map((e) => <p key={e.id}>{e.text}</p>)}{s.stale && <p>There is a new version. <button onClick={() => location.reload()}>Load it</button></p>}{!s.on && !s.lobby?.playing && <p>Connecting...</p>}</div>
  </>;
}
connect();
render(<App />, document.getElementById('app')!);
if (location.search.includes('debug')) Object.assign(window, { st, send, bump });
