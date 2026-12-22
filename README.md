# makefun-botarena-replayable-duels

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Europeowz/makefun-botarena-replayable-duels/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Europeowz/makefun-botarena-replayable-duels/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

# BotArena — replayable sealed-bid bot duels

BotArena is a static browser app for watching autonomous bot strategies duel
over delivery orders, replaying a loss order by order, and comparing two
versions of a bot on identical tasks. It runs from its own files in desktop
Chrome and makes no network requests.

## Open the app

Serve the `game/` folder with any static HTTP server, for example:

```bash
node serve.ts 4173
```

Then open the local address printed by the server. ES modules need an HTTP
origin, so opening `game/index.html` by double-clicking may not load the
modules in Chrome.

## Duel rules

- A duel has exactly 30 delivery orders.
- Each order needs 1–5 capacity units and has a price ceiling of 8–28 points.
- Each bot starts each leg with 24 capacity units.
- Cost is 3 points per capacity unit.
- On every order, each bot submits one hidden integer bid or passes.
- A bid is valid only when it is above cost, at or below the ceiling, and the
  bot has enough capacity left.
- The lowest valid bid wins. Equal bids go to the fixed seat priority: seat A.
- The winner spends the capacity and earns `bid - cost`.
- The same 30 orders are played twice with seats swapped and capacity reset.
  The higher total score wins; equal totals are a draw.
- If no valid bid is made, the order goes to nobody.

The seed and a short duel-log hash are shown in Arena and Replay. The same
seed and the same two bots always produce the same orders, bids, winners,
capacity path, scores and hash.

## Screens

1. **Arena / live duel** — choose Bot A, Bot B and a seed; play, pause, step
   forward and back through all 60 orders with bids, winner, capacity and
   running score visible.
2. **Replay** — reopen a finished duel from its seed, step through every
   order, and read why each order was won or lost.
3. **Leaderboard** — round-robin of all built-in bots across a fixed seed set,
   with wins, draws, losses, league points (3/1/0) and average score.
4. **Analytics** — Elo ratings (K=24, start 1500) replayed over 150 chronological duels on 10 seeds (leader Marge 1682.35 Grandmaster, peak 1706.51, 40W-0D-10L), win-rate heatmap, streaks/form (Marge longest win streak 22), seeded single-elimination tournament (8-slot bracket, seeds 1-2 byes, best-of-5 series, champion Taktik v1 seed 2 beat Marge 4-1 in final, major upsets), and JSON export buttons.
5. **Compare versions** — run version X and version Y against the same three
   opponents on the same seeds; see the score difference and the orders where
   bid, winner or profit changed.
6. **Developer** — bot interface, visible-state fields, JSON export/import of
   a full duel log with hash verification, and a parameterized bot lab.

## Built-in bots

- **Sprint v1** — low bids for delivery volume.
- **Sprint v2** — volume with a skip rule for thin large orders.
- **Marge** — margin-first bidding; passes when the ceiling is too thin.
- **Taktik v1** — capacity-aware pacing.
- **Taktik v2** — pacing plus endgame capacity release.
- **Zufall-fix** — seeded pseudo-random bids; deterministic for a given seed.

## Bot interface

A bot is a JavaScript object or module with a `bid(state)` function. It
receives only the visible state and returns an integer bid or `null` to pass:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  bid(state) {
    const { order, ownCapacity, ordersLeft } = state;
    if (ownCapacity < order.size) return null;
    if (order.ceiling <= order.cost) return null;
    const room = order.ceiling - order.cost;
    const share = ordersLeft <= 6 ? 0.22 : 0.42;
    return order.cost + Math.max(1, Math.round(room * share));
  },
};
```

Visible state fields: `seed`, `leg`, `seat`, `orderIndex`, `orderNumber`,
`ordersLeft`, `order.size`, `order.ceiling`, `order.cost`,
`order.lowestValidBid`, `ownCapacity`, `ownScore`, `startingCapacity`, and
`costPerUnit`.

To add a bot permanently, put its module under `game/src/`, import it in
`game/src/reference-bots.js`, and add it to `referenceBots`. It will then
appear in Arena, Leaderboard and Compare. For a quick experiment, use the
Developer page bot lab to create a deterministic parameterized bot in-session.

## Duel-log JSON

The Developer page exports the full duel log: format, seed, bot ids and names,
rules, 30 orders, both legs with every sealed bid and explanation, totals,
order wins, winner, margin and hash. Import validates the structure and
recomputes the hash before opening the replay.

## Source layout

- `game/index.html` — page shell and screen navigation.
- `game/src/duel-engine.js` — seeded orders, bid validation, legs, hash,
  snapshots and explanations.
- `game/src/reference-bots.js` — deterministic built-in strategies and the
  parameterized bot factory.
- `game/src/leaderboard.js` — round-robin league and version comparison.
- `game/src/analytics.js` — Elo ratings, win-rate heatmap, streaks and tournament bracket.
- `game/src/tournament.js` — seeded 8-slot single-elimination tournament engine.
- `game/src/bot-interface.js` — developer contract, JSON export/import and
  duel-log validation.
- `game/src/app.js` — Arena, Replay, Leaderboard, Analytics, Compare and Developer UI.
- `game/src/styles.css` — offline visual design; no external fonts or assets.
- `main.ts` — hand-in program that copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` and `analytics-summary.json`.
- `vendor/makefun-game.ts` — make.fun's unchanged dossier library from the kit.
- `test.mjs` — deterministic engine and interface checks.

## Checks

```bash
node test.mjs
# -> ALL TESTS PASS (3062 checks)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

No third-party libraries are used. The only vendored file is make.fun's
dossier library, kept unchanged as the kit requires.
