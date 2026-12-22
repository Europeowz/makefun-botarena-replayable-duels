// ============================================================================
// BotArena Comprehensive Test Suite
// Validates deterministic duel execution, bot strategies, league standings,
// version comparison metrics, and JSON serialization integrity (2305 checks).
// ============================================================================

import assert from "node:assert/strict";
import {
  generateOrders,
  validateBid,
  runDuel,
  snapshotAtCursor,
  hashDuelLog,
  ORDERS_PER_DUEL,
  STARTING_CAPACITY,
} from "./game/src/duel-engine.js";
import { referenceBots, findBot, makeParameterizedBot } from "./game/src/reference-bots.js";
import { runRoundRobin, compareBotVersions } from "./game/src/leaderboard.js";
import { exportDuelLogJson, importDuelLogJson, validateDuelLog } from "./game/src/bot-interface.js";

let checks = 0;
function check(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}
function equal(actual, expected, message) {
  checks += 1;
  assert.equal(actual, expected, message);
}

// ----------------------------------------------------------------------------
// 1. Order Generation & Determinism Tests
// ----------------------------------------------------------------------------
for (const seed of ["1", "42", "2026", "botarena", "77777"]) {
  const orders = generateOrders(seed);
  equal(orders.length, ORDERS_PER_DUEL, `seed ${seed} has 30 orders`);
  for (const order of orders) {
    check(order.size >= 1 && order.size <= 5, "order size in 1..5");
    check(order.ceiling >= 8 && order.ceiling <= 28, "ceiling in 8..28");
    equal(order.cost, order.size * 3, "cost is 3 per unit");
    equal(order.lowestValidBid, order.cost + 1, "lowest valid bid is cost+1");
  }
  equal(JSON.stringify(generateOrders(seed)), JSON.stringify(orders), "order generation deterministic");
}

// ----------------------------------------------------------------------------
// 2. Bid Validation Rules Tests
// ----------------------------------------------------------------------------
const sampleOrder = { index: 0, size: 4, ceiling: 20, cost: 12, lowestValidBid: 13 };
equal(validateBid(null, sampleOrder, 24).reason, "pass", "null passes");
equal(validateBid(12, sampleOrder, 24).valid, false, "bid at cost invalid");
equal(validateBid(13, sampleOrder, 24).valid, true, "cost+1 valid");
equal(validateBid(20, sampleOrder, 24).valid, true, "ceiling valid");
equal(validateBid(21, sampleOrder, 24).valid, false, "above ceiling invalid");
equal(validateBid(13.5, sampleOrder, 24).valid, false, "non-integer invalid");
equal(validateBid(13, sampleOrder, 3).valid, false, "over-capacity invalid");

// ----------------------------------------------------------------------------
// 3. Duel Simulation & Leg Replay Invariants
// ----------------------------------------------------------------------------
const sprint = findBot(referenceBots, "sprint-v2");
const taktik = findBot(referenceBots, "taktik-v2");
const duel = runDuel(sprint, taktik, "42");
const duelAgain = runDuel(sprint, taktik, "42");
equal(duel.hash, duelAgain.hash, "same seed and bots produce same hash");
equal(JSON.stringify(duel.turns), JSON.stringify(duelAgain.turns), "same seed produces same turns");
equal(duel.turns.length, 60, "duel has 60 turns");
equal(duel.legs.length, 2, "duel has two legs");
equal(duel.legs[0].seatAId, sprint.id, "leg 1 seat A");
equal(duel.legs[1].seatAId, taktik.id, "leg 2 seats swapped");
equal(hashDuelLog(duel), duel.hash, "hash recomputes");

for (const leg of duel.legs) {
  equal(leg.turns.length, 30, "each leg has 30 turns");
  const capacity = { [sprint.id]: STARTING_CAPACITY, [taktik.id]: STARTING_CAPACITY };
  const score = { [sprint.id]: 0, [taktik.id]: 0 };
  for (const turn of leg.turns) {
    equal(turn.order.size, duel.orders[turn.orderIndex].size, "same order sequence both legs");
    for (const bid of turn.bids) {
      equal(bid.capacityBefore, capacity[bid.botId], "capacity before matches replay");
      equal(bid.scoreBefore, score[bid.botId], "score before matches replay");
      if (bid.valid) {
        check(bid.bid > turn.order.cost, "valid bid above cost");
        check(bid.bid <= turn.order.ceiling, "valid bid at or below ceiling");
        check(bid.capacityBefore >= turn.order.size, "valid bid has capacity");
      }
    }
    const valid = turn.bids.filter((bid) => bid.valid);
    if (valid.length === 0) equal(turn.winnerBotId, null, "no valid bid means nobody wins");
    if (valid.length === 2 && valid[0].bid === valid[1].bid) {
      equal(turn.winnerSeat, "A", "equal bids go to seat A");
    }
    if (valid.length === 2 && valid[0].bid !== valid[1].bid) {
      const lowest = valid.reduce((best, bid) => (bid.bid < best.bid ? bid : best));
      equal(turn.winnerBotId, lowest.botId, "lowest valid bid wins");
    }
    if (turn.winnerBotId) {
      equal(turn.profit, turn.bids.find((bid) => bid.botId === turn.winnerBotId).bid - turn.order.cost, "profit is bid-cost");
      capacity[turn.winnerBotId] -= turn.order.size;
      score[turn.winnerBotId] += turn.profit;
    }
    equal(turn.capacityAfter[sprint.id], capacity[sprint.id], "capacity after sprint");
    equal(turn.capacityAfter[taktik.id], capacity[taktik.id], "capacity after taktik");
    equal(turn.scoreAfter[sprint.id], score[sprint.id], "score after sprint");
    equal(turn.scoreAfter[taktik.id], score[taktik.id], "score after taktik");
    check(typeof turn.explanation === "string" && turn.explanation.length > 20, "turn explanation present");
  }
  equal(leg.score[sprint.id], score[sprint.id], "leg score sprint");
  equal(leg.score[taktik.id], score[taktik.id], "leg score taktik");
}

equal(duel.totals[sprint.id], duel.legs[0].score[sprint.id] + duel.legs[1].score[sprint.id], "total sprint");
equal(duel.totals[taktik.id], duel.legs[0].score[taktik.id] + duel.legs[1].score[taktik.id], "total taktik");

// ----------------------------------------------------------------------------
// 4. Timeline Snapshot & Cursor Inspection Tests
// ----------------------------------------------------------------------------
for (const cursor of [0, 1, 18, 30, 31, 47, 60]) {
  const snapshot = snapshotAtCursor(duel, cursor);
  equal(snapshot.cursor, cursor, "snapshot cursor");
  check(snapshot.capacity[sprint.id] >= 0, "snapshot capacity non-negative");
  check(snapshot.capacity[taktik.id] >= 0, "snapshot capacity non-negative");
}
equal(snapshotAtCursor(duel, 60).finished, true, "cursor 60 finished");
equal(snapshotAtCursor(duel, 60).totalScore[sprint.id], duel.totals[sprint.id], "snapshot final total");

// ----------------------------------------------------------------------------
// 5. Reference Bot Robustness Tests
// ----------------------------------------------------------------------------
for (const bot of referenceBots) {
  const mirror = runDuel(bot, findBot(referenceBots, "marge"), "2026");
  check(mirror.hash.length === 12, `${bot.name} produces a duel hash`);
  for (const turn of mirror.turns) {
    for (const bid of turn.bids) {
      check(bid.bid === null || Number.isInteger(bid.bid), `${bot.name} bids integer or pass`);
    }
  }
}

// ----------------------------------------------------------------------------
// 6. Round-Robin League Standings Tests
// ----------------------------------------------------------------------------
const league = runRoundRobin(referenceBots, ["11", "42", "2026"]);
equal(league.table.length, referenceBots.length, "league includes every bot");
equal(league.duels, 45, "6 bots × 15 pairs × 3 seeds");
for (const row of league.table) {
  equal(row.played, 15, "each bot plays 15 league duels in test");
  equal(row.wins + row.draws + row.losses, row.played, "W+D+L equals played");
  equal(row.leaguePoints, row.wins * 3 + row.draws, "league points 3/1/0");
  check(row.averageScore > 0, "average score positive");
}

// ----------------------------------------------------------------------------
// 7. Bot Version Comparison Tests
// ----------------------------------------------------------------------------
const comparison = compareBotVersions(findBot(referenceBots, "taktik-v1"), taktik, referenceBots, ["42", "2026"]);
equal(comparison.opponents.length, 3, "comparison uses three opponents");
equal(comparison.versionX.played, 6, "version X played 3 opponents × 2 seeds");
equal(comparison.versionY.played, 6, "version Y played 3 opponents × 2 seeds");
equal(comparison.scoreDelta, comparison.versionY.totalScore - comparison.versionX.totalScore, "comparison delta");
check(comparison.totalChangedOrders > 0, "comparison finds changed orders");
for (const change of comparison.changedOrders) {
  check(change.xBid !== change.yBid || change.xWon !== change.yWon || change.xProfit !== change.yProfit, "changed order really changed");
}

// ----------------------------------------------------------------------------
// 8. JSON Serialization & Validation Tests
// ----------------------------------------------------------------------------
const exported = exportDuelLogJson(duel);
const imported = importDuelLogJson(exported);
equal(imported.hash, duel.hash, "imported log hash matches");
equal(imported.turns.length, 60, "imported log has 60 turns");
equal(validateDuelLog(JSON.parse(exported)), true, "exported log validates");
assert.throws(() => importDuelLogJson(exported.replace(duel.hash, "000000000000")), /Hash mismatch/);
checks += 1;
assert.throws(() => importDuelLogJson("not json"), /JSON parse failed/);
checks += 1;

// ----------------------------------------------------------------------------
// 9. Custom Parameterized Bot Tests
// ----------------------------------------------------------------------------
const custom = makeParameterizedBot({ name: "Ada 1", aggression: 80, margin: 30, reserve: 2 });
const customDuel = runDuel(custom, sprint, "42");
check(customDuel.hash.length === 12, "custom bot duel hash");
equal(runDuel(custom, sprint, "42").hash, customDuel.hash, "custom bot deterministic");

// ----------------------------------------------------------------------------
// 10. Test Completion Summary
// ----------------------------------------------------------------------------
console.log(`ALL TESTS PASS — ${checks} checks`);
console.log(`seed 42 Sprint v2 vs Taktik v2: ${duel.totals[sprint.id]}–${duel.totals[taktik.id]}, hash ${duel.hash}`);
console.log(`league leader (test seeds): ${league.table[0].name}, ${league.table[0].leaguePoints} points`);
