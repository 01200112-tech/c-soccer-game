const toastEl = document.getElementById('toast-message');
const resultListEl = document.getElementById('result-list');
const ownedCountEl = document.getElementById('owned-count');
const teamStrengthEl = document.getElementById('team-strength');
const jackpotOverlay = document.getElementById('jackpot-overlay');

let toastTimer = null;
const COOLDOWN_MS = 20 * 60 * 1000; // 20分

// ユーザー資産（コインは超希少設定：初期150コイン）
let userWallet = {
  gp: 1250000,
  coin: 150
};

// リーグ戦進行データ（Division 10 〜 1）
let leagueState = {
  division: 10,
  wins: 0,
  draws: 0,
  losses: 0
};

// イベント戦データ（5個・20分ごとに更新・1勝につき50コイン）
let eventState = {
  nextRefreshTime: Date.now() + COOLDOWN_MS,
  stages: [
    { id: 1, title: 'STAGE 1: 欧州クラブツアー', opponent: 'バルセロナ・スターズ', aiLevel: 0.85, coinReward: 50, cleared: false },
    { id: 2, title: 'STAGE 2: イングランド強豪戦', opponent: 'マンチェスター・ブルー', aiLevel: 0.95, coinReward: 50, cleared: false },
    { id: 3, title: 'STAGE 3: イタリア堅守突破', opponent: 'ミラノ・ロッソネリ', aiLevel: 1.05, coinReward: 50, cleared: false },
    { id: 4, title: 'STAGE 4: 南米テクニシャンズ', opponent: 'ブエノスアイレスFC', aiLevel: 1.15, coinReward: 50, cleared: false },
    { id: 5, title: 'STAGE 5: 世界選抜ファイナル', opponent: 'ワールド・レジェンズ', aiLevel: 1.28, coinReward: 50, cleared: false }
  ]
};

let gachaHistory = [];

// 初期雑魚メンバー（スタメン11人＋ベンチ11人）
function createInitialSquad() {
  const starters = [
    { id: 'init-st-1', name: 'ルーキー田中', pos: 'CF', ovr: 62, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 50, y: 15 },
    { id: 'init-st-2', name: 'ルーキー佐藤', pos: 'LWG', ovr: 61, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 20, y: 22 },
    { id: 'init-st-3', name: 'ルーキー鈴木', pos: 'RWG', ovr: 61, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 80, y: 22 },
    { id: 'init-st-4', name: 'ルーキー高橋', pos: 'CMF', ovr: 60, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 32, y: 44 },
    { id: 'init-st-5', name: 'ルーキー伊藤', pos: 'CMF', ovr: 60, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 68, y: 44 },
    { id: 'init-st-6', name: 'ルーキー渡辺', pos: 'DMF', ovr: 61, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 50, y: 56 },
    { id: 'init-st-7', name: 'ルーキー山本', pos: 'LB', ovr: 59, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 16, y: 72 },
    { id: 'init-st-8', name: 'ルーキー中村', pos: 'CB', ovr: 60, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 38, y: 76 },
    { id: 'init-st-9', name: 'ルーキー小林', pos: 'CB', ovr: 60, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 62, y: 76 },
    { id: 'init-st-10', name: 'ルーキー加藤', pos: 'RB', ovr: 59, rarity: 'INITIAL', icon: '👕', desc: '初期メンバー', isHit: false, x: 84, y: 72 },
    { id: 'init-st-11', name: 'ルーキー吉田', pos: 'GK', ovr: 62, rarity: 'INITIAL', icon: '🧤', desc: '初期メンバー', isHit: false, x: 50, y: 91 }
  ];

  const benchPositions = ['CF', 'LWG', 'RWG', 'OMF', 'CMF', 'CMF', 'DMF', 'LB', 'CB', 'RB', 'GK'];
  const benchNames = ['控え山田', '控え佐々木', '控え山口', '控え松本', '控え井上', '控え木村', '控え林', '控え斎藤', '控え清水', '控え山崎', '控え森'];
  const bench = benchPositions.map((pos, idx) => ({
    id: `init-bn-${idx + 1}`,
    name: benchNames[idx],
    pos: pos,
    ovr: 58 + (idx % 4),
    rarity: 'INITIAL',
    icon: pos === 'GK' ? '🧤' : '👕',
    desc: '初期ベンチメンバー',
    isHit: false
  }));

  return { starters, bench, reserves: [] };
}

let squadData = createInitialSquad();

function createInitialBoxes() {
  return {
    bigtime: {
      name: '250BOX（BIGTIME）ドロー',
      max: 250,
      nextFreeTime: 0,
      pool: [
        { id: 'bt-1', name: 'キング・ペレ', pos: 'CF', ovr: 105, rarity: 'BIGTIME', icon: '👑', desc: '決定力99 / ドリブル99 / スピード98', isHit: true },
        { id: 'bt-2', name: '神の子 メッシ', pos: 'RWG', ovr: 105, rarity: 'BIGTIME', icon: '🐐', desc: 'ボールキープ99 / カーブ99 / 瞬発力98', isHit: true },
        { id: 'bt-3', name: '皇帝 ベッケンバウアー', pos: 'CB', ovr: 104, rarity: 'BIGTIME', icon: '🛡️', desc: 'ディフェンスセンス99 / パス96', isHit: true },
        ...generateNormalPlayers('bt', 247)
      ]
    },
    epic: {
      name: '150BOX（EPIC）ガチャ',
      max: 150,
      nextFreeTime: 0,
      pool: [
        { id: 'ep-1', name: 'ロナウジーニョ', pos: 'LWG', ovr: 103, rarity: 'EPIC', icon: '⚡', desc: 'ドリブル99 / テクニカル99', isHit: true },
        { id: 'ep-2', name: '闘将 ヴィエラ', pos: 'DMF', ovr: 102, rarity: 'EPIC', icon: '🔥', desc: 'ボール奪取99 / スタミナ99', isHit: true },
        { id: 'ep-3', name: '守護神 シュマイケル', pos: 'GK', ovr: 102, rarity: 'EPIC', icon: '🧤', desc: 'GKセンス99 / コラプシング99', isHit: true },
        ...generateNormalPlayers('ep', 147)
      ]
    },
    weekly: {
      name: 'ウィークリー30BOX',
      max: 30,
      nextFreeTime: 0,
      pool: [
        { id: 'wk-1', name: '注目ストライカー', pos: 'CF', ovr: 97, rarity: 'WEEKLY HIT', icon: '🎯', desc: 'オフェンスセンス92 / 決定力91', isHit: true },
        ...generateNormalPlayers('wk', 29)
      ]
    }
  };
}

function generateNormalPlayers(prefix, count) {
  const normals = [];
  const positions = ['CF', 'LWG', 'RWG', 'OMF', 'CMF', 'DMF', 'LB', 'RB', 'CB', 'GK'];
  for (let i = 0; i < count; i++) {
    const star = (i % 3) + 1;
    const pos = positions[i % positions.length];
    const ovr = 68 + star * 5 + (i % 4);
    normals.push({
      id: `${prefix}-norm-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: `★${star} 通常選手 (${pos})`,
      pos: pos,
      ovr: ovr,
      rarity: `★${star} NORMAL`,
      icon: pos === 'GK' ? '🧤' : '⚽',
      desc: 'スタンダード登録選手',
      isHit: false
    });
  }
  return normals;
}

let gachaBoxes = createInitialBoxes();

function loadState() {
  const savedBoxes = localStorage.getItem('soccer_boxes_v3');
  const savedHistory = localStorage.getItem('soccer_history_v3');
  const savedSquad = localStorage.getItem('soccer_squad_v3');
  const savedWallet = localStorage.getItem('soccer_wallet_v3');
  const savedLeague = localStorage.getItem('soccer_league_v3');
  const savedEvents = localStorage.getItem('soccer_events_v3');

  if (savedBoxes) gachaBoxes = JSON.parse(savedBoxes);
  if (savedHistory) gachaHistory = JSON.parse(savedHistory);
  if (savedSquad) squadData = JSON.parse(savedSquad);
  if (savedWallet) userWallet = JSON.parse(savedWallet);
  if (savedLeague) leagueState = JSON.parse(savedLeague);
  if (savedEvents) eventState = JSON.parse(savedEvents);
}

function saveState() {
  localStorage.setItem('soccer_boxes_v3', JSON.stringify(gachaBoxes));
  localStorage.setItem('soccer_history_v3', JSON.stringify(gachaHistory));
  localStorage.setItem('soccer_squad_v3', JSON.stringify(squadData));
  localStorage.setItem('soccer_wallet_v3', JSON.stringify(userWallet));
  localStorage.setItem('soccer_league_v3', JSON.stringify(leagueState));
  localStorage.setItem('soccer_events_v3', JSON.stringify(eventState));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

// ガチャ処理
function tryFreeDraw(type) {
  const box = gachaBoxes[type];
  const now = Date.now();

  if (now < box.nextFreeTime) {
    const remainSec = Math.ceil((box.nextFreeTime - now) / 1000);
    const m = Math.floor(remainSec / 60);
    const s = String(remainSec % 60).padStart(2, '0');
    showToast(`⏳ ${box.name} はあと ${m}分${s}秒 で引けます！`);
    return;
  }

  if (box.pool.length === 0) return;

  const randomIndex = Math.floor(Math.random() * box.pool.length);
  const drawnPlayer = box.pool.splice(randomIndex, 1)[0];

  box.nextFreeTime = now + COOLDOWN_MS;
  gachaHistory.unshift(drawnPlayer);
  squadData.reserves.unshift(drawnPlayer);

  saveState();
  updateHomeUI();

  if (drawnPlayer.isHit) {
    triggerJackpotEffect(drawnPlayer);
  } else {
    showToast(`獲得: ${drawnPlayer.name} → ベンチ外メンバーに追加！`);
  }
}

function triggerJackpotEffect(player) {
  document.getElementById('jp-rarity').textContent = player.rarity;
  document.getElementById('jp-pos').textContent = player.pos;
  document.getElementById('jp-ovr').textContent = player.ovr;
  document.getElementById('jp-icon').textContent = player.icon;
  document.getElementById('jp-name').textContent = player.name;
  document.getElementById('jp-desc').textContent = player.desc;
  jackpotOverlay.classList.remove('hidden');
}

function closeJackpot() {
  jackpotOverlay.classList.add('hidden');
}

function resetTimersForTest() {
  for (const key in gachaBoxes) gachaBoxes[key].nextFreeTime = 0;
  eventState.nextRefreshTime = 0;
  checkEventRefresh();
  saveState();
  updateHomeUI();
  showToast('⚡ ガチャ＆イベント20分タイマーを回復しました！');
}

function updateHomeUI() {
  const now = Date.now();
  const totalPlayers = squadData.starters.length + squadData.bench.length + squadData.reserves.length;
  ownedCountEl.textContent = totalPlayers;

  const starterOvrSum = squadData.starters.reduce((sum, p) => sum + p.ovr, 0);
  const benchOvrSum = squadData.bench.reduce((sum, p) => sum + p.ovr, 0);
  teamStrengthEl.textContent = Math.round((starterOvrSum * 2 + benchOvrSum) * 1.1);

  document.getElementById('user-gp').textContent = userWallet.gp.toLocaleString();
  document.getElementById('user-coin').textContent = userWallet.coin.toLocaleString();

  for (const key in gachaBoxes) {
    const box = gachaBoxes[key];
    const countEl = document.getElementById(`box-${key}`);
    const hitsEl = document.getElementById(`hits-${key}`);
    const btnEl = document.getElementById(`btn-${key}`);

    const remainHits = box.pool.filter(p => p.isHit).length;
    const maxHits = key === 'weekly' ? 1 : 3;

    countEl.textContent = `残り ${box.pool.length}/${box.max}`;
    hitsEl.textContent = `当たり枠: 残り ${remainHits}/${maxHits}体`;

    if (now >= box.nextFreeTime) {
      btnEl.textContent = '無料ドロー可能！';
      btnEl.className = 'draw-status-btn ready';
    } else {
      const remainSec = Math.ceil((box.nextFreeTime - now) / 1000);
      const m = String(Math.floor(remainSec / 60)).padStart(2, '0');
      const s = String(remainSec % 60).padStart(2, '0');
      btnEl.textContent = `次回まで ${m}:${s}`;
      btnEl.className = 'draw-status-btn cooldown';
    }
  }

  if (gachaHistory.length === 0) {
    resultListEl.innerHTML = '<div class="empty-msg">上のガチャカードをクリックして選手を獲得しよう！</div>';
  } else {
    resultListEl.innerHTML = gachaHistory.slice(0, 15).map(p => `
      <div class="result-chip ${p.isHit ? 'hit' : ''}">
        <div class="chip-ovr">${p.ovr}</div>
        <div>
          <div class="chip-name">${p.icon} ${p.name}</div>
          <div class="chip-rarity">${p.rarity}</div>
        </div>
      </div>
    `).join('');
  }
}

function selectMenu(label) {
  showToast(`▶ ${label}`);
}

// =========================================
// 試合モード選択画面（リーグ / イベント / フリー）
// =========================================
function openMatchMenu() {
  document.getElementById('home-container').classList.add('hidden');
  document.getElementById('match-menu-screen').classList.remove('hidden');
  checkEventRefresh();
  renderMatchMenu();
}

function closeMatchMenu() {
  document.getElementById('match-menu-screen').classList.add('hidden');
  document.getElementById('home-container').classList.remove('hidden');
  updateHomeUI();
}

function getLeagueAiLevel() {
  return 0.8 + (10 - leagueState.division) * 0.06;
}

function checkEventRefresh() {
  const now = Date.now();
  if (now >= eventState.nextRefreshTime) {
    eventState.nextRefreshTime = now + COOLDOWN_MS;
    eventState.stages.forEach(s => s.cleared = false);
    saveState();
  }
}

function renderMatchMenu() {
  document.getElementById('match-menu-coin').textContent = userWallet.coin.toLocaleString();

  // リーグ戦UI
  document.getElementById('league-div-badge').textContent = `DIVISION ${leagueState.division}`;
  const winsNeeded = Math.max(1, 3 - leagueState.wins);
  document.getElementById('league-record-text').textContent =
    `現在成績: ${leagueState.wins}勝 ${leagueState.draws}分 ${leagueState.losses}敗（昇格まであと ${winsNeeded}勝）`;

  // イベント戦5個UI
  const listEl = document.getElementById('event-stages-list');
  listEl.innerHTML = eventState.stages.map(stage => `
    <div class="event-stage-card ${stage.cleared ? 'cleared' : ''}">
      <div>
        <div class="ev-title">${stage.title}</div>
        <div class="ev-sub">対戦: ${stage.opponent} ｜ 報酬: 🪙 +${stage.coinReward} COIN</div>
      </div>
      ${stage.cleared
        ? `<button class="ev-play-btn done" disabled>獲得済</button>`
        : `<button class="ev-play-btn" onclick="startMatch('event', { stageId: ${stage.id}, name: '${stage.title}', aiLevel: ${stage.aiLevel}, coinReward: ${stage.coinReward} })">挑戦</button>`
      }
    </div>
  `).join('');
}

// =========================================
// マイチーム画面制御
// =========================================
let selectedSlot = null;
let isPositionEditMode = false;

function openMyTeam() {
  document.getElementById('home-container').classList.add('hidden');
  document.getElementById('myteam-screen').classList.remove('hidden');
  selectedSlot = null;
  renderMyTeam();
}

function closeMyTeam() {
  document.getElementById('myteam-screen').classList.add('hidden');
  document.getElementById('home-container').classList.remove('hidden');
  isPositionEditMode = false;
  updateEditModeVisual();
  updateHomeUI();
}

function toggleLeftPanel(panelType) {
  const panel = document.getElementById(`panel-${panelType}`);
  const icon = document.getElementById(`icon-${panelType}`);
  panel.classList.toggle('collapsed');
  icon.textContent = panel.classList.contains('collapsed') ? '▶' : '▼';
}

function togglePositionEdit() {
  isPositionEditMode = !isPositionEditMode;
  selectedSlot = null;
  updateEditModeVisual();
  renderMyTeam();
  showToast(isPositionEditMode ? '↕↔ ポジションエディットON！ドラッグで位置変更' : '✅ ポジション配置を保存しました');
}

function updateEditModeVisual() {
  const btn = document.getElementById('pos-edit-btn');
  const statusBadge = document.getElementById('edit-mode-status');
  const guideText = document.getElementById('swap-guide-text');
  if (isPositionEditMode) {
    btn.classList.add('active');
    statusBadge.textContent = 'ポジションエディット: ON';
    statusBadge.className = 'mode-badge on';
    guideText.textContent = '↕↔ 選手をドラッグして自由にポジション変更！';
  } else {
    btn.classList.remove('active');
    statusBadge.textContent = 'ポジションエディット: OFF';
    statusBadge.className = 'mode-badge off';
    guideText.textContent = '💡 選手を2人タップすると入れ替えられます';
  }
}

function detectPositionFromCoords(x, y) {
  if (y >= 85) return 'GK';
  if (y >= 66) return x < 26 ? 'LB' : x > 74 ? 'RB' : 'CB';
  if (y >= 52) return x < 24 ? 'LMF' : x > 76 ? 'RMF' : 'DMF';
  if (y >= 34) return x < 24 ? 'LMF' : x > 76 ? 'RMF' : y < 41 ? 'OMF' : 'CMF';
  if (x < 28) return 'LWG';
  if (x > 72) return 'RWG';
  return y >= 24 ? 'ST' : 'CF';
}

function handlePlayerClick(group, index) {
  if (isPositionEditMode) return;
  if (!selectedSlot) {
    selectedSlot = { group, index };
    renderMyTeam();
    showToast(`選択中: ${squadData[group][index].name}`);
    return;
  }
  if (selectedSlot.group === group && selectedSlot.index === index) {
    selectedSlot = null;
    renderMyTeam();
    return;
  }

  const p1 = squadData[selectedSlot.group][selectedSlot.index];
  const p2 = squadData[group][index];
  const p1Coords = selectedSlot.group === 'starters' ? { x: p1.x, y: p1.y, pos: p1.pos } : null;
  const p2Coords = group === 'starters' ? { x: p2.x, y: p2.y, pos: p2.pos } : null;

  squadData[selectedSlot.group][selectedSlot.index] = p2;
  squadData[group][index] = p1;

  if (p1Coords) { p2.x = p1Coords.x; p2.y = p1Coords.y; p2.pos = p1Coords.pos; }
  if (p2Coords) { p1.x = p2Coords.x; p1.y = p2Coords.y; p1.pos = p2Coords.pos; }

  selectedSlot = null;
  saveState();
  renderMyTeam();
  showToast(`🔄 ${p1.name} と ${p2.name} を入れ替えました！`);
}

function renderMyTeam() {
  const startersLayer = document.getElementById('starters-layer');
  startersLayer.innerHTML = '';

  squadData.starters.forEach((player, idx) => {
    const isSelected = selectedSlot && selectedSlot.group === 'starters' && selectedSlot.index === idx;
    const node = document.createElement('div');
    node.className = `pitch-player-node ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''} ${isPositionEditMode ? 'draggable-mode' : ''}`;
    node.style.left = `${player.x}%`;
    node.style.top = `${player.y}%`;
    node.innerHTML = `
      <div class="node-top"><span class="node-pos">${player.pos}</span><span class="node-ovr">${player.ovr}</span></div>
      <div class="node-icon">${player.icon}</div>
      <div class="node-name">${player.name}</div>
    `;
    if (isPositionEditMode) setupDragOnPitch(node, idx);
    else node.onclick = () => handlePlayerClick('starters', idx);
    startersLayer.appendChild(node);
  });

  document.getElementById('bench-list-container').innerHTML = squadData.bench.map((player, idx) => {
    const isSelected = selectedSlot && selectedSlot.group === 'bench' && selectedSlot.index === idx;
    return `
      <div class="list-player-row ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''}" onclick="handlePlayerClick('bench', ${idx})">
        <span class="row-pos">${player.pos}</span>
        <span class="row-ovr">${player.ovr}</span>
        <div class="row-info"><div class="row-name">${player.icon} ${player.name}</div><div class="row-rarity">${player.rarity}</div></div>
      </div>`;
  }).join('');

  const reserveContainer = document.getElementById('reserve-list-container');
  document.getElementById('reserve-count').textContent = squadData.reserves.length;
  reserveContainer.innerHTML = squadData.reserves.length === 0
    ? '<div class="empty-msg" style="padding:10px;font-size:12px;">ガチャで選手を引くとここに追加されます</div>'
    : squadData.reserves.map((player, idx) => {
        const isSelected = selectedSlot && selectedSlot.group === 'reserves' && selectedSlot.index === idx;
        return `
          <div class="list-player-row ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''}" onclick="handlePlayerClick('reserves', ${idx})">
            <span class="row-pos">${player.pos}</span>
            <span class="row-ovr">${player.ovr}</span>
            <div class="row-info"><div class="row-name">${player.icon} ${player.name}</div><div class="row-rarity">${player.rarity}</div></div>
          </div>`;
      }).join('');
}

function setupDragOnPitch(node, starterIndex) {
  const pitchEl = document.getElementById('squad-pitch');
  const onMove = (clientX, clientY) => {
    const rect = pitchEl.getBoundingClientRect();
    const newX = Math.max(8, Math.min(92, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const newY = Math.max(7, Math.min(93, Math.round(((clientY - rect.top) / rect.height) * 100)));
    const player = squadData.starters[starterIndex];
    player.x = newX; player.y = newY; player.pos = detectPositionFromCoords(newX, newY);
    node.style.left = `${newX}%`; node.style.top = `${newY}%`;
    node.querySelector('.node-pos').textContent = player.pos;
  };
  node.onmousedown = (e) => {
    e.preventDefault();
    const mm = (ev) => onMove(ev.clientX, ev.clientY);
    const mu = () => { document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); saveState(); };
    document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu);
  };
  node.ontouchstart = (e) => {
    e.preventDefault();
    const tm = (ev) => onMove(ev.touches[0].clientX, ev.touches[0].clientY);
    const te = () => { document.removeEventListener('touchmove', tm); document.removeEventListener('touchend', te); saveState(); };
    document.addEventListener('touchmove', tm, { passive: false }); document.addEventListener('touchend', te);
  };
}

loadState();
updateHomeUI();
setInterval(() => {
  updateHomeUI();
  const timerEl = document.getElementById('event-refresh-timer');
  if (timerEl) {
    checkEventRefresh();
    const remainSec = Math.max(0, Math.ceil((eventState.nextRefreshTime - Date.now()) / 1000));
    const m = String(Math.floor(remainSec / 60)).padStart(2, '0');
    const s = String(remainSec % 60).padStart(2, '0');
    timerEl.textContent = `更新まで ${m}:${s}`;
  }
}, 1000);
