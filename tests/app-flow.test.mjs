import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { scoreHand } from '../scoring.mjs';

function makeClient(game) {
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
  const localStorage = { getItem: key => key === 'f7_name' ? 'Host' : null, setItem() {} };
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
