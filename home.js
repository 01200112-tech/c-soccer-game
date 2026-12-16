const toastEl = document.getElementById('toast-message');
const resultListEl = document.getElementById('result-list');
const ownedCountEl = document.getElementById('owned-count');
const jackpotOverlay = document.getElementById('jackpot-overlay');

let toastTimer = null;
const COOLDOWN_MS = 20 * 60 * 1000; // 20分

// 獲得済み選手リスト
let ownedPlayers = [];

// 3つのBOXの中身（当たり選手＋通常選手）を生成する関数
function createInitialBoxes() {
  return {
    // 1. 250BOX（BIGTIME）ドロー：当たり3体 + 通常247体
    bigtime: {
      name: '250BOX（BIGTIME）ドロー',
      max: 250,
      nextFreeTime: 0,
      pool: [
        { name: 'キング・ペレ (BIGTIME)', pos: 'CF', ovr: 105, rarity: 'BIGTIME', icon: '👑', desc: '決定力99 / ドリブル99 / スピード98', isHit: true },
        { name: '神の子 メッシ (BIGTIME)', pos: 'RWG', ovr: 105, rarity: 'BIGTIME', icon: '🐐', desc: 'ボールキープ99 / カーブ99 / 瞬発力98', isHit: true },
        { name: '皇帝 ベッケンバウアー (BIGTIME)', pos: 'CB', ovr: 104, rarity: 'BIGTIME', icon: '🛡️', desc: 'ディフェンスセンス99 / パス96', isHit: true },
        ...generateNormalPlayers(247)
      ]
    },
    // 2. 150BOX（EPIC）ドロー：当たり3体 + 通常147体
    epic: {
      name: '150BOX（EPIC）ガチャ',
      max: 150,
      nextFreeTime: 0,
      pool: [
        { name: 'ファンタジスタ ロナウジーニョ', pos: 'LWG', ovr: 103, rarity: 'EPIC', icon: '⚡', desc: 'ドリブル99 / テクニカル99', isHit: true },
        { name: '闘将 ヴィエラ', pos: 'DMF', ovr: 102, rarity: 'EPIC', icon: '🔥', desc: 'ボール奪取99 / スタミナ99', isHit: true },
        { name: '守護神 シュマイケル', pos: 'GK', ovr: 102, rarity: 'EPIC', icon: '🧤', desc: 'GKセンス99 / コラプシング99', isHit: true },
        ...generateNormalPlayers(147)
      ]
    },
    // 3. 30BOX（WEEKLY）ドロー：当たり1体（控えめ性能） + 通常29体
    weekly: {
      name: 'ウィークリー30BOX',
      max: 30,
      nextFreeTime: 0,
      pool: [
        { name: '今週の注目ストライカー', pos: 'CF', ovr: 97, rarity: 'WEEKLY HIT', icon: '🎯', desc: 'オフェンスセンス92 / 決定力91', isHit: true },
        ...generateNormalPlayers(29)
      ]
    }
  };
}

// 通常選手（★1〜★3）を自動生成
function generateNormalPlayers(count) {
  const normals = [];
  const positions = ['CF', 'LWG', 'RWG', 'OMF', 'CMF', 'DMF', 'LB', 'RB', 'CB', 'GK'];
  for (let i = 0; i < count; i++) {
    const star = (i % 3) + 1; // ★1, ★2, ★3
    const pos = positions[i % positions.length];
    const ovr = 68 + star * 5 + (i % 4);
    normals.push({
      name: `★${star} 通常選手 (${pos})`,
      pos: pos,
      ovr: ovr,
      rarity: `★${star} NORMAL`,
      icon: '⚽',
      desc: 'スタンダード登録選手',
      isHit: false
    });
  }
  return normals;
}

let gachaBoxes = createInitialBoxes();

// 状態保存・読み込み
function loadState() {
  const savedBoxes = localStorage.getItem('soccer_boxes_v2');
  const savedOwned = localStorage.getItem('soccer_owned_v2');
  if (savedBoxes) gachaBoxes = JSON.parse(savedBoxes);
  if (savedOwned) ownedPlayers = JSON.parse(savedOwned);
}

function saveState() {
  localStorage.setItem('soccer_boxes_v2', JSON.stringify(gachaBoxes));
  localStorage.setItem('soccer_owned_v2', JSON.stringify(ownedPlayers));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2300);
}

// ガチャを引く処理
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

  // BOXの中からランダムに1体引き抜く（引いた選手はBOXから減る）
  const randomIndex = Math.floor(Math.random() * box.pool.length);
  const drawnPlayer = box.pool.splice(randomIndex, 1)[0];

  // 20分タイマーセット＆獲得リストの先頭に追加
  box.nextFreeTime = now + COOLDOWN_MS;
  ownedPlayers.unshift(drawnPlayer);

  saveState();
  updateUI();

  if (drawnPlayer.isHit) {
    // 当たり枠：背景に雷が落ちる豪華演出！
    triggerJackpotEffect(drawnPlayer);
  } else {
    // 通常選手：下のスペースに普通に出す
    showToast(`獲得: ${drawnPlayer.name} (総合値 ${drawnPlayer.ovr})`);
  }
}

// 当たり枠の雷演出を起動
function triggerJackpotEffect(player) {
  document.getElementById('jp-rarity').textContent = player.rarity;
  document.getElementById('jp-pos').textContent = player.pos;
  document.getElementById('jp-ovr').textContent = player.ovr;
  document.getElementById('jp-icon').textContent = player.icon;
  document.getElementById('jp-name').textContent = player.name;
  document.getElementById('jp-desc').textContent = player.desc;

  // アニメーションを毎回最初から再生させるため一度クラスを外して付け直す
  jackpotOverlay.classList.remove('hidden');
}

function closeJackpot() {
  jackpotOverlay.classList.add('hidden');
}

// テスト用：20分タイマーを即回復（動作確認用）
function resetTimersForTest() {
  for (const key in gachaBoxes) {
    gachaBoxes[key].nextFreeTime = 0;
  }
  saveState();
  updateUI();
  showToast('⚡ 全ガチャの20分タイマーを回復しました！');
}

// 画面UIと下の獲得結果リストを更新
function updateUI() {
  const now = Date.now();
  ownedCountEl.textContent = ownedPlayers.length;

  // 各BOXの残数・当たり残数・タイマー更新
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

  // 一番下のスペースに獲得結果を表示
  if (ownedPlayers.length === 0) {
    resultListEl.innerHTML = '<div class="empty-msg">上のガチャカードをクリックして選手を獲得しよう！</div>';
  } else {
    resultListEl.innerHTML = ownedPlayers.slice(0, 15).map(p => `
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

// 初期化
loadState();
updateUI();
setInterval(updateUI, 1000);
