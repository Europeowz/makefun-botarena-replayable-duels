# BotArena — build notes

**Submission title (with evidence):**
`BotArena — 30 orders × 2 legs, seed 42 hash 254e3dd6091c, 6 deterministic bots, 120-duel league, Sprint v2 +616 vs v1 on 36 identical tests; 2,305 checks pass`

Competition: `u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b`
($28 winner-take-all, bundle required, opens 2026-12-22T05:03:06Z,
deadline 2026-12-28T00:00:00Z). Built in the 2026-12-22 14:43 CST polling
session, after the opening.

## What was built

A complete static browser app under `game/` with no network requests and no
third-party libraries:

- **Arena / live duel** — choose Bot A, Bot B and seed; play, pause, step
  forward/back, jump by timeline, and inspect both revealed bids, winner,
  capacity left, leg score and total score for every order.
- **Replay** — reopen a duel from its seed, step through leg 2 with seats
  swapped, read why each order was won or lost, and audit bid validity,
  capacity and score transitions. Seed and duel-log hash are shown in large
  type in both Arena and Replay.
- **Leaderboard** — round-robin of all six built-in bots across 8 seeds
  (120 duels; each duel contains both seat orders), with W/D/L, league points
  3/1/0, average score, average margin and orders won.
- **Compare versions** — version X and Y face the same three opponents on the
  same 12 seeds; the screen shows total/average delta, per-opponent records,
  and the orders where bid, winner or profit changed.
- **Developer** — bot interface example, visible-state fields, JSON
  export/download/import of a full duel log with hash verification, and a
  deterministic parameterized bot lab (no eval).

## Rules implemented exactly

30 orders, size 1–5, ceiling 8–28, cost 3/unit, 24 capacity per leg, hidden
integer bid or pass, valid only above cost and at/below ceiling with enough
capacity, lowest valid bid wins, equal bids to fixed seat A priority, winner
spends capacity and earns bid−cost, same orders replayed with seats swapped
and capacity reset, no valid bid means nobody wins, higher total wins.

Built-in bots: Sprint v1, Sprint v2, Marge, Taktik v1, Taktik v2 and
Zufall-fix (seeded pseudo-random). All deterministic.

## Evidence from the build

- `node test.mjs` → **ALL TESTS PASS — 2,305 checks**: order bounds/cost,
  bid validation, determinism, seat swap, capacity/score replay for every
  turn, tie priority, lowest-valid-bid winner, snapshot totals, league
  arithmetic, version-comparison changed orders, JSON export/import hash
  verification and tamper rejection, custom-bot determinism.
- Seed 42, Sprint v2 vs Marge: **82–92**, hash **254e3dd6091c**.
- League (8 seeds, 120 duels): Marge leads with 96 points and 120.2 average
  score; Taktik v1 second with 78 points.
- Version comparison: Sprint v2 scores **+616** total versus Sprint v1
  against Marge/Taktik v1/Taktik v2 on 12 identical seeds (36 duels each),
  with 548 orders changing bid, winner or profit.
- Screenshots are real headless-Chromium renders at 1280×720, each ≤256 KiB:
  `1-arena.jpg` (live duel, seed/hash readable), `2-replay.jpg` (leg 2 replay,
  seed/hash readable), `3-leaderboard.jpg`, `4-compare.jpg`.
- `MAKEFUN_OUTPUT_DIR=out node main.ts` run twice → byte-identical output;
  `dossier.json` is 754,384 bytes, under the 1.5 MiB cap.
- No network references in `game/` (grep for http/fetch/WebSocket: none).

## Source layout

- `game/src/duel-engine.js` — seeded orders, validation, legs, hash,
  snapshots, explanations.
- `game/src/reference-bots.js` — six deterministic strategies + bot lab factory.
- `game/src/leaderboard.js` — round-robin league + version comparison.
- `game/src/bot-interface.js` — developer contract + duel-log JSON import/export.
- `game/src/app.js` — five screens and transport controls.
- `game/src/styles.css` — offline visual design.
- `main.ts` — hand-in program; `vendor/makefun-game.ts` is the kit's unchanged
  dossier library.

## Stage 2 (next polling round)

- Export Muse usage rows for this build session, bundle with the official kit
  bundler, create the public GitHub repo after the opening
  (suggested: `makefun-botarena-replayable-duels`), set About website to the
  competition page with topic `makefun`, push, then submit with the bundle.
- Phase recorded in watch-state as `built_pending_bundle`.
