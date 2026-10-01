import './style.css';
import { AudioEngine } from './audio';
import { rampCss } from './color';
import { CONFIG } from './config';
import { bindArrows, bindControls } from './controls';
import type { Frame, FrameBuffers, ToWorker } from './protocol';
import { IslandRenderer } from './render/scene';
import { AppState } from './state';

const container = document.getElementById('app')!;
const state = new AppState();
const renderer = new IslandRenderer(container, CONFIG);
const audio = new AudioEngine();
const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });

let hasTipped = false;

function setMode(mode: typeof state.mode): void {
  state.mode = mode;
  send({ type: 'setRunning', running: mode === 'running' });
  if (mode !== 'idle') audio.start();
  audio.setActive(mode === 'running');
  updateControls(state.mode, hasTipped);
}

const send = (msg: ToWorker, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);

const updateControls = bindControls({
  onPlayPause() {
    setMode(state.mode === 'running' ? 'paused' : 'running');
  },
  onReset() {
    send({ type: 'reset' });
    // Reset keeps the water moving unless nothing has started yet.
    if (state.mode !== 'idle') setMode('running');
  },
  onLevel() {
    send({ type: 'input', press: [], release: [], level: true });
  },
  onSwayChange(on) {
    send({ type: 'setSway', on });
  },
  onMuteChange(muted) {
    audio.setMuted(muted);
  },
});

bindArrows(
  (a) => {
    // Straight to the worker: the tank reacts on its next tick, not the next frame.
    send({ type: 'input', press: [a], release: [], level: false });
    if (!hasTipped) {
      hasTipped = true;
      updateControls(state.mode, hasTipped);
    }
    // Tipping the tank is a user gesture too: let it start the water and the sound.
    if (state.mode === 'idle') setMode('running');
  },
  (a) => send({ type: 'input', press: [], release: [a], level: false }),
);

// A click on the scene starts the water (browsers only allow audio to start from a gesture).
renderer.canvas.addEventListener('click', () => {
  if (state.mode !== 'running') setMode('running');
});
renderer.canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    renderer.zoomBy(Math.exp(e.deltaY * 0.001));
  },
  { passive: false },
);

// Legend: gradient from the same ramp as the water, and the speed currently shown as white.
const legendBar = document.querySelector<HTMLElement>('#legend .bar')!;
const legendMax = document.querySelector<HTMLElement>('#legend .max')!;
legendBar.style.background = rampCss();
let legendTimer = 0;

// In a hidden tab: stop the sound, and stop the simulation's clock (it
// lets go of any held arrows) so it doesn't run unseen.
document.addEventListener('visibilitychange', () => {
  audio.setSuspended(document.hidden);
  send({ type: 'setActive', active: !document.hidden });
});

// The worker simulates in real time on its own clock and sends a frame when
// the scene changes. Each is drawn once, on the next animation frame, then
// acknowledged so the worker may send the next. A still scene sends nothing
// and draws nothing.
let latest: Frame | null = null;
let fresh = false;
let returned: FrameBuffers | null = null;
let last = performance.now();

// Local dev only: frame rate, simulation rate and cost, top left.
const perf = import.meta.env.DEV ? createPerfReadout() : null;

worker.onmessage = (e: MessageEvent<Frame>) => {
  const frame = e.data;
  perf?.sim(frame.steps, frame.stepMs, frame.count);
  if (latest) returned = latest.buffers;
  latest = frame;
  fresh = true;
  if (state.mode === 'running') {
    audio.update({
      meanSpeed: frame.meanSpeed,
      slosh: frame.slosh,
      particleCount: frame.count,
      pan: frame.pan,
      impacts: frame.impacts,
    });
  }
};

function acknowledge(): void {
  const buffers = returned;
  returned = null;
  send({ type: 'ack', buffers }, buffers ? [buffers.pos.buffer, buffers.vel.buffer, buffers.colors.buffer, buffers.seeds.buffer] : []);
}

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  // Draw only when there's something new: a frame from the worker, a resize or a zoom.
  const drawn = latest !== null && (fresh || renderer.needsRender);
  if (drawn) renderer.render({ ...latest!, ...latest!.buffers });
  if (fresh) {
    fresh = false;
    acknowledge();
  }
  perf?.frame(now, drawn);

  legendTimer -= dt;
  if (legendTimer <= 0 && latest) {
    legendTimer = 0.25;
    legendMax.textContent = `${latest.speedScale.toFixed(1)} m/s`;
  }
  requestAnimationFrame(frame);
}

updateControls(state.mode, hasTipped);
requestAnimationFrame(frame);

/** A small readout of how fast the page and the simulation are running, updated twice a second. */
function createPerfReadout() {
  const el = document.createElement('div');
  el.id = 'perf';
  document.body.append(el);
  let frames = 0;
  let steps = 0;
  let stepMs = 0;
  let particles = 0;
  let since = performance.now();
  return {
    sim(n: number, ms: number, count: number) {
      steps += n;
      stepMs += ms;
      particles = count;
    },
    frame(now: number, drawn: boolean) {
      if (drawn) frames++;
      const elapsed = (now - since) / 1000;
      if (elapsed < 0.5) return;
      const perStep = steps > 0 ? `${(stepMs / steps).toFixed(1)} ms/step` : 'paused';
      el.textContent = `${Math.round(frames / elapsed)} fps · sim ${Math.round(steps / elapsed)} Hz · ${perStep} · ${particles.toLocaleString()} particles`;
      frames = steps = stepMs = 0;
      since = now;
    },
  };
}
