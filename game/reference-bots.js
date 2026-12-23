// Reference bots and the bot interface.
// A bot is an object { id, name, blurb, bid(view) } where bid returns an integer
// bid in points, or null to pass. The view is everything a bot may see:
//   { order, ordersLeft, size, ceiling, costPerUnit, cost, capacityLeft,
//     seat, leg, random }
// size/ceiling describe the order, capacityLeft is the bot's own remaining
// capacity, and random is a deterministic value in [0,1) derived from the duel
// seed, so a bot that uses it is still perfectly replayable. A bid only counts
// when it is an integer above cost, at or below the ceiling, and the bot still
// has enough capacity; anything else is treated as a pass and logged as such.

export function defineBot(id, name, blurb, bid) {
  return { id, name, blurb, bid };
}

// Clamp a wanted bid into the valid window, or pass when no valid bid exists.
export function validBidOrPass(wanted, view) {
  if (view.capacityLeft < view.size) return null;
  const lowest = view.cost + 1;
  if (lowest > view.ceiling) return null;
  return Math.max(lowest, Math.min(view.ceiling, Math.round(wanted)));
}

// Sprint: bids just above cost to win volume while capacity lasts.
export const sprintBot = defineBot(
  'sprint',
  'Sprint',
  'Bids a whisker above cost to win volume early.',
  (view) => validBidOrPass(view.cost + 1 + (view.size >= 4 ? 1 : 0), view),
);

// Marge: only plays when the ceiling leaves a healthy margin, bids for margin.
export const margeBot = defineBot(
  'marge',
  'Marge',
  'Holds out for margin: passes thin orders, bids near the ceiling on rich ones.',
  (view) => {
    const headroom = view.ceiling - view.cost;
    if (headroom < 4) return null;
    return validBidOrPass(view.cost + Math.ceil(headroom * 0.72), view);
  },
);

// Taktik v1: adapts to remaining capacity and orders left.
export const taktikV1Bot = defineBot(
  'taktik-v1',
  'Taktik v1',
  'Adapts to capacity and orders left: scarce capacity means dearer bids.',
  (view) => {
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;
    const pressure = view.capacityLeft / Math.max(1, view.ordersLeft + 1);
    const share = pressure > 1.4 ? 0.3 : pressure > 0.8 ? 0.48 : 0.66;
    return validBidOrPass(view.cost + Math.max(1, Math.round(headroom * share)), view);
  },
);

// Taktik v2: v1 plus profit-per-unit discipline — capacity is the scarce
// resource (30 orders want ~90 units, a bot has 24), so v2 refuses orders
// whose ceiling pays too little per unit and bids dearer when it does play,
// then spends leftover capacity cheaply in the endgame.
export const taktikV2Bot = defineBot(
  'taktik-v2',
  'Taktik v2',
  'Taktik refined: guards profit per capacity unit, spends leftovers late.',
  (view) => {
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;
    if (headroom / view.size < 2.2 && view.ordersLeft > 6) return null;
    const pressure = view.capacityLeft / Math.max(1, view.ordersLeft + 1);
    let share = pressure > 1.4 ? 0.5 : pressure > 0.8 ? 0.62 : 0.74;
    if (view.ordersLeft <= 4 && view.capacityLeft >= view.size) share *= 0.6;
    return validBidOrPass(view.cost + Math.max(1, Math.round(headroom * share)), view);
  },
);

// Zufall-fix: seeded pseudo-random bids, same seed, same bids, every time.
export const zufallFixBot = defineBot(
  'zufall-fix',
  'Zufall-fix',
  'Seeded pseudo-random: unpredictable to opponents, perfectly replayable.',
  (view) => {
    if (view.random < 0.12) return null;
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;
    return validBidOrPass(view.cost + 1 + Math.floor(view.random * headroom), view);
  },
);

// Sparsam: guards capacity for the second half, strikes on high ceilings.
export const sparsamBot = defineBot(
  'sparsam',
  'Sparsam',
  'Hoards capacity early, strikes when the ceiling is generous.',
  (view) => {
    const headroom = view.ceiling - view.cost;
    if (headroom < 2) return null;
    if (view.order <= 12 && headroom < 9) return null;
    const share = view.ordersLeft <= 8 ? 0.34 : 0.52;
    return validBidOrPass(view.cost + Math.max(1, Math.round(headroom * share)), view);
  },
);

export const referenceBots = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot, sparsamBot];

export function botById(id, extraBots = []) {
  return [...referenceBots, ...extraBots].find((bot) => bot.id === id) ?? referenceBots[0];
}

// Build a bot from the developer page's form: margin appetite, aggression and a
// capacity reserve. Same interface as every reference bot.
export function makeCustomBot({ name, marginShare, aggression, reserve }) {
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'bot'}`;
  return defineBot(id, name, 'Custom bot from the developer page.', (view) => {
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;
    if (view.capacityLeft - view.size < reserve && view.ordersLeft > 3) return null;
    const share = Math.max(0.05, Math.min(0.95, marginShare - aggression * 0.3));
    return validBidOrPass(view.cost + Math.max(1, Math.round(headroom * share)), view);
  });
}
