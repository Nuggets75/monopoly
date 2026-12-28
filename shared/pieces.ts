export type PieceKind = 'Your own' | 'Vehicles' | 'Objects' | 'Animals';
export interface PieceInfo { id: string; name: string; kind: PieceKind; /** changes with the file */ v?: string }
const P = (kind: PieceKind, l: Record<string, string>): PieceInfo[] => Object.entries(l).map(([id, name]) => ({ id, name, kind }));
/** the pieces that come with the game; the models are in tokens/. More can be added on the admin page */
export const BUILTIN: PieceInfo[] = [
  ...P('Vehicles', { racer: 'Race car', tank: 'Tank', mech: 'Mech', train: 'Locomotive', truck: 'Monster truck', tractor: 'Tractor', motorbike: 'Motorbike', jet: 'Fighter jet', biplane: 'Biplane', heli: 'Helicopter', battleship: 'Battleship', sailship: 'Sailing ship', submarine: 'Submarine', rocket: 'Rocket', ufo: 'UFO' }),
  ...P('Objects', { cannon: 'Cannon', anvil: 'Anvil', teapot: 'Teapot', trophy: 'Trophy', crown: 'Crown', moneybag: 'Bag of money', diamond: 'Diamond', safe: 'Safe', key: 'Key', padlock: 'Padlock', handcuffs: 'Handcuffs', castle: 'Castle tower', lighthouse: 'Lighthouse', anchor: 'Anchor', lantern: 'Lantern', hourglass: 'Hourglass', helmet: 'Knight helmet', sword: 'Sword in the stone', chessknight: 'Chess knight', chessking: 'Chess king', revolver: 'Revolver', grenade: 'Grenade', bomb: 'Bomb', skull: 'Skull', gravestone: 'Gravestone', tophat: 'Top hat', cowboyboot: 'Cowboy boot', guitar: 'Guitar', beer: 'Beer', barrel: 'Barrel', gear: 'Gear', typewriter: 'Typewriter', phone: 'Telephone', toilet: 'Toilet', icecream: 'Ice cream', die: 'Die' }),
  ...P('Animals', { dog: 'Dog', cat: 'Cat', bull: 'Bull', bear: 'Bear', elephant: 'Elephant', rhino: 'Rhino', horse: 'Horse', gorilla: 'Gorilla', pig: 'Pig', rat: 'Rat', shark: 'Shark', penguin: 'Penguin', duck: 'Duck', trex: 'T-rex' }),
];
