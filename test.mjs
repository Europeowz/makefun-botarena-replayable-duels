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
import {
  ANALYTICS_SEEDS,
  expectedScore,
  eloUpdate,
  chronologicalDuels,
  computeEloRatings,
  winRateMatrix,
  computeStreaks,
  headToHead,
  ratingBand,
  summarizeAnalytics,
  exportAnalyticsJson,
} from "./game/src/analytics.js";
import {
  TOURNAMENT_SEEDS,
  nextPowerOfTwo,
  seedOrder,
  buildBracket,
  playMatch,
  roundName,
  runTournament,
  tournamentPath,
  exportTournamentJson,
} from "./game/src/tournament.js";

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
// 10. Analytics Engine
// ----------------------------------------------------------------------------


const es1 = expectedScore(1500, 1500);
equal(es1, 0.5, 'expectedScore equal ratings');
const esA = expectedScore(1600, 1400);
const esB = expectedScore(1400, 1600);
equal(Math.abs((esA + esB) - 1.0) < 1e-9, true, 'expectedScore symmetry');

const eloStep = eloUpdate(1500, 1500, 1, 32);
check(eloStep.ratingA > 1500, 'winner rating increases');
check(eloStep.ratingB < 1500, 'loser rating decreases');
equal(eloStep.ratingA + eloStep.ratingB, 3000, 'eloUpdate zero sum');

const chrono = chronologicalDuels(referenceBots, ANALYTICS_SEEDS);
equal(chrono.length, 150, 'chronologicalDuels count 150');
for (let i = 0; i < 15; i++) {
  equal(chrono[i].seed, ANALYTICS_SEEDS[0], 'first 15 seeds match seed 0');
}
for (const d of chrono) {
  check(typeof d.margin === 'number', 'duel margin number');
  equal(d.margin, d.scoreA - d.scoreB, 'margin equals score diff');
  check(d.scoreA === d.scoreB ? d.winnerBotId === null : d.winnerBotId === (d.scoreA > d.scoreB ? d.botAId : d.botBId), 'winner consistent with scores');
}

const eloRatings = computeEloRatings(referenceBots, ANALYTICS_SEEDS);
equal(eloRatings.ratings.length, 6, 'eloRatings count 6');
for (let i = 0; i < eloRatings.ratings.length - 1; i++) {
  check(eloRatings.ratings[i].rating >= eloRatings.ratings[i+1].rating, 'ratings sorted descending');
}
for (const r of eloRatings.ratings) {
  equal(r.games, 50, 'bot games 50');
  equal(r.wins + r.draws + r.losses, 50, 'wins+draws+losses equals 50');
  check(r.peakRating >= r.rating && r.rating >= r.lowestRating, 'peak >= rating >= lowest');
  equal(eloRatings.history[r.botId].length, 50, 'history length 50');
}
const totalRatingSum = eloRatings.ratings.reduce((sum, r) => sum + r.rating, 0);
check(Math.abs(totalRatingSum - 9000) <= 1, 'total ratings sum within 1 of 9000');
equal(eloRatings.duels.length, 150, 'eloRatings duels length 150');
const eloRatings2 = computeEloRatings(referenceBots, ANALYTICS_SEEDS);
equal(eloRatings.ratings[0].rating, eloRatings2.ratings[0].rating, 'computeEloRatings determinism');

const matrix = winRateMatrix(referenceBots, ANALYTICS_SEEDS).cells;
for (let i = 0; i < matrix.length; i++) {
  equal(matrix[i][i], null, 'diagonal winRate null');
  for (let j = 0; j < matrix[i].length; j++) {
    if (i !== j) {
      equal(matrix[i][j].played, 10, 'played 10 matches head-to-head');
      equal(matrix[i][j].wins + matrix[j][i].wins + matrix[i][j].draws, 10, 'wins/losses mirror');
      check(matrix[i][j].winRate >= 0 && matrix[i][j].winRate <= 1, 'winRate in range 0-1');
      check(Math.abs(matrix[i][j].averageMargin + matrix[j][i].averageMargin) < 0.02, 'margin antisymmetry');
    }
  }
}

const streaks = computeStreaks(referenceBots, ANALYTICS_SEEDS);
equal(streaks.length, 6, 'streaks length 6');
for (const s of streaks) {
  equal(s.lastFive.length <= 5, true, 'lastFive max length 5');
  check(typeof s.formPoints === 'number', 'formPoints is number');
  check(s.longestWinStreak <= s.longestUnbeatenStreak, 'win streak <= unbeaten streak');
  check(s.currentStreakLength >= 1, 'current streak length >= 1');
  for (const res of s.lastFive) check(['W', 'D', 'L'].includes(res), 'lastFive valid result');
  const expectedForm = s.lastFive.reduce((sum, res) => sum + (res === 'W' ? 3 : res === 'D' ? 1 : 0), 0);
  equal(s.formPoints, expectedForm, 'formPoints recomputed correctly');
}

const h2h = headToHead(referenceBots, 'marge', 'sprint-v2', ANALYTICS_SEEDS);
equal(h2h.played, 10, 'marge vs sprint-v2 played 10');
equal(h2h.winsA + h2h.winsB + h2h.draws, 10, 'h2h outcome sums');
let threwError = false;
try {
  headToHead(referenceBots, 'nonexistent', 'marge', ANALYTICS_SEEDS);
} catch (e) {
  threwError = true;
  checks++;
}
try {
  headToHead(referenceBots, 'marge', 'marge', ANALYTICS_SEEDS);
} catch (e) {
  threwError = true;
  checks++;
}
check(threwError, 'headToHead throws on invalid bots');

equal(ratingBand(1700), 'Grandmaster', 'ratingBand 1700');
equal(ratingBand(1600), 'Master', 'ratingBand 1600');
equal(ratingBand(1540), 'Expert', 'ratingBand 1540');
equal(ratingBand(1500), 'Contender', 'ratingBand 1500');
equal(ratingBand(1450), 'Challenger', 'ratingBand 1450');
equal(ratingBand(1300), 'Rookie', 'ratingBand 1300');

const analyticsSummary = summarizeAnalytics(referenceBots, ANALYTICS_SEEDS);
equal(analyticsSummary.duelCount, 150, 'summarizeAnalytics duelCount 150');
check(analyticsSummary.leader !== undefined, 'leader defined in summary');

const json1 = exportAnalyticsJson(referenceBots, ANALYTICS_SEEDS);
const json2 = exportAnalyticsJson(referenceBots, ANALYTICS_SEEDS);
equal(json1, json2, 'exportAnalyticsJson identical twice');
const parsedJson = JSON.parse(json1);
equal(typeof parsedJson.kind, 'string', 'exportAnalyticsJson has kind property');

// ----------------------------------------------------------------------------
// 11. Tournament & Bracket Tests
// ----------------------------------------------------------------------------

equal(TOURNAMENT_SEEDS.length, 5, 'TOURNAMENT_SEEDS length');

equal(JSON.stringify(seedOrder(8)), JSON.stringify([1, 8, 4, 5, 2, 7, 3, 6]), 'seedOrder(8)');
equal(JSON.stringify(seedOrder(4)), JSON.stringify([1, 4, 2, 3]), 'seedOrder(4)');
equal(JSON.stringify(seedOrder(2)), JSON.stringify([1, 2]), 'seedOrder(2)');
assert.throws(() => seedOrder(6), 'seedOrder(6) throws');

equal(nextPowerOfTwo(1), 1, 'nextPowerOfTwo(1)');
equal(nextPowerOfTwo(5), 8, 'nextPowerOfTwo(5)');
equal(nextPowerOfTwo(6), 8, 'nextPowerOfTwo(6)');
equal(nextPowerOfTwo(8), 8, 'nextPowerOfTwo(8)');
equal(nextPowerOfTwo(9), 16, 'nextPowerOfTwo(9)');
assert.throws(() => nextPowerOfTwo(0), 'nextPowerOfTwo(0) throws');

const bracket = buildBracket(referenceBots, eloRatings.ratings);
equal(bracket.size, 8, 'bracket size');
equal(bracket.slots.length, 8, 'bracket slots length');
equal(bracket.byes, 2, 'bracket byes');
check(bracket.slots.filter(s => s !== null).length === 6, 'bracket slots contain 6 seeds and 2 nulls');

const sampleMatch = playMatch(findBot(referenceBots, 'marge'), findBot(referenceBots, 'sprint-v2'), TOURNAMENT_SEEDS);
equal(sampleMatch.duels.length, 5, 'playMatch duels length');
equal(sampleMatch.winsA + sampleMatch.draws + sampleMatch.winsB, 5, 'playMatch duels sum');
check(sampleMatch.winnerBotId === sampleMatch.botAId || sampleMatch.winnerBotId === sampleMatch.botBId, 'playMatch winner valid');
check(['wins', 'total-score', 'seed-order'].includes(sampleMatch.decidedBy), 'playMatch decidedBy');

equal(roundName(1, true), 'Final', 'roundName 1 Final');
equal(roundName(2, false), 'Semifinals', 'roundName 2 Semifinals');
equal(roundName(4, false), 'Quarterfinals', 'roundName 4 Quarterfinals');
equal(roundName(8, false), 'Round of 16', 'roundName 8 Round of 16');

const tournament = runTournament(referenceBots);
equal(tournament.bracketSize, 8, 'tournament bracketSize');
equal(JSON.stringify(tournament.rounds.map(r => r.name)), JSON.stringify(['Quarterfinals', 'Semifinals', 'Final']), 'tournament rounds names');
equal(JSON.stringify(tournament.rounds.map(r => r.matches.length)), JSON.stringify([4, 2, 1]), 'tournament match counts');
equal(tournament.totalMatches, 5, 'tournament totalMatches');
equal(tournament.totalDuels, 25, 'tournament totalDuels');
check(tournament.seeded.some(s => s.botId === tournament.champion.botId), 'champion in seeded ids');
check(tournament.runnerUp.botId !== tournament.champion.botId, 'runnerUp distinct from champion');

tournament.rounds.forEach(round => {
  round.matches.forEach(m => {
    if (m.bye) {
      equal(m.duels.length, 0, 'bye match duels length 0');
    } else {
      equal(m.winsA + m.draws + m.winsB, 5, 'real match duels sum 5');
      check(m.winnerName === m.nameA || m.winnerName === m.nameB, 'winnerName matches participant');
      check(m.winnerBotId === m.botAId || m.winnerBotId === m.botBId, 'winnerBotId matches participant');
    }
  });
});

tournament.rounds.forEach(round => {
  round.matches.forEach(m => {
    if (m.seedA && m.seedB) {
      const winnerSeed = m.winnerBotId === m.botAId ? m.seedA : m.seedB;
      const loserSeed = m.winnerBotId === m.botAId ? m.seedB : m.seedA;
      if (winnerSeed > loserSeed) {
        // Upset recorded
      }
    }
  });
});

equal(JSON.stringify(runTournament(referenceBots)), JSON.stringify(runTournament(referenceBots)), 'runTournament determinism');

const tPath = tournamentPath(tournament, tournament.champion.botId);
equal(tPath.length, 3, 'tournamentPath length');
equal(tPath[tPath.length - 1].result, 'W', 'tournamentPath last result W');
assert.throws(() => tournamentPath(tournament, 'unknown-bot-id'), 'tournamentPath throws on unknown id');
checks += 1;

const tJson1 = exportTournamentJson(referenceBots);
const tJson2 = exportTournamentJson(referenceBots);
equal(tJson1, tJson2, 'exportTournamentJson consistency');
equal(JSON.parse(tJson1).kind, 'botarena-tournament', 'exportTournamentJson kind');

// ----------------------------------------------------------------------------
// 12. Test Completion Summary
// ----------------------------------------------------------------------------
console.log(`ALL TESTS PASS — ${checks} checks`);
console.log(`seed 42 Sprint v2 vs Taktik v2: ${duel.totals[sprint.id]}–${duel.totals[taktik.id]}, hash ${duel.hash}`);
console.log(`league leader (test seeds): ${league.table[0].name}, ${league.table[0].leaguePoints} points`);
console.log(`Elo leader: ${analyticsSummary.leader.name}, ${analyticsSummary.leader.rating} rating`);
console.log(`tournament champion: ${tournament.champion.name}, seed ${tournament.champion.seed}`);
