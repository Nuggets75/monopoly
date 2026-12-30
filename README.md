# Insane

A property trading board game for the browser, made from our own version of a Tabletop Simulator mod: both boards, all
202 spaces, 549 cards, stocks, investments, court fees, travel vouchers, Roll 3 and our house rules. The server knows
the rules and does the bookkeeping; the players roll, decide, trade and argue.

## Running it on the server

Paste `compose.yaml` into Dockhand and deploy. It builds straight from this repository and listens on port **8195**.
All data (admin changes, running games, your own pieces) is in the volume `monopoly-data`.

| Variable | |
| --- | --- |
| `ACCESS_CODE` | Optional. A code everybody has to enter once |
| `ADMIN_CODE` | Optional. The code for `/admin`. Without it the server makes one up, prints it in its log and keeps it in `/data/admin-code.txt` |
| `GIT_AUTH_TOKEN` | Only if the repository is private: a fine-grained token with "Contents: Read-only" for it |

After a push: rebuild without cache, then restart. Running games survive a restart.

Behind a reverse proxy, WebSockets have to be passed on for `/ws`. It should also send `X-Real-IP` or `X-Forwarded-For`
(most do by default): ten wrong codes lock an address for ten minutes, and without it everybody shares one address.

## Playing

- The table fills the page. Players are above, your deeds and cards lie in front of you: click one to enlarge it, build,
  mortgage or use it. Glowing cards can be used right now.
- A space you have to decide about lights up and its deed pops out next to it. Any space can be clicked. The dice can be
  clicked too (or press R).
- The window with your moves and the chat can be dragged anywhere and stay there; a double-click on the head puts them
  back. The chat fades when nothing happens, Enter opens it.
- Point at any space to see it large and upright, with what happens there. A click or double click opens its card.
- Every part of the page can be made larger or smaller: drag its corner. The edges of a window give it more room instead.
  A double click on the corner makes it normal again. Menu has one size for everything. On large screens all parts are
  larger from the start. Every browser remembers its own sizes.
- An open card goes away with a click anywhere, or with Escape.
- Everybody can draw on the table around the boards in the color of their piece (D) and wipe away lines of any color (E).
  Drawings are kept with the game. The host can clear all of them.
- One player hosts a table and shares the link. The host sets the house rules and can switch off cards or whole decks.
- Computer players can fill empty chairs (they play without a plan).
- The host has *Undo* and *Table tools* (money, positions, owners, houses, cards...) to put things right by hand.
- Whoever loses the connection just opens the link again. For somebody who is away the host can answer.

## Admin page

`/admin`: every card (text, number of copies, effects), prices and rents, spaces and their order, rules, stocks, pieces.
Only the differences to the built-in version are stored, so an update of the game keeps them. Every save is a version
that can be loaded again.

*Pieces* takes your tokens over from Tabletop Simulator: choose the save and the folder `Mods/Models` of the computer
where the game was played. The files go to the server's volume, not into this repository.

## Working on it

    npm install
    npm run build && npm start      # http://localhost:8080
    npm run typecheck
    npm test -- 200                 # 200 simulated games
    npm test -- mess 50             # the same with randomly changed cards, prices and rules
    npm run test:vouchers           # bus, vouchers, doubles, triples, empty decks
    npm run test:ink                # the eraser
    npm run test:rules              # every house rule, employee, Public Work, lasting event and kept card
    npm run test:online             # playing over the network: dropping out, restart, undo, broken requests

- `shared/` content (board, cards, rules) and types, `server/` rules engine, tables, storage, `client/` browser,
  `tokens/` the models of the pieces, `test/` the simulation
- The rules are generators (`server/engine.ts`): they ask questions and continue with the answers. A game is saved as
  the state at the start of the turn plus the answers since.
- A card is a list of building blocks (`shared/cards.ts`), described for the admin page in `shared/schema.ts`, carried
  out in `server/fx.ts`.

The sounds are public domain recordings (CC0), see [client/sounds/CREDITS.md](client/sounds/CREDITS.md). Which one is played for what is set in the admin panel under Sounds.

Where the symbols on the board come from: [ART.md](ART.md).
