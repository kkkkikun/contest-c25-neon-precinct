// synth.js — all sound is synthesized live with Web Audio: engine drone,
// drift noise, proximity siren and event one-shots. Zero audio files,
// zero network. Created lazily on first user gesture (autoplay policy).

export class Synth {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.muted = false;
    this.engineOsc = null;
    this.engineSub = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.skidGain = null;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.noiseBuf = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // engine: saw + sub through a lowpass
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 400;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'square';
    this.engineSub.frequency.value = 28;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.4;
    this.engineOsc.connect(this.engineFilter);
    this.engineSub.connect(subGain);
    subGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineSub.start();

    // noise buffer for skid / crashes
    const len = ctx.sampleRate * 1;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // skid loop
    const skidSrc = ctx.createBufferSource();
    skidSrc.buffer = this.noiseBuf;
    skidSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 1.2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(bp);
    bp.connect(this.skidGain);
    this.skidGain.connect(this.master);
    skidSrc.start();

    // siren: square with two-tone wobble
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'square';
    this.sirenOsc.frequency.value = 660;
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    const sf = ctx.createBiquadFilter();
    sf.type = 'lowpass';
    sf.frequency.value = 1800;
    this.sirenOsc.connect(sf);
    sf.connect(this.sirenGain);
    this.sirenGain.connect(this.master);
    this.sirenOsc.start();
    return true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
    if (!m && this.ctx && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
  }

  // continuous state from the sim
  update(dt, { speed = 0, drifting = false, sirenLevel = 0 }) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpm = 40 + speed * 0.22;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineSub.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + speed * 2.2, t, 0.1);
    this.engineGain.gain.setTargetAtTime(0.05 + Math.min(0.12, speed / 3500), t, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting ? 0.14 : 0, t, 0.08);
    const twoTone = Math.floor(t * 2.6) % 2 === 0 ? 660 : 880;
    this.sirenOsc.frequency.setValueAtTime(twoTone, t);
    this.sirenGain.gain.setTargetAtTime(sirenLevel > 0 ? Math.min(0.11, sirenLevel * 0.11) : 0, t, 0.15);
  }

  // event one-shots; event names come from Game.step()
  play(name) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const blip = (freq, dur, type = 'sine', gain = 0.16, when = 0, slide = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0 + when);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + when + dur);
      g.gain.setValueAtTime(gain, t0 + when);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + when + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t0 + when);
      o.stop(t0 + when + dur + 0.05);
    };
    const burst = (dur, gain = 0.3, freq = 500, when = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(freq, t0 + when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t0 + when);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + when + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t0 + when);
      src.stop(t0 + when + dur + 0.05);
    };
    switch (name) {
      case 'pickup': blip(660, 0.12, 'sine', 0.18); blip(990, 0.16, 'sine', 0.18, 0.1); break;
      case 'mission_complete': blip(523, 0.12, 'triangle', 0.2); blip(659, 0.12, 'triangle', 0.2, 0.1); blip(784, 0.12, 'triangle', 0.2, 0.2); blip(1047, 0.24, 'triangle', 0.22, 0.3); break;
      case 'mission_fail': blip(330, 0.2, 'sawtooth', 0.12); blip(220, 0.3, 'sawtooth', 0.12, 0.16); break;
      case 'gate': blip(880, 0.08, 'square', 0.12); break;
      case 'new_mission': blip(520, 0.1, 'sine', 0.12); blip(780, 0.14, 'sine', 0.12, 0.09); break;
      case 'near_miss': burst(0.18, 0.16, 2400); break;
      case 'skid': break; // continuous layer handles it
      case 'crash': burst(0.22, 0.5, 700); blip(70, 0.25, 'sine', 0.4, 0, -30); break;
      case 'barrier_hit': burst(0.16, 0.4, 1200); blip(140, 0.2, 'square', 0.2); break;
      case 'busted': blip(440, 0.22, 'sawtooth', 0.2); blip(330, 0.22, 'sawtooth', 0.2, 0.2); blip(262, 0.22, 'sawtooth', 0.2, 0.4); blip(175, 0.4, 'sawtooth', 0.22, 0.6); break;
      default: break;
    }
  }
}
