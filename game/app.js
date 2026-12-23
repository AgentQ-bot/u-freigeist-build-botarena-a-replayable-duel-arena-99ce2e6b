// BotArena UI: five screens, all driven by the real duel engine in duel-engine.js.
import { runDuel, duelTimeline, START_CAPACITY } from './duel-engine.js';
import { referenceBots, botById, makeCustomBot } from './reference-bots.js';
import { exportDuelLogJson, importDuelLogJson, runRoundRobinLeaderboard, compareBotVersions } from './bot-interface-and-log.js';

const $ = (id) => document.getElementById(id);
const customBots = [];
const allBots = () => [...referenceBots, ...customBots];
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- tabs ----------
for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => showScreen(tab.dataset.tab));
}
function showScreen(name) {
  for (const tab of document.querySelectorAll('.tab')) tab.classList.toggle('active', tab.dataset.tab === name);
  for (const screen of document.querySelectorAll('.screen'))
    screen.classList.toggle('active', screen.id === `screen-${name}`);
  if (name === 'leaderboard') renderLeaderboard();
  if (name === 'compare') renderCompare();
}

// ---------- bot pickers ----------
function fillPicker(select, chosenId) {
  select.innerHTML = allBots().map((bot) =>
    `<option value="${bot.id}"${bot.id === chosenId ? ' selected' : ''}>${esc(bot.name)}</option>`).join('');
}
function fillAllPickers() {
  fillPicker($('arena-bot-a'), $('arena-bot-a').value || 'taktik-v2');
  fillPicker($('arena-bot-b'), $('arena-bot-b').value || 'sprint');
  fillPicker($('replay-bot-a'), $('replay-bot-a').value || 'taktik-v2');
  fillPicker($('replay-bot-b'), $('replay-bot-b').value || 'sprint');
  fillPicker($('compare-x'), $('compare-x').value || 'taktik-v1');
  fillPicker($('compare-y'), $('compare-y').value || 'taktik-v2');
}

// ---------- arena ----------
let arena = null; // { log, rows, step, timer }
function newArenaDuel(step = 0) {
  stopArena();
  const botA = botById($('arena-bot-a').value, customBots);
  const botB = botById($('arena-bot-b').value, customBots);
  const seed = $('arena-seed').value.trim() || '424242';
  const log = runDuel(seed, botA, botB);
  arena = { log, rows: duelTimeline(log), step, timer: null };
  renderArena();
}
function stopArena() {
  if (arena?.timer) clearInterval(arena.timer);
  if (arena) arena.timer = null;
  $('arena-play').textContent = '▶ Play';
}
function arenaStepTo(step) {
  arena.step = Math.max(0, Math.min(60, step));
  renderArena();
}
function renderArena() {
  const { log, rows, step } = arena;
  const [botA, botB] = log.bots.map((b) => botById(b.id, customBots));
  $('arena-seed-big').textContent = log.seed;
  $('arena-hash-big').textContent = log.hash;
  const row = step > 0 ? rows[step - 1] : null;
  $('arena-progress').textContent = step === 0
    ? 'Ready — 60 orders (30 × 2 legs)'
    : `Leg ${row.leg} · order ${row.order}/30 · ${step}/60`;
  const totals = row ? row.totalAfter : { [botA.id]: 0, [botB.id]: 0 };
  // Capacity in the current leg, per bot (seat order flips in leg 2).
  const leg = row ? row.leg : 1;
  const capOf = (bot) => {
    if (!row) return START_CAPACITY;
    const seat = leg === 1 ? (bot.id === botA.id ? 0 : 1) : (bot.id === botA.id ? 1 : 0);
    return row.capacityAfter[seat];
  };
  const bidOf = (bot) => {
    if (!row) return { text: 'sealed bid…', cls: '' };
    const seat = leg === 1 ? (bot.id === botA.id ? 0 : 1) : (bot.id === botA.id ? 1 : 0);
    const bid = row.bids[seat];
    if (!bid.valid) return { text: bid.bid === null ? 'PASS' : `bid ${bid.bid} ✗`, cls: 'lost' };
    return { text: `bid ${bid.bid}`, cls: row.winnerBotId === bot.id ? 'won' : 'lost' };
  };
  const panel = (bot, seatLabel) => {
    const bid = bidOf(bot);
    const cap = capOf(bot);
    return `<div class="seat-tag">${seatLabel}</div>
      <div class="bot-name">${esc(bot.name)}</div>
      <div class="bot-blurb">${esc(bot.blurb)}</div>
      <div class="bot-score">${totals[bot.id]} <small>points</small></div>
      <div class="capacity">Capacity left this leg: <b>${cap} / ${START_CAPACITY}</b>
        <div class="capacity-bar"><div class="capacity-fill" style="width:${(cap / START_CAPACITY) * 100}%"></div></div>
      </div>
      <span class="bid-chip ${bid.cls}">${bid.text}</span>`;
  };
  $('panel-a').innerHTML = panel(botA, leg === 1 ? 'BOT A · SEAT 1 (TIE PRIORITY)' : 'BOT A · SEAT 2');
  $('panel-b').innerHTML = panel(botB, leg === 1 ? 'BOT B · SEAT 2' : 'BOT B · SEAT 1 (TIE PRIORITY)');

  if (!row) {
    const first = log.orders[0];
    $('order-card').innerHTML = `<div class="order-title">FIRST ORDER OF ${log.orders.length} · PLAYED TWICE, SEATS SWAPPED</div>
      <div class="order-size">${first.size} units</div>
      <div class="order-facts"><div><b>${first.ceiling}</b><span>CEILING</span></div>
      <div><b>${first.cost ?? first.size * 3}</b><span>COST</span></div>
      <div><b>24</b><span>CAPACITY EACH</span></div></div>
      <div class="verdict">Press ▶ Play or step forward</div>`;
    $('arena-why').textContent = 'Both bots bid blind on every order; the lowest valid bid wins and earns bid − cost.';
  } else {
    const winner = row.winnerBotId ? botById(row.winnerBotId, customBots) : null;
    $('order-card').innerHTML = `<div class="order-title">LEG ${row.leg} · ORDER ${row.order} OF 30</div>
      <div class="order-size">${row.size} units</div>
      <div class="order-facts"><div><b>${row.ceiling}</b><span>CEILING</span></div>
      <div><b>${row.cost}</b><span>COST (3×${row.size})</span></div>
      <div><b>${row.bids.map((b) => (b.bid === null ? 'pass' : b.bid)).join(' vs ')}</b><span>SEALED BIDS REVEALED</span></div></div>
      <div class="verdict">${winner
        ? `${esc(winner.name)} takes it <span class="profit">+${row.profit} pts</span>`
        : 'No valid bid — order unfilled'}</div>`;
    $('arena-why').innerHTML = `<b>Why:</b> ${esc(row.why)}`;
    if (step === 60) {
      const champ = log.winnerBotId ? botById(log.winnerBotId, customBots).name : null;
      $('arena-why').innerHTML = `<b>Duel over:</b> ${esc(botA.name)} ${log.totals[botA.id]} — ${log.totals[botB.id]} ${esc(botB.name)} · ${
        champ ? `${esc(champ)} wins` : 'a draw'} · seed ${esc(log.seed)} · log hash <span class="mono">${log.hash}</span>. Open Replay to audit every order.`;
    }
  }

  $('order-strip').innerHTML = rows.map((r, i) => {
    const cls = i >= step ? '' : r.winnerBotId === botA.id ? 'a' : r.winnerBotId === botB.id ? 'b' : 'none';
    const label = i >= step ? r.size : r.winnerBotId === botA.id ? 'A' : r.winnerBotId === botB.id ? 'B' : '·';
    return `<div class="cell ${cls}${i === step - 1 ? ' current' : ''}" title="Leg ${r.leg} order ${r.order}: size ${r.size}, ceiling ${r.ceiling}">${label}</div>`;
  }).join('');
}
$('arena-new').addEventListener('click', () => newArenaDuel(0));
$('arena-swap').addEventListener('click', () => {
  [$('arena-bot-a').value, $('arena-bot-b').value] = [$('arena-bot-b').value, $('arena-bot-a').value];
  newArenaDuel(0);
});
$('arena-fwd').addEventListener('click', () => { stopArena(); arenaStepTo(arena.step + 1); });
$('arena-back').addEventListener('click', () => { stopArena(); arenaStepTo(arena.step - 1); });
$('arena-play').addEventListener('click', () => {
  if (arena.timer) { stopArena(); return; }
  if (arena.step >= 60) arenaStepTo(0);
  $('arena-play').textContent = '⏸ Pause';
  arena.timer = setInterval(() => {
    arenaStepTo(arena.step + 1);
    if (arena.step >= 60) stopArena();
  }, Number($('arena-speed').value));
});
for (const id of ['arena-bot-a', 'arena-bot-b']) $(id).addEventListener('change', () => newArenaDuel(0));
$('arena-seed').addEventListener('change', () => newArenaDuel(0));

// ---------- replay ----------
let replay = null;
function openReplay(step = 0) {
  const botA = botById($('replay-bot-a').value, customBots);
  const botB = botById($('replay-bot-b').value, customBots);
  const seed = $('replay-seed').value.trim() || '424242';
  const log = runDuel(seed, botA, botB);
  replay = { log, rows: duelTimeline(log), step };
  renderReplay();
}
function renderReplay() {
  const { log, rows, step } = replay;
  const [botA, botB] = log.bots.map((b) => botById(b.id, customBots));
  $('replay-seed-big').textContent = log.seed;
  $('replay-hash-big').textContent = log.hash;
  $('replay-slider').value = step;
  const row = step > 0 ? rows[step - 1] : null;
  $('replay-progress').textContent = row
    ? `Leg ${row.leg} · order ${row.order}/30 · ${botA.name} ${row.totalAfter[botA.id]} — ${row.totalAfter[botB.id]} ${botB.name}`
    : `Final: ${botA.name} ${log.totals[botA.id]} — ${log.totals[botB.id]} ${botB.name}`;
  $('replay-detail').innerHTML = row
    ? `<strong>Leg ${row.leg}, order ${row.order}:</strong> size ${row.size}, ceiling ${row.ceiling}, cost ${row.cost}.
       Bids — ${esc(botById(row.bids[0].botId, customBots).name)} (seat 1): ${row.bids[0].bid ?? 'pass'};
       ${esc(botById(row.bids[1].botId, customBots).name)} (seat 2): ${row.bids[1].bid ?? 'pass'}.
       Capacity after: ${row.capacityAfter[0]} / ${row.capacityAfter[1]}.
       <p class="why"><b>Why:</b> ${esc(row.why)}</p>`
    : `<strong>${esc(botA.name)} vs ${esc(botB.name)}, seed ${esc(log.seed)}.</strong>
       Step through all 60 orders (30 orders × 2 legs, seats swapped).
       Same seed and bots always reproduce hash <span class="mono">${log.hash}</span>.`;
  const head = `<tr><th>#</th><th>Leg</th><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>Seat 1 bid</th><th>Seat 2 bid</th><th>Winner</th><th>Profit</th><th>${esc(botA.name)}</th><th>${esc(botB.name)}</th></tr>`;
  $('replay-table').innerHTML = head + rows.map((r, i) => `<tr class="${i === step - 1 ? 'current' : ''}">
    <td>${i + 1}</td><td>${r.leg}</td><td>${r.order}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
    <td>${r.bids[0].bid ?? 'pass'}${r.bids[0].valid ? '' : ' ✗'}</td>
    <td>${r.bids[1].bid ?? 'pass'}${r.bids[1].valid ? '' : ' ✗'}</td>
    <td>${r.winnerBotId ? esc(botById(r.winnerBotId, customBots).name) : '— nobody'}</td>
    <td>${r.profit ? `+${r.profit}` : '0'}</td>
    <td>${r.totalAfter[botA.id]}</td><td>${r.totalAfter[botB.id]}</td></tr>`).join('');
}
$('replay-open').addEventListener('click', () => openReplay(0));
$('replay-slider').addEventListener('input', (e) => { replay.step = Number(e.target.value); renderReplay(); });
$('replay-fwd').addEventListener('click', () => { replay.step = Math.min(60, replay.step + 1); renderReplay(); });
$('replay-back').addEventListener('click', () => { replay.step = Math.max(0, replay.step - 1); renderReplay(); });

// ---------- leaderboard ----------
let leagueCache = null;
function renderLeaderboard() {
  if (!leagueCache) {
    const seeds = Array.from({ length: 12 }, (_, i) => 101 + i);
    leagueCache = runRoundRobinLeaderboard(allBots(), seeds);
    $('league-meta').textContent = `${leagueCache[0].played} duels per bot · deterministic`;
  }
  $('league-table').innerHTML =
    `<tr><th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th><th>Style</th></tr>` +
    leagueCache.map((row, i) => `<tr><td class="rank">${i + 1}</td><td><strong>${esc(row.bot.name)}</strong></td>
      <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
      <td><strong>${row.points}</strong></td><td>${row.averageScore.toFixed(1)}</td>
      <td class="muted">${esc(row.bot.blurb)}</td></tr>`).join('');
}
$('league-run').addEventListener('click', () => { leagueCache = null; renderLeaderboard(); });

// ---------- version comparison ----------
function renderCompare() {
  const botX = botById($('compare-x').value, customBots);
  const botY = botById($('compare-y').value, customBots);
  const opponents = allBots().filter((b) => b.id !== botX.id && b.id !== botY.id).slice(0, 3);
  const seeds = Array.from({ length: 10 }, (_, i) => 201 + i);
  const result = compareBotVersions(botX, botY, opponents, seeds);
  const diff = result.difference;
  $('compare-summary').innerHTML = `
    <div class="card stat-card"><b>${result.averageX.toFixed(1)}</b><span>${esc(botX.name)} AVG SCORE</span></div>
    <div class="card stat-card"><b>${result.averageY.toFixed(1)}</b><span>${esc(botY.name)} AVG SCORE</span></div>
    <div class="card stat-card"><b class="${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : ''}${diff.toFixed(1)}</b><span>DIFFERENCE (Y − X) / DUEL</span></div>
    <div class="card stat-card"><b>${result.winsX}–${result.winsY}</b><span>DUEL WINS X–Y · ${result.draws} DRAWS · ${result.duelCount} DUELS EACH</span></div>`;
  $('compare-table').innerHTML =
    `<tr><th>Opponent (same seeds 201–210)</th><th>${esc(botX.name)} avg</th><th>${esc(botY.name)} avg</th><th>Difference</th></tr>` +
    result.perOpponent.map((row) => `<tr><td><strong>${esc(row.opponent.name)}</strong></td>
      <td>${row.averageX.toFixed(1)}</td><td>${row.averageY.toFixed(1)}</td>
      <td class="${row.difference >= 0 ? 'pos' : 'neg'}">${row.difference >= 0 ? '+' : ''}${row.difference.toFixed(1)}</td></tr>`).join('');
  $('compare-changed-title').textContent =
    `Orders where the result changed (${result.changedOrders.length} of ${result.duelCount * 60})`;
  $('compare-changed').innerHTML = result.changedOrders.slice(0, 60).map((c) =>
    `<div class="changed-item">seed ${esc(c.seed)} vs ${esc(c.opponent)} · leg ${c.leg} order ${c.order}
     (size ${c.size}, ceiling ${c.ceiling})<br>${esc(botX.name)}: <b>${c.x}</b> → ${esc(botY.name)}: <b>${c.y}</b></div>`).join('')
    || '<p class="muted">No order changed: the two versions play identically on these seeds.</p>';
}
$('compare-run').addEventListener('click', renderCompare);
for (const id of ['compare-x', 'compare-y']) $(id).addEventListener('change', renderCompare);

// ---------- developer ----------
for (const [slider, label, suffix] of [['custom-margin', 'custom-margin-val', '%'], ['custom-aggro', 'custom-aggro-val', '%'], ['custom-reserve', 'custom-reserve-val', '']]) {
  $(slider).addEventListener('input', (e) => { $(label).textContent = `${e.target.value}${suffix}`; });
}
$('custom-add').addEventListener('click', () => {
  const bot = makeCustomBot({
    name: $('custom-name').value.trim() || 'Probe',
    marginShare: Number($('custom-margin').value) / 100,
    aggression: Number($('custom-aggro').value) / 100,
    reserve: Number($('custom-reserve').value),
  });
  const existing = customBots.findIndex((b) => b.id === bot.id);
  if (existing >= 0) customBots[existing] = bot; else customBots.push(bot);
  leagueCache = null;
  fillAllPickers();
  $('arena-bot-a').value = bot.id;
  $('custom-note').textContent = `${bot.name} added — now duelling in the Arena. It also joins the league and comparison pickers.`;
  newArenaDuel(0);
  showScreen('arena');
});
$('log-export').addEventListener('click', () => {
  $('log-text').value = exportDuelLogJson(arena.log);
  $('log-note').textContent = `Exported seed ${arena.log.seed}, hash ${arena.log.hash} (${$('log-text').value.length} chars).`;
});
$('log-import').addEventListener('click', () => {
  const result = importDuelLogJson($('log-text').value, customBots);
  if (!result.ok) { $('log-note').textContent = `Import refused: ${result.error}`; return; }
  $('log-note').textContent = result.note;
  $('replay-bot-a').value = result.log.bots[0].id;
  $('replay-bot-b').value = result.log.bots[1].id;
  $('replay-seed').value = result.log.seed;
  openReplay(60);
  showScreen('replay');
});

// ---------- boot (shot parameters give deterministic screenshot states) ----------
fillAllPickers();
const params = new URLSearchParams(location.search);
const seed = params.get('seed') || '424242';
$('arena-seed').value = seed;
$('replay-seed').value = seed;
newArenaDuel(params.get('shot') === 'arena' ? 37 : 0);
openReplay(params.get('shot') === 'replay' ? 23 : 0);
const shot = params.get('shot');
if (shot === 'replay') showScreen('replay');
else if (shot === 'leaderboard') showScreen('leaderboard');
else if (shot === 'compare') showScreen('compare');
else if (shot === 'developer') showScreen('developer');
else showScreen('arena');
