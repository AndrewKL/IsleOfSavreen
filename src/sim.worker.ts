import { buildRampLut, colorize, SpeedScale, speedPercentile } from './color';
import { CONFIG } from './config';
import { WaterSim3 } from './fluid/sim3';
import { updateDisplaySpeeds } from './fluid/stats3';
import type { Frame, FrameBuffers, ToWorker } from './protocol';

// Owns the tank: cube motion, water, colors and the numbers that drive sound.
// Each 'step' request advances it by the wall-clock time since the last one
// and answers with a frame.

const sim = new WaterSim3(CONFIG);
const fluid = sim.fluid;
const scale = new SpeedScale(CONFIG.color);
const lut = buildRampLut(256);
let accumulator = 0;
// Sound follows the last measured speeds between steps.
let speeds = { mean: 0, slosh: 0, pan: 0 };
let spare: FrameBuffers[] = [];

function buffersFor(count: number): FrameBuffers {
  // Reuse a returned set if it's big enough; frames never share a buffer.
  const i = spare.findIndex((b) => b.colors.length >= count * 3);
  if (i >= 0) return spare.splice(i, 1)[0];
  const n = Math.max(count, 1);
  return { pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), colors: new Uint8Array(n * 3) };
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'reset':
      sim.reset();
      scale.reset();
      accumulator = 0;
      return;
    case 'setSway':
      sim.sway.enabled = msg.on;
      return;
    case 'setBoxes':
      sim.setBoxes(msg.boxes);
      return;
    case 'step':
      step(msg);
  }
};

function step(msg: Extract<ToWorker, { type: 'step' }>): void {
  if (msg.buffers) spare.push(msg.buffers);
  if (spare.length > 4) spare = spare.slice(-4);
  const motion = sim.motion;
  for (const a of msg.release) motion.release(a);
  for (const a of msg.press) motion.press(a);
  if (msg.level) motion.level();

  const dt = Math.min(msg.dt, 0.1);
  if (msg.running) {
    const { dt: step, maxStepsPerFrame } = CONFIG.sim;
    accumulator = Math.min(accumulator + dt, step * maxStepsPerFrame);
    let stepped = false;
    while (accumulator >= step) {
      sim.step(step);
      accumulator -= step;
      stepped = true;
    }
    if (stepped) {
      speeds = updateDisplaySpeeds(fluid, dt, CONFIG.color.smoothingTau, sim.lastStepDt, sim.down(), sim.screenRight(), sim.center);
      const top = speedPercentile(fluid.displaySpeed, fluid.numParticles, CONFIG.color.percentile, CONFIG.color.bins);
      scale.update(top, dt);
    }
  } else {
    // Paused or idle: the cube still moves and the water rides along, frozen.
    sim.moveOnly(dt);
  }

  const count = fluid.numParticles;
  const buffers = buffersFor(count);
  buffers.pos.set(fluid.pos.subarray(0, count * 3));
  buffers.vel.set(fluid.vel.subarray(0, count * 3));
  colorize(fluid.displaySpeed, count, scale.value, lut, buffers.colors);

  const impacts = sim.impacts.columns.slice();
  sim.impacts.reset();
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
  };
  (self as unknown as Worker).postMessage(frame, [buffers.pos.buffer, buffers.vel.buffer, buffers.colors.buffer, impacts.buffer]);
}
