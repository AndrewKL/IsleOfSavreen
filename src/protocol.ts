import type { Box3 } from './boxes3';
import type { Arrow, Quat, Vec3 } from './motion';

// Messages between the main thread and the simulation worker. Particle data
// travels in transferable buffers that the main thread hands back with its
// next request, so no memory is shared (GitHub Pages can't set the headers
// SharedArrayBuffer needs).

export interface FrameBuffers {
  pos: Float32Array;
  vel: Float32Array;
  colors: Uint8Array;
}

export type ToWorker =
  | {
      type: 'step';
      /** Wall-clock time since the last step request (s). */
      dt: number;
      running: boolean;
      press: Arrow[];
      release: Arrow[];
      level: boolean;
      /** Buffers from an earlier frame, handed back for reuse. */
      buffers: FrameBuffers | null;
    }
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
}
