/**
 * BotArena build script
 * 1. Copies static game assets and screenshots
 * 2. Builds game documentation dossier
 * 3. Computes analytics summary and tournament results
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { referenceBots } from './game/src/reference-bots.js';
import { ANALYTICS_SEEDS, summarizeAnalytics, ratingBand, headToHead } from './game/src/analytics.js';
import { runTournament } from './game/src/tournament.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(out, 'dossier.json'), dossier);

const summaryData = summarizeAnalytics(referenceBots, ANALYTICS_SEEDS);
const tournamentData = runTournament(referenceBots);

const analyticsSummary = {
  kind: 'botarena-analytics-summary',
  version: 1,
  seeds: ANALYTICS_SEEDS,
  duelCount: summaryData.duelCount,
  eloLeader: {
    name: summaryData.leader.name,
    rating: summaryData.leader.rating,
    band: ratingBand(summaryData.leader.rating)
  },
  elo: summaryData.elo.map(b => ({
    name: b.name,
    rating: b.rating,
    peakRating: b.peakRating,
    wins: b.wins,
    draws: b.draws,
    losses: b.losses,
    averageScore: b.averageScore,
    averageMargin: b.averageMargin,
    band: ratingBand(b.rating)
  })),
  streaks: summaryData.streaks.map(s => ({ name: s.name, longestWinStreak: s.longestWinStreak, longestUnbeatenStreak: s.longestUnbeatenStreak, currentStreakType: s.currentStreakType, currentStreakLength: s.currentStreakLength, lastFive: s.lastFive, formPoints: s.formPoints })),
  headToHead: (() => { const h = headToHead(referenceBots, "marge", "sprint-v2", ANALYTICS_SEEDS); return { nameA: h.nameA, nameB: h.nameB, played: h.played, winsA: h.winsA, draws: h.draws, winsB: h.winsB, totalScoreA: h.totalScoreA, totalScoreB: h.totalScoreB, averageMarginA: h.averageMarginA }; })(),
  tournament: {
    champion: tournamentData.champion,
    runnerUp: tournamentData.runnerUp,
    totalMatches: tournamentData.totalMatches,
    totalDuels: tournamentData.totalDuels,
    upsets: tournamentData.upsets
  }
};

writeFileSync(join(out, 'analytics-summary.json'), JSON.stringify(analyticsSummary, null, 2) + '\n');

console.log(`BotArena dossier.json written (${dossier.length} bytes), analytics leader: ${summaryData.leader.name} (${summaryData.leader.rating}), tournament champion: ${tournamentData.champion.name} (${tournamentData.champion.seed})`);
