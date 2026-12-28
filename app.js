import { scoreHand } from "./scoring.mjs";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getDatabase, ref, set, onValue, update, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyConuxhGCtGvJaa6TZ1bkUvlOhhTdyTgZE",
    authDomain: "flip7share.firebaseapp.com",
    databaseURL: "https://flip7share-default-rtdb.firebaseio.com",
    projectId: "flip7share",
    storageBucket: "flip7share.firebasestorage.app",
    messagingSenderId: "467127126520",
    appId: "1:467127126520:web:0646f4fc19352eaa11ee0d"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

let myName = localStorage.getItem('f7_name') || "";
let gameCode = null;
let activeGames = JSON.parse(localStorage.getItem('f7_game_list')) || [];
let usedCards = [], bonuses = [], mult = 1, busted = false, lucky13 = false, unlucky7 = false, divide2 = false, currentGrandTotal = 0;
let targetPlayerCount = 4, hasCelebrated = false;
let latestGame = null, lastRound = null, lastGameCode = null, lastGameRevision = null, unsubscribeGame = null;
let writeQueue = Promise.resolve();
const edition = () => latestGame?.edition === 'revenge' ? 'revenge' : 'original';
const currentHand = () => ({ usedCards: [...usedCards], bonuses: [...bonuses], mult, busted, lucky13, unlucky7, divide2 });
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const winningScore = game => Number.isInteger(game?.winningScore) && game.winningScore >= 1 && game.winningScore <= 9999 ? game.winningScore : 200;
function submittedTotal(player, roundNum) {
    return (player.history || []).reduce((sum, entry, index) => {
        if (index >= roundNum && !(index === roundNum && player.submitted)) return sum;
        return sum + (typeof entry === 'object' && entry !== null ? Number(entry.score) || 0 : Number(entry) || 0);
    }, 0);
}
function finalScores(game) {
    return Object.values(game.players || {}).map(player => ({ name: player.name, score: submittedTotal(player, game.roundNum) })).sort((a, b) => b.score - a.score);
}
function renderResults(game, isHost) {
    const scores = Array.isArray(game.finalStandings) ? game.finalStandings : finalScores(game);
    const medals = ['🥇', '🥈', '🥉'];
    const podium = scores.map((player, index) => {
        const place = scores.findIndex(other => other.score === player.score) + 1;
        if (place > 3) return '';
        const label = ['First', 'Second', 'Third'][place - 1];
        return `<div class="result-row place-${place}"><span class="result-medal" role="img" aria-label="${label} place">${medals[place - 1]}</span><div class="result-player"><span class="result-place">${label} place</span><strong>${escapeHtml(player.name)}</strong></div><span class="result-score">${player.score}<small> pts</small></span></div>`;
    }).join('');
    document.getElementById('results-podium').innerHTML = podium;
    document.getElementById('results-goal').textContent = `Played to ${winningScore(game)} points`;
    document.getElementById('rematchBtn').style.display = isHost ? 'flex' : 'none';
    document.getElementById('waiting-rematch').style.display = isHost ? 'none' : 'block';
}
function restoreHand(hand = {}) {
    usedCards = Array.isArray(hand.usedCards) ? [...hand.usedCards] : [];
    bonuses = Array.isArray(hand.bonuses) ? [...hand.bonuses] : [];
    mult = hand.mult === 2 ? 2 : 1;
    busted = !!hand.busted; lucky13 = !!hand.lucky13; unlucky7 = !!hand.unlucky7; divide2 = !!hand.divide2;
}
function queuePlayerUpdate(path, payload) {
    writeQueue = writeQueue.catch(() => {}).then(() => update(ref(db, path), payload)).catch(error => {
        console.error(error);
        alert('Could not sync your score. Check your connection and try again.');
        throw error;
    });
    return writeQueue;
}

window.adjustCount = (v) => {
    targetPlayerCount = Math.max(1, Math.min(20, targetPlayerCount + v));
    const display = document.getElementById('playerCountDisplay');
    if (display) display.innerText = targetPlayerCount;
};

window.openSettings = () => {
    if (!latestGame || latestGame.host !== myName) return;
    document.getElementById('winningScoreInput').value = winningScore(latestGame);
    document.getElementById('winning-score-message').textContent = '';
    document.getElementById('settings-overlay').style.display = 'flex';
};
window.closeSettings = () => document.getElementById('settings-overlay').style.display = 'none';
window.saveWinningScore = async () => {
    if (!gameCode || !latestGame || latestGame.host !== myName || latestGame.status !== 'active') return;
    const input = document.getElementById('winningScoreInput');
    const message = document.getElementById('winning-score-message');
    const value = Number(input.value);
    if (!Number.isInteger(value) || value < 1 || value > 9999) {
        message.textContent = 'Enter a whole number from 1 to 9,999.';
        return;
    }
    try {
        await update(ref(db, `games/${gameCode}`), { winningScore: value });
        message.textContent = `Playing to ${value} points.`;
    } catch (error) {
        console.error(error);
        message.textContent = 'Could not save the winning score. Please try again.';
    }
};
window.adjustGameCount = async (delta) => {
    if (!gameCode || !latestGame || latestGame.host !== myName) return;
    const count = Math.max(1, Math.min(20, (latestGame.targetCount || 4) + delta));
    await update(ref(db, `games/${gameCode}`), { targetCount: count });
};
window.previousRound = async () => {
    if (!latestGame || latestGame.host !== myName || latestGame.roundNum <= 1) return;
    if (!confirm('Return everyone to the previous round? Current round entries will be cleared.')) return;
    const snap = await get(ref(db, `games/${gameCode}`));
    const game = snap.val();
    if (!game || game.host !== myName || game.status !== 'active' || game.roundNum <= 1) return;
    const previous = game.roundNum - 1;
    const changes = { [`games/${gameCode}/roundNum`]: previous };
    for (const [key, player] of Object.entries(game.players || {})) {
        const history = (player.history || [0]).slice(0, previous + 1);
        changes[`games/${gameCode}/players/${key}/history`] = history;
        changes[`games/${gameCode}/players/${key}/submitted`] = false;
        const oldHand = player.history && player.history[previous];
        changes[`games/${gameCode}/players/${key}/liveScore`] = oldHand && typeof oldHand === 'object' ? scoreHand(oldHand, game.edition) : (Number(oldHand) || 0);
        changes[`games/${gameCode}/players/${key}/isBusted`] = !!oldHand?.busted;
        changes[`games/${gameCode}/players/${key}/liveHand`] = oldHand && typeof oldHand === 'object' ? { ...oldHand, round: previous } : null;
    }
    await update(ref(db), changes);
    window.closeSettings();
};

window.deleteGame = (code) => {
    if (confirm(`Remove Game ${code} from your list?`)) {
        activeGames = activeGames.filter(c => String(c) !== String(code));
        localStorage.setItem('f7_game_list', JSON.stringify(activeGames));
        renderGameList();
    }
};

window.deleteAllGames = () => {
    if (confirm("Delete ALL games from your local list?")) {
        activeGames = [];
        localStorage.setItem('f7_game_list', JSON.stringify([]));
        renderGameList();
    }
};

window.resumeSpecificGame = (code) => joinGame(code);

window.showEndPrompt = async () => {
    if (!gameCode || !latestGame || latestGame.host !== myName || latestGame.status !== 'active') return;
    try {
        const game = (await get(ref(db, `games/${gameCode}`))).val();
        if (!game || game.status !== 'active' || game.host !== myName) return;
        if (Object.values(game.players || {}).filter(p => p.submitted).length < (game.targetCount || 4)) return;
        const finalStandings = finalScores(game);
        if (!finalStandings.some(player => player.score >= winningScore(game))) return;
        await update(ref(db, `games/${gameCode}`), { status: 'finished', finalStandings });
    } catch (error) {
        console.error(error);
        alert('Could not finish the game. Please check your connection and try again.');
    }
};

window.rematch = async () => {
    if (!gameCode) return;
    const snap = await get(ref(db, `games/${gameCode}`));
    const game = snap.val();
    if (!game || game.host !== myName || game.status !== 'finished') return;
    const players = game.players || {};
    const updates = {};
    updates[`games/${gameCode}/roundNum`] = 1;
    updates[`games/${gameCode}/gameRevision`] = (game.gameRevision || 0) + 1;
    updates[`games/${gameCode}/status`] = "active";
    updates[`games/${gameCode}/finalStandings`] = null;
    for (let p in players) {
        updates[`games/${gameCode}/players/${p}/history`] = [0];
        updates[`games/${gameCode}/players/${p}/submitted`] = false;
        updates[`games/${gameCode}/players/${p}/liveScore`] = 0;
        updates[`games/${gameCode}/players/${p}/isBusted`] = false;
        updates[`games/${gameCode}/players/${p}/liveHand`] = null;
    }
    await update(ref(db), updates);
    document.getElementById('end-game-overlay').style.display = 'none';
};

window.hostGameFromUI = () => {
    if(!myName || myName.trim() === "") return alert("Please enter your name first!");
    document.getElementById('edition-error').hidden = true;
    document.getElementById('edition-dialog').showModal();
};

window.closeEditionDialog = () => document.getElementById('edition-dialog').close();

window.startSelectedGame = async () => {
    if (!myName || myName.trim() === "") return alert("Please enter your name first!");
    const button = document.getElementById('confirm-edition');
    if (button.disabled) return;
    const gameEdition = document.querySelector('input[name="gameEdition"]:checked')?.value === 'revenge' ? 'revenge' : 'original';
    const newCode = Math.floor(100000 + Math.random() * 900000).toString();
    const errorMessage = document.getElementById('edition-error');
    errorMessage.hidden = true;
    button.disabled = true;
    button.textContent = 'CREATING GAME…';
    try {
        await set(ref(db, `games/${newCode}`), {
            host: myName, targetCount: targetPlayerCount, edition: gameEdition, status: "waiting", roundNum: 1, winningScore: 200
        });
        await set(ref(db, `games/${newCode}/players/${myName}`), { name: myName, history: [0], submitted: false, isBusted: false, liveScore: 0 });
        saveToGameList(newCode);
        window.closeEditionDialog();
        if (unsubscribeGame) unsubscribeGame();
        unsubscribeGame = onValue(ref(db, `games/${newCode}`), syncApp);
    } catch (error) {
        console.error(error);
        errorMessage.textContent = 'Could not create the game. Check your connection and try again.';
        errorMessage.hidden = false;
    } finally {
        button.disabled = false;
        button.textContent = 'START GAME';
    }
};

window.openJoinPopup = () => {
    let c = prompt("Enter 6-digit code:");
    if(c && myName) joinGame(c);
    else if(!myName) alert("Please enter your name first!");
};

function calculateCurrentScore() {
    return scoreHand(currentHand(), edition());
}

function saveToGameList(code) {
    if (!activeGames.includes(String(code))) {
        activeGames.push(String(code));
        localStorage.setItem('f7_game_list', JSON.stringify(activeGames));
    }
    renderGameList();
}

async function joinGame(code) {
    gameCode = String(code); 
    saveToGameList(gameCode);
    const pRef = ref(db, `games/${gameCode}/players/${myName}`);
    const snap = await get(pRef);
    if (!snap.exists()) await set(pRef, { name: myName, history: [0], submitted: false, isBusted: false, liveScore: 0 });
    if (unsubscribeGame) unsubscribeGame();
    unsubscribeGame = onValue(ref(db, `games/${gameCode}`), syncApp);
}

function renderGameList() {
    const manager = document.getElementById('game-manager');
    const container = document.getElementById('game-list-container');
    if (!container || !manager) return;
    if (activeGames.length === 0) { manager.style.display = 'none'; return; }
    manager.style.display = 'block';
    container.innerHTML = activeGames.map(code => `<div class="game-item"><div class="game-info" onclick="window.resumeSpecificGame('${code}')">GAME: ${code}</div><button class="delete-single-btn" onclick="window.deleteGame('${code}')">×</button></div>`).join("");
}

function syncApp(snap) {
    const data = snap.val(); if(!data) return;
    gameCode = snap.key;
    const lobbyDisp = document.getElementById('roomDisplayLobby');
    const gameDisp = document.getElementById('roomCodeDisplay');
    if (lobbyDisp) lobbyDisp.innerText = "Game: " + gameCode;
    if (gameDisp) gameDisp.innerText = `CODE: ${gameCode} | R${data.roundNum}`;
    const me = data.players && data.players[myName]; if(!me) return;
    const changedGameOrRound = lastGameCode !== gameCode || lastRound !== data.roundNum || lastGameRevision !== (data.gameRevision || 0);
    if (changedGameOrRound) {
        const savedHand = me.liveHand && me.liveHand.round === data.roundNum ? me.liveHand : null;
        const submittedHand = me.submitted && me.history && me.history[data.roundNum];
        restoreHand(savedHand || (typeof submittedHand === 'object' ? submittedHand : {}));
        hasCelebrated = false;
        lastRound = data.roundNum; lastGameCode = gameCode; lastGameRevision = data.gameRevision || 0;
    }
    latestGame = data;
    const editionText = edition() === 'revenge' ? 'With a Vengeance' : 'Original Flip 7';
    document.getElementById('game-edition').textContent = editionText;
    document.getElementById('game-goal').textContent = `Play to ${winningScore(data)} points`;
    document.getElementById('lobby-edition').textContent = editionText;
    document.getElementById('original-mods').style.display = edition() === 'original' ? 'grid' : 'none';
    document.getElementById('revenge-mods').style.display = edition() === 'revenge' ? 'grid' : 'none';
    document.getElementById('revenge-help').style.display = edition() === 'revenge' ? 'block' : 'none';
    renderCardGrid();
    const isHost = data.host === myName;
    const scoreInput = document.getElementById('winningScoreInput');
    if (document.activeElement !== scoreInput) scoreInput.value = winningScore(data);
    document.getElementById('settingsBtn').style.visibility = isHost ? 'visible' : 'hidden';
    document.getElementById('lobby-controls').style.display = isHost ? 'block' : 'none';
    document.getElementById('settingsCount').innerText = data.targetCount || 4;
    document.getElementById('lobbyCount').innerText = data.targetCount || 4;
    document.getElementById('previousRoundBtn').disabled = data.roundNum <= 1;
    const playersArr = Object.values(data.players || {});
    const flipPlayer = playersArr.find(p => {
        const hand = p.submitted ? p.history?.[data.roundNum] : p.liveHand;
        return hand && typeof hand === 'object' && (p.submitted || hand.round === data.roundNum) && !hand.busted && ((hand.usedCards?.length || 0) + (edition() === 'revenge' && hand.lucky13 ? 1 : 0) === 7);
    });
    const notice = document.getElementById('round-ended-notice');
    notice.style.display = flipPlayer ? 'block' : 'none';
    notice.textContent = flipPlayer ? `${flipPlayer.name} has Flip 7! The round is over. Resolve and submit final scores.` : '';
    const myHistory = me.history || [0];
    currentGrandTotal = myHistory.reduce((acc, entry, idx) => {
        if (idx > 0 && idx < data.roundNum) {
            const val = (typeof entry === 'object') ? entry.score : entry;
            return acc + (val || 0);
        }
        return acc;
    }, 0);
    if (data.status === "waiting") {
        window.showScreen('lobby-screen');
        document.getElementById('lobby-status').innerText = `Joined: ${playersArr.length} / ${data.targetCount}`;
        document.getElementById('player-list').innerHTML = playersArr.map(p => `<div class="p-row"><b>${p.name}</b></div>`).join("");
        if(playersArr.length >= data.targetCount && data.host === myName) update(ref(db, `games/${gameCode}`), { status: "active" });
    } else {
        window.showScreen('game-screen');
        document.getElementById('calc-view').style.display = me.submitted ? 'none' : 'block';
        document.getElementById('waiting-view').style.display = me.submitted ? 'block' : 'none';
        let anyoneReachedThreshold = false;
        const rankedPlayers = playersArr.map(p => {
            const historyScore = submittedTotal(p, data.roundNum);
            const liveScore = data.status === 'finished' || p.submitted || p.isBusted ? 0 : (p.liveScore || 0);
            const total = historyScore + liveScore;
            if (historyScore >= winningScore(data)) anyoneReachedThreshold = true;
            return { ...p, displayTotal: total, isMe: p.name === myName };
        }).sort((a,b) => b.displayTotal - a.displayTotal);
        const liveList = document.getElementById('live-rankings-list');
        if (liveList) {
            liveList.innerHTML = rankedPlayers.map(p => `<div class="live-rank-row ${p.isMe ? 'me-highlight' : ''}"><div class="live-rank-name">${escapeHtml(p.name)} <span class="submission-badge ${p.submitted ? 'submitted' : 'pending'}">${p.submitted ? 'Submitted' : 'Pending'}</span></div><div class="live-rank-total">${p.displayTotal} pts</div></div>`).join("");
        }
        document.getElementById('leaderboard').innerHTML = rankedPlayers.map(p => `<div class="p-row standings-row ${p.displayTotal >= winningScore(data) ? 'threshold-style' : ''}"><div class="standings-player"><b>${escapeHtml(p.name)}</b><span class="submission-badge ${p.submitted ? 'submitted' : 'pending'}">${p.submitted ? 'Submitted' : 'Pending'}</span></div><span class="standings-total">${p.displayTotal} pts</span></div>`).join("");
        const submittedCount = playersArr.filter(p => p.submitted).length;
        const remaining = Math.max(0, (data.targetCount || 4) - submittedCount);
        document.getElementById('submission-status').textContent = remaining ? `Waiting for ${remaining} more ${remaining === 1 ? 'submission' : 'submissions'}` : 'Required scores submitted';
        const isAllSubmitted = remaining === 0;
        const nextBtn = document.getElementById('nextRoundBtn');
        const finishBtn = document.getElementById('finishGameBtn');
        if (data.status === 'active' && data.host === myName && isAllSubmitted) {
            if (anyoneReachedThreshold) { nextBtn.style.display = 'none'; finishBtn.style.display = 'block'; }
            else { nextBtn.style.display = 'block'; finishBtn.style.display = 'none'; }
        } else { nextBtn.style.display = 'none'; finishBtn.style.display = 'none'; }
    }
    const isFinished = data.status === 'finished';
    document.getElementById('end-game-overlay').style.display = isFinished ? 'flex' : 'none';
    if (isFinished) {
        document.getElementById('celebration-overlay').style.display = 'none';
        renderResults(data, isHost);
    }
    updateUI(false);
}

function updateUI(publish = true) {
    const hasF7 = (usedCards.length + (edition() === "revenge" && lucky13 ? 1 : 0) === 7);
    const banner = document.getElementById('flip7-banner');
    if(hasF7 && !hasCelebrated && !busted && latestGame?.status !== 'finished') {
        document.getElementById('celebration-overlay').style.display = 'flex';
        hasCelebrated = true;
    }
    if(!hasF7) hasCelebrated = false;
    if(banner) banner.style.display = hasF7 && !busted ? 'block' : 'none';
    document.getElementById('zero-warning').style.display = edition() === 'revenge' && usedCards.includes(0) && !busted ? 'block' : 'none';
    const roundScore = calculateCurrentScore();
    const liveGrandTotal = currentGrandTotal + roundScore;
    document.getElementById('round-display').innerText = busted ? "BUST" : roundScore;
    document.getElementById('grand-display').innerText = liveGrandTotal;
    if (publish && gameCode && myName && latestGame && latestGame.status === "active") {
        queuePlayerUpdate(`games/${gameCode}/players/${myName}`, { liveScore: roundScore, isBusted: busted, liveHand: { ...currentHand(), round: latestGame.roundNum } }).catch(() => {});
    }
    document.querySelectorAll('#cardGrid button[data-card]').forEach(btn => {
        const card = btn.dataset.card;
        const active = card === 'lucky13' ? lucky13 : card === 'unlucky7' ? unlucky7 : usedCards.includes(Number(card)) && !(card === '7' && unlucky7);
        btn.classList.toggle('card-active-style', active);
        btn.setAttribute('aria-pressed', String(active));
    });
    document.getElementById('bust-toggle-btn').className = busted ? "big-btn bust-btn bust-grid-layout bust-active" : "big-btn bust-btn bust-grid-layout";
    document.getElementById('btn-m2').className = (mult === 2) ? "mod-btn-active" : "";
    const div = document.getElementById('btn-div2');
    div.className = divide2 ? 'mod-btn-active' : '';
    [2,4,6,8,10].forEach(v => {
        const n = document.getElementById('btn-n' + v);
        const count = bonuses.filter(b => b === v).length;
        n.className = count && edition() === 'revenge' ? 'mod-btn-active' : '';
        n.textContent = '−' + v + (count && edition() === 'revenge' ? ` ×${count}` : '');
        n.setAttribute('aria-label', `Minus ${v}, ${count} selected`);
        const b = document.getElementById('btn-p' + v);
        if(b) b.className = bonuses.includes(v) ? "mod-btn-active" : "";
    });
}

window.submitRound = async () => {
    if (!gameCode || !latestGame || latestGame.status !== 'active') return;
    const expectedRound = latestGame.roundNum;
    const hand = currentHand();
    try {
        await writeQueue;
        const snap = await get(ref(db, `games/${gameCode}`));
        const game = snap.val();
        if (!game || game.status !== 'active' || game.roundNum !== expectedRound) return alert('The game or round changed. Please check your score.');
        let h = game.players[myName].history || [0];
        h[expectedRound] = { ...hand, score: scoreHand(hand, game.edition === 'revenge' ? 'revenge' : 'original') };
        await queuePlayerUpdate(`games/${gameCode}/players/${myName}`, { history: h, submitted: true, liveScore: 0, isBusted: hand.busted, liveHand: { ...hand, round: expectedRound } });
    } catch (error) { console.error(error); }
};

window.editScore = async () => {
    const snap = await get(ref(db, `games/${gameCode}`));
    const game = snap.val();
    if (!game || game.status !== 'active') return;
    const me = game.players[myName];
    const prev = me.history && me.history[game.roundNum];
    restoreHand(prev && typeof prev === 'object' ? prev : {});
    const score = calculateCurrentScore();
    await queuePlayerUpdate(`games/${gameCode}/players/${myName}`, { submitted: false, liveScore: score, isBusted: busted, liveHand: { ...currentHand(), round: game.roundNum } });
    updateUI(false);
};

window.readyForNextRound = async () => {
    const snap = await get(ref(db, `games/${gameCode}`));
    const game = snap.val();
    if (!game || game.host !== myName || game.status !== 'active' || Object.values(game.players || {}).filter(p => p.submitted).length < (game.targetCount || 4)) return;
    if (finalScores(game).some(player => player.score >= winningScore(game))) return;
    const up = { [`games/${gameCode}/roundNum`]: game.roundNum + 1 };
    for (let p in game.players) {
        up[`games/${gameCode}/players/${p}/submitted`] = false;
        up[`games/${gameCode}/players/${p}/liveScore`] = 0;
        up[`games/${gameCode}/players/${p}/isBusted`] = false;
        up[`games/${gameCode}/players/${p}/liveHand`] = null;
    }
    await update(ref(db), up);
};

window.showScreen = (id) => {
    document.querySelectorAll('.screen').forEach(s => s.style.display = 'none');
    const target = document.getElementById(id);
    if (target) target.style.display = 'flex';
};

window.triggerBust = () => {
    busted = !busted;
    // Keep the cards so an accidental bust can be undone and corrected.
    updateUI();
};

window.toggleMod = (id, val) => {
    if (busted) busted = false;
    if(id === 'm2') mult = (mult === 2) ? 1 : 2;
    else bonuses.includes(val) ? bonuses = bonuses.filter(b=>b!==val) : bonuses.push(val);
    updateUI();
};

window.toggleRevengeMod = (val) => {
    if (busted) busted = false;
    if (!val) divide2 = !divide2;
    else {
        const count = bonuses.filter(b => b === val).length;
        if (count >= 2) bonuses = bonuses.filter(b => b !== val);
        else bonuses.push(val);
    }
    updateUI();
};

function toggleCard(card) {
    if (busted) busted = false;
    if (card === 'unlucky7') {
        if (unlucky7) { unlucky7 = false; usedCards = usedCards.filter(v => v !== 7); }
        else {
            if ((usedCards.length || bonuses.length || lucky13 || divide2) && !confirm('Unlucky 7 discards your other number and modifier cards. Clear them now?')) return;
            usedCards = [7]; bonuses = []; lucky13 = false; divide2 = false; mult = 1; unlucky7 = true;
        }
    } else if (card === 'lucky13') {
        if (lucky13) lucky13 = false;
        else if (usedCards.length < 7) lucky13 = true;
    } else {
        const n = Number(card);
        if (n === 7 && unlucky7) return alert('Unlucky 7 is already in your hand. Use BUST if you received another 7.');
        if (usedCards.includes(n)) usedCards = usedCards.filter(v => v !== n);
        else if (usedCards.length + (lucky13 ? 1 : 0) < 7) usedCards.push(n);
    }
    updateUI();
}

function renderCardGrid() {
    const grid = document.getElementById('cardGrid');
    const mode = edition();
    if (!grid || grid.dataset.edition === mode) return;
    grid.dataset.edition = mode;
    const bustBtn = document.getElementById('bust-toggle-btn');
    grid.replaceChildren();
    const add = (value, text, special = false) => {
        const btn = document.createElement('button'); btn.type = 'button';
        btn.dataset.card = String(value); btn.textContent = text;
        if (special) btn.className = 'special-number';
        btn.onclick = () => toggleCard(value);
        grid.appendChild(btn);
    };
    for (let i = 0; i <= (mode === 'revenge' ? 13 : 12); i++) add(i, String(i));
    if (mode === 'revenge') { add('unlucky7', 'UNLUCKY 7', true); add('lucky13', 'LUCKY 13', true); }
    grid.appendChild(bustBtn);
}

window.leaveGame = () => { if(confirm("Exit to home page?")) location.reload(); };
window.closeCelebration = () => document.getElementById('celebration-overlay').style.display = 'none';

document.addEventListener('DOMContentLoaded', () => {
    const nInput = document.getElementById('userNameInput');
    if(nInput) { 
        nInput.value = myName; 
        nInput.oninput = () => { myName = nInput.value; localStorage.setItem('f7_name', myName); }; 
    }
    renderGameList();
    renderCardGrid();
});
