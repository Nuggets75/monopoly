// Everything the admin panel can change is "Content". Everything that changes during a game is "State".

export type Kind = 'prop' | 'rail' | 'cab' | 'harbor' | 'airport' | 'utility';
export type DeckId = 'chance' | 'cc' | 'shen' | 'shady' | 'global' | 'works' | 'emp' | 'travel' | 'roll3';

export interface Space {
  id: string;
  name: string;
  /** prop/rail/... are buyable; the rest are special fields, see SPACE_TYPES in schema.ts */
  type: string;
  group?: string;
  price?: number;
  /** cost of one house (hotel and skyscraper cost the same again) */
  house?: number;
  /** rent: empty, 1-4 houses, hotel, skyscraper */
  rent?: number[];
  /** a public works building can stand here */
  pw?: boolean;
  /** numbers of a special field */
  v?: Record<string, number | string>;
  icon?: string;
  text?: string;
}

export interface Group { id: string; name: string; color: string; ink?: string }

/** the corner fields and the four sides, clockwise: bottom right corner first */
export interface Track { id: string; board: 0 | 1; ring: number; name: string; color: string; spaces: string[] }

export interface Fx { op: string; [k: string]: any }

export interface Card {
  id: string;
  title: string;
  text: string;
  /** copies in the deck; 0 = switched off */
  n: number;
  /** when it takes effect: 'now', or the moment a kept card can be played */
  use: string;
  fx: Fx[];
  /** public works: price to build ('3h' = three houses of the group). employees: salary per use */
  cost?: number | string;
  tradable?: boolean;
  /** added or changed by the group compared with the original mod */
  own?: boolean;
}

export interface Stock { id: string; name: string; color: string; par: number; div: number[]; shares: number }

export interface Rules { [k: string]: number | boolean | string }

export interface Content {
  name: string;
  rev: number;
  rules: Rules;
  groups: Group[];
  tracks: Track[];
  spaces: Space[];
  decks: Record<DeckId, Card[]>;
  stocks: Stock[];
  /** rent by number owned */
  tables: Record<'rail' | 'cab' | 'harbor' | 'airport' | 'utility', number[]>;
}

// ---------------------------------------------------------------- state

export interface Held { uid: number; id: string; deck: DeckId; /** stunt double */ copy?: string; /** bought at the Stables, not part of the deck */ extra?: boolean }
export interface Court { uid: number; title: string; amount: number; per?: Record<string, number | string>; to?: string; card?: Held; space?: boolean }

export interface Player {
  id: string;
  name: string;
  token: string;
  color: string;
  bot?: boolean;
  cash: number;
  pos: string;
  track: string;
  invest: number;
  hand: Held[];
  vouchers: Held[];
  roll3: Held[];
  emps: Held[];
  works: Held[];
  court: Court[];
  stocks: Record<string, number>;
  loans: Record<string, number>;
  jail: number; // 0 = free, otherwise the number of the jail turn
  skip: number;
  out?: boolean;
  reverse?: boolean;
  subway?: boolean;
  noSpeed?: number;
  extraDice?: number;
  noRentUntil?: boolean;
  bridge?: boolean; // crosses the bridge on the next move, whatever the roll
  transit?: boolean; // changes tracks on the next move, whatever the roll
  safe?: string; // group with an FBI safehouse
  ins?: { amt: number; rolls: number; rate: number };
  soup?: number;
  squat?: { space: string; left: number; rate: number };
  start?: boolean; // has not picked a starting corner yet
  stats: { rentPaid: number; rentGot: number; rolls: number; jail: number };
}

export interface Deed { owner: string | null; houses: number; mort: boolean; bldg?: boolean; works?: Held & { left?: number; cool?: number; target?: string; horses?: number }; built?: number }
export interface ActiveEvent { uid: number; id: string; kept: number; ignore: string[] }

export interface Trade { id: number; from: string; to: string; give: Offer; get: Offer; note?: string }
export interface Offer { cash: number; props: string[]; hand: number[]; vouchers: number[]; roll3: number[]; emps: number[]; works: number[]; stocks: Record<string, number> }

export interface State {
  id: string;
  started: number;
  seed: number;
  uid: number;
  turnNo: number;
  round: number;
  players: Player[];
  turn: string;
  phase: string;
  dice?: Roll;
  pool: number;
  deeds: Record<string, Deed>;
  piles: Record<DeckId, { draw: string[]; out: string[] }>;
  removed: string[];
  events: ActiveEvent[];
  divMods: { stock: string; factor: number; left: number }[];
  bank: Record<string, number>;
  trades: Trade[];
  over?: { winner: string | null; why: string };
  dir: 1 | -1;
}

export interface Roll { white: number[]; speed: string; extra: number[]; total: number; pips: number; doubles: boolean; triple: boolean }

export interface Opt { id: string; label: string; sub?: string; card?: { deck: DeckId; id: string }; space?: string; player?: string; tone?: 'go' | 'bad' | 'plain'; off?: boolean }

/** a question to one player; the game waits until all open prompts are answered */
export interface Prompt {
  id: number;
  p: string;
  kind: 'pick' | 'space' | 'number' | 'bid' | 'debt' | 'turn';
  title: string;
  text?: string;
  opts?: Opt[];
  spaces?: string[];
  min?: number;
  max?: number;
  step?: number;
  def?: any;
  /** seconds until the default answer is given (reaction cards) */
  secs?: number;
  /** milliseconds left, for the browser */
  left?: number;
  card?: { deck: DeckId; id: string };
  space?: string;
  /** only the white dice are rolled now */
  whites?: boolean;
  amount?: number;
  to?: string;
}

export type Ev =
  | { t: 'log'; text: string; p?: string; tone?: string; /** only this player sees it / everybody else does */ only?: string; but?: string }
  | { t: 'dice'; p: string; white: number[]; speed: string; extra: number[]; why: string; /** the speed die of an earlier roll that is still to be used */ kept?: string }
  | { t: 'move'; p: string; path: string[]; tracks: string[]; direct?: boolean }
  | { t: 'money'; from: string | null; to: string | null; amount: number; why: string }
  | { t: 'card'; p: string; deck: DeckId; id: string; act: string; /** the others only see the back */ only?: string }
  | { t: 'banner'; title: string; text?: string; p?: string; tone?: string }
  | { t: 'bids'; space: string; bids: Record<string, number>; winner: string | null };
