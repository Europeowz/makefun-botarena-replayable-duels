// duel-engine.js — the deterministic sealed-bid duel engine.
// Every screen is driven by runDuel(); no result in the app is hard-coded.

export const ORDERS_PER_DUEL = 30;
export const STARTING_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
export const TIE_SEAT = "A";

export function hashSeed(seed) {
  const text = String(seed ?? "42");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createSeededRandom(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  return function nextRandom() {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

export function generateOrders(seed) {
  const random = createSeededRandom(`orders:${seed}`);
  return Array.from({ length: ORDERS_PER_DUEL }, (_, index) => {
    const size = randomInt(random, MIN_ORDER_SIZE, MAX_ORDER_SIZE);
    const ceiling = randomInt(random, MIN_CEILING, MAX_CEILING);
    const cost = size * COST_PER_UNIT;
    return {
      index,
      id: `order-${index + 1}`,
      size,
      ceiling,
      cost,
      lowestValidBid: cost + 1,
      profitRoom: ceiling - cost,
      biddable: ceiling > cost,
    };
  });
}

export function visibleStateForBot({ seed, leg, order, ordersLeft, ownCapacity, ownScore, seat }) {
  return Object.freeze({
    seed: String(seed),
    leg,
    seat,
    orderIndex: order.index,
    orderNumber: order.index + 1,
    ordersLeft,
    order: Object.freeze({
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      lowestValidBid: order.lowestValidBid,
    }),
    ownCapacity,
    ownScore,
    startingCapacity: STARTING_CAPACITY,
    costPerUnit: COST_PER_UNIT,
  });
}

export function validateBid(bid, order, capacity) {
  if (bid === null || bid === undefined || bid === "pass") {
    return { valid: false, passed: true, reason: "pass", message: "Passed." };
  }
  if (!Number.isInteger(bid)) {
    return { valid: false, passed: false, reason: "not-integer", message: "Bid was not a whole number." };
  }
  if (capacity < order.size) {
    return {
      valid: false,
      passed: false,
      reason: "capacity",
      message: `Needs ${order.size} capacity, only ${capacity} left.`,
    };
  }
  if (bid <= order.cost) {
    return {
      valid: false,
      passed: false,
      reason: "at-or-below-cost",
      message: `Bid ${bid} is not above cost ${order.cost}.`,
    };
  }
  if (bid > order.ceiling) {
    return {
      valid: false,
      passed: false,
      reason: "above-ceiling",
      message: `Bid ${bid} exceeds ceiling ${order.ceiling}.`,
    };
  }
  return { valid: true, passed: false, reason: "valid", message: "Valid sealed bid." };
}

function seatEntries(seatA, seatB) {
  return [
    { seat: "A", bot: seatA },
    { seat: "B", bot: seatB },
  ];
}

export function explainTurn(turn) {
  if (!turn) return "No order selected yet.";
  const [a, b] = turn.bids;
  if (!a.valid && !b.valid) {
    return `No valid bid, so order ${turn.orderNumber} goes to nobody. ${a.botName}: ${a.message} ${b.botName}: ${b.message}`;
  }
  if (a.valid && !b.valid) {
    return `${a.botName} wins with the only valid bid (${a.bid}); ${b.botName} did not make a valid bid. Profit ${turn.profit}.`;
  }
  if (!a.valid && b.valid) {
    return `${b.botName} wins with the only valid bid (${b.bid}); ${a.botName} did not make a valid bid. Profit ${turn.profit}.`;
  }
  if (a.bid === b.bid) {
    const winner = turn.winnerSeat === "A" ? a : b;
    return `Equal bids at ${a.bid}; fixed seat priority gives the order to seat ${TIE_SEAT} (${winner.botName}). Profit ${turn.profit}.`;
  }
  const winner = turn.winnerSeat === "A" ? a : b;
  const loser = turn.winnerSeat === "A" ? b : a;
  return `${winner.botName} wins because ${winner.bid} is lower than ${loser.bid}. Profit ${turn.profit} after cost ${turn.order.cost}.`;
}

export function runLeg({ seed, leg, seatA, seatB, orders }) {
  const capacity = { [seatA.id]: STARTING_CAPACITY, [seatB.id]: STARTING_CAPACITY };
  const score = { [seatA.id]: 0, [seatB.id]: 0 };
  const wins = { [seatA.id]: 0, [seatB.id]: 0 };
  const turns = [];

  for (const order of orders) {
    const bids = seatEntries(seatA, seatB).map(({ seat, bot }) => {
      const state = visibleStateForBot({
        seed,
        leg,
        order,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        ownCapacity: capacity[bot.id],
        ownScore: score[bot.id],
        seat,
      });
      let rawBid;
      try {
        rawBid = bot.bid(state);
      } catch (error) {
        rawBid = null;
      }
      const verdict = validateBid(rawBid, order, capacity[bot.id]);
      return {
        seat,
        botId: bot.id,
        botName: bot.name,
        bid: Number.isInteger(rawBid) ? rawBid : null,
        rawBid: rawBid === undefined ? null : rawBid,
        valid: verdict.valid,
        passed: verdict.passed,
        reason: verdict.reason,
        message: verdict.message,
        capacityBefore: capacity[bot.id],
        scoreBefore: score[bot.id],
      };
    });

    const validBids = bids.filter((entry) => entry.valid);
    let winner = null;
    if (validBids.length === 1) {
      winner = validBids[0];
    } else if (validBids.length === 2) {
      if (validBids[0].bid < validBids[1].bid) winner = validBids[0];
      else if (validBids[1].bid < validBids[0].bid) winner = validBids[1];
      else winner = validBids.find((entry) => entry.seat === TIE_SEAT);
    }

    const profit = winner ? winner.bid - order.cost : 0;
    if (winner) {
      capacity[winner.botId] -= order.size;
      score[winner.botId] += profit;
      wins[winner.botId] += 1;
    }

    const completedBids = bids.map((entry) => ({
      ...entry,
      capacityAfter: capacity[entry.botId],
      scoreAfter: score[entry.botId],
      won: Boolean(winner && winner.botId === entry.botId),
      profit: winner && winner.botId === entry.botId ? profit : 0,
    }));

    const turn = {
      leg,
      orderIndex: order.index,
      orderNumber: order.index + 1,
      order,
      seatAId: seatA.id,
      seatBId: seatB.id,
      seatAName: seatA.name,
      seatBName: seatB.name,
      bids: completedBids,
      winnerBotId: winner?.botId ?? null,
      winnerSeat: winner?.seat ?? null,
      winnerName: winner?.botName ?? null,
      profit,
      capacityAfter: { ...capacity },
      scoreAfter: { ...score },
    };
    turn.explanation = explainTurn(turn);
    turns.push(turn);
  }

  return {
    leg,
    seatAId: seatA.id,
    seatBId: seatB.id,
    seatAName: seatA.name,
    seatBName: seatB.name,
    turns,
    score,
    wins,
    capacityLeft: { ...capacity },
  };
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

export function hashDuelLog(log) {
  const core = {
    seed: log.seed,
    botAId: log.botAId,
    botBId: log.botBId,
    orders: log.orders,
    legs: log.legs?.map((leg) => ({
      leg: leg.leg,
      seatAId: leg.seatAId,
      seatBId: leg.seatBId,
      turns: leg.turns.map((turn) => ({
        orderIndex: turn.orderIndex,
        bids: turn.bids.map((bid) => [bid.botId, bid.bid, bid.valid]),
        winnerBotId: turn.winnerBotId,
        profit: turn.profit,
        capacityAfter: turn.capacityAfter,
        scoreAfter: turn.scoreAfter,
      })),
      score: leg.score,
    })),
    totals: log.totals,
    winnerBotId: log.winnerBotId,
  };
  const text = stableStringify(core);
  let hash = 1469598103934665603n;
  const prime = 1099511628211n;
  const mask = (1n << 64n) - 1n;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0").slice(0, 12);
}

export function runDuel(botA, botB, seed = "42") {
  const cleanSeed = String(seed ?? "42").trim() || "42";
  const orders = generateOrders(cleanSeed);
  const leg1 = runLeg({ seed: cleanSeed, leg: 1, seatA: botA, seatB: botB, orders });
  const leg2 = runLeg({ seed: cleanSeed, leg: 2, seatA: botB, seatB: botA, orders });
  const totals = {
    [botA.id]: (leg1.score[botA.id] ?? 0) + (leg2.score[botA.id] ?? 0),
    [botB.id]: (leg1.score[botB.id] ?? 0) + (leg2.score[botB.id] ?? 0),
  };
  const orderWins = {
    [botA.id]: (leg1.wins[botA.id] ?? 0) + (leg2.wins[botA.id] ?? 0),
    [botB.id]: (leg1.wins[botB.id] ?? 0) + (leg2.wins[botB.id] ?? 0),
  };
  const winnerBotId =
    totals[botA.id] === totals[botB.id] ? null : totals[botA.id] > totals[botB.id] ? botA.id : botB.id;
  const duel = {
    format: "botarena-duel-log/v1",
    seed: cleanSeed,
    botAId: botA.id,
    botBId: botB.id,
    botAName: botA.name,
    botBName: botB.name,
    rules: {
      orders: ORDERS_PER_DUEL,
      startingCapacity: STARTING_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      tieSeat: TIE_SEAT,
      legs: "same 30 orders twice, seats swapped, capacity reset each leg",
    },
    orders,
    legs: [leg1, leg2],
    turns: [...leg1.turns, ...leg2.turns],
    totals,
    orderWins,
    winnerBotId,
    winnerName: winnerBotId === botA.id ? botA.name : winnerBotId === botB.id ? botB.name : null,
    margin: Math.abs(totals[botA.id] - totals[botB.id]),
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

export function snapshotAtCursor(duel, cursor) {
  const safeCursor = Math.max(0, Math.min(duel.turns.length, Math.trunc(cursor) || 0));
  const currentTurn = safeCursor > 0 ? duel.turns[safeCursor - 1] : null;
  const nextTurn = safeCursor < duel.turns.length ? duel.turns[safeCursor] : null;
  const leg = currentTurn?.leg ?? nextTurn?.leg ?? 2;
  const legTurns = duel.turns.filter((turn) => turn.leg === leg && duel.turns.indexOf(turn) < safeCursor);
  const capacity = { [duel.botAId]: STARTING_CAPACITY, [duel.botBId]: STARTING_CAPACITY };
  const score = { [duel.botAId]: 0, [duel.botBId]: 0 };
  const totalScore = { [duel.botAId]: 0, [duel.botBId]: 0 };
  const orderWins = { [duel.botAId]: 0, [duel.botBId]: 0 };

  for (const turn of duel.turns.slice(0, safeCursor)) {
    if (turn.winnerBotId) {
      totalScore[turn.winnerBotId] += turn.profit;
      orderWins[turn.winnerBotId] += 1;
    }
  }
  const lastInLeg = legTurns[legTurns.length - 1];
  if (lastInLeg) {
    Object.assign(capacity, lastInLeg.capacityAfter);
    Object.assign(score, lastInLeg.scoreAfter);
  }

  return {
    cursor: safeCursor,
    totalTurns: duel.turns.length,
    leg,
    currentTurn,
    nextTurn,
    capacity,
    legScore: score,
    totalScore,
    orderWins,
    finished: safeCursor >= duel.turns.length,
  };
}

export function duelOutcomeText(duel) {
  if (!duel.winnerBotId) return `Draw ${duel.totals[duel.botAId]}–${duel.totals[duel.botBId]}`;
  return `${duel.winnerName} wins ${duel.totals[duel.botAId]}–${duel.totals[duel.botBId]}`;
}
