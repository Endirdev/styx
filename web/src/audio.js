// PC-speaker-style square-wave effects via WebAudio.
// Original: 8253 PIT ch2 (1,193,182 Hz / divisor) in 0x14427..0x14964.
const PIT_CLOCK = 1193182;

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this._lastProx = 0;
    this._lastDraw = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  _tone(freq, dur, { type = 'square', vol = 0.04, slideTo = null, delay = 0 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // Qix proximity tone (0x145b8): PIT divisor = dist*5 + 1500 -> ~477 Hz far, ~795 Hz close.
  proximity(dist01) { // 0 = on top of player, 1 = far
    if (!this.enabled || !this.ctx) return;
    const now = performance.now();
    if (now - this._lastProx < 110) return;
    this._lastProx = now;
    const divisor = 1500 + dist01 * 1000;
    const freq = PIT_CLOCK / divisor;
    this._tone(freq, 0.06, { vol: 0.022 });
  }

  // Rising stall/fuse warning tone while drawing without steering (0x145e2: divisor = 2000 - timer*5).
  drawing(timer) {
    if (!this.enabled || !this.ctx || timer <= 0) return;
    const now = performance.now();
    if (now - this._lastDraw < 70) return;
    this._lastDraw = now;
    const divisor = Math.max(800, 2000 - timer * 8);
    this._tone(PIT_CLOCK / divisor, 0.045, { vol: 0.032 });
  }

  fill() { // ascending glissando on area capture (0x14631)
    this._tone(350, 0.3, { slideTo: 980, vol: 0.045 });
  }

  death() { // descending sweep (0x148bd / 0x148d7)
    this._tone(320, 0.55, { slideTo: 65, vol: 0.055 });
  }

  spawn() { // spawn sweep (0x1490a)
    this._tone(1100, 0.22, { slideTo: 520, vol: 0.035 });
  }

  levelComplete() { // short fanfare (0x14760)
    [440, 554, 659, 880].forEach((f, i) => this._tone(f, 0.14, { delay: i * 0.13, vol: 0.045 }));
  }

  click() { this._tone(660, 0.05, { vol: 0.035 }); }
}
