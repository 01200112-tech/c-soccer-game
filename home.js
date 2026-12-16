const toastEl = document.getElementById('toast-message');
const resultListEl = document.getElementById('result-list');
const ownedCountEl = document.getElementById('owned-count');
const teamStrengthEl = document.getElementById('team-strength');
const jackpotOverlay = document.getElementById('jackpot-overlay');

let toastTimer = null;
const COOLDOWN_MS = 20 * 60 * 1000; // 20分

// ガチャ履歴（下のログ表示用）
let gachaHistory = [];

// =========================================
// 初期雑魚メンバー生成（スタメン11人＋ベンチ11人）
// =========================================
function createInitialSquad() {
  // スタメン11人の初期配置（x: 0〜100%, y: 0〜100%）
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

  // ベンチ11人の初期雑魚メンバー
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

  return {
    starters: starters, // 必ず11人
    bench: bench,       // 必ず11人
    reserves: []        // ガチャで引いた選手や入れ替えたベンチ外選手が入る
  };
}

let squadData = createInitialSquad();

// =========================================
// ガチャBOXデータ生成
// =========================================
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

// =========================================
// セーブ・ロード（試合画面からもこのデータを読み込む！）
// =========================================
function loadState() {
  const savedBoxes = localStorage.getItem('soccer_boxes_v3');
  const savedHistory = localStorage.getItem('soccer_history_v3');
  const savedSquad = localStorage.getItem('soccer_squad_v3');

  if (savedBoxes) gachaBoxes = JSON.parse(savedBoxes);
  if (savedHistory) gachaHistory = JSON.parse(savedHistory);
  if (savedSquad) squadData = JSON.parse(savedSquad);
}

function saveState() {
  localStorage.setItem('soccer_boxes_v3', JSON.stringify(gachaBoxes));
  localStorage.setItem('soccer_history_v3', JSON.stringify(gachaHistory));
  localStorage.setItem('soccer_squad_v3', JSON.stringify(squadData));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

// =========================================
// ガチャを引く処理
// =========================================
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

  if (box.pool.length === 0) {
    showToast(`📦 BOXが空になりました！`);
    return;
  }

  const randomIndex = Math.floor(Math.random() * box.pool.length);
  const drawnPlayer = box.pool.splice(randomIndex, 1)[0];

  box.nextFreeTime = now + COOLDOWN_MS;
  gachaHistory.unshift(drawnPlayer);

  // 引いた選手はマイチームの「ベンチ外メンバー」の先頭に追加！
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
  for (const key in gachaBoxes) {
    gachaBoxes[key].nextFreeTime = 0;
  }
  saveState();
  updateHomeUI();
  showToast('⚡ 全ガチャの20分タイマーを回復しました！');
}

function updateHomeUI() {
  const now = Date.now();
  const totalPlayers = squadData.starters.length + squadData.bench.length + squadData.reserves.length;
  ownedCountEl.textContent = totalPlayers;

  // チーム総合力計算
  const starterOvrSum = squadData.starters.reduce((sum, p) => sum + p.ovr, 0);
  const benchOvrSum = squadData.bench.reduce((sum, p) => sum + p.ovr, 0);
  teamStrengthEl.textContent = Math.round((starterOvrSum * 2 + benchOvrSum) * 1.1);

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
// マイチーム画面の制御（選手交代＆ポジションエディット）
// =========================================
let selectedSlot = null; // { group: 'starters' | 'bench' | 'reserves', index: number }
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

// 左側のベンチ・ベンチ外パネルの開閉
function toggleLeftPanel(panelType) {
  const panel = document.getElementById(`panel-${panelType}`);
  const icon = document.getElementById(`icon-${panelType}`);
  panel.classList.toggle('collapsed');
  icon.textContent = panel.classList.contains('collapsed') ? '▶' : '▼';
}

// ピッチ左下の十字ボタン：ポジションエディットモード切替
function togglePositionEdit() {
  isPositionEditMode = !isPositionEditMode;
  selectedSlot = null;
  updateEditModeVisual();
  renderMyTeam();

  if (isPositionEditMode) {
    showToast('↕↔ ポジションエディットON！選手をドラッグして好きな場所に動かそう');
  } else {
    showToast('✅ ポジション配置を保存しました（試合開始時もこの位置になります）');
  }
}

function updateEditModeVisual() {
  const btn = document.getElementById('pos-edit-btn');
  const statusBadge = document.getElementById('edit-mode-status');
  const guideText = document.getElementById('swap-guide-text');

  if (isPositionEditMode) {
    btn.classList.add('active');
    statusBadge.textContent = 'ポジションエディット: ON（ドラッグ移動中）';
    statusBadge.className = 'mode-badge on';
    guideText.textContent = '↕↔ スタメン選手をドラッグして自由にポジション変更！';
  } else {
    btn.classList.remove('active');
    statusBadge.textContent = 'ポジションエディット: OFF';
    statusBadge.className = 'mode-badge off';
    guideText.textContent = '💡 選手を2人タップすると入れ替えられます';
  }
}

// ピッチ上の座標(x%, y%)から自動でポジション名を判定
function detectPositionFromCoords(x, y) {
  if (y >= 85) return 'GK';
  if (y >= 66) {
    if (x < 26) return 'LB';
    if (x > 74) return 'RB';
    return 'CB';
  }
  if (y >= 52) {
    if (x < 24) return 'LMF';
    if (x > 76) return 'RMF';
    return 'DMF';
  }
  if (y >= 34) {
    if (x < 24) return 'LMF';
    if (x > 76) return 'RMF';
    if (y < 41) return 'OMF';
    return 'CMF';
  }
  // 前線エリア
  if (x < 28) return 'LWG';
  if (x > 72) return 'RWG';
  if (y >= 24) return 'ST';
  return 'CF';
}

// 選手タップ時の入れ替え処理
function handlePlayerClick(group, index) {
  if (isPositionEditMode) {
    showToast('⚠️ ポジション移動中は交代できません（左下の十字ボタンで解除）');
    return;
  }

  // 1人目を選択
  if (!selectedSlot) {
    selectedSlot = { group, index };
    renderMyTeam();
    const p = squadData[group][index];
    showToast(`選択中: ${p.name} → 入れ替えたい選手をタップ！`);
    return;
  }

  // 同じ選手をもう一度タップしたら選択解除
  if (selectedSlot.group === group && selectedSlot.index === index) {
    selectedSlot = null;
    renderMyTeam();
    return;
  }

  // 2人目をタップ → 自動で場所を入れ替える！
  const p1 = squadData[selectedSlot.group][selectedSlot.index];
  const p2 = squadData[group][index];

  // スタメンの座標(x, y)とポジション枠はピッチ側の位置を引き継ぐ
  const p1Coords = selectedSlot.group === 'starters' ? { x: p1.x, y: p1.y, pos: p1.pos } : null;
  const p2Coords = group === 'starters' ? { x: p2.x, y: p2.y, pos: p2.pos } : null;

  squadData[selectedSlot.group][selectedSlot.index] = p2;
  squadData[group][index] = p1;

  if (p1Coords) {
    p2.x = p1Coords.x;
    p2.y = p1Coords.y;
    p2.pos = p1Coords.pos;
  }
  if (p2Coords) {
    p1.x = p2Coords.x;
    p1.y = p2Coords.y;
    p1.pos = p2Coords.pos;
  }

  selectedSlot = null;
  saveState();
  renderMyTeam();
  showToast(`🔄 ${p1.name} と ${p2.name} を入れ替えました！`);
}

// マイチーム画面全体を描画
function renderMyTeam() {
  // 1. 右側ピッチ：スタートメンバー11人を描画
  const startersLayer = document.getElementById('starters-layer');
  startersLayer.innerHTML = '';

  squadData.starters.forEach((player, idx) => {
    const isSelected = selectedSlot && selectedSlot.group === 'starters' && selectedSlot.index === idx;
    const node = document.createElement('div');
    node.className = `pitch-player-node ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''} ${isPositionEditMode ? 'draggable-mode' : ''}`;
    node.style.left = `${player.x}%`;
    node.style.top = `${player.y}%`;

    node.innerHTML = `
      <div class="node-top">
        <span class="node-pos">${player.pos}</span>
        <span class="node-ovr">${player.ovr}</span>
      </div>
      <div class="node-icon">${player.icon}</div>
      <div class="node-name">${player.name}</div>
    `;

    if (isPositionEditMode) {
      setupDragOnPitch(node, idx);
    } else {
      node.onclick = () => handlePlayerClick('starters', idx);
    }

    startersLayer.appendChild(node);
  });

  // 2. 左上：ベンチメンバー11人を描画
  const benchContainer = document.getElementById('bench-list-container');
  benchContainer.innerHTML = squadData.bench.map((player, idx) => {
    const isSelected = selectedSlot && selectedSlot.group === 'bench' && selectedSlot.index === idx;
    return `
      <div class="list-player-row ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''}" onclick="handlePlayerClick('bench', ${idx})">
        <span class="row-pos">${player.pos}</span>
        <span class="row-ovr">${player.ovr}</span>
        <div class="row-info">
          <div class="row-name">${player.icon} ${player.name}</div>
          <div class="row-rarity">${player.rarity}</div>
        </div>
      </div>
    `;
  }).join('');

  // 3. 左下：ベンチ外メンバーを描画
  const reserveContainer = document.getElementById('reserve-list-container');
  document.getElementById('reserve-count').textContent = squadData.reserves.length;

  if (squadData.reserves.length === 0) {
    reserveContainer.innerHTML = '<div class="empty-msg" style="padding:10px;font-size:12px;">ガチャで選手を引くとここに追加されます</div>';
  } else {
    reserveContainer.innerHTML = squadData.reserves.map((player, idx) => {
      const isSelected = selectedSlot && selectedSlot.group === 'reserves' && selectedSlot.index === idx;
      return `
        <div class="list-player-row ${player.isHit ? 'hit-rarity' : ''} ${isSelected ? 'selected' : ''}" onclick="handlePlayerClick('reserves', ${idx})">
          <span class="row-pos">${player.pos}</span>
          <span class="row-ovr">${player.ovr}</span>
          <div class="row-info">
            <div class="row-name">${player.icon} ${player.name}</div>
            <div class="row-rarity">${player.rarity}</div>
          </div>
        </div>
      `;
    }).join('');
  }
}

// ピッチ上でのドラッグ＆ドロップ（マウス＆タッチ両対応）
function setupDragOnPitch(node, starterIndex) {
  const pitchEl = document.getElementById('squad-pitch');

  const onMove = (clientX, clientY) => {
    const rect = pitchEl.getBoundingClientRect();
    let newX = ((clientX - rect.left) / rect.width) * 100;
    let newY = ((clientY - rect.top) / rect.height) * 100;

    // ピッチ外にはみ出さないよう制限
    newX = Math.max(8, Math.min(92, newX));
    newY = Math.max(7, Math.min(93, newY));

    const player = squadData.starters[starterIndex];
    player.x = Math.round(newX);
    player.y = Math.round(newY);
    player.pos = detectPositionFromCoords(player.x, player.y);

    node.style.left = `${player.x}%`;
    node.style.top = `${player.y}%`;
    node.querySelector('.node-pos').textContent = player.pos;
  };

  // マウス操作
  node.onmousedown = (e) => {
    e.preventDefault();
    const handleMouseMove = (ev) => onMove(ev.clientX, ev.clientY);
    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      saveState();
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // タッチ操作（タブレット・スマホ対応）
  node.ontouchstart = (e) => {
    e.preventDefault();
    const handleTouchMove = (ev) => {
      const touch = ev.touches[0];
      onMove(touch.clientX, touch.clientY);
    };
    const handleTouchEnd = () => {
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      saveState();
    };
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);
  };
}

// 初期化
loadState();
updateHomeUI();
setInterval(updateHomeUI, 1000);
