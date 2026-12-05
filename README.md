# Yuletide Estates

A Christmas city property-trading game for 2–6 friends. Local pass-and-play works without a backend; private online rooms use Supabase anonymous auth, Postgres, and Realtime.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev` and open the local URL Vite prints.
4. Choose **Start a new game** for a local table. Local play has no account or network requirement.

## Supabase online rooms

1. Create a Supabase project and enable **Anonymous Sign-Ins** under Authentication → Providers.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project API settings. The anon key is intended for browser use; never put a service-role key in a `VITE_` variable.
3. Apply `supabase/migrations/202612040001_yuletide_rooms.sql` with the Supabase CLI (`supabase db push`) or the SQL editor.
4. Run the Vite app. One player creates a room; friends join with its six-character code. The host can start with 2–6 connected guests.

Rooms are private to their anonymous-authenticated members. RLS restricts room and member reads, SQL functions control room creation, joining, starting, closing, and revision-checked state commits, and Realtime broadcasts room and member changes. Every member may commit only for the player slot tied to their Supabase guest session. Revisions reject stale writes; reconnecting clients reload the persisted room state.

## Rules and design

The 40-space board is configured in `src/game/board.ts`. Pure rule transitions live in `src/game/engine.ts`; React and Zustand handle presentation and state. The complete local rule summary is available in-game under **The city guide**.

- Each player starts with 1,500; passing Yuletide Square pays 200.
- Buy unowned addresses after landing. Rent depends on ownership, districts, homes, hotels, railways, and utilities.
- A full undeveloped district doubles rent. Build evenly; four homes can be upgraded to a hotel.
- Doubles give another roll; three consecutive doubles send the player to the station house. Pay 50, use a pass, or try for doubles to leave.
- Snowfall surprise and Winter Fund cards apply their printed effects. Taxes are paid on landing.
- Trade properties and cash from the table at any time. If a player cannot pay a debt, they go bankrupt; their properties go to the creditor (or return to the city for a bank debt). The last solvent player wins.
- Properties passed on are not auctioned. Mortgages are not included.

## Checks

`npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e` are configured. The unit suite covers board composition, turn movement and salary, purchase, rent, districts, construction, jail, trading, bankruptcy, and invalid actions. The browser test covers starting a local game and taking a turn. Live Supabase multi-browser verification requires a configured project and credentials.

## Project structure

```text
src/game/       Board data, typed models, pure rule engine, Zustand store, unit tests
src/online/     Supabase browser client
src/ui/         Responsive game UI and styling
supabase/       Database migration and RLS policies
e2e/            Playwright user journey
```

## Known limits

- The online room and turn sync need a Supabase project. They have not been live-tested in this workspace.
- The SQL commit RPC verifies authenticated membership, player slot, game status, and expected revision, and checks the player array shape. The client rule engine validates normal actions, but this casual host-coordinated design does not independently replay and validate every game transition in a trusted server runtime. Do not use it for adversarial play.
- Online room player slots are assigned in join order and persist until room closure/expiration. Anonymous sessions are browser-local; clearing browser storage loses that guest identity.
- Event cards are selected at random. Tests should use deterministic dice and assert card effects through supported event outcomes if the deck changes.
- The game has no mortgages, auctions, or asset liquidation; inability to pay ends the player's game.
- Sound is a short synthesized dice cue; browsers may suppress audio until a user gesture.
