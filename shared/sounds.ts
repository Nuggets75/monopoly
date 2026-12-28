/** what can be heard, and which recordings there are for it (client/sounds). The first choice is the standard.
 *  A choice with several files plays a different one each time. The admin picks per sound; "off" is always possible */
export interface SoundDef { label: string; opts: Record<string, { name: string; files: string[] }> }
const n = (name: string, count: number) => Array.from({ length: count }, (_, i) => name + (i + 1));
export const SOUNDS: Record<string, SoundDef> = {
  dice: { label: 'Rolling the dice', opts: { throw: { name: 'Thrown on the table', files: n('dice', 3) }, cup: { name: 'Shaken in a cup, then thrown', files: n('cup', 2) } } },
  step: { label: 'A piece moves one space', opts: { knock: { name: 'Knock on the table', files: n('step', 4) }, wood: { name: 'Wood on wood', files: n('wood', 4) }, chip: { name: 'Click of a poker chip', files: n('chip', 4) } } },
  fly: { label: 'A piece moves directly', opts: { swoosh: { name: 'Swoosh', files: ['swoosh1'] }, fan: { name: 'Cards sliding', files: n('fan', 2) } } },
  gain: { label: 'Money comes in', opts: { coins: { name: 'Coins', files: n('coins', 2) }, chips: { name: 'Poker chips', files: n('chips', 3) }, till: { name: 'Cash register', files: ['till1'] } } },
  pay: { label: 'Money goes out', opts: { bills: { name: 'Paper bills', files: n('bill', 3) }, fan: { name: 'Fanned out', files: n('fan', 2) }, coins: { name: 'Coins', files: n('coins', 2) }, chips: { name: 'Poker chips', files: n('chips', 3) } } },
  buy: { label: 'A property is bought', opts: { till: { name: 'Cash register', files: ['till1'] }, bell: { name: 'Desk bell', files: ['bell1'] }, coins: { name: 'Coins', files: n('coins', 2) } } },
  draw: { label: 'A card is drawn', opts: { slide: { name: 'Slid from the deck', files: n('slide', 5) }, place: { name: 'Laid on the table', files: n('place', 3) } } },
  place: { label: 'A card is played, a trade is done', opts: { place: { name: 'Laid on the table', files: n('place', 3) }, slide: { name: 'Slid from the deck', files: n('slide', 5) } } },
  shuffle: { label: 'The game starts', opts: { shuffle: { name: 'Shuffling the cards', files: ['shuffle1'] }, bell: { name: 'Desk bell', files: ['bell1'] } } },
  build: { label: 'Something is built', opts: { wood: { name: 'Wooden hammer', files: n('hammer', 2) }, nail: { name: 'Steel hammer', files: ['nail1'] } } },
  turn: { label: 'It is your turn', opts: { bell: { name: 'Desk bell', files: ['bell1'] }, bright: { name: 'Larger bell', files: ['bell2'] }, ding: { name: 'Short ding', files: ['ding1'] } } },
  bad: { label: 'Bad news', opts: { thud: { name: 'Deep thud', files: ['thud1'] }, door: { name: 'Heavy door', files: ['door1'] } } },
  jail: { label: 'Somebody goes to jail', opts: { gate: { name: 'Iron gate', files: ['gate1'] }, door: { name: 'Heavy door', files: ['door1'] } } },
  gavel: { label: 'An auction starts', opts: { twice: { name: 'Gavel, two blows', files: ['gavel1'] }, once: { name: 'Gavel, one blow', files: ['gavel2'] } } },
  sold: { label: 'An auction ends', opts: { once: { name: 'Gavel, one blow', files: ['gavel2'] }, twice: { name: 'Gavel, two blows', files: ['gavel1'] } } },
  win: { label: 'Somebody wins', opts: { applause: { name: 'Applause', files: ['applause1'] }, trumpet: { name: 'Trumpet', files: ['trumpet1'] } } },
  chat: { label: 'Chat message', opts: { ding: { name: 'Short ding', files: ['ding1'] }, chip: { name: 'Click of a poker chip', files: n('chip', 4) } } },
};
/** the rule that holds the choice for a sound */
export const soundRule = (id: string) => 'sound_' + id;
