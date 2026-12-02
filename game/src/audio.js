// Synthesized WebAudio sound for Apex Circuit GP — no audio files.
// Engine hum tracks speed, skids hiss, and short jingles mark checkpoints,
// laps and the finish. Audio starts on the first user interaction.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let skidGain = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
      // Engine: two detuned oscillators through a lowpass.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(lp);
      engineOsc2.connect(lp);
      lp.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      // Skid: looping noise through a bandpass.
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 1.1;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      noise.connect(bp);
      bp.connect(skidGain);
      skidGain.connect(master);
      noise.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type, vol, delay, slideTo) {
    if (!ensure() || !ctx) return;
    const t0 = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.2, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseBurst(dur, freq, vol, type) {
    if (!ensure() || !ctx) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type || 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
  }

  return {
    get muted() { return muted; },
    get started() { return started; },
    unlock() {
      if (ensure() && ctx && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    /** Continuous engine + skid levels from the player's car state. */
    update(car, racing) {
      if (!ctx || !engineOsc) return;
      const ratio = Math.min(1, Math.abs(car.fwdSpeed) / 560);
      const freq = 55 + ratio * 235 + (car.boosting ? 30 : 0);
      engineOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.05);
      engineOsc2.frequency.setTargetAtTime(freq * 0.5 + 2, ctx.currentTime, 0.05);
      const target = racing ? 0.05 + ratio * 0.1 + car.throttleVis * 0.04 : 0.02;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      const skid = car.drifting ? 0.16 : car.offTrack && car.speed > 120 ? 0.05 : 0;
      skidGain.gain.setTargetAtTime(skid, ctx.currentTime, 0.06);
    },
    silence() {
      if (!ctx) return;
      engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      skidGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    },
    beep() { tone(440, 0.16, 'square', 0.16); },
    go() { tone(880, 0.42, 'square', 0.2); tone(1320, 0.42, 'sine', 0.1, 0.02); },
    checkpoint() { tone(990, 0.09, 'sine', 0.16); tone(1480, 0.12, 'sine', 0.14, 0.07); },
    lap() { [660, 880, 990].forEach((f, i) => tone(f, 0.13, 'triangle', 0.18, i * 0.09)); },
    finalLap() { [880, 880, 1175, 1568].forEach((f, i) => tone(f, 0.14, 'triangle', 0.2, i * 0.1)); },
    fanfare(win) {
      const notes = win ? [523, 659, 784, 1047, 784, 1047] : [392, 494, 587, 784];
      notes.forEach((f, i) => tone(f, 0.24, 'triangle', 0.2, i * 0.13));
      if (win) tone(1319, 0.5, 'triangle', 0.16, notes.length * 0.13);
    },
    bump() { tone(90, 0.14, 'sine', 0.3, 0, 45); noiseBurst(0.1, 500, 0.18); },
    scrape() { noiseBurst(0.16, 2600, 0.12, 'highpass'); },
    nitro() { noiseBurst(0.35, 1800, 0.1, 'bandpass'); tone(300, 0.3, 'sawtooth', 0.05, 0, 900); },
    click() { tone(700, 0.06, 'square', 0.1); },
  };
}
