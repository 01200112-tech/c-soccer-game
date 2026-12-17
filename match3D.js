// =========================================================
// Three.js 本物の3Dサッカー試合エンジン（完全ゼロ再構築版）
// ・フローティングスティック（左半分どこでも出現）
// ・アクション最優先（ドリブル即キャンセルでパス/スルー/シュート100%反応）
// ・本物の3D選手モデル＆芝生＆ゴールネット＆リアルタイム影
// ・強化ゾーンディフェンス＆プレス/マッチアップ/スライディング
// =========================================================

const PITCH_W = 105; // X軸: -52.5 〜 +52.5 (右が敵ゴール)
const PITCH_H = 68;  // Z軸: -34.0 〜 +34.0
const HALF_W = PITCH_W / 2;
const HALF_H = PITCH_H / 2;
const GOAL_W = 7.32;
const GOAL_H = 2.44;

let scene, camera, renderer;
let ballMesh, ballShadowMesh;
let goalNetLeft, goalNetRight;
let matchLoopId = null;
let matchActive = false;
let currentMatchConfig = null;

let matchState = {
  scoreHome: 0,
  scoreAway: 0,
  elapsedSec: 0,
  halfTimeTriggered: false,
  paused: false,
  lastTouchTeam: 'home',
  homePossessionTime: 0,
  awayPossessionTime: 0,
  homeShots: 0,
  awayShots: 0
};

let ball = {
  x: 0, y: 0.14, z: 0,
  vx: 0, vy: 0, vz: 0,
  owner: null,
  lastKicker: null,
  kickIgnoreTimer: 0
};

let homePlayers = [];
let awayPlayers = [];
let controlledPlayer = null;

// 入力状態（フローティングスティック＋マルチタッチ分離）
let stickVec = { x: 0, z: 0 };
let keyState = {};
let shotCharge = 0;
let isChargingShot = false;
let isPressingActive = false;
let isMatchupActive = false;

// =========================================================
// 1. Three.js 3Dスタジアム＆照明セットアップ
// =========================================================
function initThreeJS() {
  const container = document.getElementById('threejs-container');
  container.innerHTML = '';

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#071324');
  scene.fog = new THREE.Fog('#071324', 90, 210);

  camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 400);
  camera.position.set(0, 32, 46);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // ナイター照明（環境光＋メイン太陽/照明塔光）
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x064e3b, 0.95);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
  dirLight.position.set(25, 65, 35);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.near = 10;
  dirLight.shadow.camera.far = 180;
  const d = 65;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  scene.add(dirLight);

  build3DPitchAndGoals();
  build3DBall();

  window.addEventListener('resize', onWindowResize);
}

function onWindowResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function build3DPitchAndGoals() {
  // 芝生テクスチャをプログラムで高精細生成（ストライプ＋微細ノイズ）
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 1024;
  texCanvas.height = 512;
  const tctx = texCanvas.getContext('2d');

  const stripes = 18;
  const sw = texCanvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    tctx.fillStyle = i % 2 === 0 ? '#15803d' : '#166534';
    tctx.fillRect(i * sw, 0, sw, texCanvas.height);
  }
  // 白線
  tctx.strokeStyle = 'rgba(255,255,255,0.92)';
  tctx.lineWidth = 4;
  const pad = 28;
  tctx.strokeRect(pad, pad, texCanvas.width - pad * 2, texCanvas.height - pad * 2);
  // センターライン＆サークル
  tctx.beginPath();
  tctx.moveTo(texCanvas.width / 2, pad);
  tctx.lineTo(texCanvas.width / 2, texCanvas.height - pad);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(texCanvas.width / 2, texCanvas.height / 2, 68, 0, Math.PI * 2);
  tctx.stroke();
  // 左右ペナルティエリア
  tctx.strokeRect(pad, texCanvas.height / 2 - 125, 145, 250);
  tctx.strokeRect(texCanvas.width - pad - 145, texCanvas.height / 2 - 125, 145, 250);

  const pitchTex = new THREE.CanvasTexture(texCanvas);
  const pitchMat = new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.92 });
  const pitchGeo = new THREE.PlaneGeometry(PITCH_W + 6, PITCH_H + 6);
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.receiveShadow = true;
  scene.add(pitchMesh);

  // スタジアム周囲の観客スタンド（立体壁）
  const standMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.95 });
  const backStand = new THREE.Mesh(new THREE.BoxGeometry(PITCH_W + 24, 10, 8), standMat);
  backStand.position.set(0, 5, -HALF_H - 9);
  scene.add(backStand);

  // 左右3Dゴール
  goalNetLeft = create3DGoal(-HALF_W, 1);
  goalNetRight = create3DGoal(HALF_W, -1);
}

function create3DGoal(gx, dirSign) {
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.3 });
  const postGeo = new THREE.CylinderGeometry(0.11, 0.11, GOAL_H, 10);

  const p1 = new THREE.Mesh(postGeo, postMat);
  p1.position.set(gx, GOAL_H / 2, -GOAL_W / 2);
  p1.castShadow = true;
  group.add(p1);

  const p2 = new THREE.Mesh(postGeo, postMat);
  p2.position.set(gx, GOAL_H / 2, GOAL_W / 2);
  p2.castShadow = true;
  group.add(p2);

  const barGeo = new THREE.CylinderGeometry(0.11, 0.11, GOAL_W + 0.2, 10);
  const bar = new THREE.Mesh(barGeo, postMat);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(gx, GOAL_H, 0);
  bar.castShadow = true;
  group.add(bar);

  const netMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.45 });
  const net = new THREE.Mesh(new THREE.BoxGeometry(2.2, GOAL_H, GOAL_W), netMat);
  net.position.set(gx - dirSign * 1.1, GOAL_H / 2, 0);
  group.add(net);

  scene.add(group);
  return net;
}

function build3DBall() {
  const geo = new THREE.SphereGeometry(0.32, 20, 20);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  ballMesh = new THREE.Mesh(geo, mat);
  ballMesh.castShadow = true;
  scene.add(ballMesh);

  // ボール専用の接地ドロップシャドウ（高さでサイズ縮小）
  const sGeo = new THREE.CircleGeometry(0.38, 16);
  const sMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.48 });
  ballShadowMesh = new THREE.Mesh(sGeo, sMat);
  ballShadowMesh.rotation.x = -Math.PI / 2;
  ballShadowMesh.position.y = 0.02;
  scene.add(ballShadowMesh);
}

// =========================================================
// 2. 立体3D選手モデル生成（頭・胴体・手足・操作リング）
// =========================================================
function createPlayer3DModel(teamColor, isGk) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: isGk ? 0xeab308 : teamColor, roughness: 0.65 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: isGk ? 0x1e293b : (teamColor === 0x0284c7 ? 0xf8fafc : 0x111827) });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xfcd34d, roughness: 0.7 });

  // 胴体
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.9, 0.42), bodyMat);
  torso.position.y = 1.35;
  torso.castShadow = true;
  group.add(torso);

  // 頭
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), skinMat);
  head.position.y = 2.08;
  head.castShadow = true;
  group.add(head);

  // 左右脚（アニメーション用）
  const legGeo = new THREE.BoxGeometry(0.25, 0.85, 0.25);
  const leftLeg = new THREE.Mesh(legGeo, shortsMat);
  leftLeg.position.set(-0.2, 0.45, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, shortsMat);
  rightLeg.position.set(0.2, 0.45, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  // 操作選手リング
  const ringGeo = new THREE.RingGeometry(0.65, 0.9, 24);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const cursorRing = new THREE.Mesh(ringGeo, ringMat);
  cursorRing.rotation.x = -Math.PI / 2;
  cursorRing.position.y = 0.04;
  cursorRing.visible = false;
  group.add(cursorRing);

  scene.add(group);
  return { group, leftLeg, rightLeg, cursorRing };
}

// =========================================================
// 3. 試合開始・チーム構築
// =========================================================
function startMatch(modeType, config) {
  currentMatchConfig = { modeType, ...config };
  document.getElementById('match-menu-screen').classList.add('hidden');
  document.getElementById('match-gameplay-screen').classList.remove('hidden');
  document.getElementById('match-banner-overlay').classList.add('hidden');
  document.getElementById('hud-mode-title').textContent = config.name;

  initThreeJS();

  matchState = {
    scoreHome: 0, scoreAway: 0, elapsedSec: 0,
    halfTimeTriggered: false, paused: false,
    lastTouchTeam: 'home', homePossessionTime: 0, awayPossessionTime: 0,
    homeShots: 0, awayShots: 0
  };
  document.getElementById('score-home').textContent = '0';
  document.getElementById('score-away').textContent = '0';

  buildTeams3D(config.aiLevel || 1.0);
  resetKickoff('home');
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(false);

  matchActive = true;
  if (matchLoopId) cancelAnimationFrame(matchLoopId);
  let lastTime = performance.now();

  const loop = (now) => {
    if (!matchActive) return;
    const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    updateMatch(dt);
    renderer.render(scene, camera);
    drawRadar();
    matchLoopId = requestAnimationFrame(loop);
  };
  matchLoopId = requestAnimationFrame(loop);
}

function buildTeams3D(aiLevel) {
  homePlayers = squadData.starters.map((p) => {
    // マイチーム画面の配置を3Dピッチ（-52.5〜+52.5, -34〜+34）に変換
    const bx = ((100 - p.y) / 100) * (PITCH_W * 0.48) - HALF_W + 4;
    const bz = (p.x / 100) * (PITCH_H - 10) - HALF_H + 5;
    const model = createPlayer3DModel(0x0284c7, p.pos === 'GK');
    return {
      name: p.name, pos: p.pos, ovr: p.ovr, team: 'home',
      baseX: bx, baseZ: bz, x: bx, z: bz, vx: 0, vz: 0,
      facingX: 1, facingZ: 0, runCycle: 0, slideTimer: 0, slideVx: 0, slideVz: 0,
      maxSpeed: 8.6 + (p.ovr - 55) * 0.055,
      kickPower: 28 + (p.ovr - 55) * 0.28,
      ...model
    };
  });

  const cpuForm = [
    { pos: 'GK', x: HALF_W - 2.5, z: 0 },
    { pos: 'RB', x: 30, z: -20 }, { pos: 'CB', x: 33, z: -7 }, { pos: 'CB', x: 33, z: 7 }, { pos: 'LB', x: 30, z: 20 },
    { pos: 'DMF', x: 20, z: 0 }, { pos: 'CMF', x: 14, z: -12 }, { pos: 'CMF', x: 14, z: 12 },
    { pos: 'RWG', x: 4, z: -18 }, { pos: 'CF', x: 3, z: 0 }, { pos: 'LWG', x: 4, z: 18 }
  ];

  const baseOvr = Math.round(74 * aiLevel);
  awayPlayers = cpuForm.map((slot) => {
    const model = createPlayer3DModel(0xdc2626, slot.pos === 'GK');
    return {
      name: `CPU ${slot.pos}`, pos: slot.pos, ovr: baseOvr, team: 'away',
      baseX: slot.x, baseZ: slot.z, x: slot.x, z: slot.z, vx: 0, vz: 0,
      facingX: -1, facingZ: 0, runCycle: 0, slideTimer: 0, slideVx: 0, slideVz: 0,
      maxSpeed: (8.0 + (baseOvr - 55) * 0.05) * Math.min(1.22, aiLevel),
      kickPower: 27 * aiLevel,
      aiCooldown: 0.3,
      ...model
    };
  });

  controlledPlayer = homePlayers.find(p => p.pos !== 'GK') || homePlayers[0];
}

function resetKickoff(kickoffTeam) {
  ball.x = 0; ball.y = 0.32; ball.z = 0;
  ball.vx = 0; ball.vy = 0; ball.vz = 0;
  ball.owner = null; ball.lastKicker = null; ball.kickIgnoreTimer = 0;

  homePlayers.forEach(p => {
    p.x = Math.min(-2, p.baseX); p.z = p.baseZ;
    p.vx = 0; p.vz = 0; p.slideTimer = 0;
  });
  awayPlayers.forEach(p => {
    p.x = Math.max(2, p.baseX); p.z = p.baseZ;
    p.vx = 0; p.vz = 0; p.slideTimer = 0; p.aiCooldown = 0.35;
  });

  if (kickoffTeam === 'home') {
    const kicker = homePlayers.find(p => p.pos === 'CF') || homePlayers.find(p => p.pos !== 'GK') || homePlayers[0];
    kicker.x = -1.2; kicker.z = 0;
    ball.owner = kicker;
    controlledPlayer = kicker;
  } else {
    const kicker = awayPlayers.find(p => p.pos === 'CF') || awayPlayers[9];
    kicker.x = 1.2; kicker.z = 0;
    ball.owner = kicker;
  }
}

// =========================================================
// 4. メイン更新ループ（滑らか物理＋アクション割り込み）
// =========================================================
function getMoveInput() {
  if (Math.hypot(stickVec.x, stickVec.z) > 0.08) return stickVec;
  let kx = 0, kz = 0;
  if (keyState['KeyA'] || keyState['ArrowLeft']) kx -= 1;
  if (keyState['KeyD'] || keyState['ArrowRight']) kx += 1;
  if (keyState['KeyW'] || keyState['ArrowUp']) kz -= 1;
  if (keyState['KeyS'] || keyState['ArrowDown']) kz += 1;
  const len = Math.hypot(kx, kz);
  return len > 0 ? { x: kx / len, z: kz / len } : { x: 0, z: 0 };
}

function steerPlayer(p, tvx, tvz, dt) {
  if (p.slideTimer > 0) {
    p.slideTimer -= dt;
    const ratio = p.slideTimer / 0.34;
    p.vx = p.slideVx * ratio;
    p.vz = p.slideVz * ratio;
    p.x = Math.max(-HALF_W + 1, Math.min(HALF_W - 1, p.x + p.vx * dt));
    p.z = Math.max(-HALF_H + 1, Math.min(HALF_H - 1, p.z + p.vz * dt));

    if (Math.hypot(p.x - ball.x, p.z - ball.z) < 2.1 && ball.y < 1.2) {
      if (!ball.owner || ball.owner.team !== p.team) {
        ball.owner = p;
        if (p.team === 'home') { controlledPlayer = p; showToast('💥 ナイススライディング！'); }
      }
    }
    return;
  }

  const blend = Math.min(1, 14 * dt);
  p.vx += (tvx - p.vx) * blend;
  p.vz += (tvz - p.vz) * blend;
  const spd = Math.hypot(p.vx, p.vz);
  if (spd > 0.3) {
    p.facingX = p.vx / spd;
    p.facingZ = p.vz / spd;
    p.runCycle += spd * dt * 2.1;
  }
  p.x = Math.max(-HALF_W + 1, Math.min(HALF_W - 1, p.x + p.vx * dt));
  p.z = Math.max(-HALF_H + 1, Math.min(HALF_H - 1, p.z + p.vz * dt));
}

function updateMatch(dt) {
  if (matchState.paused) return;
  if (ball.kickIgnoreTimer > 0) ball.kickIgnoreTimer = Math.max(0, ball.kickIgnoreTimer - dt);

  if (ball.owner) {
    if (ball.owner.team === 'home') matchState.homePossessionTime += dt;
    else matchState.awayPossessionTime += dt;
  }

  matchState.elapsedSec += dt;
  const gameMin = Math.min(90, Math.floor(matchState.elapsedSec));
  document.getElementById('match-clock').textContent = `${gameMin < 45 ? '1st' : '2nd'} ${String(gameMin).padStart(2, '0')}:00`;

  if (gameMin >= 45 && !matchState.halfTimeTriggered) {
    matchState.halfTimeTriggered = true;
    matchState.paused = true;
    if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(true);
    document.getElementById('banner-title').textContent = `HALF TIME ${matchState.scoreHome} - ${matchState.scoreAway}`;
    document.getElementById('banner-sub').textContent = '前半終了！';
    document.getElementById('match-stats-panel').classList.add('hidden');
    document.getElementById('banner-secondhalf-btn').classList.remove('hidden');
    document.getElementById('banner-action-btn').classList.add('hidden');
    document.getElementById('match-banner-overlay').classList.remove('hidden');
    return;
  }
  if (gameMin >= 90) { endMatch(); return; }

  if (isChargingShot) {
    shotCharge = Math.min(1, shotCharge + dt * 1.65);
    document.getElementById('shot-gauge-fill').style.width = `${shotCharge * 100}%`;
  }

  // 味方がボール保持したら即カーソル自動同期
  if (ball.owner && ball.owner.team === 'home' && controlledPlayer !== ball.owner) {
    controlledPlayer = ball.owner;
    isPressingActive = false;
    isMatchupActive = false;
  }

  // 操作選手の移動
  const weAreDefending = !ball.owner || ball.owner.team !== 'home';
  if (controlledPlayer) {
    if (weAreDefending && isPressingActive) {
      const dx = ball.x - controlledPlayer.x;
      const dz = ball.z - controlledPlayer.z;
      const d = Math.max(0.1, Math.hypot(dx, dz));
      steerPlayer(controlledPlayer, (dx / d) * controlledPlayer.maxSpeed * 1.12, (dz / d) * controlledPlayer.maxSpeed * 1.12, dt);
    } else {
      const inp = getMoveInput();
      const mult = (weAreDefending && isMatchupActive) ? 0.85 : 1.0;
      steerPlayer(controlledPlayer, inp.x * controlledPlayer.maxSpeed * mult, inp.z * controlledPlayer.maxSpeed * mult, dt);
    }
  }

  // 味方・敵AI（強化ゾーンディフェンス搭載）
  updateTeamAI(homePlayers, awayPlayers, 'home', dt);
  updateTeamAI(awayPlayers, homePlayers, 'away', dt);

  updateBallPhysics3D(dt);
  sync3DModels();

  // ダイナミック3D中継カメラ追従
  const camTargetX = ball.x * 0.72;
  const camTargetZ = ball.z * 0.55 + 42;
  camera.position.x += (camTargetX - camera.position.x) * 4.5 * dt;
  camera.position.z += (camTargetZ - camera.position.z) * 4.5 * dt;
  camera.lookAt(ball.x * 0.65, 0, ball.z * 0.35);

  updatePadLabels();
}

function updateTeamAI(team, oppTeam, side, dt) {
  const isHome = side === 'home';
  const myGoalX = isHome ? -HALF_W : HALF_W;
  const enemyGoalX = isHome ? HALF_W : -HALF_W;
  const weHaveBall = ball.owner && ball.owner.team === side;

  // 守備時にボールに一番近いDFを1人選出（団子サッカー防止）
  const fieldPlayers = team.filter(p => p.pos !== 'GK' && p !== (isHome ? controlledPlayer : null));
  let presser = fieldPlayers[0];
  let bestD = Infinity;
  fieldPlayers.forEach(p => {
    const d = Math.hypot(p.x - ball.x, p.z - ball.z);
    if (d < bestD) { bestD = d; presser = p; }
  });

  team.forEach(p => {
    if (p.aiCooldown > 0) p.aiCooldown -= dt;
    if (isHome && p === controlledPlayer) return;

    // GK AI
    if (p.pos === 'GK') {
      const targetZ = Math.max(-GOAL_W / 2 + 0.6, Math.min(GOAL_W / 2 - 0.6, ball.z));
      const dx = (myGoalX + (isHome ? 2.2 : -2.2)) - p.x;
      const dz = targetZ - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3) steerPlayer(p, (dx / d) * p.maxSpeed * 0.9, (dz / d) * p.maxSpeed * 0.9, dt);
      else steerPlayer(p, 0, 0, dt);
      return;
    }

    // CPUボール保持時の判断（シュート・パス・ドリブル）
    if (!isHome && ball.owner === p) {
      const distToGoal = Math.hypot(p.x - enemyGoalX, p.z);
      if (distToGoal < 24 && p.aiCooldown <= 0) {
        const targetZ = (Math.random() - 0.5) * 5.2;
        kickBallToward(p, enemyGoalX, targetZ, p.kickPower * 1.15, 2.2);
        return;
      }
      // 近くに敵が来たら味方へパス
      const nearDef = oppTeam.find(d => Math.hypot(d.x - p.x, d.z - p.z) < 6.0);
      if (nearDef && p.aiCooldown <= 0) {
        const mate = team.find(m => m !== p && m.pos !== 'GK' && m.x < p.x + 2);
        if (mate) {
          kickBallToward(p, mate.x - 3, mate.z, 24, 0.2);
          p.aiCooldown = 0.65;
          return;
        }
      }
      const dx = enemyGoalX - p.x;
      const dz = -p.z * 0.3;
      const d = Math.max(0.1, Math.hypot(dx, dz));
      steerPlayer(p, (dx / d) * p.maxSpeed * 0.92, (dz / d) * p.maxSpeed * 0.92, dt);
      return;
    }

    // 守備時の強化ゾーンディフェンス（ゴールとボールの間を必ず塞ぐ！）
    if (!weHaveBall && p === presser) {
      const blockX = ball.x * 0.8 + myGoalX * 0.2;
      const blockZ = ball.z * 0.9;
      const dx = blockX - p.x;
      const dz = blockZ - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.4) steerPlayer(p, (dx / d) * p.maxSpeed * 0.96, (dz / d) * p.maxSpeed * 0.96, dt);
      else steerPlayer(p, 0, 0, dt);
      return;
    }

    // ベースポジション＋ボールスライド連動
    const tx = p.baseX + ball.x * 0.38;
    const tz = p.baseZ + ball.z * 0.25;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.6) steerPlayer(p, (dx / d) * p.maxSpeed * 0.85, (dz / d) * p.maxSpeed * 0.85, dt);
    else steerPlayer(p, 0, 0, dt);
  });
}

// =========================================================
// 5. 3Dボール物理＆アクション最優先キック
// =========================================================
function updateBallPhysics3D(dt) {
  if (ball.owner) {
    matchState.lastTouchTeam = ball.owner.team;
    ball.x = ball.owner.x + ball.owner.facingX * 0.72;
    ball.z = ball.owner.z + ball.owner.facingZ * 0.72;
    ball.y = 0.32;

    // 守備によるボール奪取判定
    const opps = ball.owner.team === 'home' ? awayPlayers : homePlayers;
    for (const opp of opps) {
      if (opp.pos === 'GK' || opp.slideTimer > 0) continue;
      const isMatch = (opp.team === 'home' && opp === controlledPlayer && isMatchupActive);
      const reach = isMatch ? 1.85 : 1.2;
      if (Math.hypot(opp.x - ball.x, opp.z - ball.z) < reach && Math.random() < (isMatch ? 0.25 : 0.08)) {
        ball.owner = opp;
        if (opp.team === 'home') controlledPlayer = opp;
        break;
      }
    }
    return;
  }

  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;
  ball.y += ball.vy * dt;

  // 重力＆芝生バウンド
  if (ball.y > 0.32 || ball.vy > 0) {
    ball.vy -= 22 * dt;
    if (ball.y <= 0.32) {
      ball.y = 0.32;
      ball.vy = Math.abs(ball.vy) > 2.0 ? -ball.vy * 0.52 : 0;
      ball.vx *= 0.86;
      ball.vz *= 0.86;
    }
  } else {
    ball.y = 0.32;
    ball.vx *= Math.pow(0.45, dt);
    ball.vz *= Math.pow(0.45, dt);
  }

  // ゴール判定
  if (ball.x > HALF_W && Math.abs(ball.z) < GOAL_W / 2 && ball.y < GOAL_H) {
    handleGoal('home'); return;
  }
  if (ball.x < -HALF_W && Math.abs(ball.z) < GOAL_W / 2 && ball.y < GOAL_H) {
    handleGoal('away'); return;
  }

  // ラインアウト時は簡易スローイン／ゴールキック
  if (Math.abs(ball.x) > HALF_W + 1 || Math.abs(ball.z) > HALF_H + 1) {
    ball.x = Math.max(-HALF_W + 2, Math.min(HALF_W - 2, ball.x));
    ball.z = Math.max(-HALF_H + 2, Math.min(HALF_H - 2, ball.z));
    ball.vx *= -0.3; ball.vz *= -0.3;
  }

  // トラップ＆パスカット（蹴った直後の吸い戻し完全防止）
  if (ball.y < 2.2) {
    const all = [...homePlayers, ...awayPlayers];
    for (const p of all) {
      if (p === ball.lastKicker && ball.kickIgnoreTimer > 0) continue;
      const isMatch = (p.team === 'home' && p === controlledPlayer && isMatchupActive);
      const reach = p.pos === 'GK' ? 1.8 : (isMatch ? 2.1 : 1.25);
      if (Math.hypot(p.x - ball.x, p.z - ball.z) < reach) {
        ball.owner = p;
        ball.vx = 0; ball.vy = 0; ball.vz = 0;
        if (p.team === 'home') controlledPlayer = p;
        break;
      }
    }
  }
}

function kickBallToward(kicker, tx, tz, speed, vy = 0) {
  const dx = tx - ball.x;
  const dz = tz - ball.z;
  const dist = Math.max(0.1, Math.hypot(dx, dz));
  ball.owner = null;
  ball.lastKicker = kicker;
  ball.kickIgnoreTimer = 0.25; // ドリブル即キャンセル＆吸い戻し防止！
  ball.vx = (dx / dist) * speed;
  ball.vz = (dz / dist) * speed;
  ball.vy = vy;
  matchState.lastTouchTeam = kicker.team;

  if ((kicker.team === 'home' && tx > HALF_W - 5) || (kicker.team === 'away' && tx < -HALF_W + 5)) {
    if (kicker.team === 'home') matchState.homeShots++;
    else matchState.awayShots++;
  }
  if (typeof StadiumSound !== 'undefined') StadiumSound.playKick(speed > 32);
}

// 【最優先割り込み】ボタン押下でドリブルを即キャンセルして必ず蹴る
function executeAction(action) {
  if (!matchActive || matchState.paused) return;

  const canKick = (ball.owner && ball.owner.team === 'home') ||
    (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.z - ball.z) < 2.5);

  if (canKick) {
    const passer = (ball.owner && ball.owner.team === 'home') ? ball.owner : controlledPlayer;
    const inp = getMoveInput();
    const aimX = Math.hypot(inp.x, inp.z) > 0.1 ? inp.x : (passer.facingX || 1);
    const aimZ = Math.hypot(inp.x, inp.z) > 0.1 ? inp.z : (passer.facingZ || 0);

    if (action === 'pass' || action === 'through' || action === 'loft') {
      let target = null, bestScore = -999;
      homePlayers.forEach(m => {
        if (m === passer) return;
        const dx = m.x - passer.x, dz = m.z - passer.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.5) return;
        const dot = (dx * aimX + dz * aimZ) / dist;
        const score = dot * 45 - dist * 0.25;
        if (score > bestScore) { bestScore = score; target = m; }
      });

      const tx = target ? target.x + (action === 'through' ? 9 : 0) : passer.x + aimX * 22;
      const tz = target ? target.z : passer.z + aimZ * 22;
      const spd = action === 'through' ? 30 : 26;
      const vy = action === 'loft' ? 9.5 : 0.2;
      kickBallToward(passer, tx, tz, spd, vy);
      if (target) controlledPlayer = target;
    }
    return;
  }

  // 守備時
  if (action === 'pass') {
    let best = homePlayers.find(p => p.pos !== 'GK');
    let bestD = Infinity;
    homePlayers.forEach(p => {
      if (p.pos === 'GK') return;
      const d = Math.hypot(p.x - ball.x, p.z - ball.z);
      if (d < bestD) { bestD = d; best = p; }
    });
    controlledPlayer = best;
  } else if (action === 'shoot' && controlledPlayer && controlledPlayer.slideTimer <= 0) {
    const dx = ball.x - controlledPlayer.x;
    const dz = ball.z - controlledPlayer.z;
    const d = Math.max(0.1, Math.hypot(dx, dz));
    controlledPlayer.slideTimer = 0.34;
    controlledPlayer.slideVx = (dx / d) * 16;
    controlledPlayer.slideVz = (dz / d) * 16;
  }
}

function fireShot(charge) {
  const shooter = (ball.owner && ball.owner.team === 'home') ? ball.owner : controlledPlayer;
  if (!shooter) return;
  const inp = getMoveInput();
  const targetZ = Math.max(-3.1, Math.min(3.1, inp.z * 3.1));
  const power = shooter.kickPower * (0.95 + charge * 0.55);
  kickBallToward(shooter, HALF_W + 1.5, targetZ, power, 1.4 + charge * 2.2);
}

// =========================================================
// 6. Three.js モデル位置＆アニメーション同期
// =========================================================
function sync3DModels() {
  ballMesh.position.set(ball.x, ball.y, ball.z);
  ballShadowMesh.position.set(ball.x, 0.03, ball.z);
  const s = Math.max(0.35, 1 - ball.y * 0.12);
  ballShadowMesh.scale.set(s, s, 1);

  [...homePlayers, ...awayPlayers].forEach(p => {
    p.group.position.set(p.x, p.slideTimer > 0 ? -0.55 : 0, p.z);
    p.group.rotation.y = Math.atan2(p.facingX, p.facingZ);
    p.group.rotation.x = p.slideTimer > 0 ? -1.1 : 0;

    const swing = Math.sin(p.runCycle) * 0.55;
    p.leftLeg.rotation.x = swing;
    p.rightLeg.rotation.x = -swing;

    p.cursorRing.visible = (p === controlledPlayer);
    if (p === controlledPlayer) {
      p.cursorRing.material.color.setHex(
        isMatchupActive ? 0x38bdf8 : (isPressingActive ? 0xf97316 : 0xfacc15)
      );
    }
  });
}

function drawRadar() {
  const rc = document.getElementById('radar-canvas');
  if (!rc) return;
  const rctx = rc.getContext('2d');
  rctx.clearRect(0, 0, rc.width, rc.height);
  rctx.strokeStyle = 'rgba(255,255,255,0.4)';
  rctx.beginPath(); rctx.moveTo(rc.width / 2, 0); rctx.lineTo(rc.width / 2, rc.height); rctx.stroke();

  homePlayers.forEach(p => {
    rctx.fillStyle = p === controlledPlayer ? '#facc15' : '#38bdf8';
    rctx.beginPath();
    rctx.arc(((p.x + HALF_W) / PITCH_W) * rc.width, ((p.z + HALF_H) / PITCH_H) * rc.height, 2.5, 0, Math.PI * 2);
    rctx.fill();
  });
  awayPlayers.forEach(p => {
    rctx.fillStyle = '#f87171';
    rctx.beginPath();
    rctx.arc(((p.x + HALF_W) / PITCH_W) * rc.width, ((p.z + HALF_H) / PITCH_H) * rc.height, 2.5, 0, Math.PI * 2);
    rctx.fill();
  });
  rctx.fillStyle = '#ffffff';
  rctx.beginPath();
  rctx.arc(((ball.x + HALF_W) / PITCH_W) * rc.width, ((ball.z + HALF_H) / PITCH_H) * rc.height, 2.5, 0, Math.PI * 2);
  rctx.fill();
}

function updatePadLabels() {
  const atk = (ball.owner && ball.owner.team === 'home') ||
    (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.z - ball.z) < 2.2);
  document.getElementById('btn-pad-top').textContent = atk ? 'スルー' : 'プレス';
  document.getElementById('btn-pad-left').textContent = atk ? 'シュート' : 'スライ';
  document.getElementById('btn-pad-right').textContent = atk ? 'フライ' : 'マッチ';
  document.getElementById('btn-pad-bottom').textContent = atk ? 'パス' : '切替';
}

function handleGoal(team) {
  matchState.paused = true;
  if (typeof StadiumSound !== 'undefined') StadiumSound.playGoalCheer();
  if (team === 'home') matchState.scoreHome++; else matchState.scoreAway++;
  document.getElementById('score-home').textContent = matchState.scoreHome;
  document.getElementById('score-away').textContent = matchState.scoreAway;
  const banner = document.getElementById('match-banner-overlay');
  document.getElementById('banner-title').textContent = 'GOAL!!';
  document.getElementById('banner-sub').textContent = team === 'home' ? 'MY DREAM CLUB ゴール！' : 'CPU ゴール！';
  document.getElementById('match-stats-panel').classList.add('hidden');
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');
  document.getElementById('banner-action-btn').classList.add('hidden');
  banner.classList.remove('hidden');
  setTimeout(() => { banner.classList.add('hidden'); resetKickoff(team === 'home' ? 'away' : 'home'); matchState.paused = false; }, 1600);
}

function startSecondHalf() {
  document.getElementById('match-banner-overlay').classList.add('hidden');
  resetKickoff('away');
  matchState.paused = false;
}

function endMatch() {
  matchState.paused = true;
  if (typeof StadiumSound !== 'undefined') StadiumSound.playWhistle(true);
  const total = Math.max(0.1, matchState.homePossessionTime + matchState.awayPossessionTime);
  const hp = Math.round((matchState.homePossessionTime / total) * 100);
  document.getElementById('stat-possession').textContent = `${hp}% - ${100 - hp}%`;
  document.getElementById('stat-shots').textContent = `${matchState.homeShots} - ${matchState.awayShots}`;
  document.getElementById('match-stats-panel').classList.remove('hidden');
  document.getElementById('banner-title').textContent = `FULL TIME ${matchState.scoreHome} - ${matchState.scoreAway}`;
  document.getElementById('banner-sub').textContent = '試合終了！';
  document.getElementById('banner-secondhalf-btn').classList.add('hidden');
  document.getElementById('banner-action-btn').classList.remove('hidden');
  document.getElementById('match-banner-overlay').classList.remove('hidden');
}

function finishMatchAndReturn() {
  matchActive = false;
  document.getElementById('match-gameplay-screen').classList.add('hidden');
  openMatchMenu();
}
function abortMatch() { finishMatchAndReturn(); }

// =========================================================
// 7. フローティングスティック（左半分どこでも出現）＋独立ボタン
// =========================================================
(function initControls() {
  const area = document.getElementById('floating-stick-area');
  const base = document.getElementById('floating-stick-base');
  const knob = document.getElementById('floating-stick-knob');
  let stickPtr = null;
  let originX = 0, originY = 0;

  area.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickPtr = e.pointerId;
    area.setPointerCapture(e.pointerId);
    const rect = area.getBoundingClientRect();
    originX = e.clientX - rect.left;
    originY = e.clientY - rect.top;
    base.style.left = `${originX}px`;
    base.style.top = `${originY}px`;
    base.classList.remove('hidden');
    knob.style.transform = 'translate(0px, 0px)';
  });

  area.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPtr) return;
    const rect = area.getBoundingClientRect();
    let dx = (e.clientX - rect.left) - originX;
    let dy = (e.clientY - rect.top) - originY;
    const maxR = 45;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    stickVec.x = dx / maxR;
    stickVec.z = dy / maxR;
  });

  const endStick = () => {
    stickPtr = null;
    stickVec.x = 0; stickVec.z = 0;
    base.classList.add('hidden');
  };
  area.addEventListener('pointerup', endStick);
  area.addEventListener('pointercancel', endStick);

  const bindBtn = (id, action) => {
    const btn = document.getElementById(id);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      btn.classList.add('active-press');
      const atk = (ball.owner && ball.owner.team === 'home') ||
        (!ball.owner && controlledPlayer && Math.hypot(controlledPlayer.x - ball.x, controlledPlayer.z - ball.z) < 2.5);
      if (atk) {
        if (action === 'shoot') { isChargingShot = true; shotCharge = 0.25; }
        else executeAction(action);
      } else {
        if (action === 'through') isPressingActive = true;
        else if (action === 'loft') isMatchupActive = true;
        else executeAction(action);
      }
    });
    const rel = () => {
      btn.classList.remove('active-press');
      if (action === 'through') isPressingActive = false;
      if (action === 'loft') isMatchupActive = false;
      if (action === 'shoot' && isChargingShot) {
        isChargingShot = false;
        document.getElementById('shot-gauge-fill').style.width = '0%';
        fireShot(shotCharge);
      }
    };
    btn.addEventListener('pointerup', rel);
    btn.addEventListener('pointerleave', rel);
    btn.addEventListener('pointercancel', rel);
  };

  bindBtn('btn-pad-bottom', 'pass');
  bindBtn('btn-pad-top', 'through');
  bindBtn('btn-pad-right', 'loft');
  bindBtn('btn-pad-left', 'shoot');

  window.addEventListener('keydown', (e) => {
    keyState[e.code] = true;
    if (!matchActive || matchState.paused || e.repeat) return;
    if (e.code === 'KeyJ') executeAction('pass');
    if (e.code === 'KeyI') executeAction('through');
    if (e.code === 'KeyL') executeAction('loft');
    if (e.code === 'KeyK') { isChargingShot = true; shotCharge = 0.35; }
  });
  window.addEventListener('keyup', (e) => {
    keyState[e.code] = false;
    if (e.code === 'KeyK' && isChargingShot) {
      isChargingShot = false;
      document.getElementById('shot-gauge-fill').style.width = '0%';
      fireShot(shotCharge);
    }
  });
})();
