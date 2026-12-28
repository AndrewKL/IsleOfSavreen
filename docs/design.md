# Isle of Savreen: 3D Water Simulator Design

_As of 2026-09-30_

## Overview and goals

Isle of Savreen is the 3D follow-up to the [Navier–Stokes Water Simulator](https://github.com/AndrewKL/NavierStokesSimulation) (the "2D sim"). It is a single web page showing a **glass cube of water with mossy stones inside**, seen from above like a miniature model in a tilt-shift photograph. On-screen **arrows rotate and move the cube**, and the water responds physically: tip the cube and the water pours to the low side and crashes over the stones, jerk it sideways and the water sloshes against the far wall. The look (impasto painting, deep blue → white foam, slate stones with green moss tops) and the sound (rush, surf, splashes) carry over from the 2D sim.

- **Show real 3D fluid behavior:** incompressible flow with gravity and a free surface, in a closed tank that the viewer moves.
- **Make it tactile:** arrows tilt, spin and slide the cube. Every motion reaches the water as a real force (tilted gravity plus the inertia of the moving tank).
- **Look like a miniature:** a tilt-shift style, with a narrow band of sharp focus on the cube, strong blur above and below, a high camera angle and boosted color, so the scene reads as a tiny diorama.
- **Keep the 2D sim's art style:** the same impasto-painting look (`docs/img.png`, copied from the 2D repo): water painted in deep blue → white foam brush strokes, slate-grey stones with yellow-green moss on top, over a dark mossy woodland backdrop.
- **Keep the 2D sim's sound:** the same procedural rush, surf and splashes, driven by the water.
- **Run in any modern browser:** no install and no server. Target 60 fps rendering with the simulation at 60 Hz on a typical laptop.

This project uses the same approach as the 2D sim (and Helios before it): TypeScript + Vite + Vitest, pure and unit-tested simulation code over flat typed arrays, procedural Web Audio with no sample files, a small control bar, and deployment to GitHub Pages under `www.andrewklong.com`.

Not in phase 1: a smooth rendered water surface, inflow or outflow (the tank is sealed), obstacle shapes other than axis-aligned boxes, a GPU solver, device-orientation tilt, saving scenes, and positional (HRTF) audio.

## What the 2D sim does today

The 3D design is mostly a lift of the 2D architecture into a third dimension, so it helps to be exact about what exists.

| Area | 2D implementation | File |
| --- | --- | --- |
| Solver | FLIP/PIC on a staggered MAC grid, after Müller's "Ten Minute Physics" demo. Flat `Float32Array`s, no per-step allocation. | `src/fluid/flip.ts` (470 lines) |
| Step | integrate → emit inlet → remove outflow → push apart (spatial hash) → collide → P2G → density → Gauss–Seidel pressure (50 iters, ω 1.9, drift compensation) → G2P (flipRatio 0.9) → inlet force → impacts | `src/fluid/sim.ts` |
| Stability | Fixed 1/60 s step split into ≤ 3 substeps when the fastest water would cross > 2 cells. Swept collisions (`entryFace`) prevent tunneling. | `sim.ts`, `boundaries.ts` |
| Scene | 3 × 1.5 m domain, h = 2.5 cm (120 × 60 cells), ≤ 16k particles (≈ 6k in the default scene), raised spout on the left, open right edge, 4 default boxes | `config.ts` |
| Measured cost | ≈ 4 ms per substep at 6k particles; ≈ 9 ms per frame with the jet running. Main thread, no worker. | `docs/design.md` |
| Color | Speed from displacement, smoothed (τ 80 ms), normalized by the 98th-percentile speed (histogram), fast-rise/slow-fall scale, OKLab ramp to a 256-entry LUT | `color.ts`, `fluid/stats.ts` |
| Rendering | Three stacked canvases: painted 2D backdrop, WebGL2 point sprites drawn as velocity-aligned brush strokes, 2D overlay with painted slate-and-moss rocks (seeded, cached) | `render.ts`, `paint.ts` |
| Audio | Pink-noise rush bed, low swelling surf, splash bursts from impacts binned into 8 x-columns. Pure mapping functions (`rushParams`, `waveParams`, `SplashLimiter`) | `audio.ts` |
| Interaction | Click to start, drag to draw a grid-snapped box, Ctrl/⌘+Z undo, Flow slider, Surge, Info dialog, Mute | `controls.ts`, `boxes.ts`, `main.ts` |
| Tests | Divergence ≈ 0 after projection, still pool stays still and keeps volume, no particles inside boxes, outflow, box drag/clip/cap, color, audio mappings | `tests/*.test.ts` |
| Deploy | GitHub Actions: `npm ci` → test → build with `BASE=/<repo>/` → Pages | `.github/workflows/deploy.yml` |

The parts that are already dimension-free (color ramp and scale, audio mappings, paint routines, state machine, box bookkeeping) can be copied almost unchanged. The solver needs a third axis and a body-force term; the inlet and outflow go away. The renderer, camera and controls are new.

## User experience

The page is a full-window view looking down at a glass cube resting above a patch of mossy ground on the island. Inside the cube, a sandy floor holds a few mossy boulders and a pool of water. The camera is fixed high and at an angle, and the tilt-shift blur leaves only the cube sharp.

Two arrow pads sit in the lower corners, and the control bar sits at the bottom center:

**Play/Pause** · **Reset** · **Level** · **Info** · **Mute**

The 2D sim's **Flow** and **Surge** controls are gone, because the tank is sealed. The arrows take their place as the way to stir up the water.

### Scene

```
                ╭── blurred island ground and trees ──╮

                     ┌─────────────────┐
                    ╱       glass     ╱│
                   ┌─────────────────┐ │
                   │   ▄▄▄      ▄▄   │ │     ← sharp focus band
                   │≈≈█≈█≈≈≈≈≈≈≈▀▀≈≈≈│ ╱
                   │▓▓▓▓ slate floor ▓│╱
                   └─────────────────┘
                     (soft shadow)

                ╰────────── blurred foreground ───────╯
  [move pad]                                      [rotate pad]
            Play · Reset · Level · Info · Mute
```

- **Cube:** 1.0 m on a side (the scene reads as a miniature, but the physics runs at this real scale so the water behaves like water in a 1 m tank). Four glass walls and a glass lid, and a sandy floor on a slate base. The glass is drawn only as faint painted edges and a hint of reflection, so the water is fully visible.
- **Wrecked ship:** the rusting boat from `docs/img_1.png`, lying through the middle of the tank, bow to the right, pitched bow-up with its bow clear of the water and its stern sunk (see [The wrecked ship](#the-wrecked-ship)).
- **Stones:** 3 boulders of different footprints and heights around the ship, fixed to the cube's floor, so they tilt and move with it.
- **Water:** 18 cm deep when level (about 6,700 particles), so the ship's stern is awash and its bow and wheelhouse stand clear of the surface.
- **Sway:** a glowing gravity source in the sky swings from far left to far right and back, sloshing the water (see [Swaying gravity source](#swaying-gravity-source)).
- **Ground:** the cube floats a little above a painted patch of island ground (slate and moss), high enough that it can turn in any direction without touching. A soft shadow on the ground shows where it is.

### Arrows

Both pads work relative to the camera, so "left" always means screen-left.

| Pad | Arrow | Effect | Keyboard |
| --- | --- | --- | --- |
| Move | ← → | Slide the cube left or right | ← → |
| Move | ↑ ↓ | Slide the cube away from or toward the camera | ↑ ↓ |
| Rotate | ⟲ ⟳ (left/right) | Tilt the cube to the left or right (about the camera's forward axis) | Shift + ← → |
| Rotate | ⟲ ⟳ (up/down) | Tilt the cube away from or toward the camera | Shift + ↑ ↓ |
| Rotate | ↺ ↻ | Spin the cube about the vertical axis | Q / E |

- **Tap:** one tap moves the cube 15 cm or rotates it 15°, on a smooth start-and-stop motion lasting about 0.3 s. That is sharp enough to make the water slosh: a 15 cm move in 0.3 s peaks at about 1 g of acceleration.
- **Hold:** repeats, for a continuous slide (up to 0.5 m/s) or turn (up to 90°/s).
- **Limits:** the cube can turn to any orientation, including upside down. It can slide up to 0.6 m from its home position in each direction and stops smoothly at the edge.
- **Level:** eases the cube back to upright and centered over about 1 s. The water sloshes as it goes, as it would in a real tank.
- **Buttons:** 44 px or larger for touch, painted in the scene's palette (slate with a pale stroke arrow, moss highlight on press).

### States

Same as the 2D sim: **Idle** (still pool, hint showing) → **Running** ↔ **Paused**. The opening hint reads "Click to start, then use the arrows to tip the tank". The arrows work in every state: while Idle or Paused they move the cube, and the water catches up when the simulation runs. Reset refills the water, levels and centers the cube, and restores the default stones.

### Drawing boxes

Drawing new boulders carries over from the 2D sim, now inside the cube:

1. **Footprint:** press on the cube's floor (or the top of a stone) and drag. The pointer ray is intersected with that plane in the cube's own frame, and a translucent rectangle follows it, snapped to the grid.
2. **Height:** release, then move the pointer up or down to extrude it into a box.
3. **Place:** click to place it. Esc or right-click cancels.

Drawing works at any cube orientation, since the picking is done in the cube's frame. The 2D rules carry over: minimum 2 cells (10 cm) on every side, clipped to the inside of the cube, at most 8 user boxes, and Ctrl/⌘+Z undoes the last one. Water inside a new box is pushed out through its nearest open face.

## Simulation model

### Choice of method

The 2D sim chose FLIP/PIC over grid-only Stable Fluids and SPH. The same reasoning holds in 3D, and more strongly: a grid-only solver has no free surface, and SPH needs even more particles in 3D to look incompressible. **Keep FLIP/PIC** and port `flip.ts` to 3D.

### Simulating in the cube's frame

The grid is fixed to the cube, not the world. The cube's walls, floor and stones are always axis-aligned in the grid, so the solver's boundaries never change as the cube turns and the 2D collision code ports directly. Moving the cube shows up in the solver only as a body force on every particle, the same way gravity does today.

For a cube with orientation `R`, center acceleration `A`, angular velocity `ω` and angular acceleration `α` (both in the cube's frame), a particle at position `r` from the cube's center with velocity `v` (both in the cube's frame) feels:

```
a = Rᵀ(g − A)          tilted gravity, minus the tank's linear acceleration
    − α × r            Euler force (the tank starting or stopping a turn)
    − ω × (ω × r)      centrifugal force
    − 2 ω × v          Coriolis force
```

The first term does most of the work: tilting points gravity at a different wall, and sliding throws the water back against the trailing wall. The rotational terms are cheap (a few multiply-adds per particle) and matter at the speeds the arrows allow: at 90°/s the centrifugal term reaches about 2 m/s² at the cube's corners. They are included from the start.

This replaces the 2D `integrate(dt, gravity)` with `integrate(dt, motion)`, where `motion` holds `Rᵀ(g − A)`, `ω` and `α` for the current substep. Nothing else in the solver changes.

### Cube motion

The cube's pose is animated in the worker, so each substep sees the exact motion at its own time rather than a per-frame value.

- **Trajectories:** each arrow tap queues a minimum-jerk move (15 cm) or turn (15°) lasting 0.3 s. Minimum-jerk curves start and end with zero velocity and acceleration, so the forces ramp smoothly. Their accelerations are known in closed form, so `A` and `α` are exact rather than finite differences of positions.
- **Holding:** held arrows chain trajectories into a steady slide or turn, capped at 0.5 m/s and 90°/s.
- **Orientation:** a unit quaternion, with turns applied about camera-relative axes converted to world axes when each turn starts.
- **Bounds:** position is limited to ±0.6 m from home in each horizontal direction. A move that would cross the limit is shortened so the cube stops smoothly at the edge.
- **Level:** a single 1 s minimum-jerk slerp back to identity and translation back to home.
- The worker returns the pose with each frame so the renderer draws the cube where the water thinks it is.

`motion.ts` is pure (numbers in, numbers out) and unit tested.

### Swaying gravity source

A second source of gravity (`src/sway.ts`) keeps the water moving even when nobody touches the arrows. It sits in the sky behind the cube (0.35 m above its home, 1.5 m behind) and swings along x as `2 m · sin(2πt / 2.5 s)`. The water feels a constant 3 m/s² pull toward it, added to gravity in world space before the rotation into the cube's frame, so "down" rocks about ±17° from side to side.

The tank's slowest slosh takes about 1.25 s, so a 2.5 s swing drives it at half its natural rate: the water climbs 25–28 cm higher on one wall than the other without building up without limit. The **Sway** button (on by default) fades the pull in or out over about 0.6 s so switching never jolts the water. The source is drawn as a soft warm glow in the backdrop light's tone; the tilt-shift blurs it into an orb. Its clock only runs while the water does.

### Equations

Unchanged from the 2D sim, with `u = (u, v, w)` and the body force above in place of `g`:

```
∂u/∂t + (u · ∇)u = −∇p / ρ + ν∇²u + a
∇ · u = 0
```

Advection is carried by the particles, pressure and incompressibility by the grid, and viscosity is left out (the PIC blend supplies a little damping).

### Grid and particle layout

- **Staggered MAC grid:** cell `(i, j, k)` spans `[i·h, (i+1)·h] × [j·h, (j+1)·h] × [k·h, (k+1)·h]` in the cube's frame. `u` sits on its −x face, `v` on its −y face, `w` on its −z face.
- **Indexing:** `c = (i * numY + j) * numZ + k`, extending the 2D `i * numY + j`. Neighbour offsets are `±numY·numZ` (x), `±numZ` (y) and `±1` (z).
- **Walls:** the outer layer of cells is solid on all six sides. There is no open edge.
- **Particles:** `pos`, `vel`, `prevPos`, `startVel` are `Float32Array(3 * maxParticles)` (stride 3), in the cube's frame. `displaySpeed` stays one float per particle.
- **Rest packing:** a jittered cubic lattice (2 × 2 × 2 per cell, spacing h/2, radius ≈ 0.25 h) instead of the 2D hexagonal packing. It is simpler in 3D, and `pushApart` evens it out within a few steps.

### Per-step algorithm

The 2D stages, minus the inlet and outflow, each with a third axis:

| Stage | 2D | 3D change |
| --- | --- | --- |
| Integrate | `v += g·dt`, `x += v·dt` | Body force from the cube's motion (above), stride 3 |
| Inflow / outflow | Inlet slot, open right edge | Removed: sealed tank, fixed particle count |
| Push apart | Spatial hash, 3 × 3 neighbour cells | 3 × 3 × 3 = 27 neighbour cells |
| Collide | Swept segment vs. AABB, 4 faces | Swept segment vs. AABB, 6 faces (`entryFace` gains a z slab) |
| P2G | Bilinear, 4 faces × 2 components | Trilinear, 8 faces × 3 components |
| Classify cells | Solid / fluid / air | Same |
| Pressure | Gauss–Seidel, 4 neighbours | Gauss–Seidel, 6 neighbours; red-black ordering (below) |
| G2P | FLIP/PIC blend, validity per face | Same, trilinear |
| Derived values | Display speed, impacts per x-column | Same, impacts binned by screen x |

**Pressure solve.** Gauss–Seidel converges more slowly in 3D because information has to cross more cells. Keep the fluid-cell list (only fluid cells are iterated) and use red-black ordering: update all cells with `i + j + k` even, then all odd. This converges like Gauss–Seidel, parallelizes cleanly if the solver later moves to the GPU, and makes results independent of loop order. Start at 40 iterations with ω = 1.8 and tune against the divergence test. If that isn't enough, a preconditioned conjugate gradient solver is the next step.

### Parameters

| Parameter | Starting value | Notes |
| --- | --- | --- |
| Cube | 1.0 m | Inside the one-cell walls: 0.9 m |
| Cell size h | 5 cm | 20 × 20 × 20 = 8,000 cells. 2.5 cm (as in 2D) would be 8× the cells and particles. |
| Particle radius | 0.25 h (1.25 cm) | 8 particles per full cell |
| Water | 18 cm deep | ≈ 6,700 particles |
| Max particles | 20,000 | Headroom for the fill level to be tuned |
| Timestep | 1/60 s, ≤ 3 CFL substeps at 2 cells | Same rule as 2D |
| Tap | 15 cm or 15° over 0.3 s | Minimum-jerk |
| Hold | ≤ 0.5 m/s, ≤ 90°/s | |
| Move range | ±0.6 m from home | |
| FLIP ratio | 0.9 | Same |
| Pressure iterations | 40, ω 1.8 | Red-black Gauss–Seidel |
| Separation iterations | 2 | Same |

These are starting points to be set by the Phase 0 spike, not measurements.

### Performance budget

The 2D sim measured ≈ 4 ms per substep for 6k particles. Per-particle work grows in 3D: P2G/G2P touch 24 face samples instead of 8, and separation checks 27 cells instead of 9. A rough estimate is 3× the cost per particle, so 14k particles would take on the order of 25–30 ms per substep on the CPU. The sealed 1 m cube keeps the particle count much lower than a long channel would, but that is still too slow for the main thread.

The plan to close the gap, in order:

1. **Coarser grid:** h = 5 cm instead of 2.5 cm. This is already in the parameters above and is the biggest single saving.
2. **Web Worker:** the simulation runs in a worker from day one, so a slow step never blocks rendering, input or audio. The renderer interpolates between the last two published states if the simulation falls behind.
3. **Adaptive quality:** measure step time over the first few seconds and lower the fill level (and so the particle count) on slow machines.
4. **WebGPU solver (phase 2):** move P2G, pressure and G2P to compute shaders behind the same `Fluid3` interface. This is the path to finer grids and 100k+ particles.

Phase 0 exists to replace these estimates with measured numbers before the rest of the work is built on them.

Measurements and every optimization since are logged in [`performance.md`](performance.md).

**Phase 0 result (2026-09-30, `npm run bench`, Node on the development laptop):** the default scene while the tank is tipped back and forth.

| Cell size | Grid | Particles | Step (1/60 s), median | p90 |
| --- | --- | --- | --- | --- |
| 5 cm | 20³ | 10,051 | 10.6 ms | 11.2 ms |
| 4 cm | 25³ | 21,725 | 23.1 ms | 24.6 ms |

The estimate above was pessimistic: at h = 5 cm a step fits comfortably in a 16.7 ms frame, so CPU-in-a-worker is enough for phase 1 and WebGPU stays in phase 2. 4 cm is too slow for 60 Hz on the CPU. The stones and the 27 cm fill give about 10,000 particles, not 14,000.

**After optimizing the separation pass (2026-09-30):** a profile showed the particle push-apart pass took 66% of each step, far more than the pressure solve (5%). Sorting particles by hash cell every step (so neighbours are adjacent in memory and each row of three cells is one run) and handling each close pair once brought a step to **6.7–7.5 ms at 5 cm** and **14.5–16 ms at 4 cm**. Each particle now carries a fixed random seed through the reordering, so its brush stroke doesn't change tone. Dropping to one separation pass would save another 1.6 ms, but overlapping particle pairs rise by 60% (clumpier water), so it stays at two.

### Worker messaging

GitHub Pages can't set the COOP/COEP headers that `SharedArrayBuffer` needs, so the worker uses **transferable buffers in a ping-pong**:

```mermaid
sequenceDiagram
    participant M as Main thread
    participant W as Sim worker
    M->>W: init(config)
    loop every frame
        M->>W: step(dt, arrowCommands, emptyBuffer)
        W->>W: advance cube motion + fluid substeps
        W-->>M: frame(pos, vel, colors, count, cubePose, stats) [transfer]
        M->>M: render, update audio, return buffer next frame
    end
    M->>W: setBoxes / reset / level
```

Two or three buffer sets rotate so neither side ever waits on the other. `stats` carries the mean speed, slosh speed and impact columns that drive audio, so the main thread never loops over particles.

## Visual design

### Art style

The style is fixed by the 2D sim and its reference painting (`docs/img.png`). The 3D version reuses its palettes as they are, from the same source files:

| Element | Look | Colors (from the 2D sim) |
| --- | --- | --- |
| Water, slow → fast | Deep blue pools lightening to white foam, as short dabs (slow) and long thin strokes (fast) | `#16426b` → `#2c78b0` → `#62a9d6` → `#b9dcef` → `#f7fbfd` (`color.ts` `RAMP_STOPS`) |
| Water accents | White dabs on some fast strokes; cool teal edge on slow strokes | `vec3(1.0)`, `vec3(0.13, 0.36, 0.42)` (`render.ts` fragment shader) |
| Stone body | Weathered sea rock: brown-grey stained with ochre and slate, cracked and pitted, dark and wet below the waterline | `rockTile` in `grain.ts` |
| Sand | Pale tan grains with dark specks and flecks of shell | `sandTile` in `grain.ts` |
| Stone tops | Olive moss on what faces up, breaking up raggedly at its edge | `render/boulder.ts` shader |
| Ground and backdrop | Island ground in slate and moss strokes; beyond it the dark forest gradient with warm light from the top | `paintRock` / `paintBackdrop` (`paint.ts`) |
| Glass | Faint pale strokes along the cube's edges, a thin sheen on faces at grazing angles | Pale slate `SLATE_LIGHT`, low alpha |
| Grain | SVG-noise paper grain over everything | CSS `#grain` overlay (`style.css`) |

Rules that keep 3D from drifting away from the painting:

- **Painted, not lit.** Stones and water use their painted colors directly (unlit or nearly unlit materials). Realistic lighting, specular highlights and hard shadows would pull the colors away from the palette and make it look like a 3D render instead of a painting. Shading is painted into the textures (light toward the top, dark at the base), as in 2D.
- **No new hues.** Every color on screen comes from the tables above, or, for the wrecked ship, from its own reference painting (below). The tilt-shift grade changes saturation and contrast, never hue. Red stays reserved for an invalid box being drawn.
- **Green is only on top.** Moss sits on the top faces of the boulders and the top edge of their sides, in the cube's frame. It stays on top of the stone as the cube tilts, like real moss would. The cube's floor is sand and its walls are glass. Below the waterline rocks carry only a dark film of algae.
- **Style check:** a level, side-on view of the default scene is compared by eye against a 2D sim screenshot at each phase. If they don't look like the same painting, that's a bug.

### Tilt-shift

A tilt-shift photo makes a real scene look like a tiny model: the lens tilts the plane of focus so only a thin band is sharp and everything above and below it blurs sharply, as it would for a camera held a few centimeters from a model. Here it frames the cube as a diorama on the island.

| Ingredient | Setting |
| --- | --- |
| Camera | Fixed, looking down at about 45° from about 3.5 m away, narrow field of view (about 30°), so the scene reads as seen from above. Wheel or pinch zooms within a small range; there is no orbit, since the arrows turn the cube instead. |
| Focus band | A horizontal band on screen through the cube's center, about as tall as the cube. It follows the cube as it slides. |
| Blur | Grows smoothly with distance above and below the band, up to about 12 px at 1080p at the top and bottom of the screen. Combined with a depth term, so the foreground ground and far trees blur even inside the band. |
| Grade | Saturation +12%, contrast +8%, slight lift in brightness, a gentle vignette. Tuned so the water still reads deep blue → white and the moss still reads yellow-green. |

**Implementation:** render the scene to a color + depth target. Build half- and quarter-resolution blurred copies with a separable Gaussian. The final full-screen pass computes a blur amount per pixel from its screen y (distance from the band) and its depth (distance from the cube's center), mixes between the sharp, half and quarter images, then applies the grade and vignette. This is three cheap passes and fits comfortably alongside the water on a laptop GPU. The paper grain stays a CSS overlay on top, unblurred, so the whole image still reads as a painting of a miniature.

Painterly strokes and tilt-shift work together: blurred strokes read like wet paint, and the sharp band keeps the stone and water strokes crisp where the eye goes.

### Speed coloring

Unchanged from 2D: speed from displacement, smoothed per particle, normalized by the smoothed 98th-percentile speed with a 0.2 m/s floor, deep blue `#16426b` → white `#f7fbfd` in OKLab. `color.ts` is copied as is. The legend stays in the corner.

Speed is measured **in the cube's frame**, so water resting in the tank stays blue while the cube slides or spins; only water moving relative to the tank lightens. The percentile and colorizing run in the worker so the main thread gets colors ready to upload.

### Drawing the water

- **Phase 1 (painted strokes in 3D):** each particle is still a point sprite drawn as a brush stroke. The vertex shader transforms the particle and its velocity by the cube's pose, then projects the velocity into screen space to get the stroke direction and stretch, so strokes stay aligned with the flow from any angle. Point size is scaled by distance (perspective). Strokes are blended with premultiplied alpha, as in 2D.
- **Cel-shaded layering:** the strokes' depth is drawn first (`depthPoints`), so only the nearest layer of strokes shows: crisp, overlapping dabs with dark rims. Blending every layer instead looks soft and loses this. The same depth hides water behind stones and feeds the tilt-shift pass.
- **Clarity:** calm strokes are partly see-through, so the sandy bottom shows a little; fast ones are nearly solid.
- **Phase 2 (smooth surface):** screen-space fluid rendering: splat particle depth as spheres, bilateral-blur the depth, rebuild normals, shade with a thin foam rim and the splatted speed color. The painterly stroke pass can be layered on top at low opacity to keep the style.

### Stones, cube and ground

- **Stones:** reusable boulders (see [Boulders](#boulders)), one per stone box, each a unique rock seeded from its box.
- **Sandy bottom** (`src/render/sand.ts`): soft swells and ripples, banked up a little around the rocks and the wreck, with their shade and cast shadows worked out from the same inside tests the water collides with, and redone when the stones change. It rises at most about 1.2 cm, less than a water particle's radius, so the simulation keeps its flat floor. The sand doesn't move with the water.
- **Cube base:** a slate plinth under the sand.
- **Glass walls and lid:** transparent, drawn as pale painted strokes along the twelve edges plus a faint sheen (a Fresnel-style alpha on each face) so the cube's shape reads without hiding the water.
- **Ground:** a painted patch of island below the cube: slate and moss strokes fading out into the backdrop. It is mostly blurred by the tilt-shift, so it sets the mood rather than drawing the eye.
- **Shadow:** a soft dark ellipse on the ground under the cube, sized by the cube's height above it. It helps the eye judge where the cube is as it slides.
- **Background:** `paintBackdrop` from the 2D sim on a large backdrop plane behind the ground, heavily blurred.
- **Lighting:** none beyond the painted shading: stone and water materials are unlit (`MeshBasicMaterial` and the custom stroke shader). Sides facing away from the painted light direction are darkened slightly in their textures to give the stones volume.
- **Box being drawn:** a dashed white wireframe with a faint fill; red when invalid.

### The wrecked ship

The rusting boat from the second reference painting (`docs/img_1.png`), built procedurally in three.js (`src/render/ship.ts`) in weathered painted steel (`paintSteel` in `src/weather.ts`). It is more realistic than the rest of the scene: the steel is computed pixel by pixel from layered noise rather than drawn in brush strokes, so paint flakes off in crisp, ragged patches with stained edges, pitted rust beneath and fine runs below the rail, frames, windows and portholes. The colors are still the painting's.

| Part | Model | Paint (from `docs/img_1.png`) |
| --- | --- | --- |
| Hull | Lofted from cross-sections: flat bottom, round bilge, near-vertical sides; full width through a long middle and after section, curving in over the last 21 cm to a raked bow whose sides flare outward going up; the deck sheers up toward the bow and the keel curves up into the forefoot. 66 cm long, 19 cm wide. | Pale teal (`#a8d5c8` family) flaking to orange rust (`#d9893a` family), dark rust (`#5a3b26` family) below the old waterline, rust streaks down from the rail, five portholes weeping rust |
| Bulwark | The hull's side carried up to 3.4 cm above the foredeck around the bow, with a cap rail; a rub rail along the deck edge and a bar down the stem | Like the hull, rust-colored bars |
| Deck | A strip between the two deck edges, closing at the bow; a long open after deck behind the houses; two hatches, a windlass and bollards | Darker teal, worn through to rust, with plate seams and the houses' shadow painted in |
| Deckhouse and wheelhouse | Two stacked houses with rounded front corners just aft of midships, inside the boxes the water collides with; roofs overhang by about 6 mm | Weathered white (`#e6ede8` family) with rust streaks; dark windows set back in rusted frames on the front and sides, a door aft; white roofs, so the wheelhouse reads white from the high camera |
| Railings | Posts and two rails following the deck edge along the after deck and across the stern, a few posts bent or missing | Rust |
| Mast | Thin tapered pole on the wheelhouse roof with a crossbar and two stays, leaning a little | Pale, rust crossbar |

**Shading.** There are still no scene lights. Like the boulders, the ship has a soft painted light fixed to it (same direction, no highlights), and it darkens underneath and below the tank's still waterline, where it's wet. Small relief (the lip of a paint flake, pits, seams) is shaded into the texture.

The wreck lies where it came to rest: listed 4° to one side, then pitched 15° bow-up about the foot of its stern, so the bow is clear of the still water and the stern is awash.

**Collision: a signed distance field, not boxes.** The solver's original obstacles are axis-aligned boxes, which can't follow a curved, tilted hull: a staircase of boxes catches the water on its steps and costs more with every box. Instead, the ship's shape lives in `src/ship.ts` as an exact inside test (`insideShip`), computed from the same hull formula the renderer draws and the same list-then-pitch transform, so the two can't drift apart. When the simulation starts, that test is baked into a signed distance field (`SolidField` in `src/fluid/sdf.ts`): sampled at 1 cm voxels around the ship, then turned into exact distances by a separable Euclidean distance transform (Felzenszwalb & Huttenlocher). Baking takes about 100 ms, once.

- **Particles:** each step, a particle closer to the surface than its radius is pushed out along the surface normal (the field's gradient) and loses any velocity heading into the surface. A particle that moved more than a radius has its path checked at a few points, so fast water can't skip through the thin bow. The cost is one field lookup per particle, however complex the shape.
- **Pressure solve:** grid cells whose centers are inside the field count as solid, like cells inside a stone.
- **The wedge under the stern:** where the pitched hull meets the floor, the gap is thinner than a particle. Left open, particles got trapped between the hull pushing down and the floor pushing up, and ended up inside the hull. Gaps thinner than 2.5 cm under the hull are filled in the collision shape (`withThinGapsFilled` in `sdf.ts`, used for every baked solid); water couldn't be there anyway.
- **Not colliding:** the mast, railings, bulwark and deck fittings, which are thinner than a particle.

The stones use the same mechanism (see [Boulders](#boulders)). Thin gaps under every baked solid are filled the same way. A finer next step is fractional solid faces in the pressure solve (the fraction of each cell face that's open), so the water glides along the hull instead of seeing it as 5 cm cells.

### Boulders

A reusable boulder model, after weathered sea rocks (the reference was a watercolour of a rocky shore: angular, leaning, layered rocks with clefts, ochre weathering and dark, wet bases). Give it the box it should fill and a seed, and it makes a unique rock in that box; the same seed always makes the same rock.

- **Shape** (`Boulder` in `src/boulder.ts`, DOM-free): a radius for every direction from the box's center. A rounded-boxy core (a superellipsoid, boxier in its lower half so the rock spreads into a broad foot), dented by broad and fine seeded lumps, worn down to about ten facets with rounded edges, broken up by craggy noise (bulges with grooves between them), stepped by slightly tipped layers, grooved by one or two vertical clefts, sheared so it leans to one side, and cut flat on the box's floor. It never leaves its box. Options: `boxiness`, `lumpiness`, `chips`, `clefts`, `lean`.
- **Look** (`buildBoulderMesh` in `src/render/boulder.ts`): a finely divided sphere pushed out to the rock's surface, covered with a seamless tile of weathered rock (`grain.ts`: color, plus height for relief) projected from the three axes and blended by which way the surface faces (no seams on an irregular shape). Moss covers what faces up, with a ragged edge; below the waterline the rock is dark with algae; a soft light fixed to the rock brings out the facets. Options: `moss` (how far down it reaches), `waterline`, `detail`.
- **Physics:** each stone's boulder is baked into its own signed distance field (cached, so a reset doesn't re-bake), and the water collides with the rock's real shape. A quick bounding-box check skips any solid a particle isn't near.
- **Reuse:** four boulders also stand on the island ground around the tank, and a dev-only gallery page (`npm run dev`, then `/boulders.html`) shows a row of seeds and sizes side-on for tuning.

### Rendering stack

Use **three.js** for the 3D scene (camera, meshes, textures, raycasting, render targets for the tilt-shift passes) and a custom `ShaderMaterial` on a `THREE.Points` object for the water strokes. The 2D sim avoided three.js because a 2D particle field didn't need it. In 3D, the camera, picking, render targets and later the screen-space surface pass would otherwise mean rewriting a large part of three.js by hand. It's the only new runtime dependency. The arrow pads, control bar, legend and dialog stay plain HTML and CSS, as in the 2D sim.

## Sound design

The three layers and their pure mapping functions carry over from `audio.ts`:

- **Rush bed:** gain, bandpass center and Q from the mean water speed in the cube's frame. Pan from the speed-weighted mean position, projected into screen x.
- **Waves (surf):** from the slosh speed: the mean speed of the water along the current gravity direction in the cube's frame (the 2D sim's "vertical speed", which is no longer the cube's y axis once it tilts). Tipping and sliding the tank make the surf swell.
- **Splashes:** impacts are binned into 8 columns by their projected screen x, as in 2D, and panned by column. The per-column gap and 20-per-second cap stay. Water slamming into a wall after a hard slide is the main new source of splashes.

Positional audio with `PannerNode` (HRTF) was considered and left out of phase 1: it's heavier, sounds odd on laptop speakers, and stereo pan by screen position already matches what you see.

## Technical architecture

- **Stack:** TypeScript, Vite, Vitest, three.js. Same `BASE` handling and deploy workflow as the 2D sim.
- **Threads:** cube motion, simulation, colorizing and stats in a module Web Worker (`new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })`, which Vite bundles). Rendering, input and audio on the main thread.
- **Coordinates:** meters. The world has y up. The simulation runs in the cube's frame, with the origin at a corner of the cube and y up when the cube is level. The renderer applies the cube's pose to draw it.
- **Code sharing with the 2D sim:** copy `color.ts`, `audio.ts`, `paint.ts`, `state.ts` and the box bookkeeping in phase 1 rather than extracting a shared package. They're small and will diverge a little. Revisit a shared package if both projects keep changing the same files.
- **Purity:** `fluid/*`, `motion.ts`, `boxes3.ts`, `pick.ts`, `color.ts` and the audio mappings stay free of DOM, WebGL, three.js and Web Audio so they can be unit tested, as in the 2D sim.

Layout:

```
index.html               page shell, arrow pads, control bar, info dialog
src/
  main.ts                bootstrap, rAF loop, state machine, worker wiring
  state.ts               mode (idle | running | paused), hasDrawn          (from 2D)
  config.ts              cube, grid, particles, fill, motion, stones, color, tilt-shift, audio
  sim.worker.ts          owns CubeMotion + WaterSim3; step/reset/level/setBoxes messages
  motion.ts              arrow commands → minimum-jerk moves and turns; pose, A, ω, α; bounds
  sway.ts                the swaying gravity source: position, pull, fade
  grain.ts               seamless tiles of weathered rock and sand, computed per pixel
  weather.ts             weathered painted steel for the ship, computed per pixel
  ship.ts                the wrecked ship's shape, pose and inside test (shared by sim and renderer)
  boulder.ts             reusable boulder: shape from a box and a seed, inside test (shared by sim and renderer)
  gallery.ts             dev-only boulder gallery (boulders.html)
  clock.ts               wall-clock time → fixed steps for the worker's own clock
  fluid/
    flip3.ts             3D MAC grid, particle storage (stride 3), spatial hash,
                         separation, trilinear P2G/G2P, red-black pressure solve
    sim3.ts              WaterSim3: one step of the tank, body force, CFL substeps
    boundaries3.ts       swept AABB collisions (6 faces) against walls and stones; SDF collisions against the ship
    sdf.ts               signed distance field: bake any inside test, sample, surface normal
    stats3.ts            display speeds, mean and slosh speed, impacts by screen column
  boxes3.ts              Box3 type, footprint + height → box, snap, clip, min size, cap, undo
  pick.ts                pointer ray → plane intersection in the cube's frame (pure math)
  color.ts               OKLab ramp, SpeedScale, percentile                  (from 2D)
  paint.ts               slate, moss and backdrop painters                   (from 2D)
  render/
    scene.ts             three.js scene, fixed camera, zoom, resize
    water.ts             Points + stroke ShaderMaterial, buffer uploads
    stones.ts            one boulder mesh per stone box, cached
    boulder.ts           boulder mesh and its triplanar slate-and-moss shader
    ship.ts              the wrecked ship: lofted hull, bulwark, deck, houses, railings, mast
    cube.ts              glass edges and sheen, slate base
    sand.ts              the sandy bottom, banked around the rocks and the wreck
    ground.ts            painted island ground and backdrop plane
    tiltshift.ts         blur pyramid, focus band + depth blur, grade, vignette
    draft.ts             box-being-drawn wireframe and size label
  audio.ts               rush, surf, splashes                                (from 2D)
  controls.ts            buttons, arrow pads (tap and hold), keyboard, dialog, mute,
                         two-stage box drawing, undo
  style.css
tests/
  flip3.test.ts          divergence ≈ 0 after projection; still pool stays still, keeps volume
  tank.test.ts           tilted gravity, sliding tank, rotating tank (below)
  motion.test.ts         tap distance and angle; zero velocity at the ends; hold caps; bounds; level
  boundaries3.test.ts    no particles inside stones or walls; no tunneling through a thin stone
  boxes3.test.ts         footprint in any drag direction; height; min size; clip; cap; undo
  pick.test.ts           ray/plane hits in a rotated cube; parallel rays; hits behind the camera
  color.test.ts          (from 2D)
  audio.test.ts          (from 2D)
  helpers.ts             closed 3D tank, bare fluid step with a given motion
docs/
  design.md              this document
  img.png                reference painting (from 2D)
.github/workflows/deploy.yml   test, build and deploy to Pages (copied from 2D)
```

### Key tests

The 2D tests port with 3D fixtures, and the moving tank adds physics tests with known answers:

- **Incompressibility:** after 400 iterations on random velocities in a closed tank, the maximum divergence over fluid cells is below 1e-2 /s.
- **Hydrostatic rest:** a still pool in a level, unmoving tank stays still (mean speed < 0.05 m/s over 5 s) and its center of mass moves < 5%.
- **Constant acceleration:** a tank accelerating sideways at `a` settles with its surface sloped at `atan(a / g)` (within a few degrees). This checks the body force against the textbook answer.
- **Tilted gravity:** after the tank is turned 90° and the water settles, the water lies against the wall that is now the floor, with its volume kept within 5%.
- **Steady spin:** water in a tank spinning steadily about the vertical axis settles into solid-body rotation (its surface rises toward the walls). This checks the centrifugal and Coriolis terms.
- **Symmetry:** a pool dropped in the center of a symmetric tank stays symmetric in x and z within a tolerance. This catches axis-indexing mistakes, which are the most likely class of bug in the port.
- **Particle count:** the count never changes in a sealed tank, through any sequence of moves.
- **No tunneling:** water thrown by the hardest allowed slide never passes through a one-cell-thick stone or a wall.
- **Motion:** a tap moves exactly 15 cm (or 15°) and starts and ends at rest. Held arrows respect the speed caps. Moves stop at the bounds. Level returns to the home pose.
- **Boxes and picking:** a box drawn over water leaves no particle centers inside after one step. Picking the floor of a rotated cube gives the same box as picking it level.

## Deployment

Same as the 2D sim: a GitHub Pages project site at `https://www.andrewklong.com/IsleOfSavreen/`. The workflow installs, tests and builds on every push and pull request, sets `BASE=/IsleOfSavreen/`, and deploys `dist/` on `main`. Same Google Analytics tag.

## Phased plan

```mermaid
flowchart LR
    P0[Phase 0<br/>Solver spike] --> P1a[1a Tank core]
    P1a --> P1b[1b Arrows and motion]
    P1a --> P1c[1c Painted scene]
    P1c --> P1d[1d Tilt-shift]
    P1b --> P1e[1e Sound and polish]
    P1d --> P1e
    P1e --> P2[Phase 2<br/>Surface and GPU]
    P2 --> P3[Phase 3<br/>Extras]
```

0. **Phase 0 — Solver spike** (done): port `flip.ts` to `flip3.ts` with the incompressibility and hydrostatic tests. Benchmark a sloshing tank in Node and in the browser at h = 5 cm and 4 cm with 10k, 15k and 20k particles. **Gate:** pick the grid size and fill level, and decide whether CPU-in-a-worker is enough for phase 1 or WebGPU has to move up.
1. **Phase 1a — Tank core** (done): worker, sealed cube, body-force integration, the constant-acceleration, tilt and spin tests. Particles drawn as plain white points inside a wireframe cube.
2. **Phase 1b — Arrows and motion** (done): `motion.ts`, arrow pads (tap and hold), keyboard, Level, bounds. The cube moves and the water responds.
3. **Phase 1c — Painted scene** (done, first pass): painted stones with moss tops, slate floor, glass edges, ground and backdrop, painted water strokes, speed coloring, legend.
4. **Phase 1d — Tilt-shift** (done, first pass): fixed high camera, focus band following the cube, depth blur, grade and vignette. Style check against the 2D sim.
5. **Phase 1e — Sound and polish** (sound, controls, Info, hint and Mute done; box drawing and deploy to do): rush, surf and splashes; Play/Pause/Reset; box drawing with undo; Info dialog (rewritten for the tank); opening hint; Mute; deploy.
6. **Phase 2 — Surface and GPU:** screen-space water surface, WebGPU solver behind the `Fluid3` interface, adaptive quality.
7. **Phase 3 — Extras:** tilt by device orientation on phones, a Shake button, in-scene 3D arrows on the cube, ramps and other stone shapes, move or delete single stones, share layouts in the URL.

## Open questions

- **Arrow placement:** on-screen pads in the corners (proposed) are simple and touch-friendly. Would you rather have 3D arrows drawn around the cube itself, which look more like part of the diorama but are harder to hit and to keep in focus?
- **Range of rotation:** the proposal allows any orientation, including upside down. Should tilting be limited (for example ±60°) so the cube always looks like a tank of water rather than a tumbling box?
- **Vertical motion:** should the cube also move up and down (lifting and dropping it makes a satisfying slam), or only slide horizontally?
- Should box drawing stay in phase 1, or is the fixed set of stones enough now that the arrows are the main way to play?
- **What is Isle of Savreen?** This doc treats the island as the setting for the diorama. If it's meant to grow into a larger world with several tanks or scenes, the ground and camera may need more room.
- Is three.js acceptable as a dependency, or should rendering stay hand-written WebGL2 like the 2D sim?
- Is h = 5 cm (chunkier water than the 2D sim) acceptable if the phase 0 benchmark says it's what 60 fps needs, or should WebGPU move into phase 1 to keep finer detail?

## Decisions made

- The simulation runs in a sealed 1 m glass cube with stones fixed to its floor. No inflow or outflow; Flow and Surge are dropped.
- The wrecked ship from `docs/img_1.png` lies in the middle of the tank, pitched bow-up out of 18 cm of water; the water collides with its exact shape through a signed distance field.
- A swaying gravity source sloshes the water; on by default, with a Sway toggle.
- Stones are reusable procedural boulders (angular, leaning, layered, slate with moss on top), and the water collides with their real shapes through signed distance fields.
- Arrows rotate and move the cube, and the water responds physically. The solver runs in the cube's frame, and the motion enters as a body force (tilted gravity, the tank's acceleration, and the Euler, centrifugal and Coriolis terms).
- Tilt-shift style: fixed high camera, sharp focus band on the cube, blur above and below and with depth, boosted saturation and contrast.
- Keep FLIP/PIC on a staggered MAC grid, ported from the 2D `flip.ts`.
- The art style matches the 2D sim: blue → white painted water, slate stones with green moss tops, dark mossy backdrop, reusing the 2D palettes and painters. Materials are unlit so the painted colors show as they are.
- Same toolchain, testing approach, color scale, audio design and deployment as the 2D sim.
- Simulation runs in a Web Worker from the start, with transferable ping-pong buffers (no `SharedArrayBuffer`, since Pages can't set COOP/COEP).
