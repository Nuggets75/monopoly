import type { Content, Ev, Prompt, State } from './types.ts';
import type { PieceInfo } from './pieces.ts';
import type { LobbyOpts } from './setup.ts';
import type { Line } from './ink.ts';

export interface SeatInfo { id: string; name: string; token: string; color: string; bot?: boolean; online: boolean }
export interface RoomBrief { code: string; host: string; names: string[]; playing: boolean; round: number; mine: boolean; at: number }
export interface Lobby { code: string; host: string; seats: SeatInfo[]; opts: LobbyOpts; playing: boolean }
export interface Extra { worth: number; bail: number; court: number }
/** the state as one player sees it: without the order of the piles */
export type View = Omit<State, 'seed' | 'piles'> & { piles: Record<string, { draw: number; out: string[] }>; extra: Record<string, Extra> };
export interface Waiting { p: string; kind: string; title: string; left?: number }
/** what the receiving player could build right now */
export interface Can { build: Record<string, { cost: number; err?: string }>; transit: Record<string, number>; works: Record<string, { space: string; cost: number; err?: string }[]> }
export interface LogLine { text: string; p?: string; tone?: string; only?: string; but?: string }
export interface Look {
  space: string; rent: number; why: string[]; per?: number;
}

export type S2C =
  | { t: 'you'; id: string; build: string; access: boolean }
  | { t: 'pieces'; list: PieceInfo[] }
  | { t: 'rooms'; list: RoomBrief[] }
  | { t: 'lobby'; lobby: Lobby | null }
  | { t: 'content'; content: Content }
  | { t: 'state'; s: View; ev: Ev[]; mine: Prompt[]; wait: Waiting[]; canUndo: boolean; can: Can | null; fresh?: boolean }
  | { t: 'log'; list: LogLine[] }
  | { t: 'look'; look: Look }
  | { t: 'chat'; from: string; text: string; at: number }
  /** all lines on the table */
  | { t: 'ink'; list: Line[] }
  /** a new line, or more points for one that is there. end: it is finished */
  | { t: 'draw'; line: Line; end: boolean }
  /** lines that are replaced by what is left of them */
  | { t: 'cut'; list: [id: string, left: Line[]][] }
  | { t: 'err'; text: string };

export type C2S =
  | { t: 'hello'; secret: string; name: string; token: string; color: string; access?: string }
  | { t: 'create'; opts: LobbyOpts }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | { t: 'opts'; opts: LobbyOpts }
  | { t: 'kick'; id: string }
  | { t: 'bot' }
  | { t: 'start' }
  | { t: 'close' }
  | { t: 'answer'; id: number; v: any }
  | { t: 'act'; a: any }
  | { t: 'poke'; id: string }
  | { t: 'undo' }
  | { t: 'look'; space: string }
  | { t: 'draw'; /** the number of the line in this browser */ n: string; w: number; pts: number[]; end?: boolean }
  | { t: 'erase'; r: number; pts: number[] }
  | { t: 'wipe'; all?: boolean }
  | { t: 'chat'; text: string };
