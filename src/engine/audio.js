// Synthesized dark-fantasy Web Audio SFX engine (zero external audio files, iOS Safari friendly)

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('qdc_muted') === '1';
    this.ambientStarted = false;
    this.ambientGain = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.ambientStarted && !this.muted) {
      this._startAmbient();
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('qdc_muted', this.muted ? '1' : '0');
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(this.muted ? 0 : 0.045, this.ctx.currentTime, 0.25);
    } else if (!this.muted && this.ctx && !this.ambientStarted) {
      this._startAmbient();
    }
    return this.muted;
  }

  _startAmbient() {
    if (!this.ctx || this.ambientStarted) return;
    this.ambientStarted = true;
    try {
      // Subtle brooding low gothic wind drone
      const bufSize = this.ctx.sampleRate * 3;
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 2.5;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 180;

      const gain = this.ctx.createGain();
      gain.gain.value = this.muted ? 0 : 0.045;
      this.ambientGain = gain;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      noise.start();
    } catch {
      // Ignore if audio context unavailable
    }
  }

  _tone(freq, dur, type = 'triangle', vol = 0.12, endFreq = null, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  _noiseBurst(dur, filterFreq, vol = 0.14, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const bufSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  play(sfx) {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;

    switch (sfx) {
      case 'click':
        this._tone(420, 0.05, 'triangle', 0.07, 260);
        break;
      case 'step':
        this._noiseBurst(0.045, 520 + Math.random() * 180, 0.05);
        break;
      case 'slash':
        this._noiseBurst(0.14, 1600, 0.16);
        this._tone(240, 0.16, 'sawtooth', 0.09, 70);
        break;
      case 'bow':
        this._tone(680, 0.09, 'triangle', 0.1, 210);
        this._noiseBurst(0.07, 2200, 0.08, 0.02);
        break;
      case 'crit':
        this._noiseBurst(0.18, 1200, 0.22);
        this._tone(160, 0.28, 'sawtooth', 0.16, 48);
        this._tone(520, 0.18, 'square', 0.08, 220, 0.03);
        break;
      case 'poison':
        this._noiseBurst(0.28, 900, 0.13);
        this._tone(310, 0.25, 'sine', 0.08, 180);
        break;
      case 'heal':
        this._tone(440, 0.25, 'sine', 0.09, 554);
        this._tone(659, 0.32, 'sine', 0.08, 880, 0.08);
        break;
      case 'dark':
        this._tone(130, 0.4, 'sawtooth', 0.11, 58);
        this._tone(195, 0.35, 'triangle', 0.09, 92, 0.05);
        break;
      case 'guard':
        this._tone(360, 0.14, 'square', 0.08, 490);
        this._tone(740, 0.18, 'triangle', 0.07, 680, 0.03);
        break;
      case 'hit':
        this._noiseBurst(0.12, 420, 0.18);
        this._tone(120, 0.16, 'triangle', 0.14, 52);
        break;
      case 'loot':
        this._tone(523, 0.12, 'triangle', 0.09);
        this._tone(659, 0.14, 'triangle', 0.09, null, 0.07);
        this._tone(784, 0.22, 'sine', 0.1, null, 0.14);
        break;
      case 'torch':
        this._noiseBurst(0.26, 750, 0.15);
        this._tone(180, 0.2, 'sine', 0.06, 290);
        break;
      case 'boss':
        this._tone(90, 0.65, 'sawtooth', 0.16, 42);
        this._tone(135, 0.55, 'square', 0.08, 60, 0.12);
        break;
      case 'victory':
        this._tone(392, 0.18, 'triangle', 0.11);
        this._tone(494, 0.18, 'triangle', 0.11, null, 0.12);
        this._tone(587, 0.22, 'triangle', 0.12, null, 0.24);
        this._tone(784, 0.45, 'sine', 0.13, null, 0.38);
        break;
    }
  }
}

export const audio = new AudioEngine();
