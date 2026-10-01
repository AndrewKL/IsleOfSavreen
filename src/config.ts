// World units are meters. The simulation runs in the cube's own frame: the
// origin is a bottom corner of the cube and y points up when the cube is
// level. The outer layer of grid cells is solid on all six sides, so the
// inside of the cube starts at cellSize.
export const CONFIG = {
  cube: {
    size: 1.0,
  },
  grid: {
    cellSize: 0.05,
  },
  particles: {
    // Radius as a fraction of the cell size; 0.25 gives 2 × 2 × 2 particles per cell.
    radiusFactor: 0.25,
    max: 20000,
  },
  // Water resting on the floor when the page loads, as a height above the floor (m).
  // Shallow enough that the wrecked ship's deck is awash and its wheelhouse
  // stands clear, as in the painting it comes from.
  water: {
    depth: 0.18,
  },
  sim: {
    gravity: -9.81,
    dt: 1 / 60,
    // The worker runs on its own clock, ticking about every tickMs. After a
    // stall it catches up at most this many steps, then lets the time go.
    tickMs: 4,
    maxCatchUpSteps: 4,
    // Extra substeps when the fastest particle would move more than cflCells
    // cells. Collisions trace each particle's path, so fast water can't tunnel.
    cflCells: 2,
    maxCflSubsteps: 3,
    flipRatio: 0.9,
    pressureIters: 40,
    overRelaxation: 1.8,
    separationIters: 2,
    compensateDrift: true,
  },
  motion: {
    // One tap of a move arrow slides the cube this far (m), one tap of a
    // rotate arrow turns it this far (degrees), over `tapTime` seconds.
    moveStep: 0.15,
    turnStep: 15,
    tapTime: 0.3,
    // Holding an arrow repeats after `holdDelay`, adding a step every
    // `holdInterval` sized to the hold speed.
    holdDelay: 0.3,
    holdInterval: 0.15,
    holdMoveSpeed: 0.5,
    holdTurnSpeed: 90,
    // The cube's center may slide this far from home in x and z (m).
    moveRange: 0.6,
    levelTime: 1.0,
    // Height of the cube's center above the ground (m): clear of the ground at any angle.
    homeHeight: 1.0,
  },
  // A gravity source that sways from far left to far right and back, like a
  // moon on a pendulum, pulling the water with it so it sloshes.
  sway: {
    enabled: true,
    // Pull on the water toward the source (m/s²); gravity is 9.81.
    strength: 3,
    // Seconds for a full swing, left to right and back. The tank's slowest
    // slosh takes about 1.25 s, so this drives it at half speed: lively waves
    // without building up without limit.
    period: 2.5,
    // The source's path in world space: x from −reach to +reach, at this
    // height above the cube's home and this far behind it (m).
    reach: 2.0,
    height: 0.35,
    back: 1.5,
    // Switching the sway on or off fades its pull over about this long (s).
    fadeTau: 0.6,
  },
  stones: {
    // The boxes the boulders fill (src/boulder.ts), in the cube's frame, resting on the floor (y = 0.05).
    // Packed around the wrecked ship (see ship.ts), which lies along x at z 0.46–0.655,
    // its hull bottom rising from the floor at the stern (x 0.1) to 22 cm under the bow (x 0.7).
    defaults: [
      // Behind the wreck, big to small.
      { x0: 0.08, y0: 0.05, z0: 0.08, x1: 0.33, y1: 0.42, z1: 0.33 },
      { x0: 0.36, y0: 0.05, z0: 0.26, x1: 0.52, y1: 0.26, z1: 0.44 },
      { x0: 0.55, y0: 0.05, z0: 0.08, x1: 0.75, y1: 0.5, z1: 0.28 },
      { x0: 0.76, y0: 0.05, z0: 0.24, x1: 0.93, y1: 0.3, z1: 0.44 },
      // Past the bow, and a low rock under it that the bow rests over.
      { x0: 0.77, y0: 0.05, z0: 0.47, x1: 0.93, y1: 0.32, z1: 0.66 },
      { x0: 0.52, y0: 0.05, z0: 0.49, x1: 0.66, y1: 0.15, z1: 0.62 },
      // In front of the wreck, toward the camera.
      { x0: 0.07, y0: 0.05, z0: 0.67, x1: 0.24, y1: 0.3, z1: 0.88 },
      { x0: 0.27, y0: 0.05, z0: 0.68, x1: 0.45, y1: 0.24, z1: 0.82 },
      { x0: 0.48, y0: 0.05, z0: 0.68, x1: 0.6, y1: 0.15, z1: 0.8 },
      { x0: 0.62, y0: 0.05, z0: 0.7, x1: 0.73, y1: 0.24, z1: 0.86 },
      { x0: 0.74, y0: 0.05, z0: 0.72, x1: 0.92, y1: 0.38, z1: 0.92 },
    ],
    minSize: 0.1,
    maxUser: 8,
  },
  camera: {
    // Fixed, looking down at the cube's home position from the front.
    elevation: 45,
    distance: 4.2,
    fov: 30,
    zoomMin: 0.75,
    zoomMax: 1.3,
  },
  tiltShift: {
    // Focus band half-height, as a fraction of the screen height, around the cube.
    band: 0.16,
    saturation: 1.12,
    contrast: 1.08,
    brightness: 1.04,
    vignette: 0.35,
  },
  color: {
    smoothingTau: 0.08,
    percentile: 0.98,
    bins: 64,
    riseTau: 0.15,
    fallTau: 1.5,
    floor: 0.2,
  },
  stats: {
    columns: 8,
    impactThreshold: 1.0,
  },
  audio: {
    masterGain: 0.8,
    glide: 0.05,
    pauseFade: 0.3,
    // Rush bed.
    rushFullSpeed: 1.5,
    rushFullCount: 2500,
    rushGainMin: 0.05,
    rushGainMax: 0.35,
    rushCenterMin: 350,
    rushCenterMax: 2200,
    rushQMin: 0.7,
    rushQMax: 1.2,
    rushWobble: 0.15,
    rushWobbleHz: 0.3,
    // Splashes.
    splashThreshold: 1,
    splashFull: 20,
    splashColumnGap: 0.08,
    splashMaxPerSecond: 20,
    splashGain: 0.5,
    // Waves: low, swelling surf driven by how much the water sloshes along gravity (m/s).
    waveSloshMin: 0.1,
    waveSloshFull: 0.8,
    waveGainMin: 0.1,
    waveGainMax: 0.55,
    waveCutoffMin: 280,
    waveCutoffMax: 1100,
    waveSwellHz: 0.11,
    waveSwellDepth: 0.35,
    waveSwell2Hz: 0.047,
    waveSwell2Depth: 0.12,
  },
} as const;

/** CONFIG's shape with literal numbers and booleans widened, so variants (tests, benchmarks) can change values. */
type Widen<T> = T extends number
  ? number
  : T extends boolean
    ? boolean
    : T extends readonly (infer U)[]
    ? readonly Widen<U>[]
    : T extends object
      ? { readonly [K in keyof T]: Widen<T[K]> }
      : T;

export type Config = Widen<typeof CONFIG>;
