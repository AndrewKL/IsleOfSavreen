export type Mode = 'idle' | 'running' | 'paused';

export class AppState {
  mode: Mode = 'idle';
  /** Set once the user draws their first box; hides the drawing hint. */
  hasDrawn = false;
}
