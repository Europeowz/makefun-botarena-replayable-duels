// leaderboard.js — round-robin league table and bot-version comparison.
// Both are computed from runDuel() on fixed seed sets, never from stored results.

import { runDuel } from "./duel-engine.js";

export const LEAGUE_SEEDS = ["11", "42", "137", "2026", "5555", "9001", "12345", "77777"];
export const COMPARE_SEEDS = ["3", "11", "42", "99", "137", "512", "2026", "5555", "9001", "12345", "31415", "77777"];

function emptyRow(bot) {
  return {
    botId: bot.id,
    name: bot.name,
    color: bot.color,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    leaguePoints: 0,
    totalScore: 0,
    totalAgainst: 0,
    orderWins: 0,
    averageScore: 0,
    averageMargin: 0,
  };
}

export function runRoundRobin(bots, seeds = LEAGUE_SEEDS) {
  const rows = new Map(bots.map((bot) => [bot.id, emptyRow(bot)]));
  const matrix = {};
  let duels = 0;

  for (let i = 0; i < bots.length; i += 1) {
    for (let j = i + 1; j < bots.length; j += 1) {
      const left = bots[i];
      const right = bots[j];
      matrix[`${left.id}|${right.id}`] = { leftWins: 0, draws: 0, rightWins: 0, leftScore: 0, rightScore: 0 };
      for (const seed of seeds) {
        // One duel already contains both seat orders: leg 1 and the swapped leg 2.
        const duel = runDuel(left, right, seed);
        duels += 1;
        const leftRow = rows.get(left.id);
        const rightRow = rows.get(right.id);
        const cell = matrix[`${left.id}|${right.id}`];
        leftRow.played += 1;
        rightRow.played += 1;
        leftRow.totalScore += duel.totals[left.id];
        rightRow.totalScore += duel.totals[right.id];
        leftRow.totalAgainst += duel.totals[right.id];
        rightRow.totalAgainst += duel.totals[left.id];
        leftRow.orderWins += duel.orderWins[left.id];
        rightRow.orderWins += duel.orderWins[right.id];
        cell.leftScore += duel.totals[left.id];
        cell.rightScore += duel.totals[right.id];
        if (!duel.winnerBotId) {
          leftRow.draws += 1;
          rightRow.draws += 1;
          leftRow.leaguePoints += 1;
          rightRow.leaguePoints += 1;
          cell.draws += 1;
        } else if (duel.winnerBotId === left.id) {
          leftRow.wins += 1;
          rightRow.losses += 1;
          leftRow.leaguePoints += 3;
          cell.leftWins += 1;
        } else {
          rightRow.wins += 1;
          leftRow.losses += 1;
          rightRow.leaguePoints += 3;
          cell.rightWins += 1;
        }
      }
    }
  }

  const table = [...rows.values()].map((row) => ({
    ...row,
    averageScore: row.played ? row.totalScore / row.played : 0,
    averageMargin: row.played ? (row.totalScore - row.totalAgainst) / row.played : 0,
  }));
  table.sort(
    (a, b) =>
      b.leaguePoints - a.leaguePoints ||
      b.averageMargin - a.averageMargin ||
      b.averageScore - a.averageScore ||
      a.name.localeCompare(b.name),
  );
  return { table, matrix, duels, seeds: [...seeds] };
}

function summarizeVersion(bot, opponents, seeds) {
  const summary = {
    botId: bot.id,
    name: bot.name,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    totalScore: 0,
    totalAgainst: 0,
    averageScore: 0,
    byOpponent: [],
    duels: [],
  };
  for (const opponent of opponents) {
    const row = { opponentId: opponent.id, opponentName: opponent.name, wins: 0, draws: 0, losses: 0, score: 0, against: 0 };
    for (const seed of seeds) {
      const duel = runDuel(bot, opponent, seed);
      summary.duels.push({ opponent, seed, duel });
      summary.played += 1;
      summary.totalScore += duel.totals[bot.id];
      summary.totalAgainst += duel.totals[opponent.id];
      row.score += duel.totals[bot.id];
      row.against += duel.totals[opponent.id];
      if (!duel.winnerBotId) {
        summary.draws += 1;
        row.draws += 1;
      } else if (duel.winnerBotId === bot.id) {
        summary.wins += 1;
        row.wins += 1;
      } else {
        summary.losses += 1;
        row.losses += 1;
      }
    }
    summary.byOpponent.push(row);
  }
  summary.averageScore = summary.played ? summary.totalScore / summary.played : 0;
  return summary;
}

function turnOutcomeFor(turn, botId) {
  const own = turn.bids.find((bid) => bid.botId === botId);
  return {
    bid: own?.bid ?? null,
    valid: Boolean(own?.valid),
    won: turn.winnerBotId === botId,
    winnerName: turn.winnerName,
    profit: own?.profit ?? 0,
  };
}

export function findChangedOrders(versionX, versionY, opponents, seeds = COMPARE_SEEDS, limit = 14) {
  const changed = [];
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const duelX = runDuel(versionX, opponent, seed);
      const duelY = runDuel(versionY, opponent, seed);
      for (let index = 0; index < duelX.turns.length; index += 1) {
        const turnX = duelX.turns[index];
        const turnY = duelY.turns[index];
        const outcomeX = turnOutcomeFor(turnX, versionX.id);
        const outcomeY = turnOutcomeFor(turnY, versionY.id);
        const changedResult =
          outcomeX.won !== outcomeY.won || outcomeX.profit !== outcomeY.profit || outcomeX.bid !== outcomeY.bid;
        if (!changedResult) continue;
        changed.push({
          opponentName: opponent.name,
          seed,
          leg: turnX.leg,
          orderNumber: turnX.orderNumber,
          size: turnX.order.size,
          ceiling: turnX.order.ceiling,
          cost: turnX.order.cost,
          xBid: outcomeX.bid,
          yBid: outcomeY.bid,
          xWon: outcomeX.won,
          yWon: outcomeY.won,
          xProfit: outcomeX.profit,
          yProfit: outcomeY.profit,
          delta: outcomeY.profit - outcomeX.profit,
        });
      }
    }
  }
  changed.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.seed.localeCompare(b.seed));
  return { changed: changed.slice(0, limit), totalChanged: changed.length };
}

export function compareBotVersions(versionX, versionY, allBots, seeds = COMPARE_SEEDS) {
  const opponents = allBots.filter((bot) => bot.id !== versionX.id && bot.id !== versionY.id).slice(0, 3);
  const x = summarizeVersion(versionX, opponents, seeds);
  const y = summarizeVersion(versionY, opponents, seeds);
  const { changed, totalChanged } = findChangedOrders(versionX, versionY, opponents, seeds);
  return {
    versionX: x,
    versionY: y,
    opponents,
    seeds: [...seeds],
    scoreDelta: y.totalScore - x.totalScore,
    averageDelta: y.averageScore - x.averageScore,
    winDelta: y.wins - x.wins,
    changedOrders: changed,
    totalChangedOrders: totalChanged,
  };
}
