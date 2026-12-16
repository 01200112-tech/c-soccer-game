// =========================================================
// 次世代 2.5D リアル物理＆スタジアム描画エンジン（全面刷新版）
// 滑らか慣性移動・本物の3Dボール弾道・立体影・守備3アクション完全実装
// =========================================================

const canvas = document.getElementById('match-canvas');
const ctx = canvas.getContext('2d');

const PITCH_W = 105;
const PITCH_H = 68;
const GOAL_W = 7.32;

let matchLoopId = null;
let currentMatchConfig = null;
let matchActive = false;

let matchState = {
  scoreHome: 0,
  scoreAway: 0,
  elapsedSec: 0,
  halfTimeTriggered: false,
  paused: false,
  cameraX: PITCH_W / 2,
  cameraY: PITCH_H / 2,
  netShakeLeft: 0,
  netShakeRight: 0,
  lastTouchTeam: 'home',
  subsRemaining: 5,
  homePossessionTime: 0,
  awayPossessionTime: 0,
  homeShots: 0,
  awayShots: 0
};

let ball = {
  x: PITCH_W / 2,
  y: PITCH_H / 2,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  spinY: 0,
  rollAngle: 0,
  isImpact: false,
  trail: [],
  owner: null,
  lastKicker: null,
  kickIgnoreTimer: 0
};

let homePlayers = [];
let awayPlayers = [];
let matchBenchPlayers = [];
let controlledPlayer = null;
let slideParticles = [];

let selectedActiveSubIdx = null;
let selectedBenchSubIdx = null;

// 入力状態
let joyVec = { x: 0, y: 0 };
let keyState = {};
let shotCharge = 0;
let isChargingShot = false;
let isPressingActive = false;
let isMatchupActive = false;

// =========================================================
// 2.5D 透視投影（奥行き台形パース＋カメラスムーズ追従）
// =========================================================
function worldToScreen(wx, wy, wz = 0) {
  const cw = canvas.width;
  const ch = canvas.height;
  const relX = wx - matchState.cameraX;
  const relY = wy - matchState.cameraY;

  // 奥に行くほど少し小さく、手前に来るほど大きくなる自然な遠近感
  const perspective = Math.max(0.68, Math.min(1.38, 1 + (relY / PITCH_H) * 0.34));
  const baseScaleX = cw / 58;
  const baseScaleY = ch / 44;

  const sx = cw / 2 + relX * baseScaleX * perspective;
  const sy = ch / 2 + relY * baseScaleY * (0.85 + perspective * 0.15) - wz * (ch / 36) * perspective;
  return { x: sx, y: sy, scale: perspective };
}

function startMatch(modeType, config) {
  currentMatchConfig = { modeType, ...config };

  document.getElementById('match-menu-screen').classList.add('hidden');
  document.getElementById('match-gameplay-screen').classList.remove('hidden');
  document.getElementById('match-banner-overlay').classList.add('hidden');
  document.getElementById('hud-mode-title').textContent = config.name;

  resizeMatchCanvas();
  window.addEventListener('resize', resizeMatchCanvas);

  matchState = {
    scoreHome: 0,
    scoreAway: 0,
    elapsedSec: 0,
    halfTimeTriggered: false,
    paused: false,
    cameraX: PITCH_W / 2,
    cameraY: PITCH_H / 2,
    netShakeLeft: 0,
    netShakeRight: 0,
    lastTouchTeam: 'home',
    subsRemaining: 5,
    homePossessionTime: 0,
    awayPossessionTime: 0,
    homeShots: 0,
    awayShots: 0
  };

  slideParticles = [];
  document.getElementById('score-home').textContent = '0';
  document.getElementById('score-away').textContent = '0';

  buildTeamsFromMySquad(config.aiLevel || 1.0);
  resetKickoff('home');
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);

  matchActive = true;
  if (matchLoopId) cancelAnimationFrame(matchLoopId);
  let lastTime = performance.now();

  const loop = (now) => {
    if (!matchActive) return;
    // フレームレート安定化（カクつき防止）
    const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    updateMatch(dt);
    renderMatch();
    matchLoopId = requestAnimationFrame(loop);
  };
  matchLoopId = requestAnimationFrame(loop);
}

function resizeMatchCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function buildTeamsFromMySquad(aiLevel) {
  homePlayers = squadData.starters.map((p, idx) => {
    const homeX = ((100 - p.y) / 100) * (PITCH_W * 0.48) + 3;
    const homeY = (p.x / 100) * (PITCH_H - 8) + 4;
    return {
      id: p.id,
      number: idx + 1,
      name: p.name,
      pos: p.pos,
      ovr: p.ovr,
      team: 'home',
      baseX: homeX,
      baseY: homeY,
      x: homeX,
      y: homeY,
      vx: 0,
      vy: 0,
      facingX: 1,
      facingY: 0,
      runCycle: Math.random() * 6,
      slideTimer: 0,
      slideVx: 0,
      slideVy: 0,
      stamina: 100,
      isSuperSub: false,
      maxSpeed: 6.4 + (p.ovr - 55) * 0.052,
      kickPower: 24 + (p.ovr - 55) * 0.28,
      isMakingRun: false,
      gkDiveTimer: 0,
      gkDiveDirY: 0
    };
  });

  matchBenchPlayers = squadData.bench.map(p => ({ ...p }));

  const cpuFormation = [
    { pos: 'GK', x: 101.8, y: 34 },
    { pos: 'RB', x: 84, y: 12 }, { pos: 'CB', x: 86, y: 26 }, { pos: 'CB', x: 86, y: 42 }, { pos: 'LB', x: 84, y: 56 },
    { pos: 'DMF', x: 74, y: 34 }, { pos: 'CMF', x: 68, y: 22 }, { pos: 'CMF', x: 68, y: 46 },
    { pos: 'RWG', x: 56, y: 12 }, { pos: 'CF', x: 54, y: 34 }, { pos: 'LWG', x: 56, y: 56 }
  ];

  const baseOvr = Math.round(74 * aiLevel);
  awayPlayers = cpuFormation.map((slot, idx) => ({
    id: `cpu-${idx}`,
    number: idx + 1,
    name: `CPU ${slot.pos}`,
    pos: slot.pos,
    ovr: baseOvr,
    team: 'away',
    baseX: slot.x,
    baseY: slot.y,
    x: slot.x,
    y: slot.y,
    vx: 0,
    vy: 0,
    facingX: -1,
    facingY: 0,
    runCycle: Math.random() * 6,
    slideTimer: 0,
    slideVx: 0,
    slideVy: 0,
    stamina: 100,
    maxSpeed: (6.1 + (baseOvr - 55) * 0.048) * Math.min(1.25, aiLevel),
    kickPower: 24 * aiLevel,
    isMakingRun: false,
    gkDiveTimer: 0,
    gkDiveDirY: 0,
    aiCooldown: 0,
    passAndGoTimer: 0,
    feintTimer: 0,
    feintDirY: 1
  }));

  controlledPlayer = homePlayers.find(p => p.pos !== 'GK') || homePlayers[0];
}

function resetKickoff(kickoffTeam) {
  ball.x = PITCH_W / 2;
  ball.y = PITCH_H / 2;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.spinY = 0;
  ball.isImpact = false;
  ball.trail = [];
  ball.owner = null;
  ball.lastKicker = null;
  ball.kickIgnoreTimer = 0;

  homePlayers.forEach(p => {
    p.x = Math.min(PITCH_W / 2 - 2, p.baseX);
    p.y = p.baseY;
    p.vx = 0;
    p.vy = 0;
    p.slideTimer = 0;
    p.gkDiveTimer = 0;
  });
  awayPlayers.forEach(p => {
    p.x = Math.max(PITCH_W / 2 + 2, p.baseX);
    p.y = p.baseY;
    p.vx = 0;
    p.vy = 0;
    p.slideTimer = 0;
    p.gkDiveTimer = 0;
    p.aiCooldown = 0.2;
    p.passAndGoTimer = 0;
    p.feintTimer = 0;
  });

  if (kickoffTeam === 'home') {
    const kicker = homePlayers.find(p => p.pos !== 'GK') || homePlayers[0];
    kicker.x = PITCH_W / 2 - 0.8;
    kicker.y = PITCH_H / 2;
    ball.owner = kicker;
    controlledPlayer = kicker;
  } else {
    const kicker = awayPlayers.find(p => p.pos === 'CF') || awayPlayers[9];
    kicker.x = PITCH_W / 2 + 0.8;
    kicker.y = PITCH_H / 2;
    ball.owner = kicker;
  }
}

function getInputVector() {
  if (Math.hypot(joyVec.x, joyVec.y) > 0.08) return joyVec;
  let kx = 0, ky = 0;
  if (keyState['ArrowLeft'] || keyState['KeyA']) kx -= 1;
  if (keyState['ArrowRight'] || keyState['KeyD']) kx += 1;
  if (keyState['ArrowUp'] || keyState['KeyW']) ky -= 1;
  if (keyState['ArrowDown'] || keyState['KeyS']) ky += 1;
  const len = Math.hypot(kx, ky);
  return len > 0 ? { x: kx / len, y: ky / len } : { x: 0, y: 0 };
}

// =========================================================
// 滑らかな加速度＆慣性移動（瞬間移動を完全排除！）
// =========================================================
function steerPlayerSmooth(p, targetVx, targetVy, dt) {
  // スライディング中は慣性で芝生を滑る
  if (p.slideTimer > 0) {
    p.slideTimer -= dt;
    p.vx = p.slideVx * (p.slideTimer / 0.36);
    p.vy = p.slideVy * (p.slideTimer / 0.36);
    p.x = Math.max(1, Math.min(PITCH_W - 1, p.x + p.vx * dt));
    p.y = Math.max(1, Math.min(PITCH_H - 1, p.y + p.vy * dt));

    // スライディング中のボール奪取判定
    if (Math.hypot(p.x - ball.x, p.y - ball.y) < 1.55 && ball.z < 1.0) {
      if (!ball.owner || ball.owner.team !== p.team) {
        ball.owner = p;
        ball.vx = 0;
        ball.vy = 0;
        if (p.team === 'home') {
          controlledPlayer = p;
          showToast('💥 ナイススライディング奪取！');
        }
      }
    }

    // 芝生パーティクル生成
    if (Math.random() < 0.7) {
      slideParticles.push({ x: p.x, y: p.y, life: 0.35 });
    }
    return;
  }

  // 加速度による滑らかな速度補間（カクつきゼロ）
  const accel = 16.0;
  const blend = Math.min(1, accel * dt);
  p.vx += (targetVx - p.vx) * blend;
  p.vy += (targetVy - p.vy) * blend;

  const spd = Math.hypot(p.vx, p.vy);
  if (spd > 0.25) {
    p.facingX = p.vx / spd;
    p.facingY = p.vy / spd;
    p.runCycle += spd * dt * 2.2;
  }

  p.x = Math.max(1, Math.min(PITCH_W - 1, p.x + p.vx * dt));
  p.y = Math.max(1, Math.min(PITCH_H - 1, p.y + p.vy * dt));
}

function movePlayerToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 0.25) {
    const slowDown = dist < 1.2 ? (dist / 1.2) : 1.0;
    steerPlayerSmooth(p, (dx / dist) * speed * slowDown, (dy / dist) * speed * slowDown, dt);
  } else {
    steerPlayerSmooth(p, 0, 0, dt);
  }
}

function updateMatch(dt) {
  if (matchState.paused) return;

  if (ball.kickIgnoreTimer > 0) ball.kickIgnoreTimer = Math.max(0, ball.kickIgnoreTimer - dt);

  matchState.netShakeLeft = Math.max(0, matchState.netShakeLeft - dt * 3);
  matchState.netShakeRight = Math.max(0, matchState.netShakeRight - dt * 3);

  slideParticles.forEach(pt => pt.life -= dt);
  slideParticles = slideParticles.filter(pt => pt.life > 0);

  if (ball.owner) {
    if (ball.owner.team === 'home') matchState.homePossessionTime += dt;
    else matchState.awayPossessionTime += dt;
  }

  matchState.elapsedSec += dt;
  const gameMin = Math.min(90, Math.floor(matchState.elapsedSec));
  document.getElementById('match-clock').textContent =
    `${gameMin < 45 ? '1st' : '2nd'} ${String(gameMin).padStart(2, '0')}:00`;

  if (gameMin >= 45 && !matchState.halfTimeTriggered) {
    matchState.halfTimeTriggered = true;
    matchState.paused = true;
    if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(true);

    selectedActiveSubIdx = null;
    selectedBenchSubIdx = null;
    document.getElementById('halftime-sub-panel').classList.add('hidden');
    document.getElementById('match-stats-panel').classList.add('hidden');

    const banner = document.getElementById('match-banner-overlay');
    document.getElementById('banner-title').textContent = `HALF TIME ${matchState.scoreHome} - ${matchState.scoreAway}`;
    document.getElementById('banner-sub').textContent = '前半終了！疲れた選手をベンチと交代できます';
    document.getElementById('banner-sub-toggle-btn').classList.remove('hidden');
    document.getElementById('banner-secondhalf-btn').classList.remove('hidden');
    document.getElementById('banner-action-btn').classList.add('hidden');
    banner.classList.remove('hidden');
    return;
  }

  if (gameMin >= 90) {
    endMatch();
    return;
  }

  // シュートゲージ
  if (isChargingShot) {
    shotCharge = Math.min(1, shotCharge + dt * 1.75);
    const fillEl = document.getElementById('shot-gauge-fill');
    fillEl.style.width = `${shotCharge * 100}%`;
    fillEl.style.background = shotCharge >= 0.85
      ? 'linear-gradient(90deg, #e879f9, #c026d3)'
      : 'linear-gradient(90deg, #22c55e, #facc15, #ef4444)';
  }

  // 味方がボールを持った瞬間にカーソル自動同期
  if (ball.owner && ball.owner.team === 'home' && controlledPlayer !== ball.owner) {
    controlledPlayer = ball.owner;
    isPressingActive = false;
    isMatchupActive = false;
  }

  // 操作選手の移動（守備プレス長押し時は自動でボールへダッシュ寄せ！）
  if (controlledPlayer) {
    const weAreDefending = !ball.owner || ball.owner.team !== 'home';
    if (weAreDefending && isPressingActive) {
      // 【プレスボタン長押し】ボールへ向かって猛ダッシュ寄せ！
      const dx = ball.x - controlledPlayer.x;
      const dy = ball.y - controlledPlayer.y;
      const d = Math.max(0.1, Math.hypot(dx, dy));
      const pressSpd = controlledPlayer.maxSpeed * 1.12;
      steerPlayerSmooth(controlledPlayer, (dx / d) * pressSpd, (dy / d) * pressSpd, dt);
    } else {
      const moveInput = getInputVector();
      const mag = Math.hypot(moveInput.x, moveInput.y);
      if (mag > 0.08) {
        const staminaPenalty = controlledPlayer.stamina < 25 ? 0.86 : 1.0;
        const superSubBonus = controlledPlayer.isSuperSub ? 1.08 : 1.0;
        const modeMult = (weAreDefending && isMatchupActive) ? 0.82 : (ball.owner === controlledPlayer ? 0.96 : 1.06);
        const spd = controlledPlayer.maxSpeed * staminaPenalty * superSubBonus * modeMult * Math.min(1, mag);
        steerPlayerSmooth(controlledPlayer, (moveInput.x / mag) * spd, (moveInput.y / mag) * spd, dt);
        controlledPlayer.stamina = Math.max(10, controlledPlayer.stamina - dt * 0.55);
      } else {
        steerPlayerSmooth(controlledPlayer, 0, 0, dt);
      }
    }
  }

  homePlayers.forEach(p => {
    if (p !== controlledPlayer && p.pos !== 'GK') {
      p.stamina = Math.max(15, p.stamina - dt * 0.3);
    }
  });

  TacticalAI.updateSmartHomeAI(dt);
  TacticalAI.updateLegendAwayAI(dt, currentMatchConfig.aiLevel || 1.0);

  updateBallPhysics(dt);

  // カメラを滑らかに追従（先読みオフセット付き）
  const lookAheadX = ball.x + ball.vx * 0.12;
  const lookAheadY = ball.y + ball.vy * 0.12;
  const camLerp = 1 - Math.exp(-6.5 * dt);
  matchState.cameraX += (lookAheadX - matchState.cameraX) * camLerp;
  matchState.cameraY += (lookAheadY - matchState.cameraY) * camLerp;

  updatePadLabels();
}

// ハーフタイム交代
function toggleHalfTimeSubPanel() {
  const panel = document.getElementById('halftime-sub-panel');
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) renderHalfTimeSubUI();
}

function renderHalfTimeSubUI() {
  document.getElementById('sub-remain-count').textContent = matchState.subsRemaining;
  document.getElementById('sub-active-list').innerHTML = homePlayers.map((p, idx) => `
    <div class="sub-item ${selectedActiveSubIdx === idx ? 'selected' : ''}" onclick="selectHalfTimeActive(${idx})">
      <span><strong>${p.pos}</strong> ${p.name} (OVR ${p.ovr})</span>
      <span style="color:${p.stamina < 55 ? '#f87171' : '#4ade80'};font-weight:900;">体力 ${Math.round(p.stamina)}%</span>
    </div>
  `).join('');
  document.getElementById('sub-bench-list').innerHTML = matchBenchPlayers.map((p, idx) => `
    <div class="sub-item ${selectedBenchSubIdx === idx ? 'selected' : ''}" onclick="selectHalfTimeBench(${idx})">
      <span><strong>${p.pos}</strong> ${p.name} (OVR ${p.ovr})</span>
      <span style="color:#facc15;font-weight:900;">FRESH 100%</span>
    </div>
  `).join('');
}

function selectHalfTimeActive(idx) { selectedActiveSubIdx = idx; tryExecuteHalfTimeSub(); renderHalfTimeSubUI(); }
function selectHalfTimeBench(idx) { selectedBenchSubIdx = idx; tryExecuteHalfTimeSub(); renderHalfTimeSubUI(); }

function tryExecuteHalfTimeSub() {
  if (selectedActiveSubIdx === null || selectedBenchSubIdx === null) return;
  if (matchState.subsRemaining <= 0) {
    showToast('⚠️ 交代枠（5人）を使い切っています！');
    selectedActiveSubIdx = null; selectedBenchSubIdx = null;
    return;
  }
  const outPlayer = homePlayers[selectedActiveSubIdx];
  const inRaw = matchBenchPlayers[selectedBenchSubIdx];
  const inPlayer = {
    id: inRaw.id, number: outPlayer.number, name: inRaw.name, pos: outPlayer.pos, ovr: inRaw.ovr, team: 'home',
    baseX: outPlayer.baseX, baseY: outPlayer.baseY, x: outPlayer.baseX, y: outPlayer.baseY,
    vx: 0, vy: 0, facingX: 1, facingY: 0, runCycle: 0, slideTimer: 0, slideVx: 0, slideVy: 0,
    stamina: 100, isSuperSub: true,
    maxSpeed: (6.4 + (inRaw.ovr - 55) * 0.052) * 1.08,
    kickPower: (24 + (inRaw.ovr - 55) * 0.28) * 1.08,
    isMakingRun: false, gkDiveTimer: 0, gkDiveDirY: 0
  };
  homePlayers[selectedActiveSubIdx] = inPlayer;
  matchBenchPlayers.splice(selectedBenchSubIdx, 1);
  matchState.subsRemaining--;
  selectedActiveSubIdx = null; selectedBenchSubIdx = null;
  showToast(`🔄 IN: ${inPlayer.name}（スーパーサブ発動！）`);
}

function startSecondHalf() {
  document.getElementById('match-banner-overlay').classList.add('hidden');
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');
  document.getElementById('banner-sub-toggle-btn').classList.add('hidden');
  document.getElementById('halftime-sub-panel').classList.add('hidden');
  resetKickoff('away');
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);
  matchState.paused = false;
}

function getClosestPlayer(list, x, y) {
  let best = list[0];
  let bestDist = Infinity;
  list.forEach(p => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestDist) { bestDist = d; best = p; }
  });
  return best;
}

function getOffsideLineX(defendingTeam) {
  const defenders = defendingTeam === 'away' ? awayPlayers : homePlayers;
  const sortedX = defenders.map(p => p.x).sort((a, b) => defendingTeam === 'away' ? b - a : a - b);
  return sortedX[1] !== undefined ? sortedX[1] : (defendingTeam === 'away' ? PITCH_W - 10 : 10);
}

// =========================================================
// 本物の3Dボール物理（放物線・バウンド・回転・マッチアップインターセプト）
// =========================================================
function updateBallPhysics(dt) {
  if (ball.owner) {
    matchState.lastTouchTeam = ball.owner.team;
    ball.trail = [];
    ball.isImpact = false;

    const dirX = ball.owner.facingX || (ball.owner.team === 'home' ? 1 : -1);
    const dirY = ball.owner.facingY || 0;
    const ownerSpeed = Math.hypot(ball.owner.vx, ball.owner.vy);
    const dribbleBob = Math.abs(Math.sin(ball.owner.runCycle)) * 0.25;

    ball.x = ball.owner.x + dirX * (0.58 + dribbleBob);
    ball.y = ball.owner.y + dirY * (0.58 + dribbleBob);
    ball.z = 0;
    ball.rollAngle += ownerSpeed * dt * 3;

    // 相手選手によるボール奪取判定
    const opponents = ball.owner.team === 'home' ? awayPlayers : homePlayers;
    opponents.forEach(opp => {
      if (opp.pos === 'GK' || opp.slideTimer > 0) return;
      if (ball.owner && ball.owner.feintTimer > 0) return;
      const isHomeMatchup = (opp.team === 'home' && opp === controlledPlayer && isMatchupActive);
      const reach = isHomeMatchup ? 1.55 : 1.05;
      const stealChance = isHomeMatchup ? 0.28 : 0.08;
      if (Math.hypot(opp.x - ball.x, opp.y - ball.y) < reach && Math.random() < stealChance) {
        ball.owner = opp;
        if (opp.team === 'home') controlledPlayer = opp;
      }
    });
    return;
  }

  // 軌跡エフェクト
  const horizSpeed = Math.hypot(ball.vx, ball.vy);
  if (ball.isImpact || horizSpeed > 19 || ball.z > 0.4) {
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    if (ball.trail.length > 12) ball.trail.shift();
  } else if (ball.trail.length > 0) {
    ball.trail.shift();
  }

  // マグヌス効果（カーブ）
  ball.vy += ball.spinY * dt * 6.5;
  ball.spinY *= Math.pow(0.55, dt);

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  ball.rollAngle += horizSpeed * dt * 2.5;

  // 重力とリアルバウンド物理
  if (ball.z > 0 || ball.vz > 0) {
    ball.vz -= 22.0 * dt; // 自然な重力加速度
    // 空気抵抗
    ball.vx *= Math.pow(0.86, dt);
    ball.vy *= Math.pow(0.86, dt);

    if (ball.z <= 0) {
      ball.z = 0;
      if (Math.abs(ball.vz) > 2.2) {
        // 芝生でバウンド！
        ball.vz = -ball.vz * 0.52;
        ball.vx *= 0.85;
        ball.vy *= 0.85;
      } else {
        ball.vz = 0;
      }
    }
  } else {
    // 芝生の上を転がる摩擦減速
    ball.z = 0;
    ball.vz = 0;
    ball.vx *= Math.pow(0.42, dt);
    ball.vy *= Math.pow(0.42, dt);
    if (horizSpeed < 15) ball.isImpact = false;
  }

  const goalTop = PITCH_H / 2 - GOAL_W / 2;
  const goalBottom = PITCH_H / 2 + GOAL_W / 2;

  // 右ゴール判定
  if (ball.x >= PITCH_W) {
    if (Math.abs(ball.y - goalTop) < 0.45 || Math.abs(ball.y - goalBottom) < 0.45) {
      ball.x = PITCH_W - 0.5;
      ball.vx *= -0.65;
      ball.vy += (Math.random() - 0.5) * 10;
      if (typeof StadiumSound !== 'undefined') StadiumSound.playPostHit();
      showToast('💥 POST!! 惜しくもポスト直撃！');
      return;
    }
    if (ball.y > goalTop && ball.y < goalBottom && ball.z < 2.65) {
      matchState.netShakeRight = 1.0;
      handleGoal('home');
      return;
    }
    triggerEndlineSetPiece('right');
    return;
  }

  // 左ゴール判定
  if (ball.x <= 0) {
    if (Math.abs(ball.y - goalTop) < 0.45 || Math.abs(ball.y - goalBottom) < 0.45) {
      ball.x = 0.5;
      ball.vx *= -0.65;
      if (typeof StadiumSound !== 'undefined') StadiumSound.playPostHit();
      showToast('💥 POST!! 危ない！ポストに救われた！');
      return;
    }
    if (ball.y > goalTop && ball.y < goalBottom && ball.z < 2.65) {
      matchState.netShakeLeft = 1.0;
      handleGoal('away');
      return;
    }
    triggerEndlineSetPiece('left');
    return;
  }

  if (ball.y <= 0 || ball.y >= PITCH_H) {
    triggerThrowIn(ball.x, ball.y <= 0 ? 0.5 : PITCH_H - 0.5);
    return;
  }

  // トラップ＆マッチアップ自動インターセプト判定
  if (ball.z < 2.2) {
    const all = [...homePlayers, ...awayPlayers];
    for (const p of all) {
      if (p === ball.lastKicker && ball.kickIgnoreTimer > 0) continue;

      const isMatchupInterceptor = (p.team === 'home' && p === controlledPlayer && isMatchupActive);
      const reach = p.pos === 'GK'
        ? (p.gkDiveTimer > 0 ? 2.15 : 1.45)
        : (isMatchupInterceptor ? 2.15 : 1.1);

      if (Math.hypot(p.x - ball.x, p.y - ball.y) < reach) {
        if (p.pos === 'GK' && horizSpeed > 22 && Math.random() < 0.48) {
          ball.vx *= -0.35;
          ball.vy += (Math.random() - 0.5) * 14;
          ball.vz = 3.2;
          ball.isImpact = false;
          ball.lastKicker = p;
          ball.kickIgnoreTimer = 0.2;
          if (typeof StadiumSound !== 'undefined') StadiumSound.playKick(false);
          showToast('🧤 SUPER SAVE!! GKが弾き出した！');
          return;
        }
        ball.owner = p;
        ball.vx = 0;
        ball.vy = 0;
        ball.vz = 0;
        ball.spinY = 0;
        ball.isImpact = false;
        if (p.team === 'home') {
          controlledPlayer = p;
          if (isMatchupInterceptor) showToast('🛡️ マッチアップでパスカット！');
        }
        break;
      }
    }
  }
}

function triggerThrowIn(tx, ty) {
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);
  const throwTeam = matchState.lastTouchTeam === 'home' ? 'away' : 'home';
  const list = throwTeam === 'home' ? homePlayers : awayPlayers;
  const thrower = getClosestPlayer(list.filter(p => p.pos !== 'GK'), tx, ty);
  thrower.x = Math.max(2, Math.min(PITCH_W - 2, tx));
  thrower.y = ty;
  thrower.vx = 0; thrower.vy = 0;
  ball.x = thrower.x; ball.y = thrower.y;
  ball.z = 0; ball.vx = 0; ball.vy = 0; ball.vz = 0;
  ball.owner = thrower;
  if (throwTeam === 'home') controlledPlayer = thrower;
  showToast(`🚩 THROW IN（${throwTeam === 'home' ? 'MYC' : 'CPU'}ボール）`);
}

function triggerEndlineSetPiece(side) {
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);
  if (side === 'right') {
    if (matchState.lastTouchTeam === 'home') {
      const gk = awayPlayers.find(p => p.pos === 'GK');
      gk.x = PITCH_W - 5.5; gk.y = PITCH_H / 2;
      ball.owner = gk;
      showToast('🥅 GOAL KICK（CPU）');
    } else {
      const kicker = homePlayers.find(p => ['LWG', 'RWG', 'OMF', 'CMF'].includes(p.pos)) || homePlayers[0];
      kicker.x = PITCH_W - 1; kicker.y = ball.y < PITCH_H / 2 ? 1 : PITCH_H - 1;
      ball.owner = kicker; controlledPlayer = kicker;
      showToast('🚩 CORNER KICK（MYCチャンス！）');
    }
  } else {
    if (matchState.lastTouchTeam === 'away') {
      const gk = homePlayers.find(p => p.pos === 'GK');
      gk.x = 5.5; gk.y = PITCH_H / 2;
      ball.owner = gk; controlledPlayer = gk;
      showToast('🥅 GOAL KICK（MYC）');
    } else {
      const kicker = awayPlayers.find(p => p.pos !== 'GK');
      kicker.x = 1; kicker.y = ball.y < PITCH_H / 2 ? 1 : PITCH_H - 1;
      ball.owner = kicker;
      showToast('🚩 CORNER KICK（CPU）');
    }
  }
  ball.x = ball.owner.x; ball.y = ball.owner.y;
  ball.z = 0; ball.vx = 0; ball.vy = 0; ball.vz = 0;
}

function kickBallToward(kicker, tx, ty, speed, loftVz = 0, spinY = 0, isImpact = false) {
  const dx = tx - ball.x;
  const dy = ty - ball.y;
  const dist = Math.max(0.1, Math.hypot(dx, dy));

  ball.owner = null;
  ball.lastKicker = kicker;
  ball.kickIgnoreTimer = 0.24;

  ball.vx = (dx / dist) * speed;
  ball.vy = (dy / dist) * speed;
  ball.vz = loftVz;
  ball.spinY = spinY;
  ball.isImpact = isImpact;
  matchState.lastTouchTeam = kicker.team;

  if ((kicker.team === 'home' && tx > PITCH_W - 5) || (kicker.team === 'away' && tx < 5)) {
    if (kicker.team === 'home') matchState.homeShots++;
    else matchState.awayShots++;
  }

  if (typeof StadiumSound !== 'undefined') StadiumSound.playKick(isImpact);
}

// =========================================================
// 攻撃＆守備ボタン処理（瞬間移動なし・明確な役割）
// =========================================================
function executePadAction(actionType) {
  if (!matchActive || matchState.paused) return;

  const canKickHome = (ball.owner && ball.owner.team === 'home') ||
    (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.y - ball.y) < 1.8);

  if (canKickHome) {
    const passer = (ball.owner && ball.owner.team === 'home') ? ball.owner : controlledPlayer;
    const input = getInputVector();
    const aimX = Math.hypot(input.x, input.y) > 0.1 ? input.x : (passer.facingX || 1);
    const aimY = Math.hypot(input.x, input.y) > 0.1 ? input.y : (passer.facingY || 0);

    if (actionType === 'pass' || actionType === 'through' || actionType === 'loft') {
      let bestTarget = null;
      let bestScore = -Infinity;
      homePlayers.forEach(mate => {
        if (mate === passer) return;
        const dx = mate.x - passer.x;
        const dy = mate.y - passer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2.5 || dist > 62) return;
        const dot = (dx * aimX + dy * aimY) / dist;
        const bonus = (actionType === 'through' && mate.isMakingRun) ? 16 : 0;
        const score = dot * 42 - dist * 0.28 + bonus;
        if (score > bestScore) { bestScore = score; bestTarget = mate; }
      });

      const offsideLine = getOffsideLineX('away');
      if (bestTarget && bestTarget.x > PITCH_W / 2 && bestTarget.x > offsideLine + 0.8 && bestTarget.x > passer.x + 1) {
        if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);
        showToast('🚩 OFFSIDE!! 抜け出しが早すぎた！');
        const def = getClosestPlayer(awayPlayers.filter(p => p.pos !== 'GK'), bestTarget.x, bestTarget.y);
        def.x = bestTarget.x; def.y = bestTarget.y;
        ball.x = def.x; ball.y = def.y; ball.owner = def;
        return;
      }

      const tx = bestTarget ? bestTarget.x + (actionType === 'through' ? 7.5 : 0) : passer.x + aimX * 20;
      const ty = bestTarget ? bestTarget.y : passer.y + aimY * 20;
      const spd = actionType === 'through' ? 25 : 22.5;
      const vz = actionType === 'loft' ? 8.2 : 0;
      kickBallToward(passer, tx, ty, spd, vz, 0, false);

      if (bestTarget) controlledPlayer = bestTarget;
    }
    return;
  }

  // 【守備時アクション】
  if (actionType === 'pass') {
    // 下ボタン：一番ボールに近い味方へカーソル切替
    controlledPlayer = getClosestPlayer(homePlayers.filter(p => p.pos !== 'GK'), ball.x, ball.y);
  } else if (actionType === 'shoot') {
    // 左ボタン：滑らかに芝生を滑る本物のスライディングタックル（瞬間移動廃止！）
    if (controlledPlayer && controlledPlayer.slideTimer <= 0) {
      const dx = ball.x - controlledPlayer.x;
      const dy = ball.y - controlledPlayer.y;
      const d = Math.max(0.1, Math.hypot(dx, dy));
      controlledPlayer.slideTimer = 0.36;
      controlledPlayer.slideVx = (dx / d) * 13.5;
      controlledPlayer.slideVy = (dy / d) * 13.5;
      controlledPlayer.facingX = dx / d;
      controlledPlayer.facingY = dy / d;
    }
  }
}

function fireHomeShot(chargeRatio) {
  const shooter = (ball.owner && ball.owner.team === 'home')
    ? ball.owner
    : ((!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.y - ball.y) < 2.2) ? controlledPlayer : null);

  if (!shooter) return;

  const isImpact = chargeRatio >= 0.85;
  const power = shooter.kickPower * (isImpact ? 1.48 : (0.95 + chargeRatio * 0.45));

  const input = getInputVector();
  const clampedAimOffset = Math.max(-3.1, Math.min(3.1, input.y * 3.1));
  const targetGoalY = PITCH_H / 2 + clampedAimOffset;
  const loftVz = isImpact ? 1.4 : Math.min(2.6, 1.2 + chargeRatio * 1.4);
  const curveSpin = -input.y * 1.4;

  kickBallToward(shooter, PITCH_W + 1.5, targetGoalY, power, loftVz, curveSpin, isImpact);
}

function updatePadLabels() {
  const isAttacking = (ball.owner && ball.owner.team === 'home') ||
    (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.y - ball.y) < 1.8);
  document.getElementById('btn-pad-top').textContent = isAttacking ? 'スルー' : 'プレス';
  document.getElementById('btn-pad-left').textContent = isAttacking ? 'シュート' : 'スライ';
  document.getElementById('btn-pad-right').textContent = isAttacking ? 'フライ' : 'マッチ';
  document.getElementById('btn-pad-bottom').textContent = isAttacking ? 'パス' : '切替';
}

function handleGoal(scoringTeam) {
  matchState.paused = true;
  if (typeof StadiumSound !== 'undefined') StadiumSound.playGoalCheer();

  if (scoringTeam === 'home') matchState.scoreHome++;
  else matchState.scoreAway++;

  document.getElementById('score-home').textContent = matchState.scoreHome;
  document.getElementById('score-away').textContent = matchState.scoreAway;

  const banner = document.getElementById('match-banner-overlay');
  document.getElementById('banner-title').textContent = 'GOAL!!';
  document.getElementById('banner-sub').textContent =
    scoringTeam === 'home' ? 'MY DREAM CLUB 鮮烈ゴール！' : 'CPU レジェンドAIの鮮やかな崩し！';
  document.getElementById('match-stats-panel').classList.add('hidden');
  document.getElementById('halftime-sub-panel').classList.add('hidden');
  document.getElementById('banner-sub-toggle-btn').classList.add('hidden');
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');
  document.getElementById('banner-action-btn').classList.add('hidden');
  banner.classList.remove('hidden');

  setTimeout(() => {
    banner.classList.add('hidden');
    resetKickoff(scoringTeam === 'home' ? 'away' : 'home');
    matchState.paused = false;
  }, 1800);
}

function endMatch() {
  matchState.paused = true;
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(true);

  const won = matchState.scoreHome > matchState.scoreAway;
  const draw = matchState.scoreHome === matchState.scoreAway;
  let rewardMsg = '試合終了！';

  if (currentMatchConfig.modeType === 'league') {
    if (won) {
      leagueState.wins++;
      userWallet.gp += 15000;
      if (leagueState.wins >= 3 && leagueState.division > 1) {
        leagueState.division--;
        leagueState.wins = 0;
        userWallet.gp += 50000;
        rewardMsg = `🎉 昇格決定！DIVISION ${leagueState.division} へ！ (+65,000 GP)`;
      } else {
        rewardMsg = `勝利！(+15,000 GP) 昇格まであと ${3 - leagueState.wins}勝`;
      }
    } else if (draw) {
      leagueState.draws++;
      userWallet.gp += 5000;
      rewardMsg = '引き分け（勝点1 / +5,000 GP）';
    } else {
      leagueState.losses++;
      userWallet.gp += 2000;
      rewardMsg = '敗戦... (+2,000 GP)';
    }
  } else if (currentMatchConfig.modeType === 'event') {
    if (won) {
      const stage = eventState.stages.find(s => s.id === currentMatchConfig.stageId);
      if (stage && !stage.cleared) {
        stage.cleared = true;
        userWallet.coin += stage.coinReward;
        userWallet.gp += 10000;
        rewardMsg = `🪙 イベント制覇！超希少 +${stage.coinReward} COIN ＆ +10,000 GP獲得！`;
      }
    } else {
      rewardMsg = 'イベント敗退... 勝利して希少コインを掴み取れ！';
    }
  } else {
    rewardMsg = 'フリー戦終了（戦績・報酬変動なし）';
  }

  saveState();

  const totalPoss = Math.max(0.1, matchState.homePossessionTime + matchState.awayPossessionTime);
  const homePossPct = Math.round((matchState.homePossessionTime / totalPoss) * 100);
  const awayPossPct = 100 - homePossPct;

  document.getElementById('stat-possession').textContent = `${homePossPct}% - ${awayPossPct}%`;
  document.getElementById('stat-shots').textContent = `${matchState.homeShots} - ${matchState.awayShots}`;
  document.getElementById('match-stats-panel').classList.remove('hidden');
  document.getElementById('halftime-sub-panel').classList.add('hidden');
  document.getElementById('banner-sub-toggle-btn').classList.add('hidden');
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');

  const banner = document.getElementById('match-banner-overlay');
  document.getElementById('banner-title').textContent = `FULL TIME ${matchState.scoreHome} - ${matchState.scoreAway}`;
  document.getElementById('banner-sub').textContent = rewardMsg;
  document.getElementById('banner-action-btn').classList.remove('hidden');
  banner.classList.remove('hidden');
}

function finishMatchAndReturn() {
  matchActive = false;
  document.getElementById('match-gameplay-screen').classList.add('hidden');
  openMatchMenu();
}

function abortMatch() {
  matchActive = false;
  document.getElementById('match-gameplay-screen').classList.add('hidden');
  openMatchMenu();
}

// =========================================================
// 高精細 2.5D スタジアム＆立体選手レンダラー
// =========================================================
function renderMatch() {
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  // スタジアム全体の照明グラデーション背景（観客席・暗部演出）
  const bgGrad = ctx.createRadialGradient(cw / 2, ch * 0.45, cw * 0.1, cw / 2, ch * 0.5, cw * 0.75);
  bgGrad.addColorStop(0, '#065f46');
  bgGrad.addColorStop(0.65, '#022c22');
  bgGrad.addColorStop(1, '#020617');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, cw, ch);

  // スタジアム外の看板＆タータン囲い
  const outerTL = worldToScreen(-3, -3);
  const outerTR = worldToScreen(PITCH_W + 3, -3);
  const outerBR = worldToScreen(PITCH_W + 3, PITCH_H + 3);
  const outerBL = worldToScreen(-3, PITCH_H + 3);
  ctx.fillStyle = '#064e3b';
  ctx.beginPath();
  ctx.moveTo(outerTL.x, outerTL.y); ctx.lineTo(outerTR.x, outerTR.y);
  ctx.lineTo(outerBR.x, outerBR.y); ctx.lineTo(outerBL.x, outerBL.y);
  ctx.closePath();
  ctx.fill();

  // 芝生ストライプ（光沢感ある2色＋ナイター照明ハイライト）
  const stripeW = PITCH_W / 18;
  for (let i = 0; i < 18; i++) {
    const p1 = worldToScreen(i * stripeW, 0);
    const p2 = worldToScreen((i + 1) * stripeW, 0);
    const p3 = worldToScreen((i + 1) * stripeW, PITCH_H);
    const p4 = worldToScreen(i * stripeW, PITCH_H);

    ctx.fillStyle = i % 2 === 0 ? '#16a34a' : '#15803d';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fill();
  }

  // スタジアム中央のナイター照明スポット光
  const centerScreen = worldToScreen(PITCH_W / 2, PITCH_H / 2);
  const spotGrad = ctx.createRadialGradient(centerScreen.x, centerScreen.y, 20, centerScreen.x, centerScreen.y, cw * 0.55);
  spotGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = spotGrad;
  ctx.fillRect(0, 0, cw, ch);

  drawPitchLines();
  drawGoal3D(0, matchState.netShakeLeft);
  drawGoal3D(PITCH_W, matchState.netShakeRight);

  // 芝生スライディング土煙パーティクル
  slideParticles.forEach(pt => {
    const sp = worldToScreen(pt.x, pt.y, 0);
    ctx.fillStyle = `rgba(220, 252, 231, ${pt.life * 1.5})`;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 3.5 * sp.scale, 0, Math.PI * 2);
    ctx.fill();
  });

  // 守備プレス時のターゲットガイドライン
  if (controlledPlayer && isPressingActive && (!ball.owner || ball.owner.team !== 'home')) {
    const p1 = worldToScreen(controlledPlayer.x, controlledPlayer.y, 0);
    const p2 = worldToScreen(ball.x, ball.y, 0);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 奥行きY座標ソート（手前の選手・ボールが奥の選手を自然に隠す）
  const renderList = [
    ...homePlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    ...awayPlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    { type: 'ball', data: ball, y: ball.y }
  ].sort((a, b) => a.y - b.y);

  renderList.forEach(item => {
    if (item.type === 'player') drawPlayer3D(item.data);
    else drawBall3D();
  });

  drawMiniRadar();
}

function drawPitchLines() {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2;

  const drawSeg = (x1, y1, x2, y2) => {
    const a = worldToScreen(x1, y1);
    const b = worldToScreen(x2, y2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  drawSeg(0, 0, PITCH_W, 0); drawSeg(PITCH_W, 0, PITCH_W, PITCH_H);
  drawSeg(PITCH_W, PITCH_H, 0, PITCH_H); drawSeg(0, PITCH_H, 0, 0);
  drawSeg(PITCH_W / 2, 0, PITCH_W / 2, PITCH_H);

  // ペナルティエリア＆ゴールエリア
  const paTop = (PITCH_H - 40.3) / 2;
  const paBot = (PITCH_H + 40.3) / 2;
  drawSeg(0, paTop, 16.5, paTop); drawSeg(16.5, paTop, 16.5, paBot); drawSeg(16.5, paBot, 0, paBot);
  drawSeg(PITCH_W, paTop, PITCH_W - 16.5, paTop); drawSeg(PITCH_W - 16.5, paTop, PITCH_W - 16.5, paBot); drawSeg(PITCH_W - 16.5, paBot, PITCH_W, paBot);

  const gaTop = (PITCH_H - 18.3) / 2;
  const gaBot = (PITCH_H + 18.3) / 2;
  drawSeg(0, gaTop, 5.5, gaTop); drawSeg(5.5, gaTop, 5.5, gaBot); drawSeg(5.5, gaBot, 0, gaBot);
  drawSeg(PITCH_W, gaTop, PITCH_W - 5.5, gaTop); drawSeg(PITCH_W - 5.5, gaTop, PITCH_W - 5.5, gaBot); drawSeg(PITCH_W - 5.5, gaBot, PITCH_W, gaBot);

  // センターサークル
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2; a += 0.12) {
    const pt = worldToScreen(PITCH_W / 2 + Math.cos(a) * 9.15, PITCH_H / 2 + Math.sin(a) * 9.15);
    if (a === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
}

function drawGoal3D(gx, netShake) {
  const topY = PITCH_H / 2 - GOAL_W / 2;
  const botY = PITCH_H / 2 + GOAL_W / 2;
  const netDepth = gx === 0 ? -2.4 - Math.sin(netShake * 25) * 0.9 : 2.4 + Math.sin(netShake * 25) * 0.9;

  const b1 = worldToScreen(gx, topY, 0);
  const b2 = worldToScreen(gx, botY, 0);
  const t1 = worldToScreen(gx, topY, 2.44);
  const t2 = worldToScreen(gx, botY, 2.44);
  const nb1 = worldToScreen(gx + netDepth, topY, 0);
  const nb2 = worldToScreen(gx + netDepth, botY, 0);

  // ゴールネットの影と網目
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.beginPath();
  ctx.moveTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.lineTo(nb2.x, nb2.y); ctx.lineTo(nb1.x, nb1.y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 4; i++) {
    const ratio = i / 5;
    ctx.beginPath();
    ctx.moveTo(t1.x + (t2.x - t1.x) * ratio, t1.y + (t2.y - t1.y) * ratio);
    ctx.lineTo(nb1.x + (nb2.x - nb1.x) * ratio, nb1.y + (nb2.y - nb1.y) * ratio);
    ctx.stroke();
  }

  // 立体ゴールポスト＆クロスバー
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(b1.x, b1.y); ctx.lineTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.lineTo(b2.x, b2.y);
  ctx.stroke();
}

// =========================================================
// 立体3D感・ドロップシャドウ・走る足モーション付き選手描画
// =========================================================
function drawPlayer3D(p) {
  const isSliding = p.slideTimer > 0;
  const foot = worldToScreen(p.x, p.y, 0);
  const head = worldToScreen(p.x, p.y, isSliding ? 0.55 : 1.82);
  const s = foot.scale;

  // 1. 濃淡グラデーション付きのリアルな接地ドロップシャドウ
  const shadowGrad = ctx.createRadialGradient(
    foot.x + 3 * s, foot.y + 1.5 * s, 1,
    foot.x + 3 * s, foot.y + 1.5 * s, (isSliding ? 14 : 9.5) * s
  );
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(foot.x + 3 * s, foot.y + 1.5 * s, (isSliding ? 14 : 9.5) * s, 4.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. 操作カーソル＆マッチアップリング
  if (p === controlledPlayer) {
    const ringColor = isMatchupActive ? '#38bdf8' : (isPressingActive ? '#f97316' : ((isChargingShot && shotCharge >= 0.85) ? '#e879f9' : '#facc15'));
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = isMatchupActive ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.ellipse(foot.x, foot.y, (isMatchupActive ? 13 : 10.5) * s, (isMatchupActive ? 6.5 : 5.2) * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 裏抜けアイコン
  if (p.isMakingRun) {
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.moveTo(head.x, head.y - 7 * s);
    ctx.lineTo(head.x - 3.5 * s, head.y - 12 * s);
    ctx.lineTo(head.x + 3.5 * s, head.y - 12 * s);
    ctx.closePath();
    ctx.fill();
  }

  const bodyH = Math.max(11, foot.y - head.y);
  const legSwing = Math.sin(p.runCycle) * 3.5 * s;

  // 3. 両足（走るアニメーション）
  ctx.strokeStyle = p.team === 'home' ? '#0f172a' : '#450a0a';
  ctx.lineWidth = Math.max(2, 2.6 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(foot.x - 1.8 * s, foot.y - bodyH * 0.28);
  ctx.lineTo(foot.x - 2.2 * s + legSwing, foot.y);
  ctx.moveTo(foot.x + 1.8 * s, foot.y - bodyH * 0.28);
  ctx.lineTo(foot.x + 2.2 * s - legSwing, foot.y);
  ctx.stroke();

  // 4. 立体ユニフォーム胴体（左右グラデーション陰影＋肩丸み）
  const jerseyW = Math.max(7, 8.8 * s);
  const jerseyH = bodyH * 0.5;
  const jTop = head.y + bodyH * 0.25;
  const jGrad = ctx.createLinearGradient(foot.x - jerseyW / 2, jTop, foot.x + jerseyW / 2, jTop);
  if (p.pos === 'GK') {
    jGrad.addColorStop(0, '#eab308');
    jGrad.addColorStop(1, '#a16207');
  } else if (p.team === 'home') {
    jGrad.addColorStop(0, '#38bdf8');
    jGrad.addColorStop(0.5, '#0284c7');
    jGrad.addColorStop(1, '#0369a1');
  } else {
    jGrad.addColorStop(0, '#f87171');
    jGrad.addColorStop(0.5, '#dc2626');
    jGrad.addColorStop(1, '#991b1b');
  }

  ctx.fillStyle = jGrad;
  ctx.beginPath();
  ctx.roundRect(foot.x - jerseyW / 2, jTop, jerseyW, jerseyH, 3 * s);
  ctx.fill();

  // 5. 立体頭部（髪型＋肌ハイライト）
  const headR = Math.max(3, 3.6 * s);
  const headY = head.y + bodyH * 0.14;
  ctx.fillStyle = '#fcd34d';
  ctx.beginPath();
  ctx.arc(foot.x, headY, headR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(foot.x, headY - headR * 0.25, headR * 0.95, Math.PI, Math.PI * 2);
  ctx.fill();

  // 6. 超極小ネームプレート＆スタミナバー
  if (p.team === 'home') {
    ctx.font = `bold ${Math.max(8, Math.round(9 * s))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = p === controlledPlayer ? '#fef08a' : 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(p.name, foot.x, foot.y + 10.5 * s);

    const barW = 20 * s;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(foot.x - barW / 2, foot.y + 12.5 * s, barW, 2.2);
    ctx.fillStyle = p.stamina < 30 ? '#ef4444' : '#4ade80';
    ctx.fillRect(foot.x - barW / 2, foot.y + 12.5 * s, barW * (p.stamina / 100), 2.2);
  }
}

// =========================================================
// 3D高さに応じた影縮小＆ハイライト付き立体ボール描画
// =========================================================
function drawBall3D() {
  if (ball.trail.length > 1) {
    for (let i = 0; i < ball.trail.length - 1; i++) {
      const a = worldToScreen(ball.trail[i].x, ball.trail[i].y, ball.trail[i].z);
      const b = worldToScreen(ball.trail[i + 1].x, ball.trail[i + 1].y, ball.trail[i + 1].z);
      ctx.strokeStyle = ball.isImpact
        ? `rgba(232, 121, 249, ${(i + 1) / ball.trail.length})`
        : `rgba(255, 255, 255, ${(i + 1) / ball.trail.length * 0.45})`;
      ctx.lineWidth = ball.isImpact ? 4.5 : 2.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  const shadow = worldToScreen(ball.x, ball.y, 0);
  const pos = worldToScreen(ball.x, ball.y, ball.z);
  const s = pos.scale;

  // ボールが高いほど影が小さく薄くなる3D遠近表現
  const heightFactor = Math.max(0.35, 1 - ball.z * 0.08);
  ctx.fillStyle = `rgba(0, 0, 0, ${0.52 * heightFactor})`;
  ctx.beginPath();
  ctx.ellipse(shadow.x + 2 * s, shadow.y + 1 * s, 5.2 * s * heightFactor, 2.6 * s * heightFactor, 0, 0, Math.PI * 2);
  ctx.fill();

  // 立体球体グラデーション
  const r = Math.max(3.2, 4.2 * s);
  const ballGrad = ctx.createRadialGradient(pos.x - r * 0.35, pos.y - r * 0.35, r * 0.1, pos.x, pos.y, r);
  if (ball.isImpact) {
    ballGrad.addColorStop(0, '#fdf4ff');
    ballGrad.addColorStop(0.6, '#e879f9');
    ballGrad.addColorStop(1, '#86198f');
  } else {
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(0.7, '#e2e8f0');
    ballGrad.addColorStop(1, '#64748b');
  }

  ctx.fillStyle = ballGrad;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.fill();

  // 回転する五角形模様
  const patchX = pos.x + Math.cos(ball.rollAngle) * r * 0.45;
  const patchY = pos.y + Math.sin(ball.rollAngle) * r * 0.45;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(patchX, patchY, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
}

function drawMiniRadar() {
  const rw = 132;
  const rh = 86;
  const rx = canvas.width - rw - 16;
  const ry = 54;

  ctx.fillStyle = 'rgba(9, 13, 22, 0.65)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeRect(rx, ry, rw, rh);

  ctx.beginPath();
  ctx.moveTo(rx + rw / 2, ry);
  ctx.lineTo(rx + rw / 2, ry + rh);
  ctx.stroke();

  homePlayers.forEach(p => {
    ctx.fillStyle = p === controlledPlayer ? '#facc15' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(rx + (p.x / PITCH_W) * rw, ry + (p.y / PITCH_H) * rh, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });

  awayPlayers.forEach(p => {
    ctx.fillStyle = '#f87171';
    ctx.beginPath();
    ctx.arc(rx + (p.x / PITCH_W) * rw, ry + (p.y / PITCH_H) * rh, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(rx + (ball.x / PITCH_W) * rw, ry + (ball.y / PITCH_H) * rh, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

// =========================================================
// バーチャルパッド（攻撃・守備それぞれの長押し/タップ完全対応）
// =========================================================
(function initVirtualPad() {
  const joyZone = document.getElementById('joystick-zone');
  const joyKnob = document.getElementById('joystick-knob');
  let activePointerId = null;

  const updateStick = (clientX, clientY) => {
    const rect = joyZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = 42;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joyVec.x = dx / maxR;
    joyVec.y = dy / maxR;
  };

  const resetStick = () => {
    activePointerId = null;
    joyKnob.style.transform = 'translate(0px, 0px)';
    joyVec.x = 0;
    joyVec.y = 0;
  };

  joyZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePointerId = e.pointerId;
    joyZone.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  });

  joyZone.addEventListener('pointermove', (e) => {
    if (e.pointerId === activePointerId) {
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    }
  });

  joyZone.addEventListener('pointerup', (e) => {
    if (e.pointerId === activePointerId) resetStick();
  });
  joyZone.addEventListener('pointercancel', resetStick);

  const bindBtn = (id, action) => {
    const btn = document.getElementById(id);

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.style.transform = 'scale(0.9)';
      btn.style.background = '#0284c7';

      const isAttacking = (ball.owner && ball.owner.team === 'home') ||
        (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.y - ball.y) < 1.8);

      if (isAttacking) {
        if (action === 'shoot') {
          isChargingShot = true;
          shotCharge = 0.25;
        } else {
          executePadAction(action);
        }
      } else {
        // 守備時の明確な3アクション
        if (action === 'through') isPressingActive = true; // 上ボタン長押し＝自動プレス
        else if (action === 'loft') isMatchupActive = true; // 右ボタン長押し＝マッチアップ構え
        else executePadAction(action); // 下ボタン＝カーソル切替 / 左ボタン＝スライディング
      }
    });

    const releaseBtn = (e) => {
      e.preventDefault();
      btn.style.transform = '';
      btn.style.background = '';
      if (action === 'through') isPressingActive = false;
      if (action === 'loft') isMatchupActive = false;

      if (action === 'shoot' && isChargingShot) {
        isChargingShot = false;
        document.getElementById('shot-gauge-fill').style.width = '0%';
        fireHomeShot(shotCharge);
      }
    };

    btn.addEventListener('pointerup', releaseBtn);
    btn.addEventListener('pointerleave', releaseBtn);
    btn.addEventListener('pointercancel', releaseBtn);
  };

  bindBtn('btn-pad-bottom', 'pass');
  bindBtn('btn-pad-top', 'through');
  bindBtn('btn-pad-right', 'loft');
  bindBtn('btn-pad-left', 'shoot');

  window.addEventListener('keydown', (e) => {
    keyState[e.code] = true;
    if (!matchActive || matchState.paused || e.repeat) return;
    const isAttacking = (ball.owner && ball.owner.team === 'home') ||
      (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.y - ball.y) < 1.8);

    if (e.code === 'KeyJ') executePadAction('pass');
    if (e.code === 'KeyI') {
      if (isAttacking) executePadAction('through');
      else isPressingActive = true;
    }
    if (e.code === 'KeyL') {
      if (isAttacking) executePadAction('loft');
      else isMatchupActive = true;
    }
    if (e.code === 'KeyK') {
      if (isAttacking) { isChargingShot = true; shotCharge = 0.3; }
      else executePadAction('shoot');
    }
  });

  window.addEventListener('keyup', (e) => {
    keyState[e.code] = false;
    if (e.code === 'KeyI') isPressingActive = false;
    if (e.code === 'KeyL') isMatchupActive = false;
    if (e.code === 'KeyK' && isChargingShot) {
      isChargingShot = false;
      document.getElementById('shot-gauge-fill').style.width = '0%';
      fireHomeShot(shotCharge);
    }
  });
})();
