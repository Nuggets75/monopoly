import type { Content, Rules } from './types.ts';
import { GROUPS, SPACES, TRACKS, STOCKS, TABLES } from './board.ts';
import { DECKS } from './cards.ts';
import { SOUNDS, soundRule } from './sounds.ts';

export interface RuleDef { def: number | boolean | string; label: string; help?: string; group: string; opts?: string[] }

/** the group's own house rules (note card in the save) are the defaults; label and help are shown in the admin panel */
export const RULES: Record<string, RuleDef> = {
  cash2: { group: 'Start', def: 8000, label: 'Starting cash, 2 players' },
  cash3: { group: 'Start', def: 7000, label: 'Starting cash, 3 players' },
  cash4: { group: 'Start', def: 6000, label: 'Starting cash, 4 players' },
  cash: { group: 'Start', def: 5000, label: 'Starting cash, 5 players and more' },
  startVouchers: { group: 'Start', def: 1, label: 'Travel vouchers at the start' },
  startRoll3: { group: 'Start', def: 1, label: 'Roll 3 cards at the start' },
  startEmployees: { group: 'Start', def: 0, label: 'Employees at the start' },
  startCorner: { group: 'Start', def: 'go', label: 'Where players start', opts: ['go', 'choice'], help: 'With a choice, everybody picks GO or Cruise on the first turn' },

  buildMode: { group: 'Building', def: 'owned', label: 'How much can be built', opts: ['owned', 'official'], help: 'House rule: with a majority, as many houses per property as you own of the group (3 of 5 = 3 houses). The full group has no cap and allows hotels. Official: majority up to hotels, full group up to skyscrapers' },
  onePerTurn: { group: 'Building', def: true, label: 'Only 1 house per property and turn' },
  evenBuild: { group: 'Building', def: true, label: 'Build evenly within a group' },
  skyscrapers: { group: 'Building', def: false, label: 'Skyscrapers allowed' },
  houses: { group: 'Building', def: 100, label: 'Houses in the bank' },
  hotels: { group: 'Building', def: 40, label: 'Hotels in the bank' },
  sellPercent: { group: 'Building', def: 50, label: 'Selling buildings returns %' },
  majorityMult: { group: 'Building', def: 2, label: 'Rent without houses, majority: times' },
  monopolyMult: { group: 'Building', def: 3, label: 'Rent without houses, monopoly: times' },
  railBuilding: { group: 'Building', def: 100, label: 'Price of a Train Depot' },
  cabBuilding: { group: 'Building', def: 150, label: 'Price of a Cab Stand' },
  harborBuilding: { group: 'Building', def: 200, label: 'Price of a Harbor Port' },
  airportBuilding: { group: 'Building', def: 250, label: 'Price of an Airport Terminal' },
  transitBuildingMult: { group: 'Building', def: 2, label: 'Transit building multiplies rent by' },
  mortgageFee: { group: 'Building', def: 10, label: 'Fee for lifting a mortgage, %' },

  advanceNoRent: { group: 'Moving', def: true, label: '"Advance to" cards: no rent', help: 'Your house rule 6' },
  speedFaces: { group: 'Moving', def: '1,2,3,M,M,B', label: 'Faces of the speed die', help: 'Numbers, M = go to the next unowned property, B = bus' },
  doubles: { group: 'Moving', def: 'whites', label: 'After doubles', opts: ['whites', 'all'], help: 'Your house rule: the two white dice are rolled again, and the next property or the bus of the speed die comes after the last roll. The third double leads to jail either way' },
  bridgeMin: { group: 'Moving', def: 7, label: 'London Bridge: cross from a roll of' },
  maxVouchers: { group: 'Moving', def: 5, label: 'Travel vouchers a player can hold', help: 'Your house rule 8' },
  bus: { group: 'Moving', def: 'voucher', label: 'Rolling the bus', opts: ['voucher', 'any', 'official'], help: 'Your house rule: use a travel voucher or take a new one. Official: take one or go to the next card space, using a voucher before that is extra' },
  combine: { group: 'Moving', def: 'steps', label: 'Combined travel vouchers', opts: ['steps', 'sum'], help: 'Your house rule: one after the other, every space counts. Official: added up, only the last space counts' },
  railVoucher: { group: 'Moving', def: false, label: 'Landing on a railroad gives a travel voucher', help: 'Your house rule: no. Official: yes, when the dice take you there' },
  bonusWorks: { group: 'Moving', def: true, label: 'Bonus also gives a Public Works card', help: 'Your house rule, like GO and Cruise' },
  transitFare: { group: 'Moving', def: 50, label: 'Travelling from cabs, harbors, airports: to the owner' },
  transitFareOwn: { group: 'Moving', def: 20, label: 'The same as the owner: to the Pool' },
  payReverse: { group: 'Moving', def: true, label: 'Pay corners also pay when moving backwards' },
  passOnLand: { group: 'Moving', def: false, label: '"Passing" a building also means landing on it' },

  noRentInJail: { group: 'Jail', def: true, label: 'No rent for players in jail', help: 'Your house rule 7' },
  bail: { group: 'Jail', def: 50, label: 'Bail (to the Pool)' },
  jailTurns: { group: 'Jail', def: 3, label: 'Tries to roll doubles before bail is due' },

  maxEvents: { group: 'Cards', def: 2, label: 'Global Events active at once', help: 'Your house rule 5' },
  wildDecks: { group: 'Cards', def: 'chance,cc,shen,shady,travel,roll3', label: 'Decks for Wild Card', help: 'Your house rule 4: no employees, no Public Works' },
  secretCards: { group: 'Cards', def: false, label: 'Kept cards are secret', help: 'Others only see how many Chance, Community Chest, Shenanigans and Shady Business cards you keep' },
  reactSecs: { group: 'Cards', def: 20, label: 'Seconds to react with a card (0 = no limit)' },
  heartMin: { group: 'Cards', def: 200, label: 'Ask for "Fatal Heart Attack" from a loss of' },

  stockPass: { group: 'Money', def: true, label: 'Passing the Stock Exchange pays you your own dividends', help: 'Your house rule. Landing pays everybody and lets you buy a share' },
  investMax: { group: 'Money', def: 300, label: 'Highest investment' },
  investPass: { group: 'Money', def: 2, label: 'Investment pays when passing: times' },
  investLand: { group: 'Money', def: 3, label: 'Investment pays when landing: times' },
  roll3One: { group: 'Money', def: 50, label: 'Roll 3: one number' },
  roll3Two: { group: 'Money', def: 200, label: 'Roll 3: two numbers' },
  roll3Three: { group: 'Money', def: 1000, label: 'Roll 3: three numbers' },
  roll3Own: { group: 'Money', def: 1500, label: 'Roll 3: three numbers, own roll' },
  pool: { group: 'Money', def: 0, label: 'Pool at the start' },
  tradeBuilt: { group: 'Money', def: false, label: 'Properties with houses can be traded' },
  endFirst: { group: 'Money', def: false, label: 'Game ends with the first bankruptcy' },
  ...Object.fromEntries(Object.entries(SOUNDS).map(([id, s]): [string, RuleDef] => [soundRule(id), { group: 'Sounds', def: Object.keys(s.opts)[0], label: s.label, opts: [...Object.keys(s.opts), 'off'] }])),
};

export function defaultRules(): Rules {
  return Object.fromEntries(Object.entries(RULES).map(([k, r]) => [k, r.def]));
}

/** saved games from before a rule existed get its default */
export function withRules(c: Content): Content { return { ...c, rules: { ...defaultRules(), ...c.rules } }; }

export function defaultContent(): Content {
  return structuredClone({ name: 'Our version', rev: 0, rules: defaultRules(), groups: GROUPS, tracks: TRACKS, spaces: SPACES, decks: DECKS, stocks: STOCKS, tables: TABLES });
}
