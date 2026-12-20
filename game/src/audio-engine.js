// audio-engine.js — every sound is synthesised, nothing is loaded.
// One job: a radial engine that follows the throttle, wind that follows
// the airspeed, fire that crackles louder as it grows, and short honest
// cues for scoop, drop, gate, alarm and touchdown. WebAudio only, started
// on the first user gesture, muted with M. If audio is unavailable the
// game flies silent rather than failing.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let windSource = null;
  let windGain = null;
  let windFilter = null;
  let fireGain = null;
  let muted = false;
  let started = false;

  function noiseBuffer(seconds = 2) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Pinkish noise: white noise through a one-pole low-pass, baked in.
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      data[i] = last * 2.4;
    }
    return buffer;
  }

  function start() {
    if (started) {
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.85;
      master.connect(ctx.destination);

      // Engine: two detuned saws through a low-pass, pitch from throttle.
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 58;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineOsc2.frequency.value = 29;
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.5;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(osc2Gain);
      osc2Gain.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();

      // Wind: looped noise, band-pass sweeping up with airspeed.
      windSource = ctx.createBufferSource();
      windSource.buffer = noiseBuffer(3);
      windSource.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.7;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSource.start();

      // Fire: brighter noise, gain from flame intensity.
      const fireSource = ctx.createBufferSource();
      fireSource.buffer = noiseBuffer(2);
      fireSource.loop = true;
      fireSource.playbackRate.value = 1.7;
      const fireFilter = ctx.createBiquadFilter();
      fireFilter.type = 'highpass';
      fireFilter.frequency.value = 1400;
      fireGain = ctx.createGain();
      fireGain.gain.value = 0;
      fireSource.connect(fireFilter);
      fireFilter.connect(fireGain);
      fireGain.connect(master);
      fireSource.start();

      started = true;
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  // Continuous state -> continuous sound. Called once per frame.
  function update(plane, fire, playing) {
    if (!started || !ctx) return;
    const t = ctx.currentTime;
    const throttle = playing ? plane.throttle : 0;
    const rpm = 52 + throttle * 118 + Math.max(0, plane.speedKt - 100) * 0.22;
    engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    engineOsc2.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    engineGain.gain.setTargetAtTime(playing ? 0.05 + throttle * 0.11 : 0, t, 0.12);
    const windAmt = playing ? Math.max(0, (plane.speedKt - 55) / 130) : 0;
    windGain.gain.setTargetAtTime(windAmt * 0.16, t, 0.15);
    windFilter.frequency.setTargetAtTime(380 + plane.speedKt * 7, t, 0.2);
    fireGain.gain.setTargetAtTime(
      playing ? Math.pow(fire.intensity, 1.6) * 0.14 : 0, t, 0.2,
    );
  }

  function tone(freq, dur, type = 'sine', gain = 0.16, slideTo = null, delay = 0) {
    if (!started || !ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseBurst(dur, filterFreq, gain = 0.2, type = 'lowpass') {
    if (!started || !ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(Math.max(0.3, dur));
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  return {
    start,
    update,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master && ctx) {
        master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.03);
      }
      return muted;
    },
    gate() { tone(880, 0.16, 'sine', 0.15); tone(1318, 0.22, 'sine', 0.13, null, 0.09); },
    scoopTick() { noiseBurst(0.18, 900, 0.08, 'bandpass'); },
    drop() { noiseBurst(0.7, 620, 0.2); tone(320, 0.55, 'sine', 0.05, 120); },
    splashHit() {
      noiseBurst(0.9, 1100, 0.22, 'bandpass');
      tone(659, 0.18, 'triangle', 0.14, null, 0.12);
      tone(988, 0.3, 'triangle', 0.14, null, 0.26);
    },
    miss() { tone(220, 0.3, 'triangle', 0.1, 165); },
    alarm() { tone(1175, 0.14, 'square', 0.05); tone(1175, 0.14, 'square', 0.05, null, 0.2); },
    stallHorn() { tone(440, 0.22, 'sawtooth', 0.045, 415); },
    touchdown(firm) {
      noiseBurst(firm ? 0.4 : 0.22, 300, firm ? 0.26 : 0.14);
      tone(firm ? 90 : 120, 0.3, 'sine', 0.18, 55);
    },
    crash() {
      noiseBurst(1.2, 240, 0.34);
      tone(70, 1.0, 'sawtooth', 0.16, 34);
    },
    thunder() { noiseBurst(1.6, 160, 0.2); },
    uiClick() { tone(740, 0.07, 'triangle', 0.08); },
  };
}
