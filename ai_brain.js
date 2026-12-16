// =========================================================
// 最強タクティカルAI頭脳（滑らか速度対応＆2人目プレス連動版）
// =========================================================

const TacticalAI = {
  evaluatePassLane(passer, receiver, defenders, attackingGoalX) {
    const dx = receiver.x - passer.x;
    const dy = receiver.y - passer.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4 || dist > 48) return -999;

    let interceptionRisk = 0;
    for (const def of defenders) {
      if (def.pos === 'GK') continue;
      const t = Math.max(0, Math.min(1, ((def.x - passer.x) * dx + (def.y - passer.y) * dy) / (dist * dist)));
      const projX = passer.x + t * dx;
      const projY = passer.y + t * dy;
      const perpDist = Math.hypot(def.x - projX, def.y - projY);
      if (perpDist < 3.0) {
        interceptionRisk += (3.0 - perpDist) * 26;
      }
    }

    const progress = (attackingGoalX === 0)
      ? (passer.x - receiver.x)
      : (receiver.x - passer.x);

    let nearestDefDist = 20;
    for (const def of defenders) {
      const d = Math.hypot(def.x - receiver.x, def.y - receiver.y);
      if (d < nearestDefDist) nearestDefDist = d;
    }

    return progress * 1.8 + nearestDefDist * 2.5 - interceptionRisk - dist * 0.22;
  },

  updateLegendAwayAI(dt, aiLevel) {
    const centerY = PITCH_H / 2;
    const fieldAway = awayPlayers.filter(p => p.pos !== 'GK');
    const sortedByBall = [...fieldAway].sort((a, b) =>
      Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y)
    );
    const primaryPresser = sortedByBall[0];
    const secondaryCover = sortedByBall[1];

    awayPlayers.forEach(p => {
      if (p.aiCooldown > 0) p.aiCooldown -= dt;
      if (p.passAndGoTimer > 0) p.passAndGoTimer -= dt;
      if (p.feintTimer > 0) p.feintTimer -= dt;

      // 1. CPU GK AI
      if (p.pos === 'GK') {
        if (p.gkDiveTimer > 0) {
          p.gkDiveTimer -= dt;
          steerPlayerSmooth(p, 0, p.gkDiveDirY * 7.2, dt);
          return;
        }
        if (!ball.owner && ball.vx > 13 && ball.x > 74 && Math.abs(ball.y - centerY) < 10) {
          const predictedY = ball.y + (ball.vy / Math.max(1, ball.vx)) * (PITCH_W - 2 - ball.x);
          if (Math.abs(predictedY - p.y) > 0.7 && Math.abs(predictedY - centerY) < 6.5) {
            p.gkDiveTimer = 0.48;
            p.gkDiveDirY = predictedY > p.y ? 1 : -1;
            return;
          }
        }
        const isOneOnOne = ball.owner && ball.owner.team === 'home' && ball.x > 88 && Math.abs(ball.y - centerY) < 12;
        const targetGkX = isOneOnOne ? Math.max(PITCH_W - 9, ball.x + 2.5) : (ball.x > 84 ? PITCH_W - 4.2 : PITCH_W - 2.0);
        const targetGkY = Math.max(29.8, Math.min(38.2, ball.y));
        movePlayerToward(p, targetGkX, targetGkY, p.maxSpeed * 0.96, dt);
        return;
      }

      // 2. CPU ボール保持時
      if (ball.owner === p) {
        this.executeCpuBallCarrierLogic(p, dt, aiLevel);
        return;
      }

      // 3. CPU 味方がボール保持時
      if (ball.owner && ball.owner.team === 'away') {
        const carrier = ball.owner;
        if (p.passAndGoTimer > 0) {
          movePlayerToward(p, Math.max(10, p.x - 16), p.y + (centerY - p.y) * 0.25, p.maxSpeed * 1.08, dt);
          return;
        }

        if (['CF', 'LWG', 'RWG'].includes(p.pos) && carrier.x < 72) {
          const homeOffside = getOffsideLineX('home');
          const runX = Math.max(homeOffside + 1.2, Math.min(55, p.baseX - (PITCH_W - carrier.x) * 0.58));
          const runY = p.pos === 'CF'
            ? centerY + Math.sin(matchState.elapsedSec * 2.2) * 6.5
            : p.baseY + (centerY - p.baseY) * 0.25;
          movePlayerToward(p, runX, runY, p.maxSpeed * 0.96, dt);
          return;
        }

        const supportX = Math.max(12, Math.min(92, p.baseX - (PITCH_W - carrier.x) * 0.52));
        const supportY = p.baseY + (carrier.y - centerY) * 0.35;
        movePlayerToward(p, supportX, supportY, p.maxSpeed * 0.88, dt);
        return;
      }

      // 4. CPU 守備時
      if (p === primaryPresser) {
        movePlayerToward(p, ball.x - 0.6, ball.y, p.maxSpeed * 1.0, dt);
      } else if (p === secondaryCover && ball.owner && ball.owner.team === 'home') {
        const dangerousFwd = homePlayers.find(h => h.pos === 'CF') || homePlayers[0];
        const shadowX = ball.x * 0.45 + dangerousFwd.x * 0.55;
        const shadowY = ball.y * 0.45 + dangerousFwd.y * 0.55;
        movePlayerToward(p, shadowX, shadowY, p.maxSpeed * 0.94, dt);
      } else {
        const ballShiftX = (ball.x - PITCH_W / 2) * 0.58;
        const blockX = Math.max(14, Math.min(PITCH_W - 6, p.baseX + ballShiftX));
        const blockY = p.baseY * 0.72 + (ball.y * 0.28);
        movePlayerToward(p, blockX, blockY, p.maxSpeed * 0.88, dt);
      }
    });
  },

  executeCpuBallCarrierLogic(p, dt, aiLevel) {
    const distToGoal = Math.hypot(p.x - 0, p.y - PITCH_H / 2);

    if (p.x < 28 && Math.abs(p.y - PITCH_H / 2) < 17 && p.aiCooldown <= 0) {
      const homeGk = homePlayers.find(h => h.pos === 'GK');
      const targetY = (homeGk && homeGk.y > PITCH_H / 2)
        ? PITCH_H / 2 - 2.9
        : PITCH_H / 2 + 2.9;
      const spin = targetY < p.y ? -2.2 : 2.2;
      const isPowerShot = distToGoal < 17 && aiLevel >= 1.0;
      kickBallToward(p, -1.5, targetY, p.kickPower * (isPowerShot ? 1.38 : 1.18), 1.4, spin, isPowerShot);
      return;
    }

    if (p.x < 20 && Math.abs(p.y - PITCH_H / 2) > 16 && p.aiCooldown <= 0) {
      const targetCf = awayPlayers.find(m => m.pos === 'CF') || awayPlayers[9];
      if (targetCf && targetCf.x < 24) {
        kickBallToward(p, targetCf.x - 1.5, PITCH_H / 2 + (Math.random() - 0.5) * 3.5, 22, 7.5, 0, false);
        p.aiCooldown = 0.7;
        return;
      }
    }

    let closestDef = null;
    let closestDist = 99;
    homePlayers.forEach(def => {
      const d = Math.hypot(def.x - p.x, def.y - p.y);
      if (d < closestDist) { closestDist = d; closestDef = def; }
    });

    if ((closestDist < 5.5 || Math.random() < 0.045 * aiLevel) && p.aiCooldown <= 0) {
      let bestMate = null;
      let bestScore = -20;
      awayPlayers.forEach(mate => {
        if (mate === p || mate.pos === 'GK') return;
        const score = this.evaluatePassLane(p, mate, homePlayers, 0);
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      });

      if (bestMate) {
        const isThrough = bestMate.x < p.x - 4 && bestMate.x > 8;
        const aimX = isThrough ? bestMate.x - 4.5 : bestMate.x;
        kickBallToward(p, aimX, bestMate.y, isThrough ? 24.5 : 22, 0, 0, false);
        p.passAndGoTimer = 2.6;
        p.aiCooldown = 0.45;
        return;
      }
    }

    let moveTargetX = 7;
    let moveTargetY = PITCH_H / 2;

    if (closestDef && closestDist < 3.8 && p.feintTimer <= 0) {
      p.feintTimer = 0.55;
      p.feintDirY = closestDef.y > p.y ? -1 : 1;
    }

    if (p.feintTimer > 0) {
      moveTargetX = p.x - 3.5;
      moveTargetY = Math.max(4, Math.min(PITCH_H - 4, p.y + p.feintDirY * 6.5));
    } else if (Math.abs(p.y - PITCH_H / 2) > 12 && p.x < 35) {
      moveTargetX = 14;
      moveTargetY = PITCH_H / 2 + (p.y > PITCH_H / 2 ? 6.5 : -6.5);
    }

    movePlayerToward(p, moveTargetX, moveTargetY, p.maxSpeed * (p.feintTimer > 0 ? 1.06 : 0.95), dt);
  },

  updateSmartHomeAI(dt) {
    const weHaveBall = ball.owner && ball.owner.team === 'home';
    const ballProgress = (ball.x - PITCH_W / 2) * 0.55;
    const cpuOffsideLine = getOffsideLineX('away');

    // 守備プレスボタン長押し時、2人目の味方も連動してボールへ寄せる
    const secondPresser = (!weHaveBall && isPressingActive)
      ? getClosestPlayer(homePlayers.filter(h => h !== controlledPlayer && h.pos !== 'GK'), ball.x, ball.y)
      : null;

    homePlayers.forEach(p => {
      p.isMakingRun = false;
      if (p === controlledPlayer) return;

      if (p.pos === 'GK') {
        if (p.gkDiveTimer > 0) {
          p.gkDiveTimer -= dt;
          steerPlayerSmooth(p, 0, p.gkDiveDirY * 6.8, dt);
          return;
        }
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
        movePlayerToward(p, targetGkX, targetGkY, p.maxSpeed * 0.95, dt);
        return;
      }

      if (p === secondPresser) {
        movePlayerToward(p, ball.x, ball.y, p.maxSpeed * 1.05, dt);
        return;
      }

      let targetX = Math.max(5, Math.min(PITCH_W - 5, p.baseX + ballProgress));
      let targetY = p.baseY + (ball.y - PITCH_H / 2) * 0.3;

      if (weHaveBall) {
        if (['CF', 'ST', 'LWG', 'RWG', 'OMF'].includes(p.pos) && ball.x > 36 && p.x < cpuOffsideLine - 1.0) {
          targetX = Math.min(PITCH_W - 7, cpuOffsideLine - 0.6);
          targetY = p.baseY + (PITCH_H / 2 - p.baseY) * 0.38;
          p.isMakingRun = true;
        } else if (['CMF', 'DMF', 'LMF', 'RMF'].includes(p.pos)) {
          const carrier = ball.owner;
          targetX = Math.max(12, Math.min(PITCH_W - 12, carrier.x + (p.baseX > carrier.x ? 7 : -6)));
          targetY = p.baseY * 0.65 + carrier.y * 0.35;
        }
      } else if (!ball.owner && getClosestPlayer(homePlayers, ball.x, ball.y) === p) {
        targetX = ball.x;
        targetY = ball.y;
      }

      movePlayerToward(p, targetX, targetY, p.maxSpeed * (p.isMakingRun ? 0.98 : 0.88), dt);
    });
  }
};
