export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ready = false;

    this.osc1 = null;
    this.osc2 = null;
    this.oscSub = null;
    this.engineFilter = null;
    this.engineGain = null;

    this.turboOsc = null;
    this.turboGain = null;

    this.tireFilter = null;
    this.tireGain = null;

    this.rainFilter = null;
    this.rainGain = null;

    this.windGain = null;
  }

  unlock() {
    if (this.ready) {
      if (this.ctx?.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();

    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;
    this.master.connect(this.ctx.destination);

    // 1. Multi-harmonic Engine Core + Waveshaper Overdrive
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 2.8;

    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.08;

    this.osc1 = this.ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 55;

    this.osc2 = this.ctx.createOscillator();
    this.osc2.type = 'triangle';
    this.osc2.frequency.value = 110;

    this.oscSub = this.ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 32;

    this.osc1.connect(shaper);
    this.osc2.connect(shaper);
    this.oscSub.connect(this.engineFilter);
    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    this.osc1.start();
    this.osc2.start();
    this.oscSub.start();

    // 2. Turbo Spool Whine
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 1800;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.master);
    this.turboOsc.start();

    // 3. Shared White Noise Buffer for Tire Screech, Wet Spray, Wind & Rain
    const len = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const makeNoiseChannel = (type, freq, q) => {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const flt = this.ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = freq;
      flt.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start();
      return { flt, g };
    };

    const tire = makeNoiseChannel('bandpass', 1200, 3.2);
    this.tireFilter = tire.flt;
    this.tireGain = tire.g;

    const rain = makeNoiseChannel('bandpass', 1650, 0.7);
    this.rainFilter = rain.flt;
    this.rainGain = rain.g;

    const wind = makeNoiseChannel('lowpass', 420, 0.8);
    this.windGain = wind.g;

    this.ready = true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  playBlowOffValve() {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(3100, t);
    osc.frequency.exponentialRampToValueAtTime(1400, t + 0.18);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  playImpact(speed) {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const intensity = Math.min(1, speed / 28);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    g.gain.setValueAtTime(0.45 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  playThunder() {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(68, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 135;
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 1.7);
  }

  playBeep(freq = 660, dur = 0.12) {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  update(physics, inputs, wetness, rainIntensity) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;

    const rpmNorm = Math.max(0, Math.min(1, (physics.rpm - 800) / (physics.spec.redline - 800)));
    const prof = physics.spec.audioProfile;
    const baseHz = prof === 'rotary' ? 48 : prof === 'v10' ? 44 : 36;
    const topHz = prof === 'rotary' ? 245 : prof === 'v10' ? 220 : 175;
    const freq = baseHz + rpmNorm * (topHz - baseHz);

    this.osc1.frequency.setTargetAtTime(freq, t, 0.03);
    this.osc2.frequency.setTargetAtTime(freq * (prof === 'v10' ? 2.5 : 2.0), t, 0.03);
    this.oscSub.frequency.setTargetAtTime(freq * 0.5, t, 0.03);

    const load = 0.35 + inputs.throttle * 0.65 + (physics.nitroActive ? 0.25 : 0);
    this.engineFilter.frequency.setTargetAtTime(220 + rpmNorm * 1450 * load, t, 0.04);
    this.engineGain.gain.setTargetAtTime(0.09 + rpmNorm * 0.12 * load, t, 0.04);

    // Turbo whine
    const hasTurbo = prof !== 'v10';
    this.turboOsc.frequency.setTargetAtTime(1600 + rpmNorm * 3200, t, 0.05);
    this.turboGain.gain.setTargetAtTime(hasTurbo ? rpmNorm * inputs.throttle * 0.028 : 0, t, 0.05);

    if (physics.throttleLiftTurbo && hasTurbo) {
      this.playBlowOffValve();
    }
    if (physics.lastImpact) {
      this.playImpact(physics.lastImpact.speed);
    }

    // Tire screech vs wet asphalt hiss
    const slip = physics.tireSlip;
    this.tireFilter.frequency.setTargetAtTime(wetness > 0.5 ? 2400 : 1150 + slip * 420, t, 0.04);
    this.tireFilter.Q.setTargetAtTime(wetness > 0.5 ? 0.9 : 3.6, t, 0.04);
    this.tireGain.gain.setTargetAtTime(slip > 0.15 ? Math.min(0.18, slip * 0.16) : 0, t, 0.04);

    // Rain ambience & high-speed wind rush
    this.rainGain.gain.setTargetAtTime(rainIntensity * 0.08, t, 0.1);
    const speedRatio = Math.min(1, physics.speed / 85);
    this.windGain.gain.setTargetAtTime(speedRatio * speedRatio * 0.11, t, 0.08);
  }
}
