// tournament.js — Single-elimination tournament engine with Elo seeding and best-of series.
// Fully deterministic and self-contained for BotArena.

import { computeEloRatings, ratingBand, ANALYTICS_SEEDS } from "./analytics.js";
import { runDuel } from "./duel-engine.js";

/**
 * Default 5 seed strings used for tournament best-of series matches.
 * @export
 */
export const TOURNAMENT_SEEDS = ["11", "42", "137", "2026", "5555"];

/**
 * Returns the smallest power of two greater than or equal to n.
 * Throws if n < 1 or non-integer.
 * @export
 * @param {number} n - Number of slots or items.
 * @returns {number} Smallest power of two >= n.
 */
export function nextPowerOfTwo(n) {
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid size for power of two: ${n}`);
  }
  let p = 1;
  while (p < n) {
    p *= 2;
  }
  return p;
}

/**
 * Recursively generates standard single-elimination seed positions for a bracket of size slots.
 * Throws if size is not a power of two >= 2.
 * @export
 * @param {number} size - Bracket size (must be a power of two >= 2).
 * @returns {Array<number>} Array of seed positions.
 */
export function seedOrder(size) {
  if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
    throw new Error(`Bracket size must be a power of two >= 2, got ${size}`);
  }
  if (size === 2) {
    return [1, 2];
  }
  const prev = seedOrder(size / 2);
  const result = [];
  for (const x of prev) {
    result.push(x, size + 1 - x);
  }
  return result;
}

/**
 * Seeds bots based on Elo ratings, sorted descending by rating, then by name alphabetically.
 * Missing bots default to rating 1500. Throws if bots.length < 2.
 * @export
 * @param {Array<Object>} bots - Array of bot objects.
 * @param {Array<Object>} ratings - Elo ratings table from computeEloRatings.
 * @returns {Array<Object>} Seeded array of bot rating entries with 1-based seed.
 */
export function seedBots(bots, ratings) {
  if (!Array.isArray(bots) || bots.length < 2) {
    throw new Error("Tournament requires at least 2 bots.");
  }
  const ratingMap = new Map();
  if (Array.isArray(ratings)) {
    for (const r of ratings) {
      ratingMap.set(r.botId, r);
    }
  }

  const entries = bots.map((bot) => {
    const existing = ratingMap.get(bot.id);
    const rating = existing?.rating ?? 1500;
    return {
      botId: bot.id,
      name: bot.name,
      color: bot.color ?? existing?.color ?? "#999999",
      rating,
      band: ratingBand(rating),
    };
  });

  entries.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));

  return entries.map((entry, index) => ({
    seed: index + 1,
    ...entry,
  }));
}

/**
 * Builds a single-elimination bracket for the bots, placing top seeds into slots with byes.
 * @export
 * @param {Array<Object>} bots - Array of bot objects.
 * @param {Array<Object>} ratings - Elo ratings table.
 * @returns {Object} Bracket object containing size, slots array, and byes count.
 */
export function buildBracket(bots, ratings) {
  const seeded = seedBots(bots, ratings);
  const size = nextPowerOfTwo(bots.length);
  const order = seedOrder(size);
  const seedMap = new Map(seeded.map((b) => [b.seed, b]));

  const slots = order.map((seedNum) => (seedNum <= bots.length ? (seedMap.get(seedNum) ?? null) : null));
  const byes = slots.filter((slot) => slot === null).length;

  return {
    size,
    slots,
    byes,
  };
}

/**
 * Plays a best-of series match between botA and botB across multiple seeds.
 * @export
 * @param {Object} botA - Bot A object (higher seed / lower seed number).
 * @param {Object} botB - Bot B object.
 * @param {Array<string>} [seeds=TOURNAMENT_SEEDS] - Seed strings for duels.
 * @returns {Object} Match result record.
 */
export function playMatch(botA, botB, seeds = TOURNAMENT_SEEDS) {
  const duelSeeds = seeds && seeds.length > 0 ? seeds : TOURNAMENT_SEEDS;
  const duels = [];

  let winsA = 0;
  let draws = 0;
  let winsB = 0;
  let totalScoreA = 0;
  let totalScoreB = 0;

  for (const seed of duelSeeds) {
    const duel = runDuel(botA, botB, seed);
    const scoreA = duel.totals[botA.id] ?? 0;
    const scoreB = duel.totals[botB.id] ?? 0;
    totalScoreA += scoreA;
    totalScoreB += scoreB;

    if (!duel.winnerBotId) {
      draws += 1;
    } else if (duel.winnerBotId === botA.id) {
      winsA += 1;
    } else if (duel.winnerBotId === botB.id) {
      winsB += 1;
    }

    duels.push({
      seed,
      scoreA,
      scoreB,
      winnerBotId: duel.winnerBotId ?? null,
      hash: duel.hash,
    });
  }

  const averageMarginA = duelSeeds.length ? Math.round(((totalScoreA - totalScoreB) / duelSeeds.length + Number.EPSILON) * 100) / 100 : 0;

  let winnerBotId = null;
  let decidedBy = "wins";

  if (winsA > winsB) {
    winnerBotId = botA.id;
    decidedBy = "wins";
  } else if (winsB > winsA) {
    winnerBotId = botB.id;
    decidedBy = "wins";
  } else {
    if (totalScoreA > totalScoreB) {
      winnerBotId = botA.id;
      decidedBy = "total-score";
    } else if (totalScoreB > totalScoreA) {
      winnerBotId = botB.id;
      decidedBy = "total-score";
    } else {
      winnerBotId = botA.id;
      decidedBy = "seed-order";
    }
  }

  return {
    botAId: botA.id,
    botBId: botB.id,
    nameA: botA.name,
    nameB: botB.name,
    winsA,
    draws,
    winsB,
    totalScoreA,
    totalScoreB,
    averageMarginA,
    winnerBotId,
    decidedBy,
    duels,
  };
}

/**
 * Returns the display name of a tournament round based on match count and final status.
 * @export
 * @param {number} matchesInRound - Number of matches in the round.
 * @param {boolean} isFinal - Whether this is the final round.
 * @returns {string} Round name string.
 */
export function roundName(matchesInRound, isFinal) {
  if (isFinal) return "Final";
  if (matchesInRound === 2) return "Semifinals";
  if (matchesInRound === 4) return "Quarterfinals";
  return `Round of ${matchesInRound * 2}`;
}

/**
 * Runs a complete single-elimination tournament across given bots and options.
 * @export
 * @param {Array<Object>} bots - Array of bot objects.
 * @param {Object} [options={}] - Options ({ seeds, analyticsSeeds }).
 * @returns {Object} Full tournament summary object.
 */
export function runTournament(bots, options = {}) {
  const analyticsSeeds = options.analyticsSeeds ?? ANALYTICS_SEEDS;
  const matchSeeds = options.seeds ?? TOURNAMENT_SEEDS;

  const eloResult = computeEloRatings(bots, analyticsSeeds);
  const seeded = seedBots(bots, eloResult.ratings);
  const bracket = buildBracket(bots, eloResult.ratings);

  const botMap = new Map();
  for (const bot of bots) {
    botMap.set(bot.id, bot);
  }

  let currentSlots = [...bracket.slots];
  const rounds = [];
  let totalMatches = 0;
  let totalDuels = 0;
  const upsets = [];

  while (currentSlots.length > 1) {
    const matchesInRound = currentSlots.length / 2;
    const isFinal = currentSlots.length === 2;
    const name = roundName(matchesInRound, isFinal);
    const roundMatches = [];
    const nextRoundSlots = [];

    for (let i = 0; i < currentSlots.length; i += 2) {
      const slotA = currentSlots[i];
      const slotB = currentSlots[i + 1];
      const matchIndex = i / 2;

      if ((slotA === null && slotB !== null) || (slotA !== null && slotB === null)) {
        const activeBot = slotA !== null ? slotA : slotB;
        const winnerBotId = activeBot.botId;
        const winnerName = activeBot.name;

        roundMatches.push({
          roundIndex: rounds.length,
          matchIndex,
          seedA: slotA?.seed ?? null,
          seedB: slotB?.seed ?? null,
          botAId: slotA?.botId ?? null,
          botBId: slotB?.botId ?? null,
          nameA: slotA?.name ?? null,
          nameB: slotB?.name ?? null,
          bye: true,
          winsA: 0,
          draws: 0,
          winsB: 0,
          totalScoreA: 0,
          totalScoreB: 0,
          winnerBotId,
          winnerName,
          decidedBy: "bye",
          duels: [],
        });

        nextRoundSlots.push(activeBot);
      } else if (slotA === null && slotB === null) {
        roundMatches.push({
          roundIndex: rounds.length,
          matchIndex,
          seedA: null,
          seedB: null,
          botAId: null,
          botBId: null,
          nameA: null,
          nameB: null,
          bye: true,
          winsA: 0,
          draws: 0,
          winsB: 0,
          totalScoreA: 0,
          totalScoreB: 0,
          winnerBotId: null,
          winnerName: null,
          decidedBy: "bye",
          duels: [],
        });
        nextRoundSlots.push(null);
      } else {
        const isAFirst = slotA.seed <= slotB.seed;
        const realBotA = botMap.get(slotA.botId);
        const realBotB = botMap.get(slotB.botId);
        const [botA, botB] = isAFirst ? [realBotA, realBotB] : [realBotB, realBotA];
        const matchResult = playMatch(botA, botB, matchSeeds);
        totalMatches += 1;
        totalDuels += matchResult.duels.length;

        const winnerBotId = matchResult.winnerBotId;
        const winnerName = winnerBotId === slotA.botId ? slotA.name : slotB.name;

        const winsA = isAFirst ? matchResult.winsA : matchResult.winsB;
        const winsB = isAFirst ? matchResult.winsB : matchResult.winsA;
        const totalScoreA = isAFirst ? matchResult.totalScoreA : matchResult.totalScoreB;
        const totalScoreB = isAFirst ? matchResult.totalScoreB : matchResult.totalScoreA;

        const winnerEntry = winnerBotId === slotA.botId ? slotA : slotB;
        const loserEntry = winnerBotId === slotA.botId ? slotB : slotA;

        if (winnerEntry.seed > loserEntry.seed) {
          upsets.push({
            round: name,
            winnerName: winnerEntry.name,
            winnerSeed: winnerEntry.seed,
            loserName: loserEntry.name,
            loserSeed: loserEntry.seed,
          });
        }

        roundMatches.push({
          roundIndex: rounds.length,
          matchIndex,
          seedA: slotA.seed,
          seedB: slotB.seed,
          botAId: slotA.botId,
          botBId: slotB.botId,
          nameA: slotA.name,
          nameB: slotB.name,
          bye: false,
          winsA,
          draws: matchResult.draws,
          winsB,
          totalScoreA,
          totalScoreB,
          winnerBotId,
          winnerName,
          decidedBy: matchResult.decidedBy,
          duels: matchResult.duels,
        });

        const winnerBotObj = winnerBotId === slotA.botId ? slotA : slotB;
        nextRoundSlots.push(winnerBotObj);
      }
    }

    rounds.push({ name, matches: roundMatches });
    currentSlots = nextRoundSlots;
  }

  const championObj = currentSlots[0];
  const champion = seeded.find((b) => b.botId === championObj.botId) ?? championObj;

  const finalRound = rounds[rounds.length - 1];
  const finalMatch = finalRound?.matches[0];
  let runnerUp = null;
  if (finalMatch && !finalMatch.bye && finalMatch.botAId && finalMatch.botBId) {
    const loserId = finalMatch.winnerBotId === finalMatch.botAId ? finalMatch.botBId : finalMatch.botAId;
    runnerUp = seeded.find((b) => b.botId === loserId) ?? null;
  }

  return {
    champion,
    runnerUp,
    seeds: [...matchSeeds],
    bracketSize: bracket.size,
    seeded,
    rounds,
    totalMatches,
    totalDuels,
    upsets,
  };
}

/**
 * Returns an array of a bot's matches across rounds in order.
 * Throws if botId is not in tournament.seeded.
 * @export
 * @param {Object} tournament - Result from runTournament.
 * @param {string} botId - Bot ID.
 * @returns {Array<Object>} Array of round participation records.
 */
export function tournamentPath(tournament, botId) {
  if (!tournament || !Array.isArray(tournament.seeded)) {
    throw new Error("Invalid tournament object");
  }
  const foundBot = tournament.seeded.find((b) => b.botId === botId);
  if (!foundBot) {
    throw new Error(`Bot ID ${botId} not found in tournament seeded list.`);
  }

  const path = [];
  for (const round of tournament.rounds) {
    const match = round.matches.find(
      (m) => m.botAId === botId || m.botBId === botId
    );
    if (!match) continue;

    if (match.bye) {
      path.push({
        round: round.name,
        opponentName: null,
        result: "bye",
        winsFor: 0,
        winsAgainst: 0,
        totalScoreFor: 0,
        totalScoreAgainst: 0,
      });
    } else {
      const isA = match.botAId === botId;
      const won = match.winnerBotId === botId;
      path.push({
        round: round.name,
        opponentName: isA ? match.nameB : match.nameA,
        result: won ? "W" : "L",
        winsFor: isA ? match.winsA : match.winsB,
        winsAgainst: isA ? match.winsB : match.winsA,
        totalScoreFor: isA ? match.totalScoreA : match.totalScoreB,
        totalScoreAgainst: isA ? match.totalScoreB : match.totalScoreA,
      });
    }
  }
  return path;
}

/**
 * Exports deterministic pretty-printed JSON string of the tournament result with metadata.
 * @export
 * @param {Array<Object>} bots - Array of bot objects.
 * @param {Object} [options={}] - Tournament options.
 * @returns {string} Pretty JSON string.
 */
export function exportTournamentJson(bots, options = {}) {
  const result = runTournament(bots, options);
  const exportObj = {
    kind: "botarena-tournament",
    version: 1,
    ...result,
  };
  return JSON.stringify(exportObj, null, 2);
}
