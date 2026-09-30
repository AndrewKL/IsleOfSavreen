import { CONFIG, type Config } from './config';

type AudioConfig = Config['audio'];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export interface RushParams {
  gain: number;
  /** Bandpass center, Hz. */
  center: number;
  q: number;
}

/**
 * Map the water's mean speed (m/s, absolute, not the rescaled color scale) to
 * the rush bed. Fades to silence as the amount of water drops to zero.
 */
export function rushParams(meanSpeed: number, particleCount: number, cfg: AudioConfig): RushParams {
  const t = clamp01(meanSpeed / cfg.rushFullSpeed);
  const fill = clamp01(particleCount / cfg.rushFullCount);
  return {
    gain: lerp(cfg.rushGainMin, cfg.rushGainMax, t) * fill,
    // Exponential so equal speed steps sound like equal pitch steps.
    center: cfg.rushCenterMin * (cfg.rushCenterMax / cfg.rushCenterMin) ** t,
    q: lerp(cfg.rushQMin, cfg.rushQMax, t),
  };
}

export interface SplashEvent {
  column: number;
  /** 0–1 loudness and brightness. */
  strength: number;
}

/** Turns per-column impact totals into splash events, rate limited per column and overall. */
export class SplashLimiter {
  private readonly lastFired: number[];
  private recent: number[] = [];

  constructor(
    columns: number,
    private readonly cfg: AudioConfig,
  ) {
    this.lastFired = new Array(columns).fill(-Infinity);
  }

  fire(impacts: ArrayLike<number>, now: number): SplashEvent[] {
    const { cfg } = this;
    this.recent = this.recent.filter((t) => now - t < 1);
    const events: SplashEvent[] = [];
    for (let c = 0; c < impacts.length; c++) {
      const total = impacts[c];
      if (total < cfg.splashThreshold) continue;
      if (now - this.lastFired[c] < cfg.splashColumnGap) continue;
      if (this.recent.length >= cfg.splashMaxPerSecond) break;
      this.lastFired[c] = now;
      this.recent.push(now);
      events.push({ column: c, strength: clamp01(total / cfg.splashFull) });
    }
    return events;
  }
}

export interface WaveParams {
  gain: number;
  /** Lowpass cutoff, Hz. */
  cutoff: number;
}

/**
 * Map how much the water sloshes up and down (mean vertical speed, m/s) to the
 * surf layer: louder and brighter as the water heaves. Silent with no water.
 */
export function waveParams(slosh: number, particleCount: number, cfg: AudioConfig): WaveParams {
  const t = clamp01((slosh - cfg.waveSloshMin) / (cfg.waveSloshFull - cfg.waveSloshMin));
  const fill = clamp01(particleCount / cfg.rushFullCount);
  return {
    gain: lerp(cfg.waveGainMin, cfg.waveGainMax, t) * fill,
    cutoff: cfg.waveCutoffMin * (cfg.waveCutoffMax / cfg.waveCutoffMin) ** t,
  };
}

export interface AudioFrame {
  meanSpeed: number;
  particleCount: number;
  /** Speed-weighted mean x, −1 (left) to 1 (right). */
  pan: number;
  impacts: ArrayLike<number>;
  /** Mean vertical speed (m/s). */
  slosh: number;
}

// Parameter changes glide over this time constant (s) so they never click.
const GLIDE = CONFIG.audio.glide;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Fades everything out while paused. */
  private activeGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rushFilter: BiquadFilterNode | null = null;
  private rushGain: GainNode | null = null;
  private rushPan: StereoPannerNode | null = null;
  private wobbleDepth: GainNode | null = null;
  private waveFilter: BiquadFilterNode | null = null;
  private waveGain: GainNode | null = null;
  private waveCutoffDepth: GainNode | null = null;
  private splashes = new SplashLimiter(CONFIG.stats.columns, CONFIG.audio);
  private muted = false;
  private active = false;

  /** Create or resume the audio context. Call from a user gesture. */
  start(): void {
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private build(): void {
    const cfg = CONFIG.audio;
    const ctx = new AudioContext();
    this.ctx = ctx;
    const compressor = ctx.createDynamicsCompressor();
    compressor.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : cfg.masterGain;
    this.master.connect(compressor);
    this.activeGain = ctx.createGain();
    this.activeGain.gain.value = this.active ? 1 : 0;
    this.activeGain.connect(this.master);

    this.noise = pinkNoise(ctx, 4);

    // Rush bed: looping pink noise through a wobbling bandpass.
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.rushFilter = ctx.createBiquadFilter();
    this.rushFilter.type = 'bandpass';
    this.rushFilter.frequency.value = cfg.rushCenterMin;
    this.rushFilter.Q.value = cfg.rushQMin;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = cfg.rushWobbleHz;
    this.wobbleDepth = ctx.createGain();
    this.wobbleDepth.gain.value = cfg.rushCenterMin * cfg.rushWobble;
    wobble.connect(this.wobbleDepth).connect(this.rushFilter.frequency);
    this.rushGain = ctx.createGain();
    this.rushGain.gain.value = 0;
    this.rushPan = ctx.createStereoPanner();
    src.connect(this.rushFilter).connect(this.rushGain).connect(this.rushPan).connect(this.activeGain);
    src.start();
    wobble.start();

    // Waves: lowpassed noise whose level and brightness swell slowly, like surf.
    const surf = ctx.createBufferSource();
    surf.buffer = this.noise;
    surf.loop = true;
    this.waveFilter = ctx.createBiquadFilter();
    this.waveFilter.type = 'lowpass';
    this.waveFilter.Q.value = 0.5;
    this.waveFilter.frequency.value = cfg.waveCutoffMin;
    // Base gain plus both LFOs peaks at 1 and dips to 1 − 2·(depth + depth2), about 0.06.
    const swell = ctx.createGain();
    swell.gain.value = 1 - cfg.waveSwellDepth - cfg.waveSwell2Depth;
    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0;
    surf.connect(this.waveFilter).connect(swell).connect(this.waveGain).connect(this.activeGain);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = cfg.waveSwellHz;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = cfg.waveSwell2Hz;
    const depth = ctx.createGain();
    depth.gain.value = cfg.waveSwellDepth;
    const depth2 = ctx.createGain();
    depth2.gain.value = cfg.waveSwell2Depth;
    lfo.connect(depth).connect(swell.gain);
    lfo2.connect(depth2).connect(swell.gain);
    // The surf also brightens as each swell peaks.
    this.waveCutoffDepth = ctx.createGain();
    this.waveCutoffDepth.gain.value = cfg.waveCutoffMin * 0.35;
    lfo.connect(this.waveCutoffDepth).connect(this.waveFilter.frequency);

    // Start at a different point in the noise loop so the two layers don't correlate.
    surf.start(0, 2);
    lfo.start();
    lfo2.start();
  }

  /** Pause or resume output while the page is hidden. */
  setSuspended(suspended: boolean): void {
    if (!this.ctx) return;
    void (suspended ? this.ctx.suspend() : this.ctx.resume());
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : CONFIG.audio.masterGain, this.ctx.currentTime, GLIDE);
  }

  /** Sound plays while running and fades out while paused or idle. */
  setActive(active: boolean): void {
    this.active = active;
    if (!this.ctx || !this.activeGain) return;
    this.activeGain.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, CONFIG.audio.pauseFade / 3);
  }

  /** Follow the water. */
  update(frame: AudioFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.rushGain || !this.rushFilter || !this.rushPan || !this.wobbleDepth) return;
    if (!this.waveGain || !this.waveFilter || !this.waveCutoffDepth) return;
    const cfg = CONFIG.audio;
    const now = ctx.currentTime;

    const r = rushParams(frame.meanSpeed, frame.particleCount, cfg);
    this.rushGain.gain.setTargetAtTime(r.gain, now, GLIDE);
    this.rushFilter.frequency.setTargetAtTime(r.center, now, GLIDE);
    this.rushFilter.Q.setTargetAtTime(r.q, now, GLIDE);
    this.wobbleDepth.gain.setTargetAtTime(r.center * cfg.rushWobble, now, GLIDE);
    this.rushPan.pan.setTargetAtTime(frame.pan, now, GLIDE);

    // Slower glide than the rush: waves shouldn't jump with every splash.
    const w = waveParams(frame.slosh, frame.particleCount, cfg);
    this.waveGain.gain.setTargetAtTime(w.gain, now, 0.4);
    this.waveFilter.frequency.setTargetAtTime(w.cutoff, now, 0.4);
    this.waveCutoffDepth.gain.setTargetAtTime(w.cutoff * 0.35, now, 0.4);

    // Events only while running; paused water is silent.
    if (!this.active || ctx.state !== 'running') return;
    const columns = frame.impacts.length;
    for (const e of this.splashes.fire(frame.impacts, now)) {
      this.splash(e.strength, ((e.column + 0.5) / columns) * 2 - 1);
    }
  }

  /** A short highpassed noise burst. */
  private splash(strength: number, pan: number): void {
    const ctx = this.ctx!;
    const cfg = CONFIG.audio;
    const t = ctx.currentTime;
    const dur = lerp(0.03, 0.12, strength);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = lerp(3000, 800, strength);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(cfg.splashGain * lerp(0.3, 1, strength), t + 0.002);
    env.gain.setTargetAtTime(0, t + 0.002, dur / 3);
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(hp).connect(env).connect(panner).connect(this.activeGain!);
    src.start(t, Math.random() * 3, dur * 2);
    src.onended = () => panner.disconnect();
  }
}

/** Pink noise (Paul Kellet's filter), `seconds` long. */
function pinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}
