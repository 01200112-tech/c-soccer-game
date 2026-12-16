// =========================================================
// 最強タクティカルAI頭脳（本家イーフト レジェンド級思考エンジン）
// パス＆ゴー / パスコース評価 / フェイント回避 / 2人目プレス＆カバーシャドウ
// =========================================================

const TacticalAI = {
  // パスコースの「通りやすさ＆危険度」を数値化する評価関数
  evaluatePassLane(passer, receiver, defenders, attackingGoalX) {
    const dx = receiver.x - passer.x;
    const dy = receiver.y - passer.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4 || dist > 48) return -999;

    // 1. 相手ディフェンダーによるパスカット危険度（線分と点の距離）
    let interceptionRisk = 0;
    for (const def of defenders) {
      if (def.pos === 'GK') continue;
      const t = Math.max(0, Math.min(1, ((def.x - passer.x) * dx + (def.y - passer.y) * dy) / (dist * dist)));
      const projX = passer.x + t * dx;
      const projY = passer.y + t * dy;
      const perpDist = Math.hypot(def.x - projX, def.y - projY);
      if (perpDist < 3.2) {
        interceptionRisk += (3.2 - perpDist) * 28;
      }
    }

    // 2. ゴールへの前進度ボーナス
    const progress = (attackingGoalX === 0)
      ? (passer.x - receiver.x)
      : (receiver.x - passer.x);

    // 3. 受け手の周囲のフリー度（スペース評価）
    let nearestDefDist = 20;
    for (const def of defenders) {
      const d = Math.hypot(def.x - receiver.x, def.y - receiver.y);
      if (d < nearestDefDist) nearestDefDist = d;
    }

    return progress * 1.6 + nearestDefDist * 2.4 - interceptionRisk - dist * 0.25;
  },

  // =========================================================
  // 相手CPU（LEGEND AI）の11人全体戦術思考
  // =========================================================
  updateLegendAwayAI(dt, aiLevel) {
    const goalX = 0; // CPUは左ゴール（x=0）を狙う
    const centerY = PITCH_H / 2;

    // 守備時の役割分担（1stプレッサー・2ndパスコース遮断カバー）
    const fieldAway = awayPlayers.filter(p => p.pos !== 'GK');
    const sortedByBall = [...fieldAway].sort((a, b) =>
      Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y)
    );
    const primaryPresser = sortedByBall[0];
    const secondaryCover = sortedByBall[1];

    awayPlayers.forEach(p => {
      // クールダウン更新
      if (p.aiCooldown > 0) p.aiCooldown -= dt;
      if (p.passAndGoTimer > 0) p.passAndGoTimer -= dt;
      if (p.feintTimer > 0) p.feintTimer -= dt;

      // ---------------------------------------------------
      // 1. CPU GK AI（鋭い反応のダイビングセーブ＆1対1飛び出し）
      // ---------------------------------------------------
      if (p.pos === 'GK') {
        if (p.gkDiveTimer > 0) {
          p.gkDiveTimer -= dt;
          p.y += p.gkDiveDirY * 6.4 * dt;
          return;
        }
        // 枠内高速シュート反応
        if (!ball.owner && ball.vx > 13 && ball.x > 74 && Math.abs(ball.y - centerY) < 10) {
          const predictedY = ball.y + (ball.vy / Math.max(1, ball.vx)) * (PITCH_W - 2 - ball.x);
          if (Math.abs(predictedY - p.y) > 0.7 && Math.abs(predictedY - centerY) < 6.5) {
            p.gkDiveTimer = 0.48;
            p.gkDiveDirY = predictedY > p.y ? 1 : -1;
            return;
          }
        }
        // 1対1で相手FWがペナルティエリアに侵入したら角度を消す飛び出し
        const isOneOnOne = ball.owner && ball.owner.team === 'home' && ball.x > 88 && Math.abs(ball.y - centerY) < 12;
        const targetGkX = isOneOnOne ? Math.max(PITCH_W - 9, ball.x + 2.5) : (ball.x > 84 ? PITCH_W - 4.2 : PITCH_W - 2.0);
        const targetGkY = Math.max(29.8, Math.min(38.2, ball.y));
        movePlayerToward(p, targetGkX, targetGkY, p.speed * 0.96, dt);
        return;
      }

      // ---------------------------------------------------
      // 2. CPU ボール保持時の超高度攻撃判断
      // ---------------------------------------------------
      if (ball.owner === p) {
        this.executeCpuBallCarrierLogic(p, dt, aiLevel);
        return;
      }

      // ---------------------------------------------------
      // 3. CPU 味方がボール保持時（パス＆ゴー / 裏抜け / サポート）
      // ---------------------------------------------------
      if (ball.owner && ball.owner.team === 'away') {
        const carrier = ball.owner;
        // パス＆ゴー発動中：パスを出した直後に猛ダッシュで前線へ抜け出す！
        if (p.passAndGoTimer > 0) {
          movePlayerToward(p, Math.max(12, p.x - 14), p.y + (centerY - p.y) * 0.2, p.speed * 1.06, dt);
          return;
        }

        // FW・ウイングは相手のオフサイドラインギリギリからダイアゴナルラン
        if (['CF', 'LWG', 'RWG'].includes(p.pos) && carrier.x < 68) {
          const homeOffside = getOffsideLineX('home');
          const runX = Math.max(homeOffside + 1.2, Math.min(55, p.baseX - (PITCH_W - carrier.x) * 0.55));
          const runY = p.pos === 'CF'
            ? centerY + Math.sin(matchState.elapsedSec * 1.8) * 6.5
            : p.baseY + (centerY - p.baseY) * 0.22;
          movePlayerToward(p, runX, runY, p.speed * 0.92, dt);
          return;
        }

        // 中盤・SBはパスを受けやすいサポートトライアングルを形成
        const supportX = Math.max(14, Math.min(92, p.baseX - (PITCH_W - carrier.x) * 0.48));
        const supportY = p.baseY + (carrier.y - centerY) * 0.35;
        movePlayerToward(p, supportX, supportY, p.speed * 0.84, dt);
        return;
      }

      // ---------------------------------------------------
      // 4. CPU 守備時（1st猛プレス ＋ 2ndパスコース遮断カバーシャドウ）
      // ---------------------------------------------------
      if (p === primaryPresser) {
        // ボール保持者の進路の先へ最短距離でアプローチ
        const interceptX = ball.x - 0.8;
        const interceptY = ball.y;
        movePlayerToward(p, interceptX, interceptY, p.speed * 0.96, dt);
      } else if (p === secondaryCover && ball.owner && ball.owner.team === 'home') {
        // 2人目のカバー役：ボール保持者と一番危険な味方FW（CF）のパスコース上に立つ！
        const dangerousFwd = homePlayers.find(h => h.pos === 'CF') || homePlayers[0];
        const shadowX = ball.x * 0.45 + dangerousFwd.x * 0.55;
        const shadowY = ball.y * 0.45 + dangerousFwd.y * 0.55;
        movePlayerToward(p, shadowX, shadowY, p.speed * 0.9, dt);
      } else {
        // 組織的な4-4-2コンパクト守備ブロック形成
        const ballShiftX = (ball.x - PITCH_W / 2) * 0.58;
        const blockX = Math.max(16, Math.min(PITCH_W - 6, p.baseX + ballShiftX));
        const blockY = p.baseY * 0.72 + (ball.y * 0.28);
        movePlayerToward(p, blockX, blockY, p.speed * 0.84, dt);
      }
    });
  },

  // CPUボール保持者の判断（シュート・クロス・スルーパス・フェイント・展開）
  executeCpuBallCarrierLogic(p, dt, aiLevel) {
    const distToGoal = Math.hypot(p.x - 0, p.y - PITCH_H / 2);

    // ① 決定機シュート判断（ペナルティエリア付近＆角度あり）
    if (p.x < 25 && Math.abs(p.y - PITCH_H / 2) < 15 && p.aiCooldown <= 0) {
      // GKの逆サイド（ファーコーナー）を狙うコントロールカーブシュート！
      const homeGk = homePlayers.find(h => h.pos === 'GK');
      const targetY = (homeGk && homeGk.y > PITCH_H / 2)
        ? PITCH_H / 2 - 2.9
        : PITCH_H / 2 + 2.9;
      const spin = targetY < p.y ? -2.8 : 2.8;
      const isPowerShot = distToGoal < 15 && aiLevel >= 1.05;
      kickBallToward(p, -1, targetY, p.kickPower * (isPowerShot ? 1.32 : 1.15), 1.4, spin, isPowerShot);
      return;
    }

    // ② サイドからのピンポイントクロス（深い位置のLWG/RWG/LB/RB）
    if (p.x < 18 && Math.abs(p.y - PITCH_H / 2) > 16 && p.aiCooldown <= 0) {
      const targetCf = awayPlayers.find(m => m.pos === 'CF') || awayPlayers[9];
      if (targetCf && targetCf.x < 22) {
        kickBallToward(p, targetCf.x - 1.5, PITCH_H / 2 + (Math.random() - 0.5) * 4, 21, 6.8, 0, false);
        p.aiCooldown = 0.8;
        return;
      }
    }

    // ③ 周囲のディフェンダー圧力チェック（ダブルタッチフェイント回避 or パス展開）
    let closestDef = null;
    let closestDist = 99;
    homePlayers.forEach(def => {
      const d = Math.hypot(def.x - p.x, def.y - p.y);
      if (d < closestDist) { closestDist = d; closestDef = def; }
    });

    // 敵が4.5m以内に迫ったらパスコースを評価して素早くパス！
    if ((closestDist < 5.0 || Math.random() < 0.032 * aiLevel) && p.aiCooldown <= 0) {
      let bestMate = null;
      let bestScore = -15;
      awayPlayers.forEach(mate => {
        if (mate === p || mate.pos === 'GK') return;
        const score = this.evaluatePassLane(p, mate, homePlayers, 0);
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      });

      if (bestMate) {
        const isThrough = bestMate.x < p.x - 5 && bestMate.x > 10;
        const aimX = isThrough ? bestMate.x - 4.5 : bestMate.x;
        kickBallToward(p, aimX, bestMate.y, isThrough ? 23.5 : 20.5, 0, 0, false);
        // パス＆ゴー発動：パスを出した選手が前線へダッシュ！
        p.passAndGoTimer = 2.4;
        p.aiCooldown = 0.55;
        return;
      }
    }

    // ④ ドリブル前進＋ダブルタッチフェイント回避
    let moveTargetX = 8;
    let moveTargetY = PITCH_H / 2;

    if (closestDef && closestDist < 3.6 && p.feintTimer <= 0) {
      // 敵の逆を突くダブルタッチ切り返し！
      p.feintTimer = 0.55;
      p.feintDirY = closestDef.y > p.y ? -1 : 1;
    }

    if (p.feintTimer > 0) {
      moveTargetX = p.x - 3;
      moveTargetY = Math.max(4, Math.min(PITCH_H - 4, p.y + p.feintDirY * 6));
    } else if (Math.abs(p.y - PITCH_H / 2) > 12 && p.x < 34) {
      // ペナルティエリア角へ斜めにカットイン！
      moveTargetX = 15;
      moveTargetY = PITCH_H / 2 + (p.y > PITCH_H / 2 ? 7 : -7);
    }

    movePlayerToward(p, moveTargetX, moveTargetY, p.speed * (p.feintTimer > 0 ? 1.04 : 0.91), dt);
  },

  // =========================================================
  // 味方AI（操作選手以外）の連動サポート強化
  // =========================================================
  updateSmartHomeAI(dt) {
    const weHaveBall = ball.owner && ball.owner.team === 'home';
    const ballProgress = (ball.x - PITCH_W / 2) * 0.55;
    const cpuOffsideLine = getOffsideLineX('away');

    homePlayers.forEach(p => {
      p.isMakingRun = false;
      if (p === controlledPlayer) return;

      // 味方GK AI
      if (p.pos === 'GK') {
        if (p.gkDiveTimer > 0) {
          p.gkDiveTimer -= dt;
          p.y += p.gkDiveDirY * 6.2 * dt;
          return;
        }
        // 敵シュートへのダイビング反応
        if (!ball.owner && ball.vx < -13 && ball.x < 31 && Math.abs(ball.y - PITCH_H / 2) < 10) {
          const predictedY = ball.y + (ball.vy / Math.min(-1, ball.vx)) * (2 - ball.x);
          if (Math.abs(predictedY - p.y) > 0.7 && Math.abs(predictedY - PITCH_H / 2) < 6.5) {
            p.gkDiveTimer = 0.48;
            p.gkDiveDirY = predictedY > p.y ? 1 : -1;
            return;
          }
        }
        const targetGkX = ball.x < 18 ? 4.2 : 2.0;
        const targetGkY = Math.max(29.8, Math.min(38.2, ball.y));
        movePlayerToward(p, targetGkX, targetGkY, p.speed * 0.95, dt);
        return;
      }

      let targetX = Math.max(5, Math.min(PITCH_W - 5, p.baseX + ballProgress));
      let targetY = p.baseY + (ball.y - PITCH_H / 2) * 0.3;

      // 攻撃時：前線アタッカーのダイアゴナルラン＆中盤のサポートトライアングル
      if (weHaveBall) {
        if (['CF', 'ST', 'LWG', 'RWG', 'OMF'].includes(p.pos) && ball.x > 38 && p.x < cpuOffsideLine - 1.0) {
          targetX = Math.min(PITCH_W - 7, cpuOffsideLine - 0.6);
          targetY = p.baseY + (PITCH_H / 2 - p.baseY) * 0.38;
          p.isMakingRun = true;
        } else if (['CMF', 'DMF', 'LMF', 'RMF'].includes(p.pos)) {
          // ボール保持者の斜め後ろ・横に顔を出してパスコースを作る
          const carrier = ball.owner;
          targetX = Math.max(12, Math.min(PITCH_W - 12, carrier.x + (p.baseX > carrier.x ? 7 : -6)));
          targetY = p.baseY * 0.65 + carrier.y * 0.35;
        }
      } else if (!ball.owner && getClosestPlayer(homePlayers, ball.x, ball.y) === p) {
        targetX = ball.x;
        targetY = ball.y;
      }

      movePlayerToward(p, targetX, targetY, p.speed * (p.isMakingRun ? 0.96 : 0.84), dt);
    });
  }
};
