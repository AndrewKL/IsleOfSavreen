import { StepClock } from './clock';
import { buildRampLut, colorize, SpeedScale, speedPercentile } from './color';
import { CONFIG } from './config';
import { WaterSim3 } from './fluid/sim3';
import { updateDisplaySpeeds } from './fluid/stats3';
import type { Frame, FrameBuffers, ToWorker } from './protocol';

// Owns the tank: cube motion, water, colors and the numbers that drive sound.
// It runs on its own clock, in real time, whatever the page's frame rate:
// while the water runs, a timer wakes it when the next fixed step is due.
// Whenever the scene has changed it sends a frame, one at a time: the next
// goes only after the page acknowledges drawing the last. With the water
// paused and the cube still, it sleeps until a message wakes it, so a still
// scene costs no CPU.

const sim = new WaterSim3(CONFIG);
const fluid = sim.fluid;
const scale = new SpeedScale(CONFIG.color);
const lut = buildRampLut(256);
const clock = new StepClock(CONFIG.sim.dt, CONFIG.sim.maxCatchUpSteps);
let running = false;
let active = true;
let last = performance.now();
let timer: ReturnType<typeof setTimeout> | null = null;
// The scene changed since the last frame was sent, and whether the page is ready for another.
let dirty = true;
let pageReady = true;
// Sound follows the last measured speeds between steps.
let speeds = { mean: 0, slosh: 0, pan: 0 };
// Work done since the last frame, for the dev performance readout.
let steps = 0;
let stepMs = 0;
let spare: FrameBuffers[] = [];

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'input':
      for (const a of msg.release) sim.motion.release(a);
      for (const a of msg.press) sim.motion.press(a);
      if (msg.level) sim.motion.level();
      break;
    case 'setRunning':
      running = msg.running;
      clock.reset();
      break;
    case 'setActive':
      active = msg.active;
      if (!active) {
        stop();
        return;
      }
      break;
    case 'ack':
      if (msg.buffers) spare.push(msg.buffers);
      if (spare.length > 4) spare = spare.slice(-4);
      pageReady = true;
      maybeSend();
      return;
    case 'reset':
      sim.reset();
      scale.reset();
      clock.reset();
      dirty = true;
      break;
    case 'setSway':
      sim.sway.enabled = msg.on;
      break;
    case 'setBoxes':
      sim.setBoxes(msg.boxes);
      dirty = true;
      break;
  }
  // Anything that can change the scene wakes the clock.
  wake();
  maybeSend();
};

/** Start ticking if there's anything to do and we aren't already. */
function wake(): void {
  if (timer !== null || !active || !busy()) return;
  // Time spent asleep or hidden doesn't count: resume from now.
  last = performance.now();
  clock.reset();
  timer = setTimeout(tick, 0);
}

function stop(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  // Nobody is holding an arrow in a hidden tab.
  sim.motion.releaseAll();
}

/** The water is running, or the cube is moving (or an arrow is held). */
function busy(): boolean {
  return running || sim.motion.moving;
}

function tick(): void {
  timer = null;
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (running) {
    const n = clock.advance(dt);
    if (n > 0) {
      const t0 = performance.now();
      for (let k = 0; k < n; k++) sim.step(clock.step);
      stepMs += performance.now() - t0;
      steps += n;
      speeds = updateDisplaySpeeds(fluid, dt, CONFIG.color.smoothingTau, sim.lastStepDt, sim.down(), sim.screenRight(), sim.center);
      const top = speedPercentile(fluid.displaySpeed, fluid.numParticles, CONFIG.color.percentile, CONFIG.color.bins);
      scale.update(top, dt);
      dirty = true;
    }
  } else if (sim.motion.moving) {
    // Paused or idle: the cube still moves and the water rides along, frozen.
    sim.moveOnly(dt);
    dirty = true;
  }
  maybeSend();

  if (!active || !busy()) return; // asleep until a message wakes it
  // Wake when the next step is due (or at 60 Hz to move the cube while paused).
  const wait = running ? clock.untilNext() * 1000 : 1000 / 60;
  timer = setTimeout(tick, Math.max(1, wait));
}

function maybeSend(): void {
  if (!dirty || !pageReady) return;
  dirty = false;
  pageReady = false;
  sendFrame();
}

function buffersFor(count: number): FrameBuffers {
  // Reuse a returned set if it's big enough; frames never share a buffer.
  const i = spare.findIndex((b) => b.colors.length >= count * 3);
  if (i >= 0) return spare.splice(i, 1)[0];
  const n = Math.max(count, 1);
  return { pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), colors: new Uint8Array(n * 3), seeds: new Float32Array(n) };
}

function sendFrame(): void {
  const count = fluid.numParticles;
  const buffers = buffersFor(count);
  buffers.pos.set(fluid.pos.subarray(0, count * 3));
  buffers.vel.set(fluid.vel.subarray(0, count * 3));
  buffers.seeds.set(fluid.seed.subarray(0, count));
  colorize(fluid.displaySpeed, count, scale.value, lut, buffers.colors);

  // Impacts add up between frames, so no splash is missed when the page draws less often than the water steps.
  const impacts = sim.impacts.columns.slice();
  sim.impacts.reset();
  const motion = sim.motion;
  const frame: Frame = {
    type: 'frame',
    buffers,
    count,
    position: motion.position(),
    orientation: motion.orientation,
    swayPosition: sim.sway.position(),
    swayLevel: sim.sway.level,
    speedScale: scale.value,
    meanSpeed: speeds.mean,
    slosh: speeds.slosh,
    pan: speeds.pan,
    impacts,
    boxes: sim.getBoxes().map((b) => ({ ...b })),
    steps,
    stepMs,
  };
  steps = 0;
  stepMs = 0;
  (self as unknown as Worker).postMessage(frame, [buffers.pos.buffer, buffers.vel.buffer, buffers.colors.buffer, buffers.seeds.buffer, impacts.buffer]);
}

// The first frame shows the still pool before anything runs.
maybeSend();
