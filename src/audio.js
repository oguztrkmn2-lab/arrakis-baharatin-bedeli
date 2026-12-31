/**
 * src/audio.js
 * ATMOSFER & UI/UX AJANI — Prosedürel Web Audio API Ses Sentez Motoru
 * Harici ses dosyası gerektirmez; çöl rüzgârı, sismik bas, kum adımı,
 * thumper, SOS pinglemesi ve arayüz akorları gerçek zamanlı üretilir.
 */

class DuneAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.rumbleOsc = null;
    this.rumbleGain = null;
    this.started = false;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.65;
    this.masterGain.connect(this.ctx.destination);

    this._setupAmbientWind();
    this._setupSeismicRumble();
    this.started = true;
    return this.ctx;
  }

  _setupAmbientWind() {
    const bufferSize = this.ctx.sampleRate * 3;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.6;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.14;

    noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    noise.start();
  }

  _setupSeismicRumble() {
    this.rumbleOsc = this.ctx.createOscillator();
    this.rumbleOsc.type = 'sawtooth';
    this.rumbleOsc.frequency.value = 42;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 95;

    this.rumbleGain = this.ctx.createGain();
    this.rumbleGain.gain.value = 0;

    this.rumbleOsc.connect(filter);
    filter.connect(this.rumbleGain);
    this.rumbleGain.connect(this.masterGain);
    this.rumbleOsc.start();
  }

  setMuted(mute) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.65, this.ctx.currentTime, 0.08);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  setAtmosphere(timeOfDay) {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    if (timeOfDay === 'night') {
      this.windFilter.frequency.setTargetAtTime(190, now, 0.6);
      this.windGain.gain.setTargetAtTime(0.18, now, 0.6);
    } else if (timeOfDay === 'sunset') {
      this.windFilter.frequency.setTargetAtTime(240, now, 0.6);
      this.windGain.gain.setTargetAtTime(0.16, now, 0.6);
    } else {
      this.windFilter.frequency.setTargetAtTime(320, now, 0.6);
      this.windGain.gain.setTargetAtTime(0.12, now, 0.6);
    }
  }

  setSeismicIntensity(level) {
    if (!this.ctx || !this.rumbleGain || !this.rumbleOsc) return;
    const clamped = Math.max(0, Math.min(1, level));
    const now = this.ctx.currentTime;
    this.rumbleGain.gain.setTargetAtTime(clamped * 0.24, now, 0.12);
    this.rumbleOsc.frequency.setTargetAtTime(34 + clamped * 28, now, 0.15);
  }

  playClick() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.07);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playStep(isSandwalk = false, isDrum = false) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isDrum ? 'sine' : 'triangle';
    const baseFreq = isDrum ? 110 : isSandwalk ? 68 : 88;
    osc.frequency.setValueAtTime(baseFreq + Math.random() * 14, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.11);
    const vol = isDrum ? 0.18 : isSandwalk ? 0.045 : 0.085;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playThumper() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playWormRoar() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'square';
    osc.frequency.setValueAtTime(64, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.1);
    osc2.frequency.setValueAtTime(92, now);
    osc2.frequency.exponentialRampToValueAtTime(38, now + 1.1);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 1.1);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.36, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.28);
    osc2.stop(now + 1.28);
  }

  playExtractSuccess() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Koyu La Frigyen / beşli Dune akoru (A2, Bb2, E3, A3)
    const notes = [110, 116.54, 164.81, 220];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.9);
    filter.connect(this.masterGain);

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.1);
      gain.gain.setValueAtTime(0.001, now + i * 0.1);
      gain.gain.linearRampToValueAtTime(0.11, now + i * 0.1 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.85);
      osc.connect(gain).connect(filter);
      osc.start(now + i * 0.1);
      osc.stop(now + i * 0.1 + 0.9);
    });
  }

  playAlert() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Boğuk Sardaukar / sismik korna uyarısı
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now + offset);
      osc.frequency.exponentialRampToValueAtTime(86, now + offset + 0.18);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      gain.gain.setValueAtTime(0.09, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.2);
      osc.connect(filter).connect(gain).connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.22);
    });
  }

  playSpiceChime(combo = 1) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const c = Math.max(1, Math.min(4, Math.round(combo || 1)));
    const pitchMult = Math.pow(1.12246, c - 1); // ~1 tam ses / kademe
    const baseFreqs = [523.25 * pitchMult, 659.25 * pitchMult, 1046.5 * pitchMult];

    baseFreqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 2 ? 'sine' : 'triangle';
      const t0 = now + i * 0.032;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t0 + 0.26);
      const peak = i === 2 ? 0.075 : 0.1;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28 + i * 0.04);
      osc.connect(gain).connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.34 + i * 0.04);
    });
  }

  playRepairPing() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Keskin metalik sonar / kaynak tıkı
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180 + Math.random() * 90, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.07);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);

    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'square';
    tick.frequency.setValueAtTime(2200, now);
    tickGain.gain.setValueAtTime(0.025, now);
    tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    tick.connect(tickGain).connect(this.masterGain);
    tick.start(now);
    tick.stop(now + 0.03);
  }

  playAbility() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Derin yankılı Dune "Ses" / titreşim nabzı
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.4;
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    filter.frequency.exponentialRampToValueAtTime(110, now + 0.85);
    filter.connect(this.masterGain);

    [73.42, 110.0, 146.83].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.86, now + 0.85);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.16 : 0.1, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      osc.connect(gain).connect(filter);
      osc.start(now);
      osc.stop(now + 0.92);
    });
  }

  playFlare() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Yükselen işaret fişeği ıslığı (noise whoosh)
    const dur = 0.55;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.42);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.18, now + 0.12);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter).connect(nGain).connect(this.masterGain);
    noise.start(now);
    noise.stop(now + dur);

    // Alt patlama / Carryall çağrı bası
    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(125, now + 0.02);
    boom.frequency.exponentialRampToValueAtTime(36, now + 0.42);
    bGain.gain.setValueAtTime(0.001, now + 0.02);
    bGain.gain.linearRampToValueAtTime(0.28, now + 0.06);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    boom.connect(bGain).connect(this.masterGain);
    boom.start(now + 0.02);
    boom.stop(now + 0.5);
  }
}

export const audio = new DuneAudio();
