// audio.js — every sound is synthesised live with WebAudio: engine hum,
// countdown beeps, item jingles, boost whoosh, banana slip, finish fanfare.
// No audio files, nothing loaded, starts on the first user gesture.

export class KartAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  // Browsers only allow audio after a gesture; call this from click / key.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    // A gentle compressor keeps boost + jingle + engine from clipping.
    const glue = this.ctx.createDynamicsCompressor();
    glue.threshold.value = -18;
    glue.ratio.value = 6;
    this.master.connect(glue).connect(this.ctx.destination);
    this.startEngine();
  }

  startEngine() {
    const ctx = this.ctx;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 31;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 4;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.engineOsc.connect(this.engineFilter);
    sub.connect(subGain).connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
    sub.start();
    this.engineSub = sub;
  }

  // Engine pitch and growl follow speed, boost and drift.
  setEngine(speedFrac, boosting, drifting, running) {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    const rpm = 58 + speedFrac * 196 + (boosting ? 34 : 0) + (drifting ? 18 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.05);
    this.engineSub.frequency.setTargetAtTime(rpm / 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(360 + speedFrac * 1500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(running ? 0.055 + speedFrac * 0.05 : 0, t, 0.1);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  tone(freq, dur, type = 'sine', gain = 0.16, when = 0, slideTo = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, gain = 0.14, fromHz = 900, toHz = 240, when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(fromHz, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  countBeep(final) {
    this.tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.12);
    if (final) this.tone(1320, 0.5, 'sine', 0.1, 0.02);
  }

  pickup() {
    this.tone(740, 0.1, 'triangle', 0.16);
    this.tone(1108, 0.14, 'triangle', 0.16, 0.07);
    this.tone(1479, 0.2, 'triangle', 0.14, 0.14);
  }

  coin() {
    this.tone(1567, 0.08, 'square', 0.07);
    this.tone(2093, 0.16, 'square', 0.06, 0.05);
  }

  boost() {
    this.noise(0.65, 0.2, 500, 2600);
    this.tone(220, 0.55, 'sawtooth', 0.07, 0, 660);
  }

  shield() {
    this.tone(523, 0.3, 'sine', 0.13, 0, 1046);
    this.tone(784, 0.34, 'sine', 0.09, 0.06, 1568);
  }

  bananaDrop() { this.tone(660, 0.16, 'triangle', 0.12, 0, 330); }

  slip() {
    this.tone(900, 0.5, 'sine', 0.16, 0, 180);
    this.noise(0.35, 0.1, 1600, 300, 0.05);
  }

  bump() {
    this.noise(0.14, 0.2, 320, 90);
    this.tone(96, 0.16, 'sine', 0.2, 0, 55);
  }

  driftTick(charge) { this.noise(0.08, 0.035 + charge * 0.05, 2200, 1500); }

  lapBell(finalLap) {
    this.tone(1046, 0.22, 'triangle', 0.15);
    this.tone(1568, 0.3, 'triangle', 0.13, 0.1);
    if (finalLap) this.tone(2093, 0.42, 'triangle', 0.13, 0.2);
  }

  finishFanfare(won) {
    const notes = won ? [523, 659, 784, 1046, 784, 1046, 1318] : [392, 523, 659, 784];
    notes.forEach((f, i) => {
      this.tone(f, 0.34, 'triangle', 0.16, i * 0.13);
      this.tone(f / 2, 0.34, 'sine', 0.09, i * 0.13);
    });
    this.noise(0.9, 0.05, 3000, 5000, 0.1);
  }
}
