// app.js — BotArena frontend application handling screens (arena, replay, leaderboard, version comparison, developer page).
// All simulation results come from duel-engine.js; screenshot presets load a specific engine state.

import { runDuel, snapshotAtCursor, duelOutcomeText, STARTING_CAPACITY } from "./duel-engine.js";
import { referenceBots, findBot, makeParameterizedBot } from "./reference-bots.js";
import { runRoundRobin, compareBotVersions, LEAGUE_SEEDS, COMPARE_SEEDS } from "./leaderboard.js";
import {
  BOT_INTERFACE_EXAMPLE,
  VISIBLE_STATE_FIELDS,
  exportDuelLogJson,
  importDuelLogJson,
  duelLogFilename,
} from "./bot-interface.js";
import {
  ANALYTICS_SEEDS,
  computeEloRatings,
  winRateMatrix,
  computeStreaks,
  ratingBand,
  exportAnalyticsJson,
} from "./analytics.js";
import {
  runTournament,
  exportTournamentJson,
} from "./tournament.js";

// DOM element references
const screenEl = document.querySelector("#screen");
const tabEls = [...document.querySelectorAll(".tab")];

/**
 * Global application state representing current bots, selected screen, active duel,
 * timeline cursor, playback timer, comparison targets, leaderboard/comparison caches,
 * and developer/lab parameters.
 */
const state = {
  bots: [...referenceBots],
  screen: "arena",
  botAId: "sprint-v2",
  botBId: "marge",
  seed: "42",
  duel: null,
  cursor: 18,
  playing: false,
  timer: null,
  compareXId: "sprint-v1",
  compareYId: "sprint-v2",
  leaderboardCacheKey: "",
  leaderboard: null,
  compareCacheKey: "",
  comparison: null,
  analyticsCacheKey: "",
  analytics: null,
  logText: "",
  developerMessage: "",
  developerMessageKind: "",
  customName: "Ada-1",
  customAggression: 68,
  customMargin: 38,
  customReserve: 3,
};

/**
 * Escapes HTML special characters to prevent injection when rendering dynamic text.
 * @param {any} value - Value to escape
 * @returns {string} Escaped HTML string
 */
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * Formats a number with locale-appropriate thousand separators and fixed decimal places.
 * @param {number} value - Number to format
 * @param {number} [digits=0] - Decimal digits
 * @returns {string} Formatted number string
 */
function formatNumber(value, digits = 0) {
  return Number(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Retrieves bot metadata by ID, providing fallback structure for imported logs.
 * @param {string} id - Bot identifier
 * @param {string} [fallbackName] - Fallback name
 * @returns {Object} Bot metadata object
 */
function botMeta(id, fallbackName) {
  return (
    state.bots.find((bot) => bot.id === id) ?? {
      id,
      name: fallbackName || id,
      color: "#a9bdd6",
      tagline: "Imported duel-log bot",
      description: "This bot came from an imported duel log; its recorded bids are replayed exactly.",
    }
  );
}

/**
 * Returns the active Bot A and Bot B instances based on state IDs.
 * @returns {Object[]} Array containing [botA, botB]
 */
function currentBots() {
  return [findBot(state.bots, state.botAId), findBot(state.bots, state.botBId)];
}

/**
 * Rebuilds the current duel simulation using active bots, seed, and cursor position.
 * @param {number} [cursor=0] - Timeline cursor position
 */
function rebuildDuel(cursor = 0) {
  const [botA, botB] = currentBots();
  state.duel = runDuel(botA, botB, state.seed);
  state.cursor = Math.max(0, Math.min(state.duel.turns.length, cursor));
  state.logText = exportDuelLogJson(state.duel);
}

/**
 * Stops ongoing automated step playback.
 */
function stopPlaying() {
  state.playing = false;
  if (state.timer) window.clearInterval(state.timer);
  state.timer = null;
}

/**
 * Switches the active application screen and updates navigation tabs.
 * @param {string} screen - Screen identifier ("arena", "replay", "leaderboard", "compare", "developer")
 */
function setScreen(screen) {
  stopPlaying();
  state.screen = screen;
  tabEls.forEach((tab) => tab.classList.toggle("is-active", tab.dataset.screen === screen));
  render();
}

/**
 * Generates HTML option elements for bot selection dropdowns.
 * @param {string} selectedId - Currently selected bot ID
 * @returns {string} HTML options string
 */
function botOptions(selectedId) {
  return state.bots
    .map(
      (bot) =>
        `<option value="${escapeHtml(bot.id)}" ${bot.id === selectedId ? "selected" : ""}>${escapeHtml(bot.name)} — ${escapeHtml(bot.tagline)}</option>`,
    )
    .join("");
}

/**
 * Generates the duel setup controls header HTML.
 * @param {Object} [options] - Options object
 * @param {boolean} [options.replay=false] - Whether in replay mode
 * @returns {string} HTML string
 */
function duelControls({ replay = false } = {}) {
  return `
    <section class="panel controls" aria-label="Duel setup">
      <div class="field">
        <label for="bot-a">Bot A</label>
        <select id="bot-a">${botOptions(state.botAId)}</select>
      </div>
      <div class="vs-badge" aria-hidden="true">VS</div>
      <div class="field">
        <label for="bot-b">Bot B</label>
        <select id="bot-b">${botOptions(state.botBId)}</select>
      </div>
      <div class="field">
        <label for="seed">Seed</label>
        <input id="seed" type="text" value="${escapeHtml(state.seed)}" autocomplete="off" spellcheck="false">
      </div>
      <button class="primary-btn" id="run-duel" type="button">${replay ? "Open replay" : "Run duel"}</button>
    </section>`;
}

/**
 * Generates the seed, hash, and progress information strip HTML.
 * @param {Object} snapshot - Duel snapshot at current cursor
 * @returns {string} HTML string
 */
function seedHashStrip(snapshot) {
  const duel = state.duel;
  return `
    <section class="seed-hash-strip" aria-label="Seed and duel log hash">
      <div class="seed-card">
        <div class="label">Seed</div>
        <div class="value mono">${escapeHtml(duel.seed)}</div>
        <div class="hint">Same seed + same bots = same 30 orders</div>
      </div>
      <div class="seed-card">
        <div class="label">Duel-log hash</div>
        <div class="value mono">${escapeHtml(duel.hash)}</div>
        <div class="hint">Short hash of orders, bids, winners, capacity and scores</div>
      </div>
      <div class="seed-card">
        <div class="label">${snapshot.finished ? "Final result" : `Leg ${snapshot.leg} progress`}</div>
        <div class="value">${snapshot.finished ? escapeHtml(duelOutcomeText(duel)) : `${snapshot.cursor} / ${snapshot.totalTurns}`}</div>
        <div class="hint">${snapshot.finished ? "Both legs complete; seats were swapped" : "Orders revealed across both legs"}</div>
      </div>
    </section>`;
}

/**
 * Determines whether a bot is currently in Seat A or Seat B for a given snapshot.
 * @param {string} botId - Bot identifier
 * @param {Object} snapshot - Duel snapshot
 * @returns {string} Seat label ("A" or "B")
 */
function seatForBot(botId, snapshot) {
  const turn = snapshot.currentTurn ?? snapshot.nextTurn;
  if (!turn) return botId === state.duel.botAId ? "A" : "B";
  return turn.seatAId === botId ? "A" : "B";
}

/**
 * Retrieves a bot's bid for the current turn in the snapshot.
 * @param {string} botId - Bot identifier
 * @param {Object} snapshot - Duel snapshot
 * @returns {Object|null} Bid object or null
 */
function bidForBot(botId, snapshot) {
  return snapshot.currentTurn?.bids.find((bid) => bid.botId === botId) ?? null;
}

/**
 * Renders an individual bot status card HTML.
 * @param {Object} bot - Bot metadata
 * @param {Object} snapshot - Duel snapshot
 * @returns {string} HTML string
 */
function botCard(bot, snapshot) {
  const duel = state.duel;
  const seat = seatForBot(bot.id, snapshot);
  const bid = bidForBot(bot.id, snapshot);
  const capacity = snapshot.capacity[bot.id] ?? STARTING_CAPACITY;
  const legScore = snapshot.legScore[bot.id] ?? 0;
  const totalScore = snapshot.totalScore[bot.id] ?? 0;
  const wonCurrent = snapshot.currentTurn?.winnerBotId === bot.id;
  const bidText = !bid ? "SEALED" : bid.bid === null ? "PASS" : String(bid.bid);
  const bidNote = !bid
    ? "Step forward to reveal both sealed bids."
    : bid.valid
      ? wonCurrent
        ? `Valid · wins order · +${bid.profit} profit`
        : "Valid bid, but not the lowest valid bid."
      : bid.message;
  return `
    <article class="panel bot-card ${wonCurrent ? "winner-glow" : ""}" style="--bot-color:${escapeHtml(bot.color)}">
      <div class="bot-head">
        <div>
          <div class="bot-name">${escapeHtml(bot.name)}</div>
          <div class="bot-tagline">${escapeHtml(bot.tagline)}</div>
        </div>
        <div class="seat-chip">SEAT ${seat}${seat === "A" ? " · TIE PRIORITY" : ""}</div>
      </div>
      <p class="bot-description">${escapeHtml(bot.description)}</p>
      <div class="big-score"><strong>${formatNumber(totalScore)}</strong><span>total score<br>both legs</span></div>
      <div class="stat-grid">
        <div class="stat-box">
          <div class="label">Capacity left · leg ${snapshot.leg}</div>
          <div class="number">${capacity} / ${STARTING_CAPACITY}</div>
          <div class="capacity-track"><div class="capacity-fill" style="width:${(capacity / STARTING_CAPACITY) * 100}%"></div></div>
        </div>
        <div class="stat-box">
          <div class="label">Leg ${snapshot.leg} score</div>
          <div class="number">${formatNumber(legScore)}</div>
          <div class="bid-note">Order wins so far: ${formatNumber(snapshot.orderWins[bot.id] ?? 0)} / ${snapshot.cursor}</div>
        </div>
      </div>
      <div class="bid-reveal">
        <div class="label">${snapshot.currentTurn ? `Revealed bid · leg ${snapshot.currentTurn.leg}, order ${snapshot.currentTurn.orderNumber}` : "Sealed bid"}</div>
        <div class="bid">${escapeHtml(bidText)}</div>
        <div class="bid-note">${escapeHtml(bidNote)}</div>
      </div>
    </article>`;
}

/**
 * Renders the central order card and playback controls HTML.
 * @param {Object} snapshot - Duel snapshot
 * @param {Object} [options] - Options object
 * @param {boolean} [options.replay=false] - Whether in replay mode
 * @returns {string} HTML string
 */
function orderCard(snapshot, { replay = false } = {}) {
  const turn = snapshot.currentTurn ?? snapshot.nextTurn;
  const order = turn?.order ?? state.duel.orders[29];
  const title = snapshot.finished
    ? "Duel complete"
    : snapshot.currentTurn
      ? `Leg ${turn.leg} · Order ${turn.orderNumber}`
      : `Next: leg ${turn.leg} · Order ${turn.orderNumber}`;
  const explanation = snapshot.currentTurn
    ? snapshot.currentTurn.explanation
    : "Both bots have seen the order size, ceiling and their own capacity. Their bids stay sealed until you step forward.";
  const units = Array.from({ length: 5 }, (_, index) => `<span class="unit ${index < order.size ? "on" : ""}"></span>`).join("");
  return `
    <article class="panel order-card">
      <div class="order-kicker">${replay ? "Replay · why this order was won or lost" : "Live sealed-bid order"}</div>
      <div class="order-title">${escapeHtml(title)}</div>
      <div class="order-subtitle">${escapeHtml(state.duel.botAName)} vs ${escapeHtml(state.duel.botBName)} · seats swap after order 30</div>
      <div class="capacity-units" aria-label="Order needs ${order.size} capacity units">${units}</div>
      <div class="order-facts">
        <div class="fact"><div class="label">Size</div><div class="number">${order.size}</div><div>capacity units</div></div>
        <div class="fact"><div class="label">Ceiling</div><div class="number">${order.ceiling}</div><div>max bid</div></div>
        <div class="fact"><div class="label">Cost</div><div class="number">${order.cost}</div><div>3 × ${order.size} units</div></div>
      </div>
      <div class="explanation">${escapeHtml(explanation)}</div>
      <div class="transport" aria-label="Duel transport controls">
        <button class="transport-btn" data-action="reset" type="button">↺ Reset</button>
        <button class="transport-btn" data-action="back" type="button" ${snapshot.cursor === 0 ? "disabled" : ""}>← Step back</button>
        <button class="transport-btn" data-action="play" type="button">${state.playing ? "Pause" : "▶ Play"}</button>
        <button class="transport-btn" data-action="forward" type="button" ${snapshot.finished ? "disabled" : ""}>Step forward →</button>
        <button class="transport-btn" data-action="finish" type="button">Finish</button>
      </div>
      <div class="progress-wrap">
        <div class="progress-meta"><span>Leg 1: ${escapeHtml(state.duel.botAName)} seat A</span><span>${snapshot.cursor} / 60 orders</span><span>Leg 2: seats swapped</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${(snapshot.cursor / 60) * 100}%"></div></div>
        <input id="cursor-range" type="range" min="0" max="60" step="1" value="${snapshot.cursor}" aria-label="Duel order cursor">
      </div>
    </article>`;
}

/**
 * Renders the 60-order duel timeline strip HTML.
 * @param {Object} snapshot - Duel snapshot
 * @returns {string} HTML string
 */
function timeline(snapshot) {
  const cells = state.duel.turns
    .map((turn, index) => {
      const revealed = index < snapshot.cursor;
      const winnerClass = !revealed
        ? ""
        : turn.winnerBotId === state.duel.botAId
          ? "done-a"
          : turn.winnerBotId === state.duel.botBId
            ? "done-b"
            : "done-none";
      const currentClass = index === Math.max(0, snapshot.cursor - 1) ? "current" : "";
      const label = revealed
        ? turn.winnerBotId
          ? `${turn.winnerName.split(" ")[0]} +${turn.profit}`
          : "nobody"
        : `≤${turn.order.ceiling}`;
      return `<button class="order-cell ${winnerClass} ${currentClass}" data-cursor="${index + 1}" type="button" title="Leg ${turn.leg}, order ${turn.orderNumber}: size ${turn.order.size}, ceiling ${turn.order.ceiling}">${turn.orderNumber}<small>${escapeHtml(label)}</small></button>`;
    })
    .join("");
  return `
    <section class="panel timeline-panel">
      <div class="timeline-head">
        <div>
          <div class="section-title">60-order duel timeline</div>
          <div class="section-subtitle">Click any order to jump there. Amber = ${escapeHtml(state.duel.botAName)}, blue = ${escapeHtml(state.duel.botBName)}, grey = no valid bid.</div>
        </div>
        <div class="seat-chip">HASH ${escapeHtml(state.duel.hash)}</div>
      </div>
      <div class="order-strip">${cells}</div>
      <div class="leg-labels"><span>Leg 1 · ${escapeHtml(state.duel.botAName)} in seat A</span><span>Leg 2 · ${escapeHtml(state.duel.botBName)} in seat A</span></div>
    </section>`;
}

/**
 * Renders the Arena screen.
 */
function renderArena() {
  const snapshot = snapshotAtCursor(state.duel, state.cursor);
  const botA = botMeta(state.duel.botAId, state.duel.botAName);
  const botB = botMeta(state.duel.botBId, state.duel.botBName);
  screenEl.innerHTML = `
    ${duelControls()}
    ${seedHashStrip(snapshot)}
    <section class="arena-grid">
      ${botCard(botA, snapshot)}
      ${orderCard(snapshot)}
      ${botCard(botB, snapshot)}
    </section>
    ${timeline(snapshot)}`;
  bindDuelControls();
}

/**
 * Renders the Replay screen with detailed bid audit table.
 */
function renderReplay() {
  const snapshot = snapshotAtCursor(state.duel, state.cursor);
  const botA = botMeta(state.duel.botAId, state.duel.botAName);
  const botB = botMeta(state.duel.botBId, state.duel.botBName);
  const turn = snapshot.currentTurn;
  const bidRows = turn
    ? turn.bids
        .map(
          (bid) => `<tr>
            <td><span class="bot-dot" style="--bot-color:${escapeHtml(botMeta(bid.botId, bid.botName).color)}"></span>${escapeHtml(bid.botName)} · seat ${bid.seat}</td>
            <td>${bid.bid === null ? "pass" : bid.bid}</td>
            <td>${bid.valid ? "valid" : escapeHtml(bid.reason)}</td>
            <td>${bid.capacityBefore} → ${bid.capacityAfter}</td>
            <td>${bid.scoreBefore} → ${bid.scoreAfter}</td>
            <td>${bid.won ? `+${bid.profit}` : "—"}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="6">Step forward to reveal the first sealed bids.</td></tr>`;
  screenEl.innerHTML = `
    ${duelControls({ replay: true })}
    ${seedHashStrip(snapshot)}
    <section class="arena-grid">
      ${botCard(botA, snapshot)}
      ${orderCard(snapshot, { replay: true })}
      ${botCard(botB, snapshot)}
    </section>
    <section class="panel panel-pad" style="margin-top:14px">
      <div class="section-title">Replay audit for ${turn ? `leg ${turn.leg}, order ${turn.orderNumber}` : "the opening order"}</div>
      <div class="section-subtitle">Seed ${escapeHtml(state.duel.seed)} · hash ${escapeHtml(state.duel.hash)} · equal bids go to seat A · capacity resets to 24 in leg 2.</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Bot</th><th>Bid</th><th>Validity</th><th>Capacity</th><th>Leg score</th><th>Profit</th></tr></thead>
          <tbody>${bidRows}</tbody>
        </table>
      </div>
    </section>
    ${timeline(snapshot)}`;
  bindDuelControls();
}

/**
 * Computes or retrieves cached round-robin leaderboard results.
 * @returns {Object} Leaderboard results object
 */
function getLeaderboard() {
  const key = state.bots.map((bot) => bot.id).join("|");
  if (state.leaderboardCacheKey !== key) {
    state.leaderboard = runRoundRobin(state.bots, LEAGUE_SEEDS);
    state.leaderboardCacheKey = key;
  }
  return state.leaderboard;
}

/**
 * Renders the Round-robin Leaderboard screen.
 */
function renderLeaderboard() {
  const league = getLeaderboard();
  const rows = league.table
    .map(
      (row, index) => `<tr>
        <td><span class="rank-medal">${index + 1}</span><span class="bot-dot" style="--bot-color:${escapeHtml(row.color)}"></span><strong>${escapeHtml(row.name)}</strong></td>
        <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
        <td><strong>${row.leaguePoints}</strong></td>
        <td>${formatNumber(row.averageScore, 1)}</td>
        <td class="${row.averageMargin >= 0 ? "positive" : "negative"}">${row.averageMargin >= 0 ? "+" : ""}${formatNumber(row.averageMargin, 1)}</td>
        <td>${row.orderWins}</td>
      </tr>`,
    )
    .join("");
  const matrixRows = Object.entries(league.matrix)
    .slice(0, 8)
    .map(([key, cell]) => {
      const [leftId, rightId] = key.split("|");
      const left = botMeta(leftId);
      const right = botMeta(rightId);
      return `<div class="matrix-row"><span>${escapeHtml(left.name)} vs ${escapeHtml(right.name)}</span><strong>${cell.leftWins}–${cell.draws}–${cell.rightWins}</strong></div>`;
    })
    .join("");
  screenEl.innerHTML = `
    <section class="panel panel-pad" style="margin-bottom:14px">
      <div class="section-title" style="font-size:34px">Round-robin leaderboard</div>
      <div class="section-subtitle">Every pair plays ${LEAGUE_SEEDS.length} seeds. Each duel is 30 orders twice with seats swapped, so every pairing is tested in both seat orders. League points: 3 for a win, 1 for a draw. ${league.duels} duels computed live by the engine.</div>
    </section>
    <section class="two-col">
      <div class="panel panel-pad">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Points</th><th>Avg score</th><th>Avg margin</th><th>Orders won</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
      <aside class="panel panel-pad">
        <div class="section-title">Head-to-head sample</div>
        <div class="section-subtitle" style="margin-bottom:12px">Wins–draws–losses across the same seed set.</div>
        <div class="matrix">${matrixRows}</div>
        <div class="explanation">Capacity is the scarce resource: 24 units for 30 orders averaging 3 units each. Winning cheaply matters, but leaving capacity unused at the end is also a loss.</div>
      </aside>
    </section>`;
}

/**
 * Computes or retrieves cached bot version comparison results.
 * @returns {Object} Comparison results object
 */
function getComparison() {
  const key = `${state.compareXId}|${state.compareYId}|${state.bots.map((bot) => bot.id).join("|")}`;
  if (state.compareCacheKey !== key) {
    const versionX = findBot(state.bots, state.compareXId);
    const versionY = findBot(state.bots, state.compareYId);
    state.comparison = compareBotVersions(versionX, versionY, state.bots, COMPARE_SEEDS);
    state.compareCacheKey = key;
  }
  return state.comparison;
}

/**
 * Renders an individual version summary card HTML.
 * @param {Object} summary - Version summary metrics
 * @param {string} label - Card label ("Version X" or "Version Y")
 * @returns {string} HTML string
 */
function versionCard(summary, label) {
  const bot = botMeta(summary.botId, summary.name);
  return `
    <article class="panel version-card" style="--bot-color:${escapeHtml(bot.color)}">
      <div class="mini-label">${escapeHtml(label)}</div>
      <h2><span class="bot-dot" style="--bot-color:${escapeHtml(bot.color)}"></span>${escapeHtml(summary.name)}</h2>
      <p>${escapeHtml(bot.description)}</p>
      <div class="stat-grid">
        <div class="stat-box"><div class="label">Record</div><div class="number">${summary.wins}–${summary.draws}–${summary.losses}</div></div>
        <div class="stat-box"><div class="label">Average score</div><div class="number">${formatNumber(summary.averageScore, 1)}</div></div>
        <div class="stat-box"><div class="label">Total score</div><div class="number">${formatNumber(summary.totalScore)}</div></div>
        <div class="stat-box"><div class="label">Duels</div><div class="number">${summary.played}</div></div>
      </div>
    </article>`;
}

/**
 * Renders the Version Comparison screen.
 */
function renderCompare() {
  const comparison = getComparison();
  const opponentRows = comparison.versionX.byOpponent
    .map((row, index) => {
      const yRow = comparison.versionY.byOpponent[index];
      return `<tr>
        <td><strong>${escapeHtml(row.opponentName)}</strong></td>
        <td>${row.wins}–${row.draws}–${row.losses}</td>
        <td>${formatNumber(row.score)}</td>
        <td>${yRow.wins}–${yRow.draws}–${yRow.losses}</td>
        <td>${formatNumber(yRow.score)}</td>
        <td class="${yRow.score - row.score >= 0 ? "positive" : "negative"}">${yRow.score - row.score >= 0 ? "+" : ""}${formatNumber(yRow.score - row.score)}</td>
      </tr>`;
    })
    .join("");
  const changedRows = comparison.changedOrders
    .map(
      (change) => `<div class="changed-row">
        <div class="where">Seed ${escapeHtml(change.seed)} · leg ${change.leg} · order ${change.orderNumber}<span>vs ${escapeHtml(change.opponentName)} · size ${change.size} · ceiling ${change.ceiling} · cost ${change.cost}</span></div>
        <div class="cell"><span>${escapeHtml(comparison.versionX.name)} bid</span>${change.xBid ?? "pass"}${change.xWon ? " · won" : ""}</div>
        <div class="cell"><span>${escapeHtml(comparison.versionY.name)} bid</span>${change.yBid ?? "pass"}${change.yWon ? " · won" : ""}</div>
        <div class="cell"><span>Profit X → Y</span>${change.xProfit} → ${change.yProfit}</div>
        <div class="cell ${change.delta >= 0 ? "positive" : "negative"}"><span>Delta</span>${change.delta >= 0 ? "+" : ""}${change.delta}</div>
      </div>`,
    )
    .join("");
  screenEl.innerHTML = `
    <section class="panel controls" aria-label="Version comparison setup">
      <div class="field"><label for="compare-x">Version X</label><select id="compare-x">${botOptions(state.compareXId)}</select></div>
      <div class="vs-badge">→</div>
      <div class="field"><label for="compare-y">Version Y</label><select id="compare-y">${botOptions(state.compareYId)}</select></div>
      <div class="field"><label>Same test</label><input type="text" value="3 opponents × ${COMPARE_SEEDS.length} seeds" readonly></div>
      <button class="primary-btn" id="run-compare" type="button">Compare</button>
    </section>
    <section class="compare-grid">
      ${versionCard(comparison.versionX, "Version X")}
      <article class="panel delta-card">
        <div>
          <div class="mini-label">Y minus X · total score</div>
          <div class="delta-number ${comparison.scoreDelta >= 0 ? "positive" : "negative"}">${comparison.scoreDelta >= 0 ? "+" : ""}${formatNumber(comparison.scoreDelta)}</div>
          <div class="section-subtitle">Average ${comparison.averageDelta >= 0 ? "+" : ""}${formatNumber(comparison.averageDelta, 1)} per duel · win delta ${comparison.winDelta >= 0 ? "+" : ""}${comparison.winDelta}</div>
          <div class="section-subtitle">${comparison.totalChangedOrders} orders changed bid, winner or profit</div>
        </div>
      </article>
      ${versionCard(comparison.versionY, "Version Y")}
    </section>
    <section class="two-col">
      <div class="panel panel-pad">
        <div class="section-title">Same opponents, same seeds</div>
        <div class="section-subtitle" style="margin-bottom:10px">Opponents: ${comparison.opponents.map((bot) => escapeHtml(bot.name)).join(", ")}. Seeds: ${comparison.seeds.join(", ")}.</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Opponent</th><th>X record</th><th>X score</th><th>Y record</th><th>Y score</th><th>Delta</th></tr></thead>
            <tbody>${opponentRows}</tbody>
          </table>
        </div>
      </div>
      <aside class="panel panel-pad">
        <div class="section-title">Orders where the result changed</div>
        <div class="section-subtitle" style="margin-bottom:12px">Largest profit swings first; every row is recomputed from the two versions on identical tasks.</div>
        <div class="changed-list">${changedRows || "<p>No changed orders in this test.</p>"}</div>
      </aside>
    </section>`;
  document.querySelector("#compare-x").addEventListener("change", (event) => {
    state.compareXId = event.target.value;
    state.compareCacheKey = "";
    render();
  });
  document.querySelector("#compare-y").addEventListener("change", (event) => {
    state.compareYId = event.target.value;
    state.compareCacheKey = "";
    render();
  });
  document.querySelector("#run-compare").addEventListener("click", () => {
    state.compareCacheKey = "";
    render();
  });
}

/**
 * Renders the Developer & Bot Lab screen.
 */
function renderDeveloper() {
  const fields = VISIBLE_STATE_FIELDS.map(
    ([name, description]) => `<div class="field-row"><code>${escapeHtml(name)}</code><span>${escapeHtml(description)}</span></div>`,
  ).join("");
  screenEl.innerHTML = `
    <section class="panel panel-pad" style="margin-bottom:14px">
      <div class="section-title" style="font-size:34px">Developer page</div>
      <div class="section-subtitle">A bot is a JavaScript function or module that receives the visible state and returns an integer bid, or null to pass. Export a full duel log as JSON, import it back, and replay it order by order with hash verification.</div>
    </section>
    <section class="developer-grid">
      <div class="panel panel-pad">
        <div class="section-title">Bot interface</div>
        <div class="section-subtitle" style="margin-bottom:12px">Add a bot by exporting an object like this from a module under game/src/, then add it to referenceBots.</div>
        <pre class="code-block">${escapeHtml(BOT_INTERFACE_EXAMPLE)}</pre>
        <div class="field-list">${fields}</div>
        <div class="explanation">Return null to pass. Return an integer above order.cost and at or below order.ceiling to make a valid bid. The engine rejects non-integer, over-ceiling, at-or-below-cost and over-capacity bids, and the replay explains each one.</div>
      </div>
      <div>
        <section class="panel panel-pad">
          <div class="section-title">Duel-log JSON export / import</div>
          <div class="section-subtitle" style="margin-bottom:12px">Current duel: ${escapeHtml(state.duel.botAName)} vs ${escapeHtml(state.duel.botBName)} · seed ${escapeHtml(state.duel.seed)} · hash ${escapeHtml(state.duel.hash)}</div>
          <textarea id="duel-log" class="log-box" spellcheck="false">${escapeHtml(state.logText)}</textarea>
          <div class="button-row">
            <button class="primary-btn" id="export-log" type="button">Export current duel</button>
            <button class="ghost-btn" id="download-log" type="button">Download JSON</button>
            <button class="ghost-btn" id="import-log" type="button">Import and replay</button>
          </div>
          ${state.developerMessage ? `<div class="status-message ${escapeHtml(state.developerMessageKind)}">${escapeHtml(state.developerMessage)}</div>` : ""}
        </section>
        <section class="panel panel-pad" style="margin-top:14px">
          <div class="section-title">Bot lab</div>
          <div class="section-subtitle">Create a deterministic parameterized bot without eval, then use it in Arena, Leaderboard and Compare.</div>
          <div class="lab-grid">
            <div class="field wide"><label for="custom-name">Bot name</label><input id="custom-name" type="text" value="${escapeHtml(state.customName)}" maxlength="28"></div>
            <div class="field"><label for="custom-aggression">Aggression <span class="range-value">${state.customAggression}</span></label><input id="custom-aggression" type="range" min="0" max="100" value="${state.customAggression}"></div>
            <div class="field"><label for="custom-margin">Margin target <span class="range-value">${state.customMargin}</span></label><input id="custom-margin" type="range" min="0" max="100" value="${state.customMargin}"></div>
            <div class="field"><label for="custom-reserve">Capacity reserve <span class="range-value">${state.customReserve}</span></label><input id="custom-reserve" type="range" min="0" max="12" value="${state.customReserve}"></div>
            <div class="field"><label>Determinism</label><input type="text" value="same state → same bid" readonly></div>
          </div>
          <div class="button-row"><button class="primary-btn" id="add-custom-bot" type="button">Add bot to arena</button></div>
        </section>
      </div>
    </section>`;

  document.querySelector("#export-log").addEventListener("click", () => {
    state.logText = exportDuelLogJson(state.duel);
    state.developerMessage = `Exported ${state.duel.botAName} vs ${state.duel.botBName}, seed ${state.duel.seed}, hash ${state.duel.hash}.`;
    state.developerMessageKind = "success";
    render();
  });
  document.querySelector("#download-log").addEventListener("click", () => {
    const text = document.querySelector("#duel-log").value;
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = duelLogFilename(state.duel);
    link.click();
    URL.revokeObjectURL(url);
  });
  document.querySelector("#import-log").addEventListener("click", () => {
    try {
      const imported = importDuelLogJson(document.querySelector("#duel-log").value);
      state.duel = imported;
      state.botAId = imported.botAId;
      state.botBId = imported.botBId;
      state.seed = imported.seed;
      state.cursor = imported.turns.length;
      state.logText = exportDuelLogJson(imported);
      state.developerMessage = `Imported and hash-verified: ${imported.botAName} vs ${imported.botBName}, seed ${imported.seed}, hash ${imported.hash}. Opening replay.`;
      state.developerMessageKind = "success";
      setScreen("replay");
    } catch (error) {
      state.developerMessage = error.message;
      state.developerMessageKind = "error";
      render();
    }
  });
  for (const [id, key] of [
    ["custom-name", "customName"],
    ["custom-aggression", "customAggression"],
    ["custom-margin", "customMargin"],
    ["custom-reserve", "customReserve"],
  ]) {
    document.querySelector(`#${id}`).addEventListener("input", (event) => {
      state[key] = key === "customName" ? event.target.value : Number(event.target.value);
      if (key !== "customName") render();
    });
  }
  document.querySelector("#add-custom-bot").addEventListener("click", () => {
    const bot = makeParameterizedBot({
      name: state.customName,
      aggression: state.customAggression,
      margin: state.customMargin,
      reserve: state.customReserve,
    });
    state.bots = [...state.bots.filter((existing) => existing.id !== bot.id), bot];
    state.botAId = bot.id;
    state.leaderboardCacheKey = "";
    state.compareCacheKey = "";
    rebuildDuel(0);
    state.developerMessage = `Added ${bot.name}. It is now Bot A in the arena and included in leaderboard and comparison tests.`;
    state.developerMessageKind = "success";
    render();
  });
}

/**
 * Binds event listeners for duel controls, transport buttons, timeline cells, and cursor range.
 */
function bindDuelControls() {
  document.querySelector("#bot-a").addEventListener("change", (event) => {
    state.botAId = event.target.value;
    stopPlaying();
    rebuildDuel(0);
    render();
  });
  document.querySelector("#bot-b").addEventListener("change", (event) => {
    state.botBId = event.target.value;
    stopPlaying();
    rebuildDuel(0);
    render();
  });
  document.querySelector("#run-duel").addEventListener("click", () => {
    state.seed = document.querySelector("#seed").value.trim() || "42";
    stopPlaying();
    rebuildDuel(state.screen === "replay" ? 60 : 0);
    render();
  });
  document.querySelector("#seed").addEventListener("keydown", (event) => {
    if (event.key === "Enter") document.querySelector("#run-duel").click();
  });
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.action;
      if (action === "reset") {
        stopPlaying();
        state.cursor = 0;
      } else if (action === "back") {
        stopPlaying();
        state.cursor = Math.max(0, state.cursor - 1);
      } else if (action === "forward") {
        stopPlaying();
        state.cursor = Math.min(60, state.cursor + 1);
      } else if (action === "finish") {
        stopPlaying();
        state.cursor = 60;
      } else if (action === "play") {
        if (state.playing) {
          stopPlaying();
        } else {
          if (state.cursor >= 60) state.cursor = 0;
          state.playing = true;
          state.timer = window.setInterval(() => {
            state.cursor = Math.min(60, state.cursor + 1);
            if (state.cursor >= 60) stopPlaying();
            render();
          }, 650);
        }
      }
      render();
    });
  });
  document.querySelector("#cursor-range").addEventListener("input", (event) => {
    stopPlaying();
    state.cursor = Number(event.target.value);
    render();
  });
  document.querySelectorAll("[data-cursor]").forEach((button) => {
    button.addEventListener("click", () => {
      stopPlaying();
      state.cursor = Number(button.dataset.cursor);
      render();
    });
  });
}

/**
 * Computes or retrieves cached analytics and tournament simulation results.
 * @returns {Object} Analytics object containing elo, matrix, streaks, and tournament.
 */
function getAnalytics() {
  const key = state.bots.map((bot) => bot.id).join("|");
  if (state.analyticsCacheKey !== key) {
    const elo = computeEloRatings(state.bots, ANALYTICS_SEEDS);
    const matrix = winRateMatrix(state.bots, ANALYTICS_SEEDS);
    const streaks = computeStreaks(state.bots, ANALYTICS_SEEDS);
    const tournament = runTournament(state.bots);
    state.analytics = { elo, matrix, streaks, tournament };
    state.analyticsCacheKey = key;
  }
  return state.analytics;
}

/**
 * Downloads text content as a downloadable file via temporary object URL.
 * @param {string} filename - Name of file to download
 * @param {string} text - Text content
 */
function downloadText(filename, text) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Renders a single cell in the win rate heatmap matrix.
 * @param {Object|null} cell - Matrix cell object or null for diagonal
 * @returns {string} HTML string for table cell
 */
function heatCell(cell) {
  if (!cell) return `<td class="heat-diag">&mdash;</td>`;
  const alpha = Math.max(0, Math.min(1, cell.winRate * 0.55)).toFixed(2);
  const pct = formatNumber(cell.winRate * 100, 0) + "%";
  const marginStr = (cell.averageMargin >= 0 ? "+" : "") + formatNumber(cell.averageMargin, 1);
  const title = `W:${cell.wins} D:${cell.draws} L:${cell.losses} (Margin: ${marginStr})`;
  return `<td style="background-color:rgba(46,204,113,${alpha})" title="${escapeHtml(title)}">${pct}</td>`;
}

/**
 * Renders form pill badges for recent match results.
 * @param {Array<string>} lastFive - Array of recent result strings ('W', 'D', 'L')
 * @returns {string} HTML string of form pill spans
 */
function formPills(lastFive) {
  if (!Array.isArray(lastFive)) return "";
  return lastFive
    .map((res) => {
      const char = String(res).charAt(0).toUpperCase();
      const cls = char === "W" ? "form-w" : char === "D" ? "form-d" : "form-l";
      return `<span class="form-pill ${cls}">${escapeHtml(char)}</span>`;
    })
    .join("");
}

/**
 * Renders a single tournament match card.
 * @param {Object} match - Match object from tournament round
 * @returns {string} HTML string for match card
 */
function matchCard(match) {
  if (match.bye) {
    return `<article class="match-card">
      <div class="match-line match-winner">
        <span class="bot-dot" style="--bot-color:var(--text-muted)"></span>
        <strong>[${match.seed}] ${escapeHtml(match.nameA)}</strong>
      </div>
      <div class="match-line">
        <span class="text-muted">Advances on a bye</span>
      </div>
      <div class="match-meta">Bye &bull; Winner: ${escapeHtml(match.winnerName)}</div>
    </article>`;
  }
  const aWon = match.winnerName === match.nameA;
  const bWon = match.winnerName === match.nameB;
  return `<article class="match-card">
    <div class="match-line ${aWon ? "match-winner" : ""}">
      <span>[${match.seedA ?? "?"}] <strong>${escapeHtml(match.nameA)}</strong></span>
      <span>${formatNumber(match.winsA)} wins (${formatNumber(match.totalScoreA)} pts)</span>
    </div>
    <div class="match-line ${bWon ? "match-winner" : ""}">
      <span>[${match.seedB ?? "?"}] <strong>${escapeHtml(match.nameB)}</strong></span>
      <span>${formatNumber(match.winsB)} wins (${formatNumber(match.totalScoreB)} pts)</span>
    </div>
    <div class="match-meta">${escapeHtml(match.decidedBy || "")}</div>
  </article>`;
}

/**
 * Renders the Analytics & Tournament screen.
 */
function renderAnalytics() {
  const { elo, matrix, streaks, tournament } = getAnalytics();
  const champ = tournament.champion;
  const runner = tournament.runnerUp;

  const eloRows = elo.ratings
    .map(
      (r, i) => `<tr>
        <td><span class="rank-medal">${i + 1}</span></td>
        <td><span class="bot-dot" style="--bot-color:${escapeHtml(r.color)}"></span><strong>${escapeHtml(r.name)}</strong></td>
        <td>${escapeHtml(ratingBand(r.rating))}</td>
        <td><strong>${formatNumber(r.rating, 1)}</strong></td>
        <td>${formatNumber(r.peakRating, 1)}</td>
        <td>${r.wins}-${r.draws}-${r.losses}</td>
        <td>${formatNumber(r.averageScore, 1)}</td>
        <td class="${r.averageMargin >= 0 ? "positive" : "negative"}">${r.averageMargin >= 0 ? "+" : ""}${formatNumber(r.averageMargin, 1)}</td>
      </tr>`
    )
    .join("");

  const streakRows = streaks
    .map(
      (s) => `<div class="streak-row">
        <div><strong>${escapeHtml(s.name)}</strong></div>
        <div>Win: ${s.longestWinStreak} &bull; Unbeaten: ${s.longestUnbeatenStreak} &bull; Current: ${s.currentStreakLength}${s.currentStreakType ? s.currentStreakType.charAt(0).toUpperCase() : ""}</div>
        <div>Form: ${formPills(s.lastFive)} (${s.formPoints} pts)</div>
      </div>`
    )
    .join("");

  const heatmapHeaders = matrix.names
    .map((name) => `<th>${escapeHtml(name.split(" ")[0])}</th>`)
    .join("");

  const heatmapBody = matrix.names
    .map((rowName, i) => {
      const cellsHtml = matrix.cells[i].map((cell) => heatCell(cell)).join("");
      return `<tr>
        <th>${escapeHtml(rowName.split(" ")[0])}</th>
        ${cellsHtml}
      </tr>`;
    })
    .join("");

  const bracketRounds = tournament.rounds
    .map(
      (round) => `
        <div class="bracket-round">
          <h3>${escapeHtml(round.name)}</h3>
          <div class="bracket-matches">
            ${round.matches.map(matchCard).join("")}
          </div>
        </div>
      `
    )
    .join("");

  const upsetsList =
    tournament.upsets && tournament.upsets.length > 0
      ? tournament.upsets
          .map(
            (u) =>
              `<li>${escapeHtml(u.round)}: <strong>${escapeHtml(u.winnerName)}</strong> ([${u.winnerSeed}]) defeated <strong>${escapeHtml(u.loserName)}</strong> ([${u.loserSeed}])</li>`
          )
          .join("")
      : "<li>No upsets recorded.</li>";

  screenEl.innerHTML = `
    <div class="panel panel-pad" style="margin-bottom:20px;">
      <div class="section-title">Analytics & tournament</div>
      <div class="section-subtitle">Elo K=24 start 1500 over 150 chronological duels on 10 seeds + seeded single-elimination bracket, best-of-5 series</div>
    </div>

    <div class="panel panel-pad champion-banner" style="margin-bottom:20px;">
      <div class="two-col" style="align-items:center;">
        <div>
          <div class="section-subtitle">Tournament Champion</div>
          <div class="section-title" style="font-size:28px;margin:4px 0;">[${champ.seed}] ${escapeHtml(champ.name)}</div>
          <div>Band: <strong>${escapeHtml(champ.band)}</strong> &bull; Rating: <strong>${formatNumber(champ.rating, 1)}</strong></div>
        </div>
        <div>
          <div>Runner-up: <strong>${runner ? `[${runner.seed}] ${escapeHtml(runner.name)}` : "None"}</strong></div>
          <div style="margin-top:6px;" class="text-muted">Tournament stats: ${formatNumber(tournament.totalMatches)} matches (${formatNumber(tournament.totalDuels)} duels total across all series)</div>
        </div>
      </div>
    </div>

    <div class="two-col" style="margin-bottom:20px;">
      <div class="panel panel-pad">
        <div class="section-title" style="font-size:20px;margin-bottom:12px;">Elo Ratings &amp; Performance</div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Bot</th>
                <th>Band</th>
                <th>Elo</th>
                <th>Peak</th>
                <th>W-D-L</th>
                <th>Avg score</th>
                <th>Avg margin</th>
              </tr>
            </thead>
            <tbody>${eloRows}</tbody>
          </table>
        </div>
      </div>

      <div class="panel panel-pad">
        <div class="section-title" style="font-size:20px;margin-bottom:12px;">Streaks &amp; Form</div>
        <div class="streak-container">
          ${streakRows}
        </div>
      </div>
    </div>

    <div class="panel panel-pad" style="margin-bottom:20px;">
      <div class="section-title" style="font-size:20px;margin-bottom:12px;">Win Rate Heatmap Matrix</div>
      <div class="table-wrap">
        <table class="heatmap">
          <thead>
            <tr>
              <th></th>
              ${heatmapHeaders}
            </tr>
          </thead>
          <tbody>
            ${heatmapBody}
          </tbody>
        </table>
      </div>
      <div class="explanation" style="margin-top:10px;">Win rates and average margins across round-robin matchup matrix.</div>
    </div>

    <div class="panel panel-pad" style="margin-bottom:20px;">
      <div class="section-title" style="font-size:20px;margin-bottom:12px;">Tournament Bracket (Single-Elimination)</div>
      <div class="bracket">
        ${bracketRounds}
      </div>
      <div style="margin-top:16px;">
        <div class="section-subtitle">Notable Upsets</div>
        <ul style="margin:6px 0 0 20px;padding:0;">
          ${upsetsList}
        </ul>
      </div>
    </div>

    <div class="panel panel-pad export-row" style="display:flex;gap:12px;align-items:center;">
      <button id="export-analytics" class="btn">Download analytics JSON</button>
      <button id="export-tournament" class="btn">Download tournament JSON</button>
    </div>
  `;

  document.querySelector("#export-analytics").addEventListener("click", () => {
    downloadText("botarena-analytics.json", exportAnalyticsJson(state.bots, ANALYTICS_SEEDS));
  });
  document.querySelector("#export-tournament").addEventListener("click", () => {
    downloadText("botarena-tournament.json", exportTournamentJson(state.bots));
  });
}

/**
 * Main render router dispatching to the appropriate screen rendering function.
 */
function render() {
  if (!state.duel) rebuildDuel(state.cursor);
  if (state.screen === "arena") renderArena();
  else if (state.screen === "replay") renderReplay();
  else if (state.screen === "leaderboard") renderLeaderboard();
  else if (state.screen === "analytics") renderAnalytics();
  else if (state.screen === "compare") renderCompare();
  else renderDeveloper();
}

/**
 * Applies URL query parameters for screenshot presets (e.g. ?shot=arena).
 */
function applyShotPreset() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get("shot");
  const seed = params.get("seed");
  if (seed) state.seed = seed;
  if (shot === "arena") {
    state.screen = "arena";
    state.botAId = "sprint-v2";
    state.botBId = "marge";
    rebuildDuel(18);
  } else if (shot === "replay") {
    state.screen = "replay";
    state.botAId = "sprint-v2";
    state.botBId = "marge";
    rebuildDuel(47);
  } else if (shot === "leaderboard") {
    state.screen = "leaderboard";
    rebuildDuel(60);
  } else if (shot === "analytics") {
    state.screen = "analytics";
    rebuildDuel(60);
  } else if (shot === "compare") {
    state.screen = "compare";
    state.compareXId = "sprint-v1";
    state.compareYId = "sprint-v2";
    rebuildDuel(60);
  } else if (shot === "developer") {
    state.screen = "developer";
    rebuildDuel(60);
  } else {
    rebuildDuel(state.cursor);
  }
  tabEls.forEach((tab) => tab.classList.toggle("is-active", tab.dataset.screen === state.screen));
}

// Initialize tab click handlers, screenshot presets, and initial render
tabEls.forEach((tab) => tab.addEventListener("click", () => setScreen(tab.dataset.screen)));
applyShotPreset();
render();
