// BotArena duel engine: sealed-bid delivery orders, exactly as the brief lays them out.
// 30 orders (size 1-5, ceiling 8-28), 24 capacity per bot per leg, cost 3 per unit,
// a valid bid is an integer above cost and at or below the ceiling, the lowest valid
// bid wins, ties go to seat 1 (fixed, and shown in the UI), the winner spends the
// capacity and earns bid minus cost. The same 30 orders are played twice with the
// seats swapped and capacity reset; the higher total wins, equal totals draw.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 1;

// Deterministic string hash (cyrb53) so a seed typed as text or a number is stable.
export function hashSeed(seed) {
  const text = String(seed);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

// mulberry32: small seeded PRNG, identical in every browser and in Node.
export function seededRandom(seed) {
  let state = hashSeed(seed) % 4294967296;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a seed: size 1-5 capacity units, ceiling 8-28 points.
export function ordersForSeed(seed) {
  const next = seededRandom(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(next() * 5),
      ceiling: 8 + Math.floor(next() * 21),
    });
  }
  return orders;
}

// Why a submitted bid counts or not. Bots return an integer bid, or null to pass.
export function judgeBid(bid, order, capacityLeft) {
  const cost = COST_PER_UNIT * order.size;
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: `bid ${bid} is not an integer` };
  if (capacityLeft < order.size)
    return { valid: false, reason: `needs ${order.size} capacity, only ${capacityLeft} left` };
  if (bid <= cost) return { valid: false, reason: `bid ${bid} is not above cost ${cost}` };
  if (bid > order.ceiling)
    return { valid: false, reason: `bid ${bid} is above the ceiling ${order.ceiling}` };
  return { valid: true, reason: 'valid bid' };
}

// One leg: seat1Bot and seat2Bot bid on every order; capacity starts at 24 each.
// A bot sees only the order size, the ceiling, its own remaining capacity, the
// order number, how many orders are left, its seat and leg, and a deterministic
// random value in [0,1) derived from the seed (for seeded pseudo-random bots).
export function playLeg(seed, orders, leg, seat1Bot, seat2Bot) {
  const seats = [
    { bot: seat1Bot, capacityLeft: START_CAPACITY, score: 0 },
    { bot: seat2Bot, capacityLeft: START_CAPACITY, score: 0 },
  ];
  const events = [];
  for (const order of orders) {
    const cost = COST_PER_UNIT * order.size;
    const bids = seats.map((seat, i) => {
      const view = {
        order: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        costPerUnit: COST_PER_UNIT,
        cost,
        capacityLeft: seat.capacityLeft,
        seat: i + 1,
        leg,
        random: seededRandom(`bot:${seed}:${leg}:${seat.bot.id}:${order.index}`)(),
      };
      let bid = null;
      try {
        bid = seat.bot.bid(view);
      } catch {
        bid = null;
      }
      const verdict = judgeBid(bid, order, seat.capacityLeft);
      return { botId: seat.bot.id, bid: bid ?? null, ...verdict };
    });

    let winnerSeat = null;
    const [a, b] = bids;
    if (a.valid && b.valid) winnerSeat = a.bid <= b.bid ? 1 : 2; // tie: seat 1 priority
    else if (a.valid) winnerSeat = 1;
    else if (b.valid) winnerSeat = 2;

    let profit = 0;
    if (winnerSeat !== null) {
      const seat = seats[winnerSeat - 1];
      profit = bids[winnerSeat - 1].bid - cost;
      seat.capacityLeft -= order.size;
      seat.score += profit;
    }

    events.push({
      leg,
      order: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bids,
      winnerSeat,
      winnerBotId: winnerSeat === null ? null : seats[winnerSeat - 1].bot.id,
      profit,
      capacityAfter: seats.map((s) => s.capacityLeft),
      scoreAfter: seats.map((s) => s.score),
      why: explainOrder(order, bids, winnerSeat, seats),
    });
  }
  return {
    leg,
    seat1BotId: seat1Bot.id,
    seat2BotId: seat2Bot.id,
    events,
    scoreBySeat: seats.map((s) => s.score),
    capacityLeftBySeat: seats.map((s) => s.capacityLeft),
  };
}

// Plain-language reason an order was won, lost, or went to nobody.
export function explainOrder(order, bids, winnerSeat, seats) {
  const name = (i) => seats[i].bot.name;
  const [a, b] = bids;
  if (winnerSeat === null) {
    if (!a.valid && !b.valid)
      return `No valid bid (${name(0)} ${a.reason}; ${name(1)} ${b.reason}), so the order goes to nobody.`;
    return 'No valid bid, so the order goes to nobody.';
  }
  const w = winnerSeat - 1;
  const l = 1 - w;
  const winBid = bids[w].bid;
  if (!bids[l].valid)
    return `${name(w)} wins at ${winBid}: the only valid bid (${name(l)} ${bids[l].reason}). Profit ${winBid - COST_PER_UNIT * order.size}.`;
  if (a.bid === b.bid)
    return `Both bid ${winBid}; seat ${TIE_PRIORITY_SEAT} has fixed tie priority, so ${name(w)} wins. Profit ${winBid - COST_PER_UNIT * order.size}.`;
  return `${name(w)} wins at ${winBid}, undercutting ${name(l)} at ${bids[l].bid}. Profit ${winBid - COST_PER_UNIT * order.size}.`;
}

// A full duel: the same order sequence twice, seats swapped, capacity reset.
// botA starts in seat 1 in leg 1 and seat 2 in leg 2.
export function runDuel(seed, botA, botB) {
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(seed, orders, 1, botA, botB);
  const leg2 = playLeg(seed, orders, 2, botB, botA);
  const totalA = leg1.scoreBySeat[0] + leg2.scoreBySeat[1];
  const totalB = leg1.scoreBySeat[1] + leg2.scoreBySeat[0];
  const log = {
    format: 'botarena-duel/1',
    seed: String(seed),
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    rules: {
      orders: ORDERS_PER_DUEL,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      tiePrioritySeat: TIE_PRIORITY_SEAT,
      legs: 'same 30 orders twice, seats swapped, capacity reset to 24',
    },
    orders,
    legs: [leg1, leg2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winnerBotId: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
  };
  log.hash = duelLogHash(log);
  return log;
}

// Short stable hash of the canonical duel log (the log without its hash field).
export function duelLogHash(log) {
  const { hash, ...rest } = log;
  const canonical = JSON.stringify(rest);
  let h = hashSeed(canonical);
  let out = '';
  for (let i = 0; i < 3; i++) {
    out += Math.floor(h % 1679616).toString(36).padStart(4, '0');
    h = hashSeed(`${canonical}:${i}:${out}`);
  }
  return out.slice(0, 12);
}

// Flat list of all 60 order events with running duel totals after each one.
export function duelTimeline(log) {
  const [botA, botB] = log.bots;
  let totalA = 0;
  let totalB = 0;
  const rows = [];
  for (const leg of log.legs) {
    for (const event of leg.events) {
      if (event.winnerBotId === botA.id) totalA += event.profit;
      if (event.winnerBotId === botB.id) totalB += event.profit;
      rows.push({ ...event, totalAfter: { [botA.id]: totalA, [botB.id]: totalB } });
    }
  }
  return rows;
}
