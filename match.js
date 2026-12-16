// =========================================================
// 本家イーフト比率（105m × 68m）2.5D斜め見下ろし試合エンジン
// Step 1〜4 統合基盤モジュール
// =========================================================

const canvas = document.getElementById('match-canvas');
const ctx = canvas.getContext('2d');

// 国際規格ピッチ寸法（単位：メートル）
const PITCH_W = 105;
const PITCH_H = 68;
const GOAL_W = 7.32;

let matchLoopId = null;
let currentMatchConfig = null;
let matchActive = false;

// 試合状態
let matchState = {
  scoreHome: 0,
  scoreAway: 0,
  elapsedSec: 0,        // 実時間経過（90秒＝試合時間90分スピード）
  half: 1,
  paused: false,
  cameraX: PITCH_W / 2,
  cameraY: PITCH_H / 2
};

// ボール物理（Z軸＝高さあり）
let ball = {
  x: PITCH_W / 2,
  y: PITCH_H / 2,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  owner: null
};

// 選手配列（マイチーム11人 + CPU11人）
let homePlayers = [];
let awayPlayers = [];
let controlledPlayer = null;

// バーチャルパッド入力
let joyVec = { x: 0, y: 0 };
let shotCharge = 0;
let isChargingShot = false;

// =========================================================
// 2.5D 斜め見下ろしパース座標変換（本家Stadiumカメラ再現）
// =========================================================
function worldToScreen(wx, wy, wz = 0) {
  const cw = canvas.width;
  const ch = canvas.height;

  // カメラ追従オフセット
  const relX = wx - matchState.cameraX;
  const relY = wy - matchState.cameraY;

  // 遠く（画面上側 Yが小さい）ほど少し狭くなる遠近パース
  const depthFactor = 1 + (relY / PITCH_H) * 0.24;
  const scaleX = (cw / 64) * depthFactor;
  const scaleY = (ch / 48) * depthFactor;

  const sx = cw / 2 + relX * scaleX;
  const sy = ch / 2 + relY * scaleY - wz * (ch / 42);

  return { x: sx, y: sy, scale: depthFactor };
}

// =========================================================
// 試合開始・初期化（マイチームの配置とOVRをそのまま反映）
// =========================================================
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
    paused: false,
    cameraX: PITCH_W / 2,
    cameraY: PITCH_H / 2
  };

  buildTeamsFromMySquad(config.aiLevel || 1.0);
  resetKickoff('home');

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

// マイチームのスタメン11人（縦向き配置 x%, y%）を横向きピッチ（左→右攻撃）へ変換
function buildTeamsFromMySquad(aiLevel) {
  homePlayers = squadData.starters.map((p, idx) => {
    // マイチームの縦向き y(91%=GK 〜 15%=CF) を 横向き x(5m 〜 50m) へ変換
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
      speed: 5.2 + (p.ovr - 55) * 0.045, // リアルな秒速メートル換算
      kickPower: 18 + (p.ovr - 55) * 0.22
    };
  });

  // 相手CPU11人（4-3-3バランス陣形・右から左へ攻撃）
  const cpuFormation = [
    { pos: 'GK', x: 101, y: 34 },
    { pos: 'RB', x: 84, y: 12 }, { pos: 'CB', x: 86, y: 26 }, { pos: 'CB', x: 86, y: 42 }, { pos: 'LB', x: 84, y: 56 },
    { pos: 'DMF', x: 74, y: 34 }, { pos: 'CMF', x: 68, y: 22 }, { pos: 'CMF', x: 68, y: 46 },
    { pos: 'RWG', x: 56, y: 12 }, { pos: 'CF', x: 54, y: 34 }, { pos: 'LWG', x: 56, y: 56 }
  ];

  const baseOvr = Math.round(64 * aiLevel);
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
    speed: (4.9 + (baseOvr - 55) * 0.04) * Math.min(1.15, aiLevel),
    kickPower: 18 * aiLevel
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
  ball.owner = null;

  homePlayers.forEach(p => {
    p.x = Math.min(PITCH_W / 2 - 2, p.baseX);
    p.y = p.baseY;
  });
  awayPlayers.forEach(p => {
    p.x = Math.max(PITCH_W / 2 + 2, p.baseX);
    p.y = p.baseY;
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

// =========================================================
// 試合物理＆AI更新ループ
// =========================================================
function updateMatch(dt) {
  if (matchState.paused) return;

  // 試合時計（90秒＝前後半90分）
  matchState.elapsedSec += dt;
  const gameMin = Math.min(90, Math.floor(matchState.elapsedSec));
  document.getElementById('match-clock').textContent =
    `${gameMin < 45 ? '1st' : '2nd'} ${String(gameMin).padStart(2, '0')}:00`;

  if (gameMin >= 90) {
    endMatch();
    return;
  }

  // シュートゲージチャージ
  if (isChargingShot && ball.owner === controlledPlayer) {
    shotCharge = Math.min(1, shotCharge + dt * 1.6);
    document.getElementById('shot-gauge-fill').style.width = `${shotCharge * 100}%`;
  }

  // 操作選手移動（ジョイスティック入力）
  if (controlledPlayer) {
    const mag = Math.hypot(joyVec.x, joyVec.y);
    if (mag > 0.08) {
      const spd = controlledPlayer.speed * (ball.owner === controlledPlayer ? 0.92 : 1.0);
      controlledPlayer.vx = (joyVec.x / mag) * spd * Math.min(1, mag);
      controlledPlayer.vy = (joyVec.y / mag) * spd * Math.min(1, mag);
      controlledPlayer.x = Math.max(1, Math.min(PITCH_W - 1, controlledPlayer.x + controlledPlayer.vx * dt));
      controlledPlayer.y = Math.max(1, Math.min(PITCH_H - 1, controlledPlayer.y + controlledPlayer.vy * dt));
    } else {
      controlledPlayer.vx = 0;
      controlledPlayer.vy = 0;
    }
  }

  // 味方AI移動（ボール位置に応じてライン押し上げ＆スペースメイク）
  const ballProgress = (ball.x - PITCH_W / 2) * 0.45;
  homePlayers.forEach(p => {
    if (p === controlledPlayer) return;
    let targetX = p.pos === 'GK' ? 2.5 : Math.max(6, Math.min(PITCH_W - 6, p.baseX + ballProgress));
    let targetY = p.pos === 'GK' ? Math.max(29, Math.min(39, ball.y)) : p.baseY + (ball.y - PITCH_H / 2) * 0.25;

    // ボールがルーズで一番近い選手なら寄せる
    if (!ball.owner && getClosestPlayer(homePlayers, ball.x, ball.y) === p) {
      targetX = ball.x;
      targetY = ball.y;
    }
    movePlayerToward(p, targetX, targetY, p.speed * 0.78, dt);
  });

  // 相手CPU AI移動＆攻撃判断
  const cpuPresser = getClosestPlayer(awayPlayers, ball.x, ball.y);
  awayPlayers.forEach(p => {
    if (ball.owner === p) {
      // CPUボール保持：左ゴール（x=0, y=34）へ向かってドリブル＆シュート・パス判断
      movePlayerToward(p, 8, 34, p.speed * 0.88, dt);
      if (p.x < 24 && Math.random() < 0.03) {
        kickBallToward(p, 0, 34 + (Math.random() - 0.5) * 6.5, p.kickPower, 1.5);
      } else if (Math.random() < 0.015) {
        const mate = awayPlayers[Math.floor(Math.random() * awayPlayers.length)];
        if (mate !== p && mate.x < p.x) kickBallToward(p, mate.x, mate.y, 16, 0);
      }
      return;
    }

    if (p === cpuPresser && p.pos !== 'GK') {
      movePlayerToward(p, ball.x, ball.y, p.speed * 0.88, dt);
    } else {
      const shiftX = (ball.x - PITCH_W / 2) * 0.45;
      const tx = p.pos === 'GK' ? PITCH_W - 2.5 : Math.max(6, Math.min(PITCH_W - 6, p.baseX + shiftX));
      const ty = p.pos === 'GK' ? Math.max(29, Math.min(39, ball.y)) : p.baseY + (ball.y - PITCH_H / 2) * 0.25;
      movePlayerToward(p, tx, ty, p.speed * 0.76, dt);
    }
  });

  // ボール物理更新
  updateBallPhysics(dt);

  // カメラをボールへ滑らかに追従
  matchState.cameraX += (ball.x - matchState.cameraX) * 5 * dt;
  matchState.cameraY += (ball.y - matchState.cameraY) * 5 * dt;

  // ボタン表記を攻撃／守備で自動切替
  updatePadLabels();
}

function movePlayerToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 0.3) {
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

function updateBallPhysics(dt) {
  if (ball.owner) {
    const dirX = Math.abs(ball.owner.vx) + Math.abs(ball.owner.vy) > 0.1
      ? ball.owner.vx / Math.hypot(ball.owner.vx, ball.owner.vy)
      : (ball.owner.team === 'home' ? 1 : -1);
    const dirY = Math.abs(ball.owner.vx) + Math.abs(ball.owner.vy) > 0.1
      ? ball.owner.vy / Math.hypot(ball.owner.vx, ball.owner.vy)
      : 0;

    ball.x = ball.owner.x + dirX * 0.65;
    ball.y = ball.owner.y + dirY * 0.65;
    ball.z = 0;

    // 相手選手によるボール奪取判定
    const opponents = ball.owner.team === 'home' ? awayPlayers : homePlayers;
    opponents.forEach(opp => {
      if (Math.hypot(opp.x - ball.x, opp.y - ball.y) < 1.15 && Math.random() < 0.08) {
        ball.owner = opp;
        if (opp.team === 'home') controlledPlayer = opp;
      }
    });
    return;
  }

  // ルーズボール移動＆芝生摩擦＆Z軸重力
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  if (ball.z > 0) {
    ball.vz -= 19.6 * dt; // 重力
  } else {
    ball.z = 0;
    ball.vz = 0;
    ball.vx *= Math.pow(0.28, dt); // 芝生の摩擦減速
    ball.vy *= Math.pow(0.28, dt);
  }

  // ゴール判定（左右ゴールライン x <= 0 または x >= 105）
  const goalTop = PITCH_H / 2 - GOAL_W / 2;
  const goalBottom = PITCH_H / 2 + GOAL_W / 2;

  if (ball.x >= PITCH_W && ball.y >= goalTop && ball.y <= goalBottom && ball.z < 2.44) {
    handleGoal('home');
    return;
  }
  if (ball.x <= 0 && ball.y >= goalTop && ball.y <= goalBottom && ball.z < 2.44) {
    handleGoal('away');
    return;
  }

  // タッチライン・ゴールライン跳ね返り（Step8でスローイン・CKに進化）
  if (ball.y < 0) { ball.y = 0; ball.vy *= -0.6; }
  if (ball.y > PITCH_H) { ball.y = PITCH_H; ball.vy *= -0.6; }
  if (ball.x < 0) { ball.x = 0; ball.vx *= -0.5; }
  if (ball.x > PITCH_W) { ball.x = PITCH_W; ball.vx *= -0.5; }

  // 選手トラップ判定（高さ1.6m以下なら足元・胸でトラップ）
  if (ball.z < 1.6) {
    const all = [...homePlayers, ...awayPlayers];
    for (const p of all) {
      if (Math.hypot(p.x - ball.x, p.y - ball.y) < 1.25) {
        ball.owner = p;
        ball.vx = 0;
        ball.vy = 0;
        if (p.team === 'home') controlledPlayer = p;
        break;
      }
    }
  }
}

function kickBallToward(kicker, tx, ty, speed, loftVz = 0) {
  const dx = tx - ball.x;
  const dy = ty - ball.y;
  const dist = Math.max(0.1, Math.hypot(dx, dy));
  ball.owner = null;
  ball.vx = (dx / dist) * speed;
  ball.vy = (dy / dist) * speed;
  ball.vz = loftVz;
}

// =========================================================
// バーチャルパッド操作アクション（パス / スルー / フライ / シュート）
// =========================================================
function executePadAction(actionType) {
  if (!matchActive || matchState.paused) return;

  // 攻撃時（マイチームがボール保持）
  if (ball.owner && ball.owner.team === 'home') {
    const passer = ball.owner;
    const aimX = Math.abs(joyVec.x) + Math.abs(joyVec.y) > 0.1 ? joyVec.x : 1;
    const aimY = Math.abs(joyVec.x) + Math.abs(joyVec.y) > 0.1 ? joyVec.y : 0;

    if (actionType === 'pass' || actionType === 'through' || actionType === 'loft') {
      // スティック方向に近い味方を自動サーチ
      let bestTarget = null;
      let bestScore = -Infinity;
      homePlayers.forEach(mate => {
        if (mate === passer) return;
        const dx = mate.x - passer.x;
        const dy = mate.y - passer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 3 || dist > 55) return;
        const dot = (dx * aimX + dy * aimY) / dist;
        const score = dot * 30 - dist * 0.35;
        if (score > bestScore) { bestScore = score; bestTarget = mate; }
      });

      const tx = bestTarget ? bestTarget.x + (actionType === 'through' ? 7 : 0) : passer.x + aimX * 18;
      const ty = bestTarget ? bestTarget.y : passer.y + aimY * 18;
      const spd = actionType === 'through' ? 23 : 20;
      const vz = actionType === 'loft' ? 7.5 : 0;
      kickBallToward(passer, tx, ty, spd, vz);
    }
    return;
  }

  // 守備時：カーソルチェンジまたはプレス寄せ
  if (actionType === 'pass' || actionType === 'through') {
    controlledPlayer = getClosestPlayer(homePlayers, ball.x, ball.y);
  } else if (actionType === 'shoot') {
    // スライディングタックルダッシュ
    const dx = ball.x - controlledPlayer.x;
    const dy = ball.y - controlledPlayer.y;
    const d = Math.max(0.1, Math.hypot(dx, dy));
    controlledPlayer.x += (dx / d) * 2.4;
    controlledPlayer.y += (dy / d) * 2.4;
  }
}

function updatePadLabels() {
  const isAttacking = ball.owner && ball.owner.team === 'home';
  document.getElementById('btn-pad-top').textContent = isAttacking ? 'スルー' : 'プレス';
  document.getElementById('btn-pad-left').textContent = isAttacking ? 'シュート' : 'スライ';
  document.getElementById('btn-pad-right').textContent = isAttacking ? 'フライ' : 'マッチ';
  document.getElementById('btn-pad-bottom').textContent = isAttacking ? 'パス' : '切替';
}

// ゴール＆試合終了処理
function handleGoal(scoringTeam) {
  matchState.paused = true;
  if (scoringTeam === 'home') matchState.scoreHome++;
  else matchState.scoreAway++;

  document.getElementById('score-home').textContent = matchState.scoreHome;
  document.getElementById('score-away').textContent = matchState.scoreAway;

  const banner = document.getElementById('match-banner-overlay');
  document.getElementById('banner-title').textContent = 'GOAL!!';
  document.getElementById('banner-sub').textContent =
    scoringTeam === 'home' ? 'MY DREAM CLUB 得点！' : 'CPU 得点...';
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
  const won = matchState.scoreHome > matchState.scoreAway;
  const draw = matchState.scoreHome === matchState.scoreAway;
  let rewardMsg = '試合終了！';

  if (currentMatchConfig.modeType === 'league') {
    if (won) {
      leagueState.wins++;
      if (leagueState.wins >= 3 && leagueState.division > 1) {
        leagueState.division--;
        leagueState.wins = 0;
        userWallet.gp += 50000;
        rewardMsg = `🎉 昇格決定！DIVISION ${leagueState.division} へ！ (+50,000 GP)`;
      } else {
        rewardMsg = `勝利！昇格まであと ${3 - leagueState.wins}勝`;
      }
    } else if (draw) {
      leagueState.draws++;
      rewardMsg = '引き分け（勝点1獲得）';
    } else {
      leagueState.losses++;
      rewardMsg = '敗戦... 次戦勝利を目指そう！';
    }
  } else if (currentMatchConfig.modeType === 'event') {
    if (won) {
      const stage = eventState.stages.find(s => s.id === currentMatchConfig.stageId);
      if (stage && !stage.cleared) {
        stage.cleared = true;
        userWallet.coin += stage.coinReward;
        rewardMsg = `🪙 イベント制覇！超希少 +${stage.coinReward} COIN 獲得！`;
      }
    } else {
      rewardMsg = 'イベント敗退... 勝利して希少コインを掴み取れ！';
    }
  } else {
    rewardMsg = 'フリー戦終了（戦績・報酬変動なし）';
  }

  saveState();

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
// 2.5D リアル比率ピッチ・影・超極小選手名・レーダー描画
// =========================================================
function renderMatch() {
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  // スタジアム外周ダーク芝生
  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, cw, ch);

  // 芝生ストライプ（105m幅を16分割の国際規格風縞模様）
  const stripeW = PITCH_W / 16;
  for (let i = 0; i < 16; i++) {
    const p1 = worldToScreen(i * stripeW, 0);
    const p2 = worldToScreen((i + 1) * stripeW, 0);
    const p3 = worldToScreen((i + 1) * stripeW, PITCH_H);
    const p4 = worldToScreen(i * stripeW, PITCH_H);

    ctx.fillStyle = i % 2 === 0 ? '#15803d' : '#166534';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fill();
  }

  // ピッチ白線描画
  drawPitchLines();

  // 立体ゴール描画（左右）
  drawGoal3D(0);
  drawGoal3D(PITCH_W);

  // 奥から手前（Y座標順）にソートして立体重なり描画
  const renderList = [
    ...homePlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    ...awayPlayers.map(p => ({ type: 'player', data: p, y: p.y })),
    { type: 'ball', data: ball, y: ball.y }
  ].sort((a, b) => a.y - b.y);

  renderList.forEach(item => {
    if (item.type === 'player') drawPlayer25D(item.data);
    else drawBall25D();
  });

  // 右上ミニマップ（レーダー）描画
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

  // 外枠＆ハーフウェーライン
  drawSeg(0, 0, PITCH_W, 0);
  drawSeg(PITCH_W, 0, PITCH_W, PITCH_H);
  drawSeg(PITCH_W, PITCH_H, 0, PITCH_H);
  drawSeg(0, PITCH_H, 0, 0);
  drawSeg(PITCH_W / 2, 0, PITCH_W / 2, PITCH_H);

  // ペナルティエリア（16.5m × 40.3m）
  const paTop = (PITCH_H - 40.3) / 2;
  const paBot = (PITCH_H + 40.3) / 2;
  drawSeg(0, paTop, 16.5, paTop); drawSeg(16.5, paTop, 16.5, paBot); drawSeg(16.5, paBot, 0, paBot);
  drawSeg(PITCH_W, paTop, PITCH_W - 16.5, paTop); drawSeg(PITCH_W - 16.5, paTop, PITCH_W - 16.5, paBot); drawSeg(PITCH_W - 16.5, paBot, PITCH_W, paBot);

  // センターサークル（半径9.15m）
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2; a += 0.15) {
    const pt = worldToScreen(PITCH_W / 2 + Math.cos(a) * 9.15, PITCH_H / 2 + Math.sin(a) * 9.15);
    if (a === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
}

function drawGoal3D(gx) {
  const topY = PITCH_H / 2 - GOAL_W / 2;
  const botY = PITCH_H / 2 + GOAL_W / 2;
  const b1 = worldToScreen(gx, topY, 0);
  const b2 = worldToScreen(gx, botY, 0);
  const t1 = worldToScreen(gx, topY, 2.44);
  const t2 = worldToScreen(gx, botY, 2.44);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(b1.x, b1.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.stroke();
}

// 本家イーフト比率（豆粒サイズ＋足元の楕円影＋超極小選手名）
function drawPlayer25D(p) {
  const foot = worldToScreen(p.x, p.y, 0);
  const head = worldToScreen(p.x, p.y, 1.78); // 身長1.78m比率
  const s = foot.scale;

  // 1. 足元の柔らかい楕円形の影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(foot.x + 2 * s, foot.y + 1 * s, 6.5 * s, 3.2 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. 操作中選手の足元カーソルリング
  if (p === controlledPlayer) {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(foot.x, foot.y, 9 * s, 4.5 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. ユニフォーム胴体（本家比率のスリムな頭身）
  const bodyH = Math.max(10, foot.y - head.y);
  const bodyW = Math.max(5, 6.5 * s);
  ctx.fillStyle = p.team === 'home' ? '#0284c7' : '#dc2626';
  ctx.fillRect(foot.x - bodyW / 2, head.y + bodyH * 0.28, bodyW, bodyH * 0.52);

  // 頭部
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(foot.x, head.y + bodyH * 0.16, Math.max(2.5, 3.1 * s), 0, Math.PI * 2);
  ctx.fill();

  // 4. 超ちっちゃい選手名（操作中選手＆ボール保持者周辺に控えめ表示）
  if (p.team === 'home') {
    ctx.font = `bold ${Math.max(8, Math.round(9 * s))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = p === controlledPlayer ? '#fef08a' : 'rgba(255, 255, 255, 0.78)';
    ctx.fillText(p.name, foot.x, foot.y + 10 * s);
  }
}

function drawBall25D() {
  const shadow = worldToScreen(ball.x, ball.y, 0);
  const pos = worldToScreen(ball.x, ball.y, ball.z);
  const s = pos.scale;

  // ボールの地面の影（高さに応じて薄くなる）
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(shadow.x, shadow.y, 4 * s, 2 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // ボール本体
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, Math.max(2.8, 3.6 * s), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

// 右上ミニマップ（レーダー）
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

  // センターライン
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
// バーチャルパッド（タッチ＆マウス両対応）イベント設定
// =========================================================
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

  // 右下4ボタン設定
  const bindBtn = (id, action) => {
    const btn = document.getElementById(id);
    const startPress = (e) => {
      e.preventDefault();
      if (action === 'shoot' && ball.owner && ball.owner.team === 'home') {
        isChargingShot = true;
        shotCharge = 0.25;
      } else {
        executePadAction(action);
      }
    };
    const endPress = (e) => {
      e.preventDefault();
      if (action === 'shoot' && isChargingShot) {
        isChargingShot = false;
        document.getElementById('shot-gauge-fill').style.width = '0%';
        if (ball.owner && ball.owner.team === 'home') {
          const power = ball.owner.kickPower * (0.75 + shotCharge * 0.65);
          const aimY = PITCH_H / 2 + joyVec.y * 3.4;
          kickBallToward(ball.owner, PITCH_W + 1, aimY, power, 1.4 + shotCharge * 2.5);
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
