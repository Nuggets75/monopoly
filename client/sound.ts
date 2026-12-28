/** all sounds are made on the spot, there are no files */
let ac: AudioContext | null = null, out: GainNode | null = null;
const get = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
let vol = +get('vol', '0.5');
export const volume = () => vol;
export function setVolume(v: number) { vol = v; if (out) out.gain.value = v; try { localStorage.setItem('vol', String(v)); } catch { /* private window */ } }
addEventListener('pointerdown', () => { ac ??= new AudioContext(); if (!out) { out = ac.createGain(); out.gain.value = vol; out.connect(ac.destination); } void ac.resume(); }, { passive: true });

function tone(f: number, at: number, len: number, type: OscillatorType = 'sine', g = 0.2, to?: number) {
  if (!ac || !out) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), a = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.008); a.gain.exponentialRampToValueAtTime(0.0008, t + len);
  o.connect(a).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function noise(at: number, len: number, f: number, g = 0.25, q = 1.2) {
  if (!ac || !out) return;
  const n = Math.ceil(ac.sampleRate * len), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ac.createBufferSource(), w = ac.createBiquadFilter(), a = ac.createGain();
  s.buffer = b; w.type = 'bandpass'; w.frequency.value = f; w.Q.value = q; a.gain.value = g;
  s.connect(w).connect(a).connect(out); s.start(ac.currentTime + at);
}
const S: Record<string, () => void> = {
  dice: () => { for (let i = 0; i < 8; i++) noise(i * 0.075 + Math.random() * 0.03, 0.05, 1500 + Math.random() * 1500, 0.5 - i * 0.04, 3); noise(0.68, 0.09, 900, 0.6, 2); },
  step: () => noise(0, 0.045, 700 + Math.random() * 180, 0.42, 3),
  fly: () => tone(300, 0, 0.35, 'sine', 0.12, 900),
  gain: () => { tone(1318, 0, 0.16, 'triangle', 0.16); tone(1760, 0.07, 0.3, 'triangle', 0.16); noise(0, 0.05, 5000, 0.1); },
  lose: () => { tone(440, 0, 0.14, 'triangle', 0.14); tone(311, 0.09, 0.26, 'triangle', 0.14); },
  card: () => { noise(0, 0.09, 2600, 0.35, 0.8); noise(0.07, 0.05, 4200, 0.2, 1); },
  build: () => { noise(0, 0.05, 1100, 0.6, 4); noise(0.16, 0.05, 1200, 0.6, 4); noise(0.32, 0.06, 1000, 0.6, 4); },
  turn: () => { tone(784, 0, 0.35, 'sine', 0.2); tone(1175, 0.13, 0.55, 'sine', 0.2); },
  bad: () => { tone(233, 0, 0.28, 'sawtooth', 0.09); tone(196, 0.2, 0.5, 'sawtooth', 0.09); },
  gavel: () => { noise(0, 0.07, 520, 0.9, 3); noise(0.22, 0.09, 480, 0.9, 3); },
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.4, 'triangle', 0.2)),
  chat: () => tone(1046, 0, 0.12, 'sine', 0.1),
};
export function sound(k: keyof typeof S | string) { if (vol > 0 && ac && !document.hidden) S[k]?.(); }
