// =========================================================
// 本家イーフト比率（105m × 68m）2.5D斜め見下ろし試合エンジン
// 全10ステップ完全統合版（最強AI + ハーフタイム交代 + スタジアム音響 + スタッツ）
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
  half: 1,
  halfTimeTriggered: false,
  paused: false,
  cameraX: PITCH_W / 2,
  cameraY: PITCH_H / 2,
  netShakeLeft: 0,
  netShakeRight: 0,
  lastTouchTeam: 'home',
  // Step 9 & 10 用データ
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
  isImpact: false,
  trail: [],
  owner: null
};

let homePlayers = [];
let awayPlayers = [];
let matchBenchPlayers = [];
let controlledPlayer = null;

// ハーフタイム交代選択用
let selectedActiveSubIdx = null;
let selectedBenchSubIdx = null;

let joyVec = { x: 0, y: 0 };
let shotCharge = 0;
let isChargingShot = false;
let isMatchupActive = false;

function worldToScreen(wx, wy, wz = 0) {
  const cw = canvas.width;
  const ch = canvas.height;
  const relX = wx - matchState.cameraX;
  const relY = wy - matchState.cameraY;

  const depthFactor = 1 + (relY / PITCH_H) * 0.25;
  const scaleX = (cw / 64) * depthFactor;
  const scaleY = (ch / 48) * depthFactor;

  const sx = cw / 2 + relX * scaleX;
  const sy = ch / 2 + relY * scaleY - wz * (ch / 42);
  return { x: sx, y: sy, scale: depthFactor };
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
    half: 1,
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

  document.getElementById('score-home').textContent = '0';
  document.getElementById('score-away').textContent = '0';

  buildTeamsFromMySquad(config.aiLevel || 1.0);
  resetKickoff('home');
  StadiumSound.playWhistle(false);

  matchActive = true;
  if (matchLoopId) cancelAnimationFrame(matchLoopId);
  let lastTime = performance.now();

  const loop = (now) => {
    if (!matchActive) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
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
  homePlayers = squadData.starters.map((p) => {
    const homeX = ((100 - p.y) / 100) * (PITCH_W * 0.48) + 3;
    const homeY = (p.x / 100) * (PITCH_H - 8) + 4;
    return {
      id: p.id,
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
      stamina: 100,
      isSuperSub: false,
      speed: 5.4 + (p.ovr - 55) * 0.048,
      kickPower: 19.5 + (p.ovr - 55) * 0.25,
      isMakingRun: false,
      gkDiveTimer: 0,
      gkDiveDirY: 0
    };
  });

  // ベンチメンバー11人を試合用控えリストに複製
  matchBenchPlayers = squadData.bench.map(p => ({ ...p }));

  const cpuFormation = [
    { pos: 'GK', x: 101.5, y: 34 },
    { pos: 'RB', x: 84, y: 12 }, { pos: 'CB', x: 86, y: 26 }, { pos: 'CB', x: 86, y: 42 }, { pos: 'LB', x: 84, y: 56 },
    { pos: 'DMF', x: 74, y: 34 }, { pos: 'CMF', x: 68, y: 22 }, { pos: 'CMF', x: 68, y: 46 },
    { pos: 'RWG', x: 56, y: 12 }, { pos: 'CF', x: 54, y: 34 }, { pos: 'LWG', x: 56, y: 56 }
  ];

  const baseOvr = Math.round(66 * aiLevel);
  awayPlayers = cpuFormation.map((slot, idx) => ({
    id: `cpu-${idx}`,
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
    stamina: 100,
    speed: (5.1 + (baseOvr - 55) * 0.044) * Math.min(1.22, aiLevel),
    kickPower: 19.5 * aiLevel,
    isMakingRun: false,
    gkDiveTimer: 0,
    gkDiveDirY: 0,
    aiCooldown: 0,
    passAndGoTimer: 0,
    feintTimer: 0,
    feintDirY: 1
  }));

  controlledPlayer = homePlayers[0];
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

  homePlayers.forEach(p => {
    p.x = Math.min(PITCH_W / 2 - 2, p.baseX);
    p.y = p.baseY;
    p.gkDiveTimer = 0;
  });
  awayPlayers.forEach(p => {
    p.x = Math.max(PITCH_W / 2 + 2, p.baseX);
    p.y = p.baseY;
    p.gkDiveTimer = 0;
    p.aiCooldown = 0.3;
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

function updateMatch(dt) {
  if (matchState.paused) return;

  matchState.netShakeLeft = Math.max(0, matchState.netShakeLeft - dt * 3);
  matchState.netShakeRight = Math.max(0, matchState.netShakeRight - dt * 3);

  // ボール支配率集計
  if (ball.owner) {
    if (ball.owner.team === 'home') matchState.homePossessionTime += dt;
    else matchState.awayPossessionTime += dt;
  }

  matchState.elapsedSec += dt;
  const gameMin = Math.min(90, Math.floor(matchState.elapsedSec));
  document.getElementById('match-clock').textContent =
    `${gameMin < 45 ? '1st' : '2nd'} ${String(gameMin).padStart(2, '0')}:00`;

  // 前半45分 ハーフタイム
  if (gameMin >= 45 && !matchState.halfTimeTriggered) {
    matchState.halfTimeTriggered = true;
    matchState.paused = true;
    StadiumSound.playWhistle(true);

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

  if (isChargingShot && ball.owner === controlledPlayer) {
    shotCharge = Math.min(1, shotCharge + dt * 1.55);
    const fillEl = document.getElementById('shot-gauge-fill');
    fillEl.style.width = `${shotCharge * 100}%`;
    fillEl.style.background = shotCharge >= 0.85
      ? 'linear-gradient(90deg, #e879f9, #c026d3)'
      : 'linear-gradient(90deg, #22c55e, #facc15, #ef4444)';
  }

  if (controlledPlayer) {
    const mag = Math.hypot(joyVec.x, joyVec.y);
    if (mag > 0.08) {
      const staminaPenalty = controlledPlayer.stamina < 25 ? 0.82 : 1.0;
      const superSubBonus = controlledPlayer.isSuperSub ? 1.08 : 1.0;
      const modeMult = isMatchupActive ? 0.72 : (ball.owner === controlledPlayer ? 0.93 : 1.02);
      const spd = controlledPlayer.speed * staminaPenalty * superSubBonus * modeMult;
      controlledPlayer.vx = (joyVec.x / mag) * spd * Math.min(1, mag);
      controlledPlayer.vy = (joyVec.y / mag) * spd * Math.min(1, mag);
      controlledPlayer.x = Math.max(1, Math.min(PITCH_W - 1, controlledPlayer.x + controlledPlayer.vx * dt));
      controlledPlayer.y = Math.max(1, Math.min(PITCH_H - 1, controlledPlayer.y + controlledPlayer.vy * dt));
      controlledPlayer.stamina = Math.max(10, controlledPlayer.stamina - dt * 0.65);
    } else {
      controlledPlayer.vx = 0;
      controlledPlayer.vy = 0;
    }
  }

  // 全選手の緩やかなスタミナ消費
  homePlayers.forEach(p => {
    if (p !== controlledPlayer && p.pos !== 'GK') {
      p.stamina = Math.max(15, p.stamina - dt * 0.35);
    }
  });

  TacticalAI.updateSmartHomeAI(dt);
  TacticalAI.updateLegendAwayAI(dt, currentMatchConfig.aiLevel || 1.0);

  updateBallPhysics(dt);

  matchState.cameraX += (ball.x - matchState.cameraX) * 5.2 * dt;
  matchState.cameraY += (ball.y - matchState.cameraY) * 5.2 * dt;

  updatePadLabels();
}

// =========================================================
// Step 9: ハーフタイム選手交代＆スーパーサブ発動
// =========================================================
function toggleHalfTimeSubPanel() {
  const panel = document.getElementById('halftime-sub-panel');
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    renderHalfTimeSubUI();
  }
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

function selectHalfTimeActive(idx) {
  selectedActiveSubIdx = idx;
  tryExecuteHalfTimeSub();
  renderHalfTimeSubUI();
}

function selectHalfTimeBench(idx) {
  selectedBenchSubIdx = idx;
  tryExecuteHalfTimeSub();
  renderHalfTimeSubUI();
}

function tryExecuteHalfTimeSub() {
  if (selectedActiveSubIdx === null || selectedBenchSubIdx === null) return;
  if (matchState.subsRemaining <= 0) {
    showToast('⚠️ 交代枠（5人）を使い切っています！');
    selectedActiveSubIdx = null;
    selectedBenchSubIdx = null;
    return;
  }

  const outPlayer = homePlayers[selectedActiveSubIdx];
  const inRaw = matchBenchPlayers[selectedBenchSubIdx];

  // 交代後の選手オブジェクト作成（スーパーサブ効果付与！）
  const inPlayer = {
    id: inRaw.id,
    name: inRaw.name,
    pos: outPlayer.pos,
    ovr: inRaw.ovr,
    team: 'home',
    baseX: outPlayer.baseX,
    baseY: outPlayer.baseY,
    x: outPlayer.baseX,
    y: outPlayer.baseY,
    vx: 0,
    vy: 0,
    stamina: 100,
    isSuperSub: true,
    speed: (5.4 + (inRaw.ovr - 55) * 0.048) * 1.08,
    kickPower: (19.5 + (inRaw.ovr - 55) * 0.25) * 1.08,
    isMakingRun: false,
    gkDiveTimer: 0,
    gkDiveDirY: 0
  };

  homePlayers[selectedActiveSubIdx] = inPlayer;
  matchBenchPlayers.splice(selectedBenchSubIdx, 1);
  matchState.subsRemaining--;
  selectedActiveSubIdx = null;
  selectedBenchSubIdx = null;

  showToast(`🔄 IN: ${inPlayer.name}（スーパーサブ発動！能力UP）`);
}

function startSecondHalf() {
  document.getElementById('match-banner-overlay').classList.add('hidden');
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');
  document.getElementById('banner-sub-toggle-btn').classList.add('hidden');
  document.getElementById('halftime-sub-panel').classList.add('hidden');
  resetKickoff('away');
  StadiumSound.playWhistle(false);
  matchState.paused = false;
}

function movePlayerToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 0.22) {
    p.x += (dx / dist) * speed * dt;
    p.y += (dy / dist) * speed * dt;
  }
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

function updateBallPhysics(dt) {
  if (ball.owner) {
    matchState.lastTouchTeam = ball.owner.team;
    ball.trail = [];
    ball.isImpact = false;

    const moving = Math.hypot(ball.owner.vx, ball.owner.vy) > 0.1;
    const dirX = moving ? ball.owner.vx / Math.hypot(ball.owner.vx, ball.owner.vy) : (ball.owner.team === 'home' ? 1 : -1);
    const dirY = moving ? ball.owner.vy / Math.hypot(ball.owner.vx, ball.owner.vy) : 0;

    ball.x = ball.owner.x + dirX * 0.65;
    ball.y = ball.owner.y + dirY * 0.65;
    ball.z = 0;

    const opponents = ball.owner.team === 'home' ? awayPlayers : homePlayers;
    opponents.forEach(opp => {
      if (ball.owner && ball.owner.feintTimer > 0) return;
      const stealChance = (opp.team === 'home' && isMatchupActive) ? 0.2 : 0.085;
      if (Math.hypot(opp.x - ball.x, opp.y - ball.y) < 1.2 && Math.random() < stealChance) {
        ball.owner = opp;
        if (opp.team === 'home') controlledPlayer = opp;
      }
    });
    return;
  }

  if (ball.isImpact || Math.hypot(ball.vx, ball.vy) > 22) {
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    if (ball.trail.length > 10) ball.trail.shift();
  } else {
    ball.trail = [];
  }

  ball.vy += ball.spinY * dt * 8.5;
  ball.spinY *= Math.pow(0.45, dt);

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  if (ball.z > 0) {
    ball.vz -= 19.6 * dt;
  } else {
    ball.z = 0;
    ball.vz = 0;
    ball.vx *= Math.pow(0.32, dt);
    ball.vy *= Math.pow(0.32, dt);
    if (Math.hypot(ball.vx, ball.vy) < 14) ball.isImpact = false;
  }

  const goalTop = PITCH_H / 2 - GOAL_W / 2;
  const goalBottom = PITCH_H / 2 + GOAL_W / 2;

  if (ball.x >= PITCH_W) {
    if (Math.abs(ball.y - goalTop) < 0.45 || Math.abs(ball.y - goalBottom) < 0.45) {
      ball.x = PITCH_W - 0.5;
      ball.vx *= -0.65;
      ball.vy += (Math.random() - 0.5) * 10;
      StadiumSound.playPostHit();
      showToast('💥 POST!! 惜しくもポスト直撃！');
      return;
    }
    if (ball.y > goalTop && ball.y < goalBottom && ball.z < 2.44) {
      matchState.netShakeRight = 1.0;
      handleGoal('home');
      return;
    }
    triggerEndlineSetPiece('right');
    return;
  }

  if (ball.x <= 0) {
    if (Math.abs(ball.y - goalTop) < 0.45 || Math.abs(ball.y - goalBottom) < 0.45) {
      ball.x = 0.5;
      ball.vx *= -0.65;
      StadiumSound.playPostHit();
      showToast('💥 POST!! 危ない！ポストに救われた！');
      return;
    }
    if (ball.y > goalTop && ball.y < goalBottom && ball.z < 2.44) {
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

  if (ball.z < 2.1) {
    const all = [...homePlayers, ...awayPlayers];
    for (const p of all) {
      const reach = p.pos === 'GK' ? (p.gkDiveTimer > 0 ? 2.15 : 1.5) : 1.25;
      if (Math.hypot(p.x - ball.x, p.y - ball.y) < reach) {
        if (p.pos === 'GK' && Math.hypot(ball.vx, ball.vy) > 21 && Math.random() < 0.55) {
          ball.vx *= -0.35;
          ball.vy += (Math.random() - 0.5) * 14;
          ball.isImpact = false;
          StadiumSound.playKick(false);
          showToast('🧤 SUPER SAVE!! GKが弾き出した！');
          return;
        }
        ball.owner = p;
        ball.vx = 0;
        ball.vy = 0;
        ball.spinY = 0;
        ball.isImpact = false;
        if (p.team === 'home') controlledPlayer = p;
        break;
      }
    }
  }
}

function triggerThrowIn(tx, ty) {
  StadiumSound.playWhistle(false);
  const throwTeam = matchState.lastTouchTeam === 'home' ? 'away' : 'home';
  const list = throwTeam === 'home' ? homePlayers : awayPlayers;
  const thrower = getClosestPlayer(list.filter(p => p.pos !== 'GK'), tx, ty);
  thrower.x = Math.max(2, Math.min(PITCH_W - 2, tx));
  thrower.y = ty;
  ball.x = thrower.x;
  ball.y = thrower.y;
  ball.z = 0; ball.vx = 0; ball.vy = 0;
  ball.owner = thrower;
  if (throwTeam === 'home') controlledPlayer = thrower;
  showToast(`🚩 THROW IN（${throwTeam === 'home' ? 'MYC' : 'CPU'}ボール）`);
}

function triggerEndlineSetPiece(side) {
  StadiumSound.playWhistle(false);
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
  ball.x = ball.owner.x;
  ball.y = ball.owner.y;
  ball.z = 0; ball.vx = 0; ball.vy = 0;
}

function kickBallToward(kicker, tx, ty, speed, loftVz = 0, spinY = 0, isImpact = false) {
  const dx = tx - ball.x;
  const dy = ty - ball.y;
  const dist = Math.max(0.1, Math.hypot(dx, dy));
  ball.owner = null;
  ball.vx = (dx / dist) * speed;
  ball.vy = (dy / dist) * speed;
  ball.vz = loftVz;
  ball.spinY = spinY;
  ball.isImpact = isImpact;
  matchState.lastTouchTeam = kicker.team;

  // シュート数カウント
  if ((kicker.team === 'home' && tx > PITCH_W - 5) || (kicker.team === 'away' && tx < 5)) {
    if (kicker.team === 'home') matchState.homeShots++;
    else matchState.awayShots++;
  }

  StadiumSound.playKick(isImpact);
}

function executePadAction(actionType) {
  if (!matchActive || matchState.paused) return;

  if (ball.owner && ball.owner.team === 'home') {
    const passer = ball.owner;
    const aimX = Math.abs(joyVec.x) + Math.abs(joyVec.y) > 0.1 ? joyVec.x : 1;
    const aimY = Math.abs(joyVec.x) + Math.abs(joyVec.y) > 0.1 ? joyVec.y : 0;

    if (actionType === 'pass' || actionType === 'through' || actionType === 'loft') {
      let bestTarget = null;
      let bestScore = -Infinity;
      homePlayers.forEach(mate => {
        if (mate === passer) return;
        const dx = mate.x - passer.x;
        const dy = mate.y - passer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 3 || dist > 58) return;
        const dot = (dx * aimX + dy * aimY) / dist;
        const bonus = (actionType === 'through' && mate.isMakingRun) ? 14 : 0;
        const score = dot * 30 - dist * 0.32 + bonus;
        if (score > bestScore) { bestScore = score; bestTarget = mate; }
      });

      const offsideLine = getOffsideLineX('away');
      if (bestTarget && bestTarget.x > PITCH_W / 2 && bestTarget.x > offsideLine + 0.6 && bestTarget.x > passer.x + 1) {
        StadiumSound.playWhistle(false);
        showToast('🚩 OFFSIDE!! 抜け出しが早すぎた！');
        const def = getClosestPlayer(awayPlayers.filter(p => p.pos !== 'GK'), bestTarget.x, bestTarget.y);
        def.x = bestTarget.x; def.y = bestTarget.y;
        ball.x = def.x; ball.y = def.y; ball.owner = def;
        return;
      }

      const tx = bestTarget ? bestTarget.x + (actionType === 'through' ? 8.5 : 0) : passer.x + aimX * 18;
      const ty = bestTarget ? bestTarget.y : passer.y + aimY * 18;
      const spd = actionType === 'through' ? 24 : 21;
      const vz = actionType === 'loft' ? 7.8 : 0;
      kickBallToward(passer, tx, ty, spd, vz, 0, false);
    }
    return;
  }

  if (actionType === 'pass' || actionType === 'through') {
    controlledPlayer = getClosestPlayer(homePlayers, ball.x, ball.y);
  } else if (actionType === 'shoot') {
    const dx = ball.x - controlledPlayer.x;
    const dy = ball.y - controlledPlayer.y;
    const d = Math.max(0.1, Math.hypot(dx, dy));
    controlledPlayer.x += (dx / d) * 2.6;
    controlledPlayer.y += (dy / d) * 2.6;
  }
}

function updatePadLabels() {
  const isAttacking = ball.owner && ball.owner.team === 'home';
  document.getElementById('btn-pad-top').textContent = isAttacking ? 'スルー' : 'プレス';
  document.getElementById('btn-pad-left').textContent = isAttacking ? 'シュート' : 'スライ';
  document.getElementById('btn-pad-right').textContent = isAttacking ? 'フライ' : 'マッチ';
  document.getElementById('btn-pad-bottom').textContent = isAttacking ? 'パス' : '切替';
}

function handleGoal(scoringTeam) {
  matchState.paused = true;
  StadiumSound.playGoalCheer();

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
  StadiumSound.playWhistle(true);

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

  // スタッツ計算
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

function renderMatch() {
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, cw, ch);

  const stripeW = PITCH_W / 16;
  for (let i = 0; i < 16; i++) {
    const p1 = worldToScreen(i * stripeW, 0);
    const p2 = worldToScreen((i + 1) * stripeW, 0);
    const p3 = worldToScreen((i + 1) * stripeW, PITCH_H);
    const p4 = worldToScreen(i * stripeW, PITCH_H);

    ctx.fillStyle = i % 2 === 0 ? '#15803d' : '#166534';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fill();
  }

  drawPitchLines();
  drawGoal3D(0, matchState.netShakeLeft);
  drawGoal3D(PITCH_W, matchState.netShakeRight);

  const renderList = [
    ...homePlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    ...awayPlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    { type: 'ball', data: ball, y: ball.y }
  ].sort((a, b) => a.y - b.y);

  renderList.forEach(item => {
    if (item.type === 'player') drawPlayer25D(item.data);
    else drawBall25D();
  });

  drawMiniRadar();
}

function drawPitchLines() {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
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

  const paTop = (PITCH_H - 40.3) / 2;
  const paBot = (PITCH_H + 40.3) / 2;
  drawSeg(0, paTop, 16.5, paTop); drawSeg(16.5, paTop, 16.5, paBot); drawSeg(16.5, paBot, 0, paBot);
  drawSeg(PITCH_W, paTop, PITCH_W - 16.5, paTop); drawSeg(PITCH_W - 16.5, paTop, PITCH_W - 16.5, paBot); drawSeg(PITCH_W - 16.5, paBot, PITCH_W, paBot);

  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2; a += 0.15) {
    const pt = worldToScreen(PITCH_W / 2 + Math.cos(a) * 9.15, PITCH_H / 2 + Math.sin(a) * 9.15);
    if (a === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
}

function drawGoal3D(gx, netShake) {
  const topY = PITCH_H / 2 - GOAL_W / 2;
  const botY = PITCH_H / 2 + GOAL_W / 2;
  const netDepth = gx === 0 ? -2.2 - Math.sin(netShake * 25) * 0.8 : 2.2 + Math.sin(netShake * 25) * 0.8;

  const b1 = worldToScreen(gx, topY, 0);
  const b2 = worldToScreen(gx, botY, 0);
  const t1 = worldToScreen(gx, topY, 2.44);
  const t2 = worldToScreen(gx, botY, 2.44);
  const nb1 = worldToScreen(gx + netDepth, topY, 0);
  const nb2 = worldToScreen(gx + netDepth, botY, 0);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.lineTo(nb2.x, nb2.y); ctx.lineTo(nb1.x, nb1.y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(b1.x, b1.y); ctx.lineTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.lineTo(b2.x, b2.y);
  ctx.stroke();
}

function drawPlayer25D(p) {
  const foot = worldToScreen(p.x, p.y, 0);
  const head = worldToScreen(p.x, p.y, 1.78);
  const s = foot.scale;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(foot.x + 2 * s, foot.y + 1 * s, 6.5 * s, 3.2 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  if (p === controlledPlayer) {
    ctx.strokeStyle = (isChargingShot && shotCharge >= 0.85) ? '#e879f9' : '#facc15';
    ctx.lineWidth = (isChargingShot && shotCharge >= 0.85) ? 3 : 2;
    ctx.beginPath();
    ctx.ellipse(foot.x, foot.y, 9.5 * s, 4.8 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (p.isMakingRun) {
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.moveTo(head.x, head.y - 7 * s);
    ctx.lineTo(head.x - 3 * s, head.y - 11 * s);
    ctx.lineTo(head.x + 3 * s, head.y - 11 * s);
    ctx.closePath();
    ctx.fill();
  }

  const bodyH = Math.max(10, foot.y - head.y);
  const bodyW = Math.max(5, 6.5 * s);
  ctx.fillStyle = p.team === 'home' ? '#0284c7' : '#dc2626';
  ctx.fillRect(foot.x - bodyW / 2, head.y + bodyH * 0.28, bodyW, bodyH * 0.52);

  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(foot.x, head.y + bodyH * 0.16, Math.max(2.5, 3.1 * s), 0, Math.PI * 2);
  ctx.fill();

  // 超ちっちゃい選手名＆極細スタミナバー
  if (p.team === 'home') {
    ctx.font = `bold ${Math.max(8, Math.round(9 * s))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = p === controlledPlayer ? '#fef08a' : 'rgba(255, 255, 255, 0.78)';
    ctx.fillText(p.name, foot.x, foot.y + 10 * s);

    const barW = 20 * s;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(foot.x - barW / 2, foot.y + 12 * s, barW, 2);
    ctx.fillStyle = p.stamina < 30 ? '#ef4444' : '#4ade80';
    ctx.fillRect(foot.x - barW / 2, foot.y + 12 * s, barW * (p.stamina / 100), 2);
  }
}

function drawBall25D() {
  if (ball.trail.length > 1) {
    for (let i = 0; i < ball.trail.length - 1; i++) {
      const a = worldToScreen(ball.trail[i].x, ball.trail[i].y, ball.trail[i].z);
      const b = worldToScreen(ball.trail[i + 1].x, ball.trail[i + 1].y, ball.trail[i + 1].z);
      ctx.strokeStyle = ball.isImpact ? `rgba(232, 121, 249, ${(i + 1) / ball.trail.length})` : `rgba(255, 255, 255, 0.4)`;
      ctx.lineWidth = ball.isImpact ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  const shadow = worldToScreen(ball.x, ball.y, 0);
  const pos = worldToScreen(ball.x, ball.y, ball.z);
  const s = pos.scale;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(shadow.x, shadow.y, 4 * s, 2 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = ball.isImpact ? '#f0abfc' : '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, Math.max(2.8, 3.6 * s), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawMiniRadar() {
  const rw = 132;
  const rh = 86;
  const rx = canvas.width - rw - 16;
  const ry = 54;

  ctx.fillStyle = 'rgba(9, 13, 22, 0.62)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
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

(function initVirtualPad() {
  const joyZone = document.getElementById('joystick-zone');
  const joyKnob = document.getElementById('joystick-knob');
  let draggingJoy = false;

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
    draggingJoy = false;
    joyKnob.style.transform = 'translate(0px, 0px)';
    joyVec.x = 0;
    joyVec.y = 0;
  };

  joyZone.addEventListener('mousedown', (e) => { draggingJoy = true; updateStick(e.clientX, e.clientY); });
  window.addEventListener('mousemove', (e) => { if (draggingJoy) updateStick(e.clientX, e.clientY); });
  window.addEventListener('mouseup', () => { if (draggingJoy) resetStick(); });

  joyZone.addEventListener('touchstart', (e) => { e.preventDefault(); draggingJoy = true; updateStick(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
  joyZone.addEventListener('touchmove', (e) => { e.preventDefault(); if (draggingJoy) updateStick(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
  joyZone.addEventListener('touchend', resetStick);

  const bindBtn = (id, action) => {
    const btn = document.getElementById(id);
    const startPress = (e) => {
      e.preventDefault();
      if (action === 'shoot' && ball.owner && ball.owner.team === 'home') {
        isChargingShot = true;
        shotCharge = 0.25;
      } else if (action === 'loft' && (!ball.owner || ball.owner.team !== 'home')) {
        isMatchupActive = true;
      } else {
        executePadAction(action);
      }
    };
    const endPress = (e) => {
      e.preventDefault();
      isMatchupActive = false;
      if (action === 'shoot' && isChargingShot) {
        isChargingShot = false;
        document.getElementById('shot-gauge-fill').style.width = '0%';
        if (ball.owner && ball.owner.team === 'home') {
          const isImpact = shotCharge >= 0.85;
          const power = ball.owner.kickPower * (isImpact ? 1.48 : (0.8 + shotCharge * 0.55));
          const aimY = PITCH_H / 2 + joyVec.y * 3.5;
          const curveSpin = -joyVec.y * 2.8;
          kickBallToward(ball.owner, PITCH_W + 1, aimY, power, isImpact ? 1.2 : 1.5 + shotCharge * 2.2, curveSpin, isImpact);
        }
      }
    };
    btn.addEventListener('mousedown', startPress);
    btn.addEventListener('mouseup', endPress);
    btn.addEventListener('touchstart', startPress, { passive: false });
    btn.addEventListener('touchend', endPress, { passive: false });
  };

  bindBtn('btn-pad-bottom', 'pass');
  bindBtn('btn-pad-top', 'through');
  bindBtn('btn-pad-right', 'loft');
  bindBtn('btn-pad-left', 'shoot');
})();
