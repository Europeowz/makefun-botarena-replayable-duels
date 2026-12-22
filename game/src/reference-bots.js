// reference-bots.js — deterministic built-in bot strategies.
// A bot receives only the visible state and returns an integer bid or null to pass.

import { createSeededRandom } from "./duel-engine.js";

export function clampBid(state, target) {
  const { order, ownCapacity } = state;
  if (ownCapacity < order.size) return null;
  if (order.ceiling <= order.cost) return null;
  const bid = Math.round(target);
  if (bid <= order.cost) return order.cost + 1;
  if (bid > order.ceiling) return null;
  return bid;
}

export function profitPerUnit(state, bid) {
  if (!Number.isInteger(bid)) return -Infinity;
  return (bid - state.order.cost) / state.order.size;
}

export function capacityPressure(state) {
  const ordersAfterThis = Math.max(0, state.ordersLeft - 1);
  const spareOrders = Math.max(0, ordersAfterThis - state.ownCapacity);
  return {
    ordersAfterThis,
    spareOrders,
    scarce: state.ownCapacity <= Math.ceil(state.ordersLeft / 2),
    abundant: state.ownCapacity >= state.ordersLeft,
  };
}

export const sprintV1Bot = {
  id: "sprint-v1",
  name: "Sprint v1",
  family: "Sprint",
  version: "v1",
  color: "#ffcf5c",
  tagline: "Low bids, high volume",
  description: "Bids just above cost on almost every biddable order to win delivery volume early.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room <= 0) return null;
    const target = order.cost + Math.max(1, Math.floor(room * 0.18));
    return clampBid(state, target);
  },
};

export const sprintV2Bot = {
  id: "sprint-v2",
  name: "Sprint v2",
  family: "Sprint",
  version: "v2",
  color: "#ffb84d",
  tagline: "Volume, but skips thin large orders",
  description: "Keeps Sprint's low opening bid, then passes on large orders with almost no profit room.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room <= 0) return null;
    if (order.size >= 4 && room <= 3 && state.ordersLeft > 8) return null;
    const pressure = capacityPressure(state);
    const share = pressure.abundant ? 0.14 : pressure.scarce ? 0.3 : 0.22;
    return clampBid(state, order.cost + Math.max(1, Math.floor(room * share)));
  },
};

export const margeBot = {
  id: "marge",
  name: "Marge",
  family: "Marge",
  version: "v1",
  color: "#7ee0b8",
  tagline: "Margin first",
  description: "Only chases orders where the ceiling leaves a healthy margin over the 3-points-per-unit cost.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room < Math.max(3, order.size)) return null;
    const target = order.cost + Math.ceil(room * 0.62);
    return clampBid(state, target);
  },
};

export const taktikV1Bot = {
  id: "taktik-v1",
  name: "Taktik v1",
  family: "Taktik",
  version: "v1",
  color: "#6fc3ff",
  tagline: "Capacity-aware pacing",
  description: "Raises its bid when capacity is scarce and spends freely when capacity would otherwise expire.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room <= 0) return null;
    const pressure = capacityPressure(state);
    let share = 0.38;
    if (pressure.abundant) share = 0.2;
    if (pressure.scarce) share = 0.55;
    if (state.ordersLeft <= 5 && state.ownCapacity >= order.size) share = Math.min(share, 0.28);
    if (order.size === 5 && room <= 2 && state.ordersLeft > 10) return null;
    return clampBid(state, order.cost + Math.max(1, Math.round(room * share)));
  },
};

export const taktikV2Bot = {
  id: "taktik-v2",
  name: "Taktik v2",
  family: "Taktik",
  version: "v2",
  color: "#4da3ff",
  tagline: "Pacing plus endgame release",
  description: "Taktik v1 with a sharper endgame: unused capacity is converted into low winning bids late.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room <= 0) return null;
    const pressure = capacityPressure(state);
    const endgame = state.ordersLeft <= 7;
    let share = pressure.abundant ? 0.16 : pressure.scarce ? 0.5 : 0.34;
    if (endgame && state.ownCapacity > state.ordersLeft) share = 0.12;
    if (endgame && state.ownCapacity <= order.size + 2) share = 0.24;
    if (!endgame && order.size >= 4 && room <= 2) return null;
    if (!endgame && order.size === 1 && room >= 12) share = Math.max(share, 0.42);
    return clampBid(state, order.cost + Math.max(1, Math.round(room * share)));
  },
};

export const zufallFixBot = {
  id: "zufall-fix",
  name: "Zufall-fix",
  family: "Zufall-fix",
  version: "v1",
  color: "#d7a6ff",
  tagline: "Seeded pseudo-random",
  description: "Deterministic pseudo-random bids derived from seed, leg and order; same seed, same bids.",
  bid(state) {
    const { order } = state;
    if (state.ownCapacity < order.size) return null;
    const room = order.ceiling - order.cost;
    if (room <= 0) return null;
    const random = createSeededRandom(`zufall:${state.seed}:${state.leg}:${state.orderIndex}`);
    const roll = random();
    if (roll < 0.14 && state.ordersLeft > 6) return null;
    const share = 0.12 + random() * 0.68;
    return clampBid(state, order.cost + Math.max(1, Math.floor(room * share)));
  },
};

export const referenceBots = [
  sprintV1Bot,
  sprintV2Bot,
  margeBot,
  taktikV1Bot,
  taktikV2Bot,
  zufallFixBot,
];

export function findBot(bots, id) {
  return bots.find((bot) => bot.id === id) ?? bots[0];
}

export function makeParameterizedBot({ name, aggression, margin, reserve }) {
  const cleanName = String(name || "Custom bot").trim().slice(0, 28) || "Custom bot";
  const id = `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bot"}`;
  const aggressionValue = Math.max(0, Math.min(100, Number(aggression) || 50)) / 100;
  const marginValue = Math.max(0, Math.min(100, Number(margin) || 40)) / 100;
  const reserveValue = Math.max(0, Math.min(12, Number(reserve) || 0));
  return {
    id,
    name: cleanName,
    family: "Custom",
    version: "lab",
    color: "#ff8fab",
    tagline: "Developer-lab bot",
    description: `Parameterized in the developer page: aggression ${Math.round(aggressionValue * 100)}, margin ${Math.round(marginValue * 100)}, reserve ${reserveValue}.`,
    bid(state) {
      const { order } = state;
      if (state.ownCapacity < order.size) return null;
      const room = order.ceiling - order.cost;
      if (room <= 0) return null;
      if (state.ordersLeft > 8 && state.ownCapacity - order.size < reserveValue && room < 6) return null;
      const share = Math.max(0.08, Math.min(0.88, marginValue * 0.75 + (1 - aggressionValue) * 0.25));
      return clampBid(state, order.cost + Math.max(1, Math.round(room * share)));
    },
  };
}
