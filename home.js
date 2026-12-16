const toastEl = document.getElementById('toast-message');
let toastTimer = null;

// 20分 = 1,200,000ミリ秒
const COOLDOWN_MS = 20 * 60 * 1000;

// 3種類のBOX設定
const gachaBoxes = {
  bigtime: { name: '250BOX（BIGTIME）ドロー', max: 250, left: 250, nextFreeTime: 0 },
  epic:    { name: '150BOX（EPIC）ガチャ',     max: 150, left: 150, nextFreeTime: 0 },
  weekly:  { name: '30BOX（当たり枠1体）ドロー', max: 30,  left: 30,  nextFreeTime: 0 }
};

// 保存されたタイマー・残数データを読み込み
function loadGachaState() {
  const saved = localStorage.getItem('soccer_gacha_state_v1');
  if (saved) {
    const parsed = JSON.parse(saved);
    for (const key in gachaBoxes) {
      if (parsed[key]) {
        gachaBoxes[key].left = parsed[key].left;
        gachaBoxes[key].nextFreeTime = parsed[key].nextFreeTime;
      }
    }
  }
}

function saveGachaState() {
  localStorage.setItem('soccer_gacha_state_v1', JSON.stringify(gachaBoxes));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2400);
}

// ガチャカードクリック時の処理（20分タイマー確認）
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

  if (box.left <= 0) {
    showToast(`📦 BOXが空になりました！（次回更新をお待ちください）`);
    return;
  }

  // ドロー実行（仮処理：BOX残数を1減らし、20分タイマーをセット）
  box.left -= 1;
  box.nextFreeTime = now + COOLDOWN_MS;
  saveGachaState();
  updateGachaUI();

  showToast(`🎉 ${box.name} を引きました！（次の無料ドローまで20分）`);
}

// 1秒ごとに20分カウントダウン表示を更新
function updateGachaUI() {
  const now = Date.now();

  for (const key in gachaBoxes) {
    const box = gachaBoxes[key];
    const countEl = document.getElementById(`box-${key}`);
    const btnEl = document.getElementById(`btn-${key}`);

    countEl.textContent = `残り ${box.left}/${box.max}`;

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
}

function selectMenu(label) {
  showToast(`▶ ${label}`);
}

// 初期化
loadGachaState();
updateGachaUI();
setInterval(updateGachaUI, 1000);
