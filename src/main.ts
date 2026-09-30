import './style.css';
import { AudioEngine } from './audio';
import { rampCss } from './color';
import { CONFIG } from './config';
import { bindArrows, bindControls } from './controls';
import type { Arrow } from './motion';
import type { Frame, FrameBuffers, ToWorker } from './protocol';
import { IslandRenderer } from './render/scene';
import { AppState } from './state';

const container = document.getElementById('app')!;
const state = new AppState();
const renderer = new IslandRenderer(container, CONFIG);
const audio = new AudioEngine();
const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });

// Input gathered between step requests.
let pressed: Arrow[] = [];
let released: Arrow[] = [];
let levelRequested = false;
let hasTipped = false;

function setMode(mode: typeof state.mode): void {
  state.mode = mode;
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
    levelRequested = true;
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
    pressed.push(a);
    if (!hasTipped) {
      hasTipped = true;
      updateControls(state.mode, hasTipped);
    }
    // Tipping the tank is a user gesture too: let it start the water and the sound.
    if (state.mode === 'idle') setMode('running');
  },
  (a) => released.push(a),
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

// rAF stops in background tabs; stop the sound too, and let go of any held arrows.
document.addEventListener('visibilitychange', () => audio.setSuspended(document.hidden));

// One step request in flight at a time: if the worker falls behind, the
// water slows down rather than queuing up work.
let latest: Frame | null = null;
let returned: FrameBuffers | null = null;
let inFlight = false;
let pendingDt = 0;
let last = performance.now();

worker.onmessage = (e: MessageEvent<Frame>) => {
  const frame = e.data;
  if (latest) returned = latest.buffers;
  latest = frame;
  inFlight = false;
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

function requestStep(): void {
  const buffers = returned;
  returned = null;
  send(
    {
      type: 'step',
      dt: pendingDt,
      running: state.mode === 'running',
      press: pressed,
      release: released,
      level: levelRequested,
      buffers,
    },
    buffers ? [buffers.pos.buffer, buffers.vel.buffer, buffers.colors.buffer] : [],
  );
  pressed = [];
  released = [];
  levelRequested = false;
  pendingDt = 0;
  inFlight = true;
}

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  pendingDt += dt;
  if (!inFlight) requestStep();
  if (latest) renderer.render({ ...latest, ...latest.buffers });

  legendTimer -= dt;
  if (legendTimer <= 0 && latest) {
    legendTimer = 0.25;
    legendMax.textContent = `${latest.speedScale.toFixed(1)} m/s`;
  }
  requestAnimationFrame(frame);
}

updateControls(state.mode, hasTipped);
requestAnimationFrame(frame);
