// Developer surface: export a full duel log as JSON, import one back and verify
// it replays bit for bit, and run the leaderboard / version comparison maths.
import { runDuel, duelLogHash, duelTimeline } from './duel-engine.js';
import { botById } from './reference-bots.js';

// Export: the whole duel (seed, bots, orders, both legs, totals, hash) as JSON text.
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

// Import: parse a duel log, check its shape and hash, then re-run the duel from
// its seed and bot ids and confirm the replay produces the identical log.
export function importDuelLogJson(text, extraBots = []) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That is not valid JSON.' };
  }
  if (log?.format !== 'botarena-duel/1')
    return { ok: false, error: 'Missing format "botarena-duel/1": not a BotArena duel log.' };
  if (!Array.isArray(log.bots) || log.bots.length !== 2 || !Array.isArray(log.legs))
    return { ok: false, error: 'Log needs exactly two bots and two legs.' };
  if (duelLogHash(log) !== log.hash)
    return { ok: false, error: `Hash mismatch: log says ${log.hash}, contents hash to ${duelLogHash(log)}.` };
  const replay = runDuel(log.seed, botById(log.bots[0].id, extraBots), botById(log.bots[1].id, extraBots));
  if (JSON.stringify(replay) !== JSON.stringify(log))
    return { ok: false, error: 'Log hash is intact but replaying its seed gives a different duel (unknown bot version?).' };
  return { ok: true, log, note: `Verified: seed ${log.seed} replays to hash ${log.hash}.` };
}

// Leaderboard: round-robin of all bots, each pair in both seat orders, over a
// fixed seed set. League points 3 per win, 1 per draw; average duel score too.
export function runRoundRobinLeaderboard(bots, seeds) {
  const table = new Map(
    bots.map((bot) => [bot.id, { bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0 }]),
  );
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
          const log = runDuel(seed, first, second);
          for (const bot of [first, second]) {
            const row = table.get(bot.id);
            row.played += 1;
            row.scoreSum += log.totals[bot.id];
            if (log.winnerBotId === null) { row.draws += 1; row.points += 1; }
            else if (log.winnerBotId === bot.id) { row.wins += 1; row.points += 3; }
            else row.losses += 1;
          }
        }
      }
    }
  }
  return [...table.values()]
    .map((row) => ({ ...row, averageScore: row.scoreSum / row.played }))
    .sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || a.bot.name.localeCompare(b.bot.name));
}

// Version comparison: bot X and bot Y against the same opponents on the same
// seeds; per-opponent difference plus every order whose result changed.
export function compareBotVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let draws = 0;
  for (const opponent of opponents) {
    let sumX = 0;
    let sumY = 0;
    let duels = 0;
    for (const seed of seeds) {
      const logX = runDuel(seed, botX, opponent);
      const logY = runDuel(seed, botY, opponent);
      duels += 1;
      sumX += logX.totals[botX.id];
      sumY += logY.totals[botY.id];
      if (logX.winnerBotId === botX.id) winsX += 1; else if (logX.winnerBotId === null) draws += 1;
      if (logY.winnerBotId === botY.id) winsY += 1; else if (logY.winnerBotId === null) draws += 1;
      const rowsX = duelTimeline(logX);
      const rowsY = duelTimeline(logY);
      for (let k = 0; k < rowsX.length; k++) {
        const x = rowsX[k];
        const y = rowsY[k];
        const xWon = x.winnerBotId === botX.id;
        const yWon = y.winnerBotId === botY.id;
        if (xWon !== yWon || (xWon && x.profit !== y.profit)) {
          changedOrders.push({
            seed: String(seed),
            opponent: opponent.name,
            leg: x.leg,
            order: x.order,
            size: x.size,
            ceiling: x.ceiling,
            x: xWon ? `won +${x.profit}` : x.winnerBotId ? 'lost' : 'nobody',
            y: yWon ? `won +${y.profit}` : y.winnerBotId ? 'lost' : 'nobody',
          });
        }
      }
    }
    totalX += sumX;
    totalY += sumY;
    perOpponent.push({
      opponent,
      duels,
      averageX: sumX / duels,
      averageY: sumY / duels,
      difference: (sumY - sumX) / duels,
    });
  }
  const duelCount = opponents.length * seeds.length;
  return {
    botX, botY, perOpponent, changedOrders,
    averageX: totalX / duelCount,
    averageY: totalY / duelCount,
    difference: (totalY - totalX) / duelCount,
    winsX, winsY, draws, duelCount,
  };
}
