// =========================================================
// Web Audio API スタジアム音響エンジン（外部ファイル不要）
// キック音・インパクト音・ホイッスル・ポスト金属音・ゴール大歓声
// =========================================================

const StadiumSound = {
  ctx: null,
  enabled: true,

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  },

  // ボールを蹴る重低音キック音
  playKick(isImpact = false) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = isImpact ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isImpact ? 190 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + (isImpact ? 0.24 : 0.14));

    gain.gain.setValueAtTime(isImpact ? 0.45 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isImpact ? 0.25 : 0.15));

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + (isImpact ? 0.26 : 0.16));
  },

  // 審判のホイッスル音（ピィー！ / ピッピィー！）
  playWhistle(longBlast = false) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const duration = longBlast ? 0.65 : 0.25;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    // ホイッスルのコルク玉の震えを再現
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2850, now);
    lfo.frequency.setValueAtTime(36, now);
    lfoGain.gain.setValueAtTime(90, now);

    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + duration);
    lfo.stop(now + duration);
  },

  // ポスト直撃の金属音
  playPostHit() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.35);

    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.37);
  },

  // ゴール決着時のスタジアム大歓声（ピンクノイズ生成）
  playGoalCheer() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    this.playWhistle(false);

    const now = this.ctx.currentTime;
    const bufferSize = this.ctx.sampleRate * 1.6;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, now);
    filter.Q.setValueAtTime(0.8, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.6);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    noise.start(now);
    noise.stop(now + 1.6);
  }
};

function toggleMatchSound() {
  StadiumSound.enabled = !StadiumSound.enabled;
  const btn = document.getElementById('sound-toggle-btn');
  btn.textContent = StadiumSound.enabled ? '🔊 音ON' : '🔇 音OFF';
}
