// Small synthesised WebAudio sounds: no files to load.
let ctx: AudioContext | null = null;
let muted = false;
let engine: {
  osc: OscillatorNode;
  osc2: OscillatorNode;
  gain: GainNode;
  /** The tunnel's echo: a short delay with feedback, faded in under the roof. */
  echo: GainNode;
} | null = null;
let wind: { gain: GainNode; filter: BiquadFilterNode } | null = null;
/** Coast days: surf under the engine (low noise, swelling slowly like waves). */
let surf: { gain: GainNode } | null = null;

export const setMuted = (m: boolean): void => {
  muted = m;
  if (m) stopLoops();
};
export const isMuted = (): boolean => muted;

const audio = (): AudioContext | null => {
  if (muted) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

/** Call from a user gesture so later sounds can play. */
export const unlock = (): void => {
  audio();
};

const tone = (
  freq: number,
  at: number,
  dur: number,
  gain: number,
  type: OscillatorType = 'sine',
  to?: number
): void => {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
};

let noiseBuf: AudioBuffer | null = null;
const noiseBuffer = (a: AudioContext): AudioBuffer => {
  if (noiseBuf) return noiseBuf;
  const len = a.sampleRate * 2;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  noiseBuf = buf;
  return buf;
};

const noise = (
  at: number,
  dur: number,
  gain: number,
  type: BiquadFilterType,
  f0: number,
  f1: number,
  q = 1
): void => {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const src = a.createBufferSource();
  src.buffer = noiseBuffer(a);
  const bq = a.createBiquadFilter();
  bq.type = type;
  bq.Q.value = q;
  bq.frequency.setValueAtTime(f0, t);
  bq.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bq).connect(g).connect(a.destination);
  src.start(t);
  src.stop(t + dur + 0.05);
};

export const sfx = {
  swipe: (): void => noise(0, 0.16, 0.16, 'bandpass', 900, 2600, 1.2),
  brake: (): void => noise(0, 0.22, 0.05, 'highpass', 3500, 2500, 2),
  held: (): void => {
    tone(140, 0, 0.12, 0.09, 'square', 90);
  },
  refused: (): void => {
    tone(330, 0, 0.09, 0.07, 'square');
    tone(262, 0.11, 0.12, 0.07, 'square');
  },
  draft: (): void => tone(520, 0, 0.18, 0.04, 'sine', 780),
  sling: (): void => {
    noise(0, 0.5, 0.22, 'bandpass', 400, 3200, 0.9);
    tone(220, 0, 0.45, 0.08, 'sawtooth', 660);
  },
  slide: (): void => {
    noise(0, 0.55, 0.2, 'bandpass', 2400, 1300, 6);
    tone(880, 0, 0.4, 0.03, 'triangle', 700);
  },
  verge: (): void => noise(0, 0.6, 0.25, 'lowpass', 1200, 200, 0.7),
  /** Two cars touching: a dull thud and a scrape. */
  hit: (): void => {
    noise(0, 0.25, 0.3, 'lowpass', 500, 120, 1.2);
    noise(0.04, 0.3, 0.08, 'bandpass', 2600, 1800, 4);
  },
  cone: (): void => {
    tone(600, 0, 0.08, 0.12, 'triangle', 300);
    tone(420, 0.09, 0.08, 0.08, 'triangle', 220);
  },
  oil: (): void => noise(0, 0.4, 0.14, 'lowpass', 600, 180, 3),
  pass: (): void => tone(990, 0, 0.09, 0.05, 'sine', 1320),
  passed: (): void => tone(500, 0, 0.12, 0.04, 'sine', 360),
  beep: (hi: boolean): void =>
    tone(hi ? 880 : 440, 0, hi ? 0.4 : 0.18, 0.12, 'square'),
  lap: (): void => {
    tone(660, 0, 0.1, 0.06);
    tone(880, 0.1, 0.14, 0.06);
  },
  crate: (): void => {
    tone(740, 0, 0.08, 0.07, 'square');
    tone(1110, 0.07, 0.12, 0.07, 'square');
  },
  drop: (): void => {
    tone(220, 0, 0.12, 0.1, 'triangle', 110);
    noise(0.02, 0.12, 0.08, 'lowpass', 900, 300, 1);
  },
  trap: (): void => {
    tone(880, 0, 0.5, 0.08, 'sawtooth', 160);
    noise(0, 0.45, 0.18, 'bandpass', 1500, 400, 2);
  },
  finish: (): void => {
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(f, i * 0.09, 0.3, 0.08, 'triangle')
    );
  },
};

/** Engine hum and draft wind follow the car each frame; `echo01` is how far into a tunnel. */
export const updateLoops = (
  speed01: number,
  drafting: boolean,
  on: boolean,
  echo01 = 0,
  sea = false
): void => {
  const a = audio();
  if (!a || !on) {
    stopLoops();
    return;
  }
  if (!engine) {
    const osc = a.createOscillator();
    const osc2 = a.createOscillator();
    const gain = a.createGain();
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    osc.type = 'sawtooth';
    osc2.type = 'square';
    gain.gain.value = 0.0001;
    osc.connect(lp);
    osc2.connect(lp);
    lp.connect(gain).connect(a.destination);
    const delay = a.createDelay(0.5);
    delay.delayTime.value = 0.085;
    const feedback = a.createGain();
    feedback.gain.value = 0.42;
    const echo = a.createGain();
    echo.gain.value = 0;
    gain.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(echo).connect(a.destination);
    osc.start();
    osc2.start();
    engine = { osc, osc2, gain, echo };
  }
  if (!wind) {
    const src = a.createBufferSource();
    src.buffer = noiseBuffer(a);
    src.loop = true;
    const filter = a.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.value = 900;
    const gain = a.createGain();
    gain.gain.value = 0.0001;
    src.connect(filter).connect(gain).connect(a.destination);
    src.start();
    wind = { gain, filter };
  }
  if (sea && !surf) {
    const src = a.createBufferSource();
    src.buffer = noiseBuffer(a);
    src.loop = true;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const swell = a.createGain();
    swell.gain.value = 0.5;
    // A wave every 6–7 s: a slow oscillator nods the level up and down.
    const lfo = a.createOscillator();
    lfo.frequency.value = 0.15;
    const depth = a.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(swell.gain);
    const gain = a.createGain();
    gain.gain.value = 0.0001;
    src.connect(lp).connect(swell).connect(gain).connect(a.destination);
    src.start();
    lfo.start();
    surf = { gain };
  }
  const t = a.currentTime;
  surf?.gain.gain.setTargetAtTime(sea ? 0.05 : 0.0001, t, 0.4);
  engine.osc.frequency.setTargetAtTime(55 + speed01 * 95, t, 0.05);
  engine.osc2.frequency.setTargetAtTime(27 + speed01 * 48, t, 0.05);
  engine.gain.gain.setTargetAtTime(0.018 + speed01 * 0.022, t, 0.08);
  engine.echo.gain.setTargetAtTime(echo01 * 0.9, t, 0.12);
  wind.gain.gain.setTargetAtTime(
    drafting ? 0.07 : 0.008 + speed01 * 0.01,
    t,
    0.12
  );
  wind.filter.frequency.setTargetAtTime(drafting ? 1600 : 700, t, 0.15);
};

export const stopLoops = (): void => {
  if (!ctx) return;
  const t = ctx.currentTime;
  engine?.gain.gain.setTargetAtTime(0.0001, t, 0.05);
  wind?.gain.gain.setTargetAtTime(0.0001, t, 0.05);
  surf?.gain.gain.setTargetAtTime(0.0001, t, 0.2);
};
