// analytics.js — Comprehensive analytics, Elo ratings, win-rate matrix, streaks, and head-to-head stats for BotArena.
// All analytics are computed deterministically from duel results via runDuel().

import { runDuel } from "./duel-engine.js";

/**
 * Default array of 10 seed strings used for analytics computations.
 */
export const ANALYTICS_SEEDS = [
  "11",
  "42",
  "137",
  "2026",
  "5555",
  "9001",
  "12345",
  "77777",
  "31415",
  "512",
];

/**
 * Rounds a number to 2 decimal places.
 * @param {number} val
 * @returns {number}
 */
function round2(val) {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Computes the expected score for player A against player B using standard Elo formula.
 * @export
 * @param {number} ratingA
 * @param {number} ratingB
 * @returns {number} Expected score between 0 and 1.
 */
export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

/**
 * Performs a zero-sum Elo rating update for two players after a game.
 * @export
 * @param {number} ratingA
 * @param {number} ratingB
 * @param {number} scoreA - Score for player A (1 for win, 0.5 for draw, 0 for loss).
 * @param {number} [kFactor=24] - K-factor weighting.
 * @returns {{ratingA: number, ratingB: number}} Updated ratings.
 */
export function eloUpdate(ratingA, ratingB, scoreA, kFactor = 24) {
  const expA = expectedScore(ratingA, ratingB);
  const scoreB = 1 - scoreA;
  const expB = 1 - expA;
  return {
    ratingA: ratingA + kFactor * (scoreA - expA),
    ratingB: ratingB + kFactor * (scoreB - expB),
  };
}

/**
 * Plays every unordered pair of bots on every seed in seed-major order,
 * returning an array of chronological duel records.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {Array<Object>} Array of duel records.
 */
export function chronologicalDuels(bots, seeds = ANALYTICS_SEEDS) {
  const records = [];
  let index = 0;
  for (const seed of seeds) {
    for (let i = 0; i < bots.length; i += 1) {
      for (let j = i + 1; j < bots.length; j += 1) {
        const botA = bots[i];
        const botB = bots[j];
        const duel = runDuel(botA, botB, seed);
        const scoreA = duel.totals[botA.id];
        const scoreB = duel.totals[botB.id];
        const margin = scoreA - scoreB;
        let winnerBotId = duel.winnerBotId;
        records.push({
          index,
          seed,
          botAId: botA.id,
          botBId: botB.id,
          nameA: botA.name,
          nameB: botB.name,
          scoreA,
          scoreB,
          margin,
          winnerBotId,
          hash: duel.hash,
        });
        index += 1;
      }
    }
  }
  return records;
}

/**
 * Replays chronological duels to compute Elo ratings, ratings history, and game-by-game progression.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @param {Object} [options={}] - Options object ({startRating=1500, kFactor=24}).
 * @returns {Object} Elo ratings result object containing ratings table, history, duels, etc.
 */
export function computeEloRatings(bots, seeds = ANALYTICS_SEEDS, options = {}) {
  const startRating = options.startRating ?? 1500;
  const kFactor = options.kFactor ?? 24;
  const duels = chronologicalDuels(bots, seeds);

  const ratingMap = new Map();
  const historyMap = new Map();
  const statsMap = new Map();

  for (const bot of bots) {
    ratingMap.set(bot.id, startRating);
    historyMap.set(bot.id, []);
    statsMap.set(bot.id, {
      botId: bot.id,
      name: bot.name,
      color: bot.color ?? "#999999",
      rating: startRating,
      peakRating: startRating,
      lowestRating: startRating,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      totalScore: 0,
      totalAgainst: 0,
      averageScore: 0,
      averageMargin: 0,
    });
  }

  const extendedDuels = duels.map((duel) => {
    const rA = ratingMap.get(duel.botAId);
    const rB = ratingMap.get(duel.botBId);
    const expectedA = expectedScore(rA, rB);

    let gameScoreA = 0.5;
    if (duel.winnerBotId === duel.botAId) gameScoreA = 1;
    else if (duel.winnerBotId === duel.botBId) gameScoreA = 0;

    const updated = eloUpdate(rA, rB, gameScoreA, kFactor);
    const ratingAAfter = updated.ratingA;
    const ratingBAfter = updated.ratingB;

    ratingMap.set(duel.botAId, ratingAAfter);
    ratingMap.set(duel.botBId, ratingBAfter);

    historyMap.get(duel.botAId).push(round2(ratingAAfter));
    historyMap.get(duel.botBId).push(round2(ratingBAfter));

    const statsA = statsMap.get(duel.botAId);
    const statsB = statsMap.get(duel.botBId);

    statsA.games += 1;
    statsB.games += 1;
    statsA.totalScore += duel.scoreA;
    statsA.totalAgainst += duel.scoreB;
    statsB.totalScore += duel.scoreB;
    statsB.totalAgainst += duel.scoreA;

    if (duel.winnerBotId === duel.botAId) {
      statsA.wins += 1;
      statsB.losses += 1;
    } else if (duel.winnerBotId === duel.botBId) {
      statsB.wins += 1;
      statsA.losses += 1;
    } else {
      statsA.draws += 1;
      statsB.draws += 1;
    }

    statsA.rating = ratingAAfter;
    statsB.rating = ratingBAfter;
    if (ratingAAfter > statsA.peakRating) statsA.peakRating = ratingAAfter;
    if (ratingAAfter < statsA.lowestRating) statsA.lowestRating = ratingAAfter;
    if (ratingBAfter > statsB.peakRating) statsB.peakRating = ratingBAfter;
    if (ratingBAfter < statsB.lowestRating) statsB.lowestRating = ratingBAfter;

    return {
      ...duel,
      ratingABefore: rA,
      ratingBBefore: rB,
      ratingAAfter,
      ratingBAfter,
      expectedA,
    };
  });

  const ratings = [...statsMap.values()].map((st) => {
    const games = st.games;
    return {
      ...st,
      rating: round2(st.rating),
      peakRating: round2(st.peakRating),
      lowestRating: round2(st.lowestRating),
      averageScore: games ? round2(st.totalScore / games) : 0,
      averageMargin: games ? round2((st.totalScore - st.totalAgainst) / games) : 0,
    };
  });

  ratings.sort(
    (a, b) => b.rating - a.rating || a.name.localeCompare(b.name)
  );

  return {
    ratings,
    history: Object.fromEntries(historyMap),
    duels: extendedDuels,
    startRating,
    kFactor,
    seeds: [...seeds],
  };
}

/**
 * Computes the win-rate and matchup matrix across all bots and seeds.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {Object} Object containing botIds, names, and cells 2D array.
 */
export function winRateMatrix(bots, seeds = ANALYTICS_SEEDS) {
  const botIds = bots.map((b) => b.id);
  const names = bots.map((b) => b.name);
  const n = bots.length;
  const cells = Array.from({ length: n }, () => Array(n).fill(null));

  const rawMap = new Map();
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j) {
        rawMap.set(`${bots[i].id}|${bots[j].id}`, {
          played: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          totalScore: 0,
          totalAgainst: 0,
        });
      }
    }
  }

  for (const seed of seeds) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const botA = bots[i];
        const botB = bots[j];
        const duel = runDuel(botA, botB, seed);
        const sA = duel.totals[botA.id];
        const sB = duel.totals[botB.id];
        const keyAB = `${botA.id}|${botB.id}`;
        const keyBA = `${botB.id}|${botA.id}`;
        const recAB = rawMap.get(keyAB);
        const recBA = rawMap.get(keyBA);

        recAB.played += 1;
        recAB.totalScore += sA;
        recAB.totalAgainst += sB;

        recBA.played += 1;
        recBA.totalScore += sB;
        recBA.totalAgainst += sA;

        if (!duel.winnerBotId) {
          recAB.draws += 1;
          recBA.draws += 1;
        } else if (duel.winnerBotId === botA.id) {
          recAB.wins += 1;
          recBA.losses += 1;
        } else {
          recAB.losses += 1;
          recBA.wins += 1;
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        cells[i][j] = null;
      } else {
        const r = rawMap.get(`${bots[i].id}|${bots[j].id}`);
        const winRate = r.played ? round2((r.wins + 0.5 * r.draws) / r.played) : 0;
        const averageMargin = r.played ? round2((r.totalScore - r.totalAgainst) / r.played) : 0;
        cells[i][j] = {
          played: r.played,
          wins: r.wins,
          draws: r.draws,
          losses: r.losses,
          winRate,
          averageMargin,
          totalScore: r.totalScore,
          totalAgainst: r.totalAgainst,
        };
      }
    }
  }

  return { botIds, names, cells };
}

/**
 * Computes winning, unbeaten, and current streaks, along with recent form for each bot.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {Array<Object>} Array of streak summaries sorted by longestWinStreak desc, formPoints desc, name.
 */
export function computeStreaks(bots, seeds = ANALYTICS_SEEDS) {
  const duels = chronologicalDuels(bots, seeds);
  const botMap = new Map();

  for (const bot of bots) {
    botMap.set(bot.id, {
      botId: bot.id,
      name: bot.name,
      outcomes: [],
    });
  }

  for (const duel of duels) {
    const a = botMap.get(duel.botAId);
    const b = botMap.get(duel.botBId);
    if (!duel.winnerBotId) {
      a.outcomes.push('D');
      b.outcomes.push('D');
    } else if (duel.winnerBotId === duel.botAId) {
      a.outcomes.push('W');
      b.outcomes.push('L');
    } else {
      a.outcomes.push('L');
      b.outcomes.push('W');
    }
  }

  const results = [];
  for (const bot of bots) {
    const data = botMap.get(bot.id);
    const outcomes = data.outcomes;

    let longestWinStreak = 0;
    let currentWinStreak = 0;
    let longestUnbeatenStreak = 0;
    let currentUnbeatenStreak = 0;

    for (const out of outcomes) {
      if (out === 'W') {
        currentWinStreak += 1;
        currentUnbeatenStreak += 1;
      } else if (out === 'D') {
        currentWinStreak = 0;
        currentUnbeatenStreak += 1;
      } else {
        currentWinStreak = 0;
        currentUnbeatenStreak = 0;
      }
      if (currentWinStreak > longestWinStreak) longestWinStreak = currentWinStreak;
      if (currentUnbeatenStreak > longestUnbeatenStreak) longestUnbeatenStreak = currentUnbeatenStreak;
    }

    const lastFiveFull = outcomes.slice(-5);
    const lastFive = lastFiveFull.map(o => o);
    const formPoints = lastFive.reduce((sum, o) => sum + (o === 'W' ? 3 : o === 'D' ? 1 : 0), 0);

    let currentStreakType = null;
    let currentStreakLength = 0;
    if (outcomes.length > 0) {
      const lastOut = outcomes[outcomes.length - 1];
      currentStreakType = lastOut === 'W' ? 'win' : lastOut === 'D' ? 'draw' : 'loss';
      let count = 0;
      for (let i = outcomes.length - 1; i >= 0; i--) {
        if (outcomes[i] === lastOut) count += 1;
        else break;
      }
      currentStreakLength = count;
    }

    results.push({
      botId: bot.id,
      name: bot.name,
      longestWinStreak,
      longestUnbeatenStreak,
      currentStreakType,
      currentStreakLength,
      lastFive,
      formPoints,
    });
  }

  results.sort(
    (a, b) =>
      b.longestWinStreak - a.longestWinStreak ||
      b.formPoints - a.formPoints ||
      a.name.localeCompare(b.name)
  );

  return results;
}

/**
 * Computes head-to-head performance statistics and duel history between two specific bots.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {string} botAId - ID of first bot.
 * @param {string} botBId - ID of second bot.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {Object} Head-to-head statistics object.
 */
export function headToHead(bots, botAId, botBId, seeds = ANALYTICS_SEEDS) {
  const botA = bots.find((b) => b.id === botAId);
  const botB = bots.find((b) => b.id === botBId);
  if (!botA || !botB) {
    throw new Error(`Unknown bot ID: ${!botA ? botAId : botBId}`);
  }
  if (botAId === botBId) {
    throw new Error("Cannot compute head-to-head for a bot against itself.");
  }

  const allDuels = chronologicalDuels(bots, seeds);
  const pairDuels = allDuels.filter(
    (d) =>
      (d.botAId === botAId && d.botBId === botBId) ||
      (d.botAId === botBId && d.botBId === botAId)
  );

  let winsA = 0;
  let draws = 0;
  let winsB = 0;
  let totalScoreA = 0;
  let totalScoreB = 0;
  let biggestWinA = null;
  let biggestWinB = null;

  const formattedDuels = pairDuels.map((d) => {
    const isAFirst = d.botAId === botAId;
    const scoreA = isAFirst ? d.scoreA : d.scoreB;
    const scoreB = isAFirst ? d.scoreB : d.scoreA;
    const margin = scoreA - scoreB;
    const winnerId = d.winnerBotId;

    if (!winnerId) {
      draws += 1;
    } else if (winnerId === botAId) {
      winsA += 1;
      if (!biggestWinA || margin > biggestWinA.margin) {
        biggestWinA = { seed: d.seed, margin, hash: d.hash };
      }
    } else if (winnerId === botBId) {
      winsB += 1;
      const marginB = scoreB - scoreA;
      if (!biggestWinB || marginB > biggestWinB.margin) {
        biggestWinB = { seed: d.seed, margin: marginB, hash: d.hash };
      }
    }

    totalScoreA += scoreA;
    totalScoreB += scoreB;

    return {
      seed: d.seed,
      botAId,
      botBId,
      nameA: botA.name,
      nameB: botB.name,
      scoreA,
      scoreB,
      margin,
      winnerBotId: winnerId,
      hash: d.hash,
    };
  });

  const played = formattedDuels.length;
  const averageMarginA = played ? round2((totalScoreA - totalScoreB) / played) : 0;

  return {
    botAId,
    botBId,
    nameA: botA.name,
    nameB: botB.name,
    played,
    winsA,
    draws,
    winsB,
    totalScoreA,
    totalScoreB,
    averageMarginA,
    biggestWinA,
    biggestWinB,
    duels: formattedDuels,
  };
}

/**
 * Returns the rating band label for a given Elo rating.
 * @export
 * @param {number} rating
 * @returns {string} Rating band label.
 */
export function ratingBand(rating) {
  if (rating >= 1650) return "Grandmaster";
  if (rating >= 1575) return "Master";
  if (rating >= 1525) return "Expert";
  if (rating >= 1475) return "Contender";
  if (rating >= 1400) return "Challenger";
  return "Rookie";
}

/**
 * Summarizes full analytics including Elo ratings, matrix, streaks, leader, most consistent, and highest peak.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {Object} Comprehensive analytics summary.
 */
export function summarizeAnalytics(bots, seeds = ANALYTICS_SEEDS) {
  const eloResult = computeEloRatings(bots, seeds);
  const matrix = winRateMatrix(bots, seeds);
  const streaks = computeStreaks(bots, seeds);
  const ratings = eloResult.ratings;
  const duelCount = eloResult.duels.length;
  const leader = ratings[0] ?? null;

  let mostConsistent = ratings[0] ?? null;
  let minRange = mostConsistent ? mostConsistent.peakRating - mostConsistent.lowestRating : Infinity;
  for (const r of ratings) {
    const range = r.peakRating - r.lowestRating;
    if (range < minRange) {
      minRange = range;
      mostConsistent = r;
    }
  }

  let highestPeak = ratings[0] ?? null;
  let maxPeak = highestPeak ? highestPeak.peakRating : -Infinity;
  for (const r of ratings) {
    if (r.peakRating > maxPeak) {
      maxPeak = r.peakRating;
      highestPeak = r;
    }
  }

  return {
    seeds: [...seeds],
    duelCount,
    elo: ratings,
    matrix,
    streaks,
    leader,
    mostConsistent,
    highestPeak,
  };
}

/**
 * Exports deterministic analytics summary JSON string with metadata.
 * @export
 * @param {Array} bots - Array of bot objects.
 * @param {Array<string>} [seeds=ANALYTICS_SEEDS] - Array of seed strings.
 * @returns {string} Pretty-printed JSON string.
 */
export function exportAnalyticsJson(bots, seeds = ANALYTICS_SEEDS) {
  const summary = summarizeAnalytics(bots, seeds);
  const exportObj = {
    kind: "botarena-analytics",
    version: 1,
    ...summary,
  };
  return JSON.stringify(exportObj, null, 2);
}
