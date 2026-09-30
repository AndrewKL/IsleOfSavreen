import type { Arrow } from './motion';
import type { Mode } from './state';

export interface ControlHandlers {
  onPlayPause: () => void;
  onReset: () => void;
  onLevel: () => void;
  onSwayChange: (on: boolean) => void;
  onMuteChange: (muted: boolean) => void;
}

const MUTE_KEY = 'isleofsavreen.muted';

export function bindControls(h: ControlHandlers) {
  const play = document.getElementById('play') as HTMLButtonElement;
  const reset = document.getElementById('reset') as HTMLButtonElement;
  const level = document.getElementById('level') as HTMLButtonElement;
  const sway = document.getElementById('sway') as HTMLButtonElement;
  const mute = document.getElementById('mute') as HTMLInputElement;
  const hint = document.getElementById('hint') as HTMLElement;

  play.addEventListener('click', h.onPlayPause);
  reset.addEventListener('click', h.onReset);
  level.addEventListener('click', h.onLevel);
  sway.addEventListener('click', () => {
    const on = sway.getAttribute('aria-pressed') !== 'true';
    sway.setAttribute('aria-pressed', String(on));
    h.onSwayChange(on);
  });
  bindInfoDialog();

  mute.checked = loadMuted();
  h.onMuteChange(mute.checked);
  mute.addEventListener('change', () => {
    saveMuted(mute.checked);
    h.onMuteChange(mute.checked);
  });

  return function update(mode: Mode, hasTipped: boolean): void {
    play.textContent = mode === 'running' ? 'Pause' : 'Play';
    // "Click to start" goes once the water runs; the arrow hint stays (dimmed)
    // until the cube has been moved for the first time.
    hint.classList.toggle('started', mode !== 'idle');
    hint.hidden = mode !== 'idle' && hasTipped;
  };
}

// Keyboard: arrows slide, Shift + arrows tilt, Q and E spin.
const KEYS: Record<string, [Arrow, Arrow]> = {
  ArrowLeft: ['left', 'tiltLeft'],
  ArrowRight: ['right', 'tiltRight'],
  ArrowUp: ['away', 'tiltAway'],
  ArrowDown: ['toward', 'tiltToward'],
};

/** The arrow pads and their keys. Calls `press` once when an arrow goes down and `release` when it comes up. */
export function bindArrows(press: (a: Arrow) => void, release: (a: Arrow) => void): void {
  const buttons = new Map<Arrow, HTMLButtonElement>();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-arrow]')) buttons.set(b.dataset.arrow as Arrow, b);
  const down = new Set<Arrow>();
  const start = (a: Arrow) => {
    if (down.has(a)) return;
    down.add(a);
    buttons.get(a)?.classList.add('active');
    press(a);
  };
  const stop = (a: Arrow) => {
    if (!down.delete(a)) return;
    buttons.get(a)?.classList.remove('active');
    release(a);
  };

  for (const [arrow, b] of buttons) {
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      b.setPointerCapture(e.pointerId);
      start(arrow);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(type, () => stop(arrow));
    // Keyboard activation of a focused button acts as a single tap.
    b.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      start(arrow);
      stop(arrow);
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if ((e.target as HTMLElement).closest('dialog')) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    let arrow: Arrow | null = null;
    if (key in KEYS) arrow = KEYS[key][e.shiftKey ? 1 : 0];
    else if (key === 'q') arrow = 'spinLeft';
    else if (key === 'e') arrow = 'spinRight';
    if (!arrow) return;
    e.preventDefault();
    start(arrow);
  });
  window.addEventListener('keyup', (e) => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Shift may have changed while the key was down, so release both meanings.
    if (key in KEYS) for (const a of KEYS[key]) stop(a);
    else if (key === 'q') stop('spinLeft');
    else if (key === 'e') stop('spinRight');
  });
  window.addEventListener('blur', () => {
    for (const a of [...down]) stop(a);
  });
}

function bindInfoDialog(): void {
  const info = document.getElementById('info') as HTMLButtonElement;
  const dialog = document.getElementById('info-dialog') as HTMLDialogElement;
  info.addEventListener('click', () => dialog.showModal());
  // Esc and the close button are handled by <dialog>; also close on a backdrop click.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}

function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Storage unavailable (private mode etc.); the setting just won't persist.
  }
}
