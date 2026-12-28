import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { scoreHand } from '../scoring.mjs';

function makeClient(game, playerName = 'Host') {
  const elements = new Map();
  class Element {
    constructor(id = '') { this.id = id; this.style = {}; this.dataset = {}; this.children = []; this.className = ''; this.value = ''; this.innerText = ''; this.textContent = ''; this.attrs = {}; this.classList = { toggle() {}, add() {}, remove() {} }; }
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren() { this.children = []; }
    setAttribute(key, value) { this.attrs[key] = value; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const el = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
  let selectedEdition = 'original';
  const document = {
    getElementById: el,
    createElement: () => new Element(),
    querySelectorAll: selector => selector === '#cardGrid button[data-card]' ? el('cardGrid').children.filter(x => x.dataset.card) : [],
    querySelector: selector => selector === 'input[name="gameEdition"]:checked' ? { value: selectedEdition } : null,
    addEventListener: (_event, cb) => cb()
  };
  const localStorage = { getItem: key => key === 'f7_name' ? playerName : null, setItem() {} };
  let state = structuredClone(game);
  const getAt = path => path.split('/').filter(Boolean).reduce((o, k) => o?.[k], state);
  const putAt = (path, value) => { const parts = path.split('/').filter(Boolean); let obj = state; for (const k of parts.slice(0, -1)) obj = obj[k] ||= {}; const key = parts.at(-1); if (value === null) delete obj[key]; else obj[key] = structuredClone(value); };
  const update = async (path, values) => { for (const [k, v] of Object.entries(values)) putAt([path, k].filter(Boolean).join('/'), v); };
  const get = async path => ({ val: () => structuredClone(getAt(path)), exists: () => getAt(path) !== undefined });
  const context = vm.createContext({ window: {}, document, localStorage, console, scoreHand, initializeApp: () => ({}), getDatabase: () => ({}), ref: (_db, path) => path, update, get, set: async (path, v) => putAt(path, v), onValue: () => () => {}, alert: msg => { throw new Error(msg); }, confirm: () => true, location: { reload() {} } });
  const source = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
  vm.runInContext(source, context);
  function sync() { context.snap = { key: '123456', val: () => structuredClone(state.games['123456']) }; vm.runInContext('syncApp(snap)', context); }
  return { context, sync, el, state: () => state, selectEdition: value => { selectedEdition = value; }, flush: () => vm.runInContext('writeQueue', context), run: script => vm.runInContext(script, context) };
}
function game() { return { games: { '123456': { host: 'Host', edition: 'revenge', status: 'active', targetCount: 1, roundNum: 1, players: { Host: { name: 'Host', history: [0], submitted: false, liveScore: 0, isBusted: false } } } } }; }

test('winning score defaults to 200 and host changes are validated and shared', async () => {
  const client = makeClient(game()); client.sync();
  assert.equal(client.el('game-goal').textContent, 'Play to 200 points');
  client.context.window.openSettings();
  assert.equal(client.el('winningScoreInput').value, 200);
  client.el('winningScoreInput').value = '150';
  await client.context.window.saveWinningScore(); client.sync();
  assert.equal(client.state().games['123456'].winningScore, 150);
  assert.equal(client.el('game-goal').textContent, 'Play to 150 points');
  client.el('winningScoreInput').value = '0';
  await client.context.window.saveWinningScore();
  assert.equal(client.state().games['123456'].winningScore, 150);
  assert.match(client.el('winning-score-message').textContent, /whole number/);
});

test('host finishes at the chosen target, awards tied third, and starts a shared rematch', async () => {
  const source = game();
  const room = source.games['123456'];
  room.winningScore = 150; room.targetCount = 5;
  room.players = Object.fromEntries([['Host', 160], ['Alex', 130], ['Sam', 120], ['Jo', 120], ['Pat', 80]].map(([name, score]) => [name, {name, history: [0, {score}], submitted: true, isBusted: false}]));
  const host = makeClient(source); host.sync();
  assert.equal(host.el('finishGameBtn').style.display, 'block');
  await host.context.window.showEndPrompt(); host.sync();
  assert.equal(host.state().games['123456'].status, 'finished');
  assert.equal(host.el('end-game-overlay').style.display, 'flex');
  assert.equal(host.el('rematchBtn').style.display, 'flex');
  const podium = host.el('results-podium').innerHTML;
  assert.match(podium, /🥇.*Host.*160/);
  assert.match(podium, /🥈.*Alex.*130/);
  assert.match(podium, /🥉.*Sam.*120/);
  assert.match(podium, /🥉.*Jo.*120/);
  assert.doesNotMatch(podium, /Pat/);
  const guest = makeClient(host.state(), 'Alex'); guest.sync();
  assert.equal(guest.el('end-game-overlay').style.display, 'flex');
  assert.equal(guest.el('results-podium').innerHTML, podium);
  assert.equal(guest.el('rematchBtn').style.display, 'none');
  await guest.context.window.rematch();
  assert.equal(guest.state().games['123456'].status, 'finished');
  await host.context.window.rematch(); host.sync();
  assert.equal(host.state().games['123456'].status, 'active');
  assert.equal(host.state().games['123456'].winningScore, 150);
  assert.equal(host.state().games['123456'].finalStandings, undefined);
  assert.equal(host.el('end-game-overlay').style.display, 'none');
  const rejoinedGuest = makeClient(host.state(), 'Alex'); rejoinedGuest.sync();
  assert.equal(rejoinedGuest.el('end-game-overlay').style.display, 'none');
});

test('unsubmitted live points cannot trigger finish or enter final standings', async () => {
  const source = game(); const room = source.games['123456'];
  room.targetCount = 1; room.winningScore = 100;
  room.players.Host = {name: 'Host', history: [0, {score: 50}], submitted: true, liveScore: 0};
  room.players.Alex = {name: 'Alex', history: [0], submitted: false, liveScore: 500};
  const client = makeClient(source); client.sync();
  assert.equal(client.el('finishGameBtn').style.display, 'none');
  await client.context.window.showEndPrompt();
  assert.equal(client.state().games['123456'].status, 'active');
});

test('finished standings omit any pending round score when the host needs fewer submissions', async () => {
  const source = game(); const room = source.games['123456'];
  room.roundNum = 2; room.targetCount = 1; room.winningScore = 100;
  room.players.Host = {name: 'Host', history: [0, {score: 90}, {score: 20}], submitted: true};
  room.players.Alex = {name: 'Alex', history: [0, {score: 30}], submitted: false, liveScore: 500};
  const client = makeClient(source); client.sync();
  await client.context.window.showEndPrompt(); client.sync();
  assert.deepEqual(client.state().games['123456'].finalStandings, [{name: 'Host', score: 110}, {name: 'Alex', score: 30}]);
  assert.match(client.el('results-podium').innerHTML, /Host.*110/);
  assert.match(client.el('results-podium').innerHTML, /Alex.*30/);
  assert.doesNotMatch(client.el('results-podium').innerHTML, /500|530/);
});

test('a bust keeps grand totals visible and submission badges reflect each player', async () => {
  const source = game();
  const room = source.games['123456'];
  room.roundNum = 2;
  room.targetCount = 2;
  room.players.Host = { name: 'Host', history: [0, { score: 64 }], submitted: false, isBusted: true, liveScore: 99, liveHand: { round: 2, busted: true } };
  room.players.Alex = { name: 'Alex', history: [0, { score: 40 }, { score: 3 }], submitted: true, isBusted: false, liveScore: 0 };
  const client = makeClient(source); client.sync();
  assert.equal(client.el('round-display').innerText, 'BUST');
  assert.equal(client.el('grand-display').innerText, 64);
  for (const id of ['live-rankings-list', 'leaderboard']) {
    const html = client.el(id).innerHTML;
    assert.match(html, /Host.*Pending.*64 pts/);
    assert.match(html, /Alex.*Submitted.*43 pts/);
    assert.doesNotMatch(html, /BUST|✅/);
  }
  assert.equal(client.el('submission-status').textContent, 'Waiting for 1 more submission');
  await client.context.window.submitRound(); client.sync();
  assert.match(client.el('leaderboard').innerHTML, /Host.*Submitted.*64 pts/);
  assert.equal(client.el('submission-status').textContent, 'Required scores submitted');
});

test('progress uses the host-adjusted submission requirement', () => {
  const source = game();
  const room = source.games['123456'];
  room.targetCount = 1;
  room.players.Host.submitted = true;
  room.players.Alex = { name: 'Alex', history: [0], submitted: false, isBusted: false, liveScore: 5 };
  const client = makeClient(source); client.sync();
  assert.equal(client.el('submission-status').textContent, 'Required scores submitted');
  assert.match(client.el('leaderboard').innerHTML, /Alex.*Pending.*5 pts/);
});

test('host chooses the edition in the popup before the game is created', async () => {
  for (const edition of ['original', 'revenge']) {
    const client = makeClient({ games: {} });
    client.context.window.hostGameFromUI();
    assert.equal(client.el('edition-dialog').open, true);
    assert.equal(Object.keys(client.state().games).length, 0);
    client.selectEdition(edition);
    await client.context.window.startSelectedGame();
    const created = Object.values(client.state().games)[0];
    assert.equal(created.edition, edition);
    assert.equal(created.players.Host.name, 'Host');
    assert.equal(client.el('edition-dialog').open, false);
  }
});

test('Revenge hand syncs, restores after refresh, submits, edits and advances', async () => {
  const client = makeClient(game()); client.sync();
  client.run("toggleCard('13'); toggleCard('lucky13'); window.toggleRevengeMod(4); window.toggleRevengeMod(4)");
  await client.flush();
  let player = client.state().games['123456'].players.Host;
  assert.equal(player.liveScore, 18);
  assert.equal(player.liveHand.lucky13, true);
  assert.deepEqual(player.liveHand.bonuses, [4, 4]);
  const refreshed = makeClient(client.state()); refreshed.sync();
  assert.equal(refreshed.run('calculateCurrentScore()'), 18);
  await refreshed.context.window.submitRound(); refreshed.sync();
  player = refreshed.state().games['123456'].players.Host;
  assert.equal(player.submitted, true); assert.equal(player.history[1].score, 18);
  await refreshed.context.window.editScore();
  refreshed.run("window.toggleRevengeMod(4)"); await refreshed.flush();
  await refreshed.context.window.submitRound(); refreshed.sync();
  assert.equal(refreshed.state().games['123456'].players.Host.history[1].score, 26);
  await refreshed.context.window.readyForNextRound(); refreshed.sync();
  player = refreshed.state().games['123456'].players.Host;
  assert.equal(player.submitted, false); assert.equal(player.liveScore, 0);
  assert.equal(refreshed.run('calculateCurrentScore()'), 0);
  await refreshed.context.window.previousRound(); refreshed.sync();
  assert.equal(refreshed.run('calculateCurrentScore()'), 26);
  assert.equal(refreshed.state().games['123456'].players.Host.liveScore, 26);
});

test('Unlucky 7 clears the rest and accidental bust can be undone', async () => {
  const client = makeClient(game()); client.sync();
  client.run("toggleCard('7'); toggleCard('13'); window.toggleRevengeMod(2); toggleCard('unlucky7')");
  await client.flush();
  assert.equal(client.run('calculateCurrentScore()'), 7);
  assert.equal(client.run('unlucky7'), true);
  client.context.window.triggerBust(); assert.equal(client.run('calculateCurrentScore()'), 0);
  client.context.window.triggerBust(); assert.equal(client.run('calculateCurrentScore()'), 7);
  await client.flush();
});
