/** recordings from client/sounds, chosen in shared/sounds.ts and in the admin panel */
import { SOUNDS, soundRule } from '../shared/sounds.ts';

declare const __BUILD__: string;
let ac: AudioContext | null = null, out: GainNode | null = null, picks: Record<string, unknown> = {};
const get = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
let vol = +get('vol', '0.6');
const loud = () => vol * 1.3;
export const volume = () => vol;
export function setVolume(v: number) { vol = v; if (out) out.gain.value = loud(); try { localStorage.setItem('vol', String(v)); } catch { /* private window */ } }

const files = new Map<string, Promise<AudioBuffer | null>>(), last = new Map<string, string>();
function file(name: string): Promise<AudioBuffer | null> {
  let f = files.get(name);
  if (!f) {
    f = fetch(`/sounds/${name}.mp3?v=${typeof __BUILD__ === 'undefined' ? '' : __BUILD__}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((b) => ac!.decodeAudioData(b)).catch(() => { files.delete(name); return null; });
    files.set(name, f);
  }
  return f;
}
const chosen = (id: string, pick?: string) => { const o = SOUNDS[id].opts, k = pick ?? String(picks[soundRule(id)] ?? ''); return k === 'off' ? null : o[k] ?? Object.values(o)[0]; };
const load = () => { if (ac) for (const id in SOUNDS) for (const f of chosen(id)?.files ?? []) void file(f); };
/** the choices of this table */
export function setSounds(rules: Record<string, unknown>) { picks = rules; load(); }

// browsers stay silent until the first click or key
function wake() {
  if (!ac) { ac = new AudioContext(); out = ac.createGain(); out.gain.value = loud(); out.connect(ac.destination); load(); }
  if (ac.state !== 'running') void ac.resume();
}
addEventListener('pointerdown', wake, { passive: true });
addEventListener('keydown', wake, { passive: true });

/** gain and rate change the recording a little; at = seconds from now; pick = another choice than the table's */
export interface Play { gain?: number; rate?: number; at?: number; pick?: string }
/** these are tuned, the others sound a little different every time */
const PURE = new Set(['turn', 'win', 'buy', 'chat', 'shuffle']);
export function sound(id: string, { gain = 1, rate = 1, at = 0, pick }: Play = {}) {
  if (!(id in SOUNDS) || !ac || !out || (!pick && (vol <= 0 || document.hidden && id !== 'turn'))) return;
  const c = chosen(id, pick);
  if (!c) return;
  const l = c.files.length > 1 ? c.files.filter((f) => f !== last.get(id)) : c.files, name = l[Math.floor(Math.random() * l.length)], when = ac.currentTime + at;
  last.set(id, name);
  void file(name).then((b) => {
    // a recording that had to be fetched first and comes much too late is left out
    if (!b || !ac || !out || (!pick && ac.currentTime - when > 0.4)) return;
    const s = ac.createBufferSource(), g = ac.createGain(), free = PURE.has(id) ? 0 : 1;
    s.buffer = b;
    s.playbackRate.value = rate * (1 + free * (Math.random() - 0.5) * 0.08);
    g.gain.value = gain * (1 - free * Math.random() * 0.18);
    s.connect(g).connect(pick && vol < 0.15 ? ac.destination : out);
    s.start(Math.max(when, ac.currentTime));
  });
}
