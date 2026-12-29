import type { Group, Space, Track, Stock } from './types.ts';

// Both boards as they are in the group's own version of the mod (save "Very New Start Go Go", May 2026).

export const GROUPS: Group[] = [
  { id: 'detroit', name: 'Detroit', color: '#ffa9a9' },
  { id: 'neworleans', name: 'New Orleans', color: '#80ff80' },
  { id: 'houston', name: 'Houston', color: '#ffe680' },
  { id: 'atlanta', name: 'Atlanta', color: '#008066', ink: '#fff' },
  { id: 'chicago', name: 'Chicago', color: '#800033', ink: '#fff' },
  { id: 'saltlake', name: 'Salt Lake City', color: '#aa8800' },
  { id: 'philly', name: 'Philadelphia', color: '#ffb380' },
  { id: 'la', name: 'Los Angeles', color: '#9f5fff', ink: '#fff' },
  { id: 'purple', name: 'Dark Purple', color: '#550d3a', ink: '#fff' },
  { id: 'lightblue', name: 'Light Blue', color: '#87a5d7' },
  { id: 'pink', name: 'Pink', color: '#ef3878' },
  { id: 'orange', name: 'Orange', color: '#f58023' },
  { id: 'red', name: 'Red', color: '#d40000', ink: '#fff' },
  { id: 'yellow', name: 'Yellow', color: '#ffcc00' },
  { id: 'green', name: 'Green', color: '#098733', ink: '#fff' },
  { id: 'blue', name: 'Dark Blue', color: '#284ea1', ink: '#fff' },
  { id: 'miami', name: 'Miami', color: '#aa4400', ink: '#fff' },
  { id: 'sf', name: 'San Francisco', color: '#ffffff' },
  { id: 'boston', name: 'Boston', color: '#111111', ink: '#fff' },
  { id: 'nyc', name: 'New York', color: '#808080', ink: '#fff' },
  { id: 'newhaven', name: 'New Haven', color: '#804545', ink: '#fff' },
  { id: 'rome', name: 'Rome', color: '#f0564e' },
  { id: 'london', name: 'London', color: '#3c9200', ink: '#fff' },
  { id: 'berlin', name: 'Berlin', color: '#482878', ink: '#fff' },
  { id: 'stockholm', name: 'Stockholm', color: '#008080', ink: '#fff' },
  { id: 'moscow', name: 'Moscow', color: '#ac7038', ink: '#fff' },
  { id: 'tokyo', name: 'Tokyo', color: '#ad00ad', ink: '#fff' },
  { id: 'westmount', name: 'Westmount', color: '#00ccff' },
];

// id | name | group | price | house | rent (0,1,2,3,4 houses, hotel, skyscraper) | * = public works space
const PROPS = `
cass|Cass Avenue|detroit|30|50|1,5,15,45,80,125,625
woodward|Woodward Avenue|detroit|30|50|1,5,15,45,80,125,625|*
gratiot|Gratiot Avenue|detroit|60|50|3,15,45,120,240,350,850
telegraph|Telegraph Road|detroit|60|50|3,15,45,120,240,350,850
esplanade|Esplanade Avenue|neworleans|90|50|5,25,80,225,360,500,1000
jackson|Jackson Square|neworleans|90|50|5,25,80,225,360,500,1000|*
canal|Canal Street|neworleans|90|50|5,25,80,225,360,500,1000
magazine|Magazine Street|neworleans|120|50|8,40,100,300,450,600,1100
bourbon|Bourbon Street|neworleans|120|50|8,40,100,300,450,600,1100
westheimer|Westheimer Road|houston|150|100|11,55,160,475,650,800,1300
galveston|Galveston Street|houston|150|100|11,55,160,475,650,800,1300|*
kirby|Kirby Drive|houston|180|100|14,70,200,550,750,950,1450
cullen|Cullen Boulevard|houston|180|100|14,70,200,550,750,950,1450
piedmont|Piedmont Park|atlanta|210|150|17,85,240,670,840,1025,2025|*
dekalb|Dekalb Avenue|atlanta|210|150|17,85,240,670,840,1025,2025
andrewyoung|Andrew Young Intl Boulevard|atlanta|210|150|17,85,240,670,840,1025,2025
decatur|Decatur Street|atlanta|240|150|20,100,300,750,925,1100,2100
pritzker|Pritzker Pavilion|chicago|270|150|23,115,345,825,1010,1180,2180|*
randolph|Randolph Street|chicago|270|150|23,115,345,825,1010,1180,2180
wacker|Wacker Drive|chicago|300|150|26,130,390,900,1100,1275,2275
michigan|Michigan Avenue|chicago|300|150|26,130,390,900,1100,1275,2275
easttemple|East Temple|saltlake|330|200|30,160,470,1050,1250,1450,2450|*
westtemple|West Temple|saltlake|330|200|30,160,470,1050,1250,1450,2450
northtemple|North Temple|saltlake|360|200|38,180,520,1125,1425,1600,2600
southtemple|South Temple|saltlake|330|200|30,160,470,1050,1250,1450,2450
southst|South Street|philly|390|250|45,195,575,1300,1600,1800,3300
delancey|Delancey Street|philly|390|250|45,195,575,1300,1600,1800,3300|*
walnut|Walnut Street|philly|420|250|55,210,630,1450,1750,2050,3550
market|Market Street|philly|420|250|55,210,630,1450,1750,2050,3550
mulholland|Mulholland Drive|la|450|250|65,240,700,1600,1850,2200,3700
riverside|Riverside Drive|la|450|250|65,240,700,1600,1850,2200,3700|*
ventura|Ventura Boulevard|la|480|250|75,275,750,1700,2100,2500,4000
rodeo|Rodeo Drive|la|510|250|85,325,825,1850,2300,2750,4250
mediterranean|Mediterranean Avenue|purple|60|50|2,10,30,90,160,250,750
baltic|Baltic Avenue|purple|60|50|4,20,60,180,320,450,950
arctic|Arctic Avenue|purple|80|50|5,23,75,210,350,490,990|*
oriental|Oriental Avenue|lightblue|100|50|6,30,90,270,400,550,1050
vermont|Vermont Avenue|lightblue|100|50|6,30,90,270,400,550,1050
massachusetts|Massachusetts Avenue|lightblue|120|50|8,40,100,300,450,600,1100|*
connecticut|Connecticut Avenue|lightblue|120|50|8,40,100,300,450,600,1100
stcharles|St. Charles Place|pink|140|100|10,50,150,450,625,750,1250
states|States Avenue|pink|140|100|10,50,150,450,625,750,1250
maryland|Maryland Avenue|pink|160|100|12,60,180,500,700,900,1400|*
stjames|St. James Place|orange|180|100|14,70,200,550,750,950,1450
tennessee|Tennessee Avenue|orange|180|100|14,70,200,550,750,950,1450
newjersey|New Jersey Avenue|orange|200|100|16,80,220,600,800,1000,1500|*
newyork|New York Avenue|orange|200|100|16,80,220,600,800,1000,1500
kentucky|Kentucky Avenue|red|220|150|18,90,250,700,875,1050,2050
indiana|Indiana Avenue|red|220|150|18,90,250,700,875,1050,2050
illinois|Illinois Avenue|red|240|150|20,100,300,750,925,1100,2100
arkansas|Arkansas Avenue|red|240|150|20,100,300,750,925,1100,2100|*
atlantic|Atlantic Avenue|yellow|260|150|22,110,330,800,975,1150,2150
california|California Avenue|yellow|280|150|24,120,360,850,1025,1200,2200|*
marvin|Marvin Gardens|yellow|280|150|24,120,360,850,1025,1200,2200
pacific|Pacific Avenue|green|300|200|26,130,390,900,1100,1275,2275
northcarolina|North Carolina Avenue|green|300|200|26,130,390,900,1100,1275,2275
pennave|Pennsylvania Avenue|green|320|200|28,150,420,1000,1200,1400,2400
southcarolina|South Carolina Avenue|green|320|200|28,150,420,1000,1200,1400,2400|*
parkplace|Park Place|blue|350|200|35,175,500,1100,1300,1500,2500
ohio|Ohio Avenue|blue|370|200|39,185,535,1150,1450,1650,2650|*
boardwalk|Boardwalk|blue|400|200|50,200,600,1400,1700,2000,3000
florida|Florida Avenue|miami|130|100|9,45,120,350,500,700,1200
miamiave|Miami Avenue|miami|130|100|9,45,120,350,500,700,1200
ocean|Ocean Drive|miami|150|100|11,55,160,475,650,800,1300|*
biscayne|Biscayne Avenue|miami|150|100|11,55,160,475,650,800,1300
lombard|Lombard Street|sf|210|150|17,85,240,670,840,1025,2025
embarcadero|The Embarcadero|sf|210|150|17,85,240,670,840,1025,2025
pasadena|Pasadena Boulevard|sf|250|150|21,105,320,780,950,1125,2125|*
fishermans|Fisherman's Wharf|sf|250|150|21,105,320,780,950,1125,2125
beacon|Beacon Street|boston|330|200|30,160,470,1050,1250,1450,2450
boylston|Boylston Street|boston|330|200|30,160,470,1050,1250,1450,2450
fenway|Fenway Park|boston|380|200|40,190,550,1200,1500,1700,2700|*
fifth|Fifth Avenue|nyc|430|250|60,220,650,1500,1800,2100,3600
madison|Madison Avenue|nyc|430|250|60,220,650,1500,1800,2100,3600
centralpark|Central Park|nyc|500|250|80,300,800,1800,2200,2700,4200|*
wall|Wall Street|nyc|500|250|80,300,800,1800,2200,2700,4200
union|Union Street|newhaven|20|50|1,3,10,30,65,100,600
academy|Academy Street|newhaven|60|50|3,15,45,120,240,350,850
church|Church Street|newhaven|60|50|3,15,45,120,240,350,850|*
high|High Street|newhaven|100|50|6,30,90,270,400,550,1050
corso|Via del Corso|rome|140|100|10,50,150,450,625,750,1250
gianicolo|Gianicolo Promenade|rome|140|100|10,50,150,450,625,750,1250
sacra|Via Sacra|rome|140|100|10,50,150,450,625,750,1250
popolo|Piazza del Popolo|rome|180|100|14,70,200,550,700,950,1450|*
abbey|Abbey Road|london|220|150|18,90,250,700,875,1050,2050
downing|Downing Street|london|220|150|18,90,250,700,875,1050,2050
trafalgar|Trafalgar Square|london|220|150|18,90,250,700,875,1050,2050|*
mayfair|Mayfair|london|260|150|22,110,330,800,975,1150,2150
oxford|Oxford Street|london|260|150|22,110,330,800,975,1150,2150
chaussee|Chausseestrasse|berlin|300|200|26,130,390,900,1100,1275,2275
potsdam|Potsdam Square|berlin|300|200|26,130,390,900,1100,1275,2275|*
ebert|Ebertstrasse|berlin|300|200|26,130,390,900,1100,1275,2275
linden|Unter den Linden|berlin|340|200|33,165,485,1075,1275,1475,2475
kudamm|Kurfürstendamm|berlin|340|200|33,165,485,1075,1275,1475,2475
gotgatan|Götgatan Street|stockholm|380|250|40,190,550,1200,1500,1700,3200
kopmangatan|Köpmangatan Street|stockholm|420|250|55,210,630,1450,1750,2050,3550
nytorget|Nytorget Square|stockholm|420|250|55,210,630,1450,1750,2050,3550|*
strandvagen|Strandvägen Boulevard|stockholm|460|250|70,250,725,1625,1900,2300,3800
arbat|Arbat Street|moscow|200|150|16,80,220,600,800,1000,2000
tverskaya|Tverskaya Street|moscow|250|150|21,105,320,780,950,1125,2125
theatre|Theatre Square|moscow|250|150|21,105,320,780,950,1125,2125|*
redsquare|Red Square|moscow|300|150|26,130,375,900,1100,1275,2275
mosaic|Mosaic Street|tokyo|350|250|35,175,500,1100,1300,1500,3000
omotesando|Omotesando Avenue|tokyo|400|250|50,200,600,1400,1700,2000,3500
shibuya|Shibuya Crossing|tokyo|450|250|65,240,700,1600,1850,2200,3700|*
ginza|Ginza|tokyo|450|250|65,240,700,1600,1850,2200,3700
boulevard|The Boulevard|westmount|500|350|80,300,800,1800,2200,2700,4700
westmountave|Westmount Avenue|westmount|500|350|80,300,800,1800,2200,2700,4700
sherbrooke|Sherbrooke Street|westmount|550|350|90,400,900,2000,2500,3000,5000|*`;

const TRANSIT = `
reading|Reading Railroad|rail|200
pennrr|Pennsylvania Railroad|rail|200
bo|B&O Railroad|rail|200
shortline|Short Line|rail|200
philadelphia|Philadelphia Railway|rail|200
atlanticrr|Atlantic Railroad|rail|200
checker|Checker Cab Co.|cab|300
blackwhite|Black & White Cab Co.|cab|300
yellowcab|Yellow Cab Co.|cab|300
ute|Ute Cab Co.|cab|300
chelsea|Chelsea Harbor|harbor|400
delta|Delta Basin|harbor|400
snug|Snug Harbor|harbor|400
marina|State Marina|harbor|400
lax|Los Angeles Intl Airport|airport|500
hartsfield|Hartsfield Jackson Airport|airport|500
jfk|John F. Kennedy Airport|airport|500
ohare|O'Hare Airport|airport|500
cable|Cable Company|utility|150|tv
trash|Trash Collector|utility|150|trash
electric|Electric Company|utility|150|bulb
water|Water Works|utility|150|tap
gas|Gas Company|utility|150|flame
telephone|Telephone Company|utility|150|phone
sewage|Sewage System|utility|150|pipe
isp|Internet Service Provider|utility|150|computer
recycling|Recycling Center|utility|150|recycle`;

const S = (id: string, name: string, type: string, v?: Space['v'], text?: string, icon?: string): Space => ({ id, name, type, v, text, icon });

// numbered ids for the card fields: c1 = Chance 1 ...
const SPECIAL: Space[] = [
  S('go', 'GO', 'go', { pass: 200, land: 200 }, 'Collect $200 as you pass, plus a Public Works card'),
  S('tunnelA', 'Holland Tunnel', 'tunnel', undefined, 'Go to the opposite tunnel'),
  S('globalevent', 'Global Event', 'global', undefined, 'Draw a Global Event card as you pass'),
  S('gotojail', 'Go to Jail', 'gotojail'),
  S('stockA', 'Stock Exchange', 'stock'),
  S('jail', 'In Jail / Just Visiting', 'jail'),
  S('payday', 'Pay Day', 'payday', { odd: 300, even: 400 }, 'As you pass: $300 on an odd roll, $400 on an even roll'),
  S('bridgeA', 'London Bridge', 'bridge', undefined, 'As you pass: cross on 7 or more, stay on 6 or less'),
  S('squeeze', 'Squeeze Play', 'squeeze', { mid: 50, near: 100, edge: 200 }, 'Roll two dice, everybody pays you: 5-9 $50, 3/4/10/11 $100, 2/12 $200'),
  S('bonus', 'Bonus', 'bonus', { pass: 250, land: 300 }, 'Collect $250 as you go past, $300 when you land here, plus a Public Works card'),
  S('roll3A', 'Roll Three', 'roll3', undefined, 'Take a Roll 3 card and roll three dice'),
  S('subwayA', 'Subway', 'subway', undefined, 'Travel to any space next turn'),
  S('investment', 'Investment', 'investment', undefined, 'As you pass collect double your investment (triple when landing) and invest up to $300'),
  S('empcorner', 'Draw an Employee', 'employee'),
  S('bridgeB', 'London Bridge', 'bridge', undefined, 'As you pass: cross on 7 or more, stay on 6 or less'),
  S('stockB', 'Stock Exchange', 'stock'),
  S('subwayB', 'Subway', 'subway', undefined, 'Travel to any space next turn'),
  S('tunnelB', 'Holland Tunnel', 'tunnel', undefined, 'Go to the opposite tunnel'),
  S('roll3B', 'Roll Three', 'roll3', undefined, 'Take a Roll 3 card and roll three dice'),
  S('cruise', 'Cruise', 'cruise', { high: 100, mid: 200, low: 300 }, 'As you pass: $100 on 10+, $200 on 6-9, $300 on 5 or less, plus a Public Works card'),
  S('swapA', 'Swap Places', 'swap', undefined, 'With any other player'),
  S('swapB', 'Swap Places', 'swap', undefined, 'With any other player'),
  S('auction', 'Auction', 'auction', undefined, 'Any unowned property. If none, move to the highest rent'),
  S('empA', 'Draw an Employee', 'employee'),
  S('empB', 'Draw an Employee', 'employee'),
  S('trafficjam', 'Traffic Jam', 'traffic', undefined, 'Lose the speed die next turn'),
  S('tunnelbonus', 'Tunnel Bonus!', 'gain', { amount: 200 }, 'Collect $200 from the bank', 'tunnelcash'),
  S('housingtax', 'Housing Tax', 'housingtax', { house: 10, hotel: 50, sky: 75 }, '$10 per house, $50 per hotel, $75 per skyscraper'),
  S('birthday', 'Birthday Gift', 'birthday', { amount: 100 }, '$100 or a travel voucher from everybody'),
  S('incometax', 'Income Tax', 'tax', { percent: 10, amount: 200 }, 'Pay 10% or $200'),
  S('luxurytax', 'Luxury Tax', 'tax', { percent: 0, amount: 75 }, 'Pay $75', 'ring'),
  S('importtariff', 'Import Tariff', 'tax', { percent: 20, amount: 300 }, 'Pay 20% or $300'),
  S('insurancescam', 'Insurance Scam!', 'steal', { amount: 100 }, 'Steal $100 from any player', 'mask'),
  S('reverseA', 'Reverse Direction', 'reverse', undefined, 'Next turn'),
  S('reverseB', 'Reverse Direction', 'reverse', undefined, 'Next turn'),
  S('wildA', 'Wild Card', 'wild', undefined, 'Draw the top card of any deck'),
  S('wildB', 'Wild Card', 'wild', undefined, 'Draw the top card of any deck'),
  S('caught', 'Caught Human Trafficking!', 'gotojail', undefined, 'Go to jail', 'bars'),
  ...['#f5822b', '#8b8b8b', '#ef3878', '#284ea1', '#d40000', '#0a7a36', '#7b0d22', '#f4e400'].map((c, i) => S('chance' + (i + 1), 'Chance', 'draw', { deck: 'chance', tint: c })),
  ...Array.from({ length: 7 }, (_, i) => S('cc' + (i + 1), 'Community Chest', 'draw', { deck: 'cc' })),
  ...['#ffffff', '#0a8a34', '#ff5a00', '#7d2cc9', '#1414ff', '#ff5a00'].map((c, i) => S('shen' + (i + 1), 'Shenanigans', 'draw', { deck: 'shen', tint: c })),
  ...Array.from({ length: 6 }, (_, i) => S('shady' + (i + 1), 'Shady Business', 'draw', { deck: 'shady' })),
];

export const SPACES: Space[] = [
  ...PROPS.trim().split('\n').map((l): Space => {
    const [id, name, group, price, house, rent, pw] = l.split('|');
    return { id, name, type: 'prop', group, price: +price, house: +house, rent: rent.split(',').map(Number), pw: pw === '*' };
  }),
  ...TRANSIT.trim().split('\n').map((l): Space => {
    const [id, name, type, price, icon] = l.split('|');
    return { id, name, type, price: +price, icon };
  }),
  ...SPECIAL,
];

const T = (s: string) => s.trim().split(/\s+/);
// clockwise from the bottom right corner: corner, bottom side, corner, left side, corner, top side, corner, right side
export const TRACKS: Track[] = [
  { id: 'outer', board: 0, ring: 0, name: 'Outer track', color: '#f58023', spaces: T(`
    stockA cass cc1 woodward gratiot telegraph swapA checker reading esplanade jackson canal chance1 cable magazine bourbon
    jail auction empA westheimer galveston shady1 kirby cullen chelsea blackwhite piedmont dekalb cc2 andrewyoung decatur trafficjam
    payday pritzker randolph chance2 swapB wacker michigan yellowcab bo shen1 empB easttemple westtemple trash northtemple southtemple
    bridgeA southst tunnelbonus delancey walnut shady2 market housingtax delta ute birthday mulholland riverside ventura shen2 rodeo`) },
  { id: 'center', board: 0, ring: 1, name: 'Center track', color: '#ef3878', spaces: T(`
    go mediterranean cc3 baltic arctic incometax reading oriental chance3 vermont massachusetts connecticut
    tunnelA stcharles electric states maryland shady3 pennrr stjames cc4 tennessee newjersey newyork
    globalevent kentucky chance4 indiana illinois arkansas bo atlantic shen3 california water marvin
    gotojail pacific northcarolina cc5 pennave southcarolina shortline chance5 parkplace luxurytax ohio boardwalk`) },
  { id: 'inner', board: 0, ring: 2, name: 'Inner track', color: '#87a5d7', spaces: T(`
    squeeze embarcadero pasadena fishermans telephone chance6 beacon lax
    bonus boylston wildA fenway pennrr fifth shen4 madison
    roll3A centralpark wall insurancescam gas cc6 florida hartsfield
    subwayA miamiave ocean biscayne shortline reverseA lombard shady4`) },
  { id: 'subouter', board: 1, ring: 0, name: 'Second board, outer track', color: '#118235', spaces: T(`
    investment union chance7 academy church philadelphia high jfk corso gianicolo
    empcorner shen5 sacra popolo caught snug abbey sewage downing trafalgar
    bridgeB mayfair oxford ohare chaussee atlanticrr potsdam ebert shady5 linden
    stockB kudamm cc7 isp gotgatan marina kopmangatan nytorget importtariff strandvagen`) },
  { id: 'subinner', board: 1, ring: 1, name: 'Second board, inner track', color: '#284ea1', spaces: T(`
    subwayB sherbrooke wildB philadelphia cc8 arbat
    tunnelB tverskaya theatre reverseB redsquare shen6
    roll3B mosaic omotesando atlanticrr chance8 shibuya
    cruise ginza recycling boulevard westmountave shady6`) },
];
SPACES.push(S('cc8', 'Community Chest', 'draw', { deck: 'cc' }));

export const STOCKS: Stock[] = [
  { id: 'mp', name: 'Motion Pictures', color: '#ee1c25', par: 100, div: [10, 40, 90, 160, 250], shares: 5 },
  { id: 'as', name: 'Allied Steamships', color: '#f47216', par: 110, div: [11, 44, 99, 176, 275], shares: 5 },
  { id: 'nu', name: 'National Utilities', color: '#e8dc10', par: 120, div: [12, 48, 108, 192, 300], shares: 5 },
  { id: 'gr', name: 'General Radio', color: '#5cc12f', par: 130, div: [13, 52, 117, 208, 325], shares: 5 },
  { id: 'ur', name: 'United Railways', color: '#3b4da8', par: 140, div: [14, 56, 126, 224, 350], shares: 5 },
  { id: 'am', name: 'American Motors', color: '#b832a0', par: 150, div: [15, 60, 135, 240, 375], shares: 5 },
];

export const TABLES = {
  rail: [25, 50, 100, 200, 325, 500],
  cab: [35, 75, 150, 300],
  harbor: [50, 100, 200, 400],
  airport: [60, 125, 250, 500],
  utility: [4, 10, 20, 40, 65, 90, 120, 150, 200, 250],
};
