// bot-interface.js — developer contract, duel-log export, and duel-log import.
// A bot is a JavaScript object with bid(visibleState) -> integer bid | null.

import { hashDuelLog, ORDERS_PER_DUEL, STARTING_CAPACITY } from "./duel-engine.js";

/**
 * Example definition of a valid bot implementing the bot interface contract.
 */
export const BOT_INTERFACE_EXAMPLE = `export const myBot = {
  id: "my-bot",
  name: "My Bot",
  bid(state) {
    const { order, ownCapacity, ordersLeft } = state;
    if (ownCapacity < order.size) return null;      // pass
    if (order.ceiling <= order.cost) return null;   // no valid bid exists
    const room = order.ceiling - order.cost;
    const share = ordersLeft <= 6 ? 0.22 : 0.42;    // spend late, pace early
    return order.cost + Math.max(1, Math.round(room * share));
  },
};`;

/**
 * Metadata descriptions for fields available in the bot's visible state.
 */
export const VISIBLE_STATE_FIELDS = [
  ["seed", "The duel seed, as text."],
  ["leg", "1 or 2. The same orders are replayed with seats swapped."],
  ["seat", "Your seat this leg: A wins equal bids, B loses them."],
  ["orderIndex / orderNumber", "0–29 and 1–30 for the current delivery order."],
  ["ordersLeft", "Orders remaining in this leg, including the current one."],
  ["order.size", "Capacity units needed, 1–5."],
  ["order.ceiling", "Highest allowed bid, 8–28 points."],
  ["order.cost", "Your cost: 3 points per capacity unit."],
  ["order.lowestValidBid", "cost + 1; bids at or below cost are invalid."],
  ["ownCapacity", "Your remaining capacity this leg. Each leg starts at 24."],
  ["ownScore", "Your score so far in this leg."],
];

/**
 * Validates and wraps a user-provided bot object with standard defaults.
 * Throws an error if the bot object lacks required properties or methods.
 */
export function defineBot(bot) {
  if (!bot || typeof bot !== "object") throw new Error("A bot must be an object.");
  if (!bot.id || !bot.name) throw new Error("A bot needs id and name.");
  if (typeof bot.bid !== "function") throw new Error("A bot needs bid(state).");
  return Object.freeze({ version: "custom", color: "#ffffff", tagline: "Custom bot", ...bot });
}

/**
 * Serializes a duel record object into a formatted JSON string.
 */
export function exportDuelLogJson(duel) {
  return JSON.stringify(
    {
      format: duel.format,
      seed: duel.seed,
      botAId: duel.botAId,
      botBId: duel.botBId,
      botAName: duel.botAName,
      botBName: duel.botBName,
      rules: duel.rules,
      orders: duel.orders,
      legs: duel.legs,
      totals: duel.totals,
      orderWins: duel.orderWins,
      winnerBotId: duel.winnerBotId,
      winnerName: duel.winnerName,
      margin: duel.margin,
      hash: duel.hash,
    },
    null,
    2,
  );
}

/**
 * Internal assertion helper for duel log validation.
 */
function require(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Validates the structure, integrity, and cryptographic hash of a duel log object.
 */
export function validateDuelLog(log) {
  require(log && typeof log === "object", "Duel log must be a JSON object.");
  require(log.format === "botarena-duel-log/v1", "Expected format botarena-duel-log/v1.");
  require(typeof log.seed === "string" && log.seed.length > 0, "Duel log needs a seed.");
  require(Array.isArray(log.orders) && log.orders.length === ORDERS_PER_DUEL, "Duel log needs exactly 30 orders.");
  require(Array.isArray(log.legs) && log.legs.length === 2, "Duel log needs two legs.");
  for (const leg of log.legs) {
    require(Array.isArray(leg.turns) && leg.turns.length === ORDERS_PER_DUEL, "Each leg needs exactly 30 turns.");
    for (const turn of leg.turns) {
      require(Array.isArray(turn.bids) && turn.bids.length === 2, "Each turn needs two sealed bids.");
      require(turn.order && Number.isInteger(turn.order.size), "Each turn needs its order.");
    }
  }
  require(log.totals && typeof log.totals === "object", "Duel log needs totals.");
  require(typeof log.hash === "string" && log.hash.length >= 8, "Duel log needs a hash.");
  const recomputed = hashDuelLog(log);
  require(recomputed === log.hash, `Hash mismatch: log says ${log.hash}, recomputed ${recomputed}.`);
  return true;
}

/**
 * Parses a JSON string into a validated duel log object with flattened turns and default rules if needed.
 */
export function importDuelLogJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON parse failed: ${error.message}`);
  }
  validateDuelLog(parsed);
  return {
    ...parsed,
    turns: [...parsed.legs[0].turns, ...parsed.legs[1].turns],
    rules: parsed.rules ?? {
      orders: ORDERS_PER_DUEL,
      startingCapacity: STARTING_CAPACITY,
      costPerUnit: 3,
      tieSeat: "A",
    },
  };
}

/**
 * Generates a standardized safe filename for exporting a duel log.
 */
export function duelLogFilename(duel) {
  const safe = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `botarena-${safe(duel.botAName)}-vs-${safe(duel.botBName)}-seed-${safe(duel.seed)}-${duel.hash}.json`;
}
