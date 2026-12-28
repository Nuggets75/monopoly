import { useEffect, useRef, useState } from 'preact/hooks';
import type { PieceInfo } from '../shared/pieces.ts';
import { Piece } from './icons.tsx';
import { change, encode, findFiles, readModel, tokensOf, type Found } from './import.ts';
import { pieceShape, setPieces, turntable } from './scene.ts';

interface List { list: PieceInfo[]; hidden: string[] }
type Api = <T>(path: string, body?: unknown) => Promise<T>;
const newId = () => 'own-' + Math.random().toString(36).slice(2, 10);

export function Pieces({ api }: { api: Api }) {
  const [l, setL] = useState<List | null>(null), [sel, setSel] = useState(''), [say, setSay] = useState(''), [bad, setBad] = useState(''), [found, setFound] = useState<Found[] | null>(null), [tokens, setTokens] = useState<{ name: string; url: string }[] | null>(null), [run, setRun] = useState<[number, number] | null>(null), [skip, setSkip] = useState<Set<string>>(new Set());
  const save = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null), single = useRef<HTMLInputElement>(null), canvas = useRef<HTMLCanvasElement>(null), table = useRef<ReturnType<typeof turntable>>(null);
  const take = (r: List) => { setPieces(r.list); setL(r); };
  useEffect(() => { void api<List>('pieces').then(take).catch((e) => setBad(e.message)); }, []);
  const p = l?.list.find((x) => x.id === sel);
  useEffect(() => { if (!canvas.current) return; table.current ??= turntable(canvas.current); if (p) table.current?.set(p.id, '#c9a45c'); }, [p?.id, p?.v]);
  useEffect(() => () => { table.current?.stop(); table.current = null; }, []);
  if (!l) return <div class="page"><p class="hint">{bad || 'Loading...'}</p></div>;
  const post = async (b: unknown) => { try { take(await api<List>('pieces', b)); setBad(''); return true; } catch (e: any) { setBad(e.message); return false; } };
  const own = l.list.filter((x) => x.kind === 'Your own'), rest = l.list.filter((x) => x.kind !== 'Your own');

  const upload = async (jobs: { name: string; file: File }[]) => {
    const wrong: string[] = [];
    setRun([0, jobs.length]);
    for (let i = 0; i < jobs.length; i++) {
      const { name, file } = jobs[i];
      try { const g = await readModel(file.name, await file.arrayBuffer()), old = own.find((x) => x.name === name); await api('pieces', { save: { id: old?.id ?? newId(), name, data: encode(g) } }); } catch (e: any) { wrong.push(`${name} (${e.message})`); }
      setRun([i + 1, jobs.length]);
    }
    setRun(null);
    take(await api<List>('pieces'));
    setSay(`${jobs.length - wrong.length} pieces added.`);
    setBad(wrong.length ? `Not possible: ${wrong.join(', ')}` : '');
  };
  const edit = async (how: 'turn' | 'tip' | 'bigger' | 'smaller') => { if (p) await post({ save: { id: p.id, name: p.name, data: encode(change(await pieceShape(p.id), how)) } }); };
  const have = found?.filter((f) => f.file && !skip.has(f.url)) ?? [], missing = found?.filter((f) => !f.file) ?? [];

  return <div class="cols">
    <section class="col cardlist">
      <div class="tool steps"><h3>Bring your tokens over from Tabletop Simulator</h3>
        <p class="hint">Reads your save and the models Tabletop Simulator has already downloaded on this computer. The files only go to your own server.</p>
        <ol>
          <li><button onClick={() => save.current!.click()}>Choose the save</button> <span>{tokens ? `${tokens.length} tokens in it` : <>in <code>Documents\My Games\Tabletop Simulator\Saves</code>, for example <code>MonopolyTerry.json</code></>}</span></li>
          <li><button disabled={!tokens} onClick={() => folder.current!.click()}>Choose the models folder</button> <span>{found ? `${found.length - missing.length} of ${found.length} models found` : <><code>Documents\My Games\Tabletop Simulator\Mods\Models</code></>}</span></li>
          <li><button disabled={!have.length || !!run} onClick={() => void upload(have.map((f) => ({ name: f.name, file: f.file! })))}>{run ? `Adding ${run[0]} of ${run[1]}` : `Add ${have.length || ''} pieces`}</button></li>
        </ol>
        {missing.length > 0 && <p class="hint">The grey ones are not in this folder.</p>}
        {found && <div class="found">{found.map((f) => <label class={f.file ? '' : 'off'}><input type="checkbox" disabled={!f.file} checked={!!f.file && !skip.has(f.url)} onChange={() => { const s = new Set(skip); if (s.has(f.url)) s.delete(f.url); else s.add(f.url); setSkip(s); }} />{f.name}</label>)}</div>}
        <input ref={save} type="file" accept=".json" hidden onChange={async (e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; try { const t = tokensOf(JSON.parse(await f.text())); setTokens(t); setFound(null); setBad(t.length ? '' : 'No tokens in this save. Is it the right one?'); } catch { setBad('This is not a Tabletop Simulator save.'); } }} />
        <input ref={folder} type="file" hidden {...{ webkitdirectory: true }} onChange={(e) => { setFound(findFiles(tokens!, [...(e.currentTarget.files ?? [])])); e.currentTarget.value = ''; }} />
      </div>
      <div class="bar"><button onClick={() => single.current!.click()}>Add model files (OBJ, STL, GLB)</button><input ref={single} type="file" accept=".obj,.stl,.glb" multiple hidden onChange={(e) => { const l = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; if (l.length) void upload(l.map((file) => ({ name: file.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').slice(0, 40), file }))); }} /></div>
      {say && <p class="note ok">{say}</p>}{bad && <p class="note">{bad}</p>}
      {own.length > 0 && <><h3>Your own</h3><div class="tokens tall">{own.map((x) => <button key={x.id} class={x.id === sel ? 'on' : ''} onClick={() => setSel(x.id)}><Piece token={x.id} size={76} /><span>{x.name}</span></button>)}</div></>}
      <h3>Included</h3><div class="tokens tall">{rest.map((x) => <button key={x.id} class={(x.id === sel ? 'on' : '') + (l.hidden.includes(x.id) ? ' gone' : '')} onClick={() => setSel(x.id)}><Piece token={x.id} size={76} /><span>{x.name}</span></button>)}</div>
    </section>
    <section class="col editor"><div class="edit">
      <div class="show"><canvas ref={canvas} /><b>{p?.name ?? 'Choose a piece'}</b></div>
      {p?.kind === 'Your own' && <>
        <label class="arow"><span>Name</span><input value={p.name} maxLength={40} onChange={(e) => void post({ save: { id: p.id, name: e.currentTarget.value } })} /></label>
        <div class="row wrap"><button onClick={() => void edit('turn')}>Turn</button><button onClick={() => void edit('tip')}>Tip over</button><button onClick={() => void edit('bigger')}>Bigger</button><button onClick={() => void edit('smaller')}>Smaller</button><button class="bad" onClick={() => { void post({ drop: p.id }); setSel(''); }}>Delete</button></div>
      </>}
      {p && p.kind !== 'Your own' && <label class="arow"><span>Players can choose it</span><input type="checkbox" class="switch" checked={!l.hidden.includes(p.id)} onChange={() => void post({ hidden: l.hidden.includes(p.id) ? l.hidden.filter((x) => x !== p.id) : [...l.hidden, p.id] })} /></label>}
      <p class="hint">Changes to pieces count right away.</p>
    </div></section>
  </div>;
}
