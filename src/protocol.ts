import type { Box3 } from './boxes3';
import type { Arrow, Quat, Vec3 } from './motion';

// Messages between the main thread and the simulation worker. The worker
// simulates in real time on its own clock and sends a frame whenever the
// scene has changed; the page draws it and acknowledges it, and only then
// does the next frame come. A slow renderer never slows the water, and a
// still scene costs nothing: no frames, no drawing. Particle data
// travels in transferable buffers that the main thread hands back with its
// next request, so no memory is shared (GitHub Pages can't set the headers
// SharedArrayBuffer needs).

export interface FrameBuffers {
  pos: Float32Array;
  vel: Float32Array;
  colors: Uint8Array;
  /** Each particle's fixed random number, for varying its brush stroke. */
  seeds: Float32Array;
}

export type ToWorker =
  /** Arrow presses and releases, and Level, sent as they happen. */
  | { type: 'input'; press: Arrow[]; release: Arrow[]; level: boolean }
  /** Whether the water moves (Running) or only the cube does (Idle, Paused). */
  | { type: 'setRunning'; running: boolean }
  /** False while the tab is hidden: the worker stops its clock. */
  | { type: 'setActive'; active: boolean }
  /** The last frame has been drawn: send the next when the scene changes. Hands back an earlier frame's buffers for reuse. */
  | { type: 'ack'; buffers: FrameBuffers | null }
  | { type: 'reset' }
  | { type: 'setSway'; on: boolean }
  | { type: 'setBoxes'; boxes: Box3[] };

export interface Frame {
  type: 'frame';
  buffers: FrameBuffers;
  count: number;
  /** Cube center (world) and orientation (cube frame → world). */
  position: Vec3;
  orientation: Quat;
  /** The swaying gravity source (world), and how strongly it pulls, 0 to 1. */
  swayPosition: Vec3;
  swayLevel: number;
  /** Speed shown as white (m/s). */
  speedScale: number;
  meanSpeed: number;
  slosh: number;
  pan: number;
  impacts: Float32Array;
  boxes: Box3[];
  /** Simulation steps run since the last frame, and the time they took (ms), for the dev performance readout. */
  steps: number;
  stepMs: number;
}
