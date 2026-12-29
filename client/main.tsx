import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Sprites } from './icons.tsx';
import { Gate, Home, LobbyView } from './lobby.tsx';
import { Action, Belongings, Events, Log, OpenSpace, Players } from './panels.tsx';
import { setVolume, volume } from './sound.ts';
import { Stage } from './stage.tsx';
import { bump, connect, send, st, use } from './store.ts';
import { GameOver, PilesDialog, RulesDialog, Tools } from './tools.tsx';
import { TradeDialog } from './trade.tsx';

function Game() {
  const s = use(), v = s.s!, host = s.lobby?.host === s.me, [box, setBox] = useState<'' | 'tools' | 'rules' | 'trade'>(''), [to, setTo] = useState<string | undefined>(), [pane, setPane] = useState<'do' | 'mine' | 'all' | 'log'>('do'), [vol, setVol] = useState(volume()), [sure, setSure] = useState(false);
  useEffect(() => { if (s.mine.length) setPane('do'); }, [s.mine[0]?.id]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBox(''); s.open = null; s.pile = null; s.pickSpace = null; bump(); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  return <div class={'game pane-' + pane}>
    <header class="top">
      <b class="mark">INSANE</b><span>Round {v.round}</span><span>Table {s.lobby?.code}</span>
      <i class="grow" />
      {host && <><button disabled={!s.canUndo} onClick={() => send({ t: 'undo' })} title="Take back the last step of the game">Undo</button><button onClick={() => setBox('tools')}>Table tools</button></>}
      <button onClick={() => setBox('rules')}>Rules and cards</button>
      <label class="vol" title="Volume">Sound<input type="range" min={0} max={1} step={0.05} value={vol} onInput={(e) => { setVol(+e.currentTarget.value); setVolume(+e.currentTarget.value); }} /></label>
      {sure ? <><button class="bad" onClick={() => send({ t: 'leave' })}>Leave now</button><button onClick={() => setSure(false)}>Stay</button></> : <button onClick={() => { setSure(true); setTimeout(() => setSure(false), 4000); }}>Leave</button>}
    </header>
    <aside class="left"><Players /><Events /><Log /></aside>
    <Stage />
    <aside class="right"><Action /><Belongings onTrade={(x) => { setTo(x); setBox('trade'); }} /></aside>
    <OpenSpace />
    <nav class="panes">{([['do', 'Your turn'], ['mine', 'Yours'], ['all', 'Players'], ['log', 'Log']] as const).map(([k, t]) => <button class={pane === k ? 'on' : ''} onClick={() => setPane(k)}>{t}{k === 'do' && s.mine.length > 0 && <i class="dot" />}</button>)}</nav>
    {box === 'tools' && <Tools close={() => setBox('')} />}
    {box === 'rules' && <RulesDialog close={() => setBox('')} />}
    {box === 'trade' && <TradeDialog to={to} close={() => setBox('')} />}
    {s.pile && <PilesDialog deck={s.pile} host={host} />}
    {v.over && !s.busy && <GameOver />}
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
