# Performance

_Started 2026-09-30. Updated with every performance change: newest entries at the top of the log._

The simulation takes **about 6 ms per 1/60 s step** of the current scene in Node, with the pitched wrecked ship, three boulders and 7,514 particles. With the old scene's 10,051 particles the optimizations below took a step from about 11 ms to about 7 ms in Node (9.8–11 ms in the browser's worker). It now runs at real speed whatever the page's frame rate. This doc records how performance is measured, what has been changed and by how much, what was tried and rejected, and what's next.

All numbers are from an Apple M1 Pro laptop (Node 22, Chrome), default scene: 1 m cube, 5 cm cells (20³ grid), sway on unless noted. The default scene had 10,051 particles until the wrecked ship and shallower water arrived (6,302 since); each log entry says which.

## How to measure

| Tool | Command | What it tells you |
| --- | --- | --- |
| Step benchmark | `npm run bench` | Median and p90 time of one 1/60 s step while the tank is tipped back and forth, at 5 cm and 4 cm cells. The number to quote. |
| Stage profile | `npm run profile` | Where the time in a step goes, stage by stage. Use it to pick the next target. |
| Dev readout | `npm run dev` | Top left in local dev only: rendered fps, simulation steps per second, ms per step and particle count, updated twice a second. The only way to see real-GPU rendering cost. |

Timing on this laptop varies by up to about 30% between runs (other processes, thermal state), so compare medians from back-to-back runs and trust the stage shares more than the absolute times. The profile's total runs higher than the benchmark's median because it adds timer overhead to every stage and averages rather than taking the median.

## Where the time goes now

`npm run profile`, 2026-10-01, with the pitched ship and three boulders (four distance fields) and 18 cm of water (7,514 particles):

| Stage | ms | Share |
| --- | --- | --- |
| Push apart (2 passes) | 2.27 | 43% |
| Collide with walls, the ship and the boulders (distance fields) | 0.76 | 14% |
| Grid → particles | 0.76 | 14% |
| Particles → grid | 0.73 | 14% |
| Pressure solve (40 passes) | 0.40 | 8% |
| Density | 0.13 | 2% |
| Integrate | 0.07 | 1% |
| Impacts | 0.03 | 1% |
| **Total** | **about 5.3** | |

The cost is in the particle stages, not the grid: the pressure solve, the actual incompressibility part of Navier–Stokes, is under 1 ms. Cost grows with particle count, which is why halving the cell size (8× the particles per volume) is so expensive.

## Log

### 2026-10-01 — Boulders collide through distance fields; skip solids far away

The box stones became procedural boulders, each baked into its own signed distance field like the ship, so the water meets four shaped solids instead of one field and three boxes. The rocks fill less of their boxes than the boxes did, and two stones were made taller, so the water rose to **7,514 particles** (from 6,721).

**Problem:** checking every particle against all four fields, including the path check, doubled the collide stage to 1.96 ms (31% of a step).

**Change:** each field now knows its baked region's corners, and a particle whose path this step stays outside that region skips the field entirely (`collideWithField` in `src/fluid/boundaries3.ts`). Nearly every particle is near at most one solid.

| `npm run profile` / `npm run bench` | One field + three boxes (6,721 particles) | Four fields, no skip (7,514) | Four fields with skip (7,514) |
| --- | --- | --- | --- |
| Collide stage | 1.04 ms, 19% | 1.96 ms, 31% | **0.76–0.93 ms, 14%** |
| Step at 5 cm (bench median) | 5.1 ms | 6.5–7.9 ms | **6.0 ms** |
| Step at 4 cm | 10.9 ms | 13.6–14.2 ms | 12.1 ms (16,162 particles) |
| Simulation start (bakes) | 97 ms | 239 ms | 239 ms |

With the skip, collisions cost less per particle than the old seven-box loop did, even with four shaped solids.

### 2026-09-30 — The ship collides through a signed distance field

Not an optimization: the ship got a longer stern and a 15° bow-up pitch, and its collision shape changed from four boxes to a signed distance field (1 cm voxels) baked from its exact shape. The water displaced changed too (6,721 particles instead of 6,302).

| | Boxes (6,302 particles) | Signed distance field (6,721 particles) |
| --- | --- | --- |
| Collide stage (`npm run profile`) | 0.89 ms, 19% | 1.04 ms, 19% |
| Collide cost per particle | 0.14 µs | 0.15 µs |
| Step at 5 cm (`npm run bench`) | 4.6–4.8 ms | 5.1 ms |
| Step at 4 cm | 9.9 ms | 10.9–11.0 ms (14,403 particles) |
| One-time bake when the worker starts | none | 97 ms (76 × 42 × 28 voxels) |

Per particle, the field lookup costs about the same as the seven-box loop it replaced, and unlike boxes its cost doesn't grow with the number or complexity of shapes: baking the stones into the same field would make collisions one lookup per particle for the whole scene. The step is slightly slower only because there's more water.

### 2026-09-30 — Scene change: the wrecked ship and shallower water

Not an optimization, but it moves every number, so it's logged. The tank now holds the wrecked ship (four collision boxes) and 18 cm of water instead of 27 cm, so there are **6,302 particles instead of 10,051**, and seven boxes to collide with instead of three.

| `npm run bench` | Before (10,051 particles) | After (6,302 particles) |
| --- | --- | --- |
| Step at 5 cm | 6.7–7.5 ms | **4.6–4.8 ms** |
| Step at 4 cm | 14.5–16.1 ms | **9.9 ms** (13,385 particles) |

Collisions' share of a step rose from 12% to 19% (more boxes), so skipping far-away boxes is now worth more. At the browser-to-Node ratio measured earlier (about 1.5×), a 4 cm step would take about 15 ms in the browser: inside the 16.7 ms budget, but with little headroom.

Also fixed along the way: since the page stopped redrawing a still scene, the one frame an idle page drew came out fully blurred (the first draw's depth reached the tilt-shift pass too late). The renderer now draws twice at startup.

### 2026-09-30 — Draw only when something changed; sleep when still

**Problem:** the laptop's fans spun up. The page drew every display frame (120 fps on the M1 Pro's ProMotion screen) though the water only changes 60 times a second, and it kept drawing at full rate while idle or paused, with nothing moving. The worker woke every 4 ms even with nothing to do. In headless Chrome (software rendering, so drawing shows up as CPU) the page used about 3.2 cores whether the water was idle, running or paused.

**Change:**

- **The worker pushes frames instead of the page polling** (`src/sim.worker.ts`, `src/main.ts`). It sends a frame only when the scene changed (the water stepped, the cube moved, a reset or new stones), and only after the page acknowledges drawing the previous one, so frames never pile up. The page draws only when a new frame arrives, or after a resize or zoom (`needsRender` in `src/render/scene.ts`).
- **The worker sleeps when nothing moves.** While the water runs it wakes exactly when the next step is due (`StepClock.untilNext`), about 60 times a second instead of 250. While paused or idle it ticks at 60 Hz only while the cube is moving or an arrow is held, and otherwise stops until a message wakes it.
- The dev readout's fps now counts frames actually drawn, so it shows 60 while the water runs and 0 when nothing moves.

| Total Chrome CPU, headless (software rendering) | Before | After |
| --- | --- | --- |
| Idle (still pool, before the first click) | 317% of a core | **35%** |
| Paused | 319% | **54%** |
| Running | 328% | 346% (software rendering dominates; see below) |

The running figure doesn't improve in headless Chrome because rendering there is software and runs at only 2–5 fps anyway. On a real GPU at 120 Hz, the page now draws 60 frames a second while the water runs instead of 120, halving drawing and upload work with no visible change, since the water only changes 60 times a second. The simulation still holds about 60 Hz (averaged over several seconds). Not yet measured on the laptop: check Chrome's CPU and GPU use in Activity Monitor, running and paused.

### 2026-09-30 — Measured on a real GPU

The dev readout on the M1 Pro laptop in Chrome shows **120 fps** (the display's ProMotion rate) with the **simulation at about 60 Hz**. Rendering, including the tilt-shift passes, keeps up with a 120 Hz display, so it isn't a bottleneck, and the simulation holds its target on its own clock. The worker's step costs **9.8–11 ms in the browser**, about 1.5× the 6.7–7.5 ms `npm run bench` measures in Node. Plausible reasons: the worker shares the laptop with 120 fps rendering and the rest of Chrome, and the machine runs warmer. The browser figure is the one that matters; treat the Node benchmark as a relative measure (before vs after), not as the real cost.

That leaves 35–40% of the 16.7 ms step budget free at 5 cm. A 4 cm grid is about 2.2× the work, so roughly 22–24 ms per step in the browser: it would fall behind real time. The step needs to get about 30% cheaper before 4 cm fits; a 4.5 cm grid (about 1.4× the particles) is a middle option.

One consequence: the page draws twice per simulation step, so every other frame repeats the same water. Blending between the last two simulation states when drawing would smooth that on 120 Hz displays, at the cost of one step (about 17 ms) of extra delay.

### 2026-09-30 — Simulation runs on its own clock

**Problem:** the worker only stepped when the page drew a frame, at most 2 steps per frame. In headless Chrome (software rendering, 3–5 fps) the water ran at 6–9 steps per second, about a tenth of real speed. A slow laptop GPU would slow the water the same way. Arrow presses also waited for the next drawn frame.

**Change:** the worker (`src/sim.worker.ts`) ticks on its own `setTimeout` every 4 ms and runs as many fixed 1/60 s steps as the elapsed time calls for (`StepClock`, `src/clock.ts`). The page asks for the latest state each time it draws, one request at a time. Arrow presses and Level are sent to the worker the moment they happen. Impacts for splash sounds add up between frames so none are lost. In a hidden tab the worker stops its clock and lets go of held arrows, then resumes from the current time. After a stall it catches up at most 4 steps, then lets the time go, so a machine that can't keep up slows down instead of freezing.

| | Before | After |
| --- | --- | --- |
| Simulation rate with rendering at 3–5 fps (headless Chrome) | 6–9 steps/s | about 60 steps/s (46–67 per half-second window) |
| Arrow-press delay at 3 fps | up to about 300 ms (next frame) | next worker tick (about 4 ms) |

This doesn't make a step cheaper; it makes the water run at the right speed. Tests: `tests/clock.test.ts`.

### 2026-09-30 — Faster push-apart: sort by cell, each pair once

**Problem:** the profile showed the push-apart pass, which keeps particles evenly spaced, taking **66%** of each step (9.7 of 14.9 ms). It looked up 27 neighbouring hash cells per particle through an index list, jumping around memory, and handled every close pair twice, once from each side.

**Change** (`pushApart` and `sortByCell` in `src/fluid/flip3.ts`):

- **Sort particles by hash cell every step.** The pass already counted particles per cell; a counting sort now reorders every per-particle array (position, velocity, start-of-step position and velocity, display speed, seed) into cell order. Each cell's particles are then contiguous, and because cells along z are consecutive, each row of three neighbouring cells is one run of memory: 9 scans instead of 27 lookups.
- **Handle each close pair once,** from its lower index.
- **Stable stroke seeds.** Each stroke's tone and white dab came from its particle's index, which now changes every step and would make strokes flicker. Each particle now carries a fixed random seed that moves with it through the sort, and the stroke shader reads that.

| `npm run bench` | Before | After |
| --- | --- | --- |
| Step at 5 cm (10,051 particles) | 10.9–11.6 ms | **6.7–7.5 ms** |
| Step at 4 cm (21,725 particles) | 23.5–24.0 ms | **14.5–16.1 ms** |
| Push apart, share of step | 66% | 44% |
| Dev readout in the browser worker | 12.0 ms/step | 6.7 ms/step |

About **35–40% faster** overall. At 4 cm, a step now fits a 60 fps frame on the CPU, but only just. All tests pass unchanged, including the incompressibility, still-pool and moving-tank physics tests.

**Rejected: one push-apart pass instead of two.** Measured over 5 s of the default scene:

| Passes | ms/step | Overlapping pairs per 1,000 particles | Water cells | Mean speed at rest |
| --- | --- | --- | --- | --- |
| 2 (kept) | 7.1 | 120 | 1,588 | 0.073 m/s |
| 1 | 5.5 | 195 | 1,596 | 0.073 m/s |

One pass saves another 1.6 ms, and the water keeps its volume and motion, but overlaps rise by 60%: clumpier water and patchier strokes. Not worth it while two passes fit the budget. It's one setting (`sim.separationIters` in `src/config.ts`) if the trade-off changes.

### 2026-09-30 — Baseline (Phase 0)

The first measurement, before any optimization, to decide whether the CPU could run the 3D solver at all:

| Cell size | Grid | Particles | Step, median | p90 |
| --- | --- | --- | --- | --- |
| 5 cm | 20³ | 10,051 | 10.6 ms | 11.2 ms |
| 4 cm | 25³ | 21,725 | 23.1 ms | 24.6 ms |

5 cm fit a 16.7 ms frame, so the solver runs on the CPU in a Web Worker and the WebGPU port stays in phase 2. The design doc had estimated 25–30 ms; the estimate was pessimistic.

## Next candidates

Best payoff first, from the current profile:

| Idea | Target stage | Expected gain | Notes |
| --- | --- | --- | --- |
| Merge the three velocity components into one particle loop | Particles ↔ grid (2.5 ms) | About 1 ms | Trilinear weights are computed three times per particle now. |
| Bake all static solids into one distance field | Collide (0.8 ms, 14%) | About 0.3 ms | One lookup per particle for the whole scene; re-bake when a stone is added. Less pressing now that far solids are skipped. |
| Push apart every other step, or only for particles that moved | Push apart (3.7 ms) | Up to 1.8 ms | Needs the same overlap check as the one-pass experiment. |
| Fewer, larger particles (about 4.6 per cell instead of 8) | Every particle stage | About 40% | Quality trade-off; larger strokes would keep the water solid. |
| Blend between the last two simulation states when drawing | Smoothness at 120 Hz | Motion updates at 120 Hz instead of 60 | Adds one step (about 17 ms) of delay, and brings back drawing at 120 fps, the cost cut on 2026-09-30 to quiet the fans. Make it optional if at all. |
| Cheaper tilt-shift | GPU heat | Unknown | The sharp render uses 4× multisampling at up to 2× pixel ratio in half-float; 2× multisampling or a 1.5 pixel ratio for the offscreen targets would cut GPU work. |
| Switch to 4 cm cells | Quality, not speed | Twice the particles, finer waves | With the shallower water: 9.9 ms in Node, about 15 ms in the browser. Just fits the 16.7 ms budget; do the transfer merge and box skip first for headroom. |
| WebAssembly with SIMD for the particle loops | All particle stages | 2–3× | Keeps the CPU design. |
| WebGPU compute solver | Everything | 10–50× | Phase 2 in the design doc; particle-to-grid needs atomic adds. |
