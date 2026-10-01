# Isle of Savreen

A glass cube of water with mossy stones inside, seen like a tilt-shift photograph of a miniature. Arrows tip, spin and slide the cube, and the water responds: 3D Navier–Stokes (FLIP/PIC) in the cube's frame, with the tank's motion entering as tilted gravity plus inertial forces. The 3D follow-up to the [Navier–Stokes Water Simulator](https://github.com/AndrewKL/NavierStokesSimulation), painted in the same impasto style.

| Action | What happens |
| --- | --- |
| Click the scene | Starts the water (and the sound) |
| **Slide** pad, or <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Slides the cube; hold to keep sliding |
| **Tilt** pad, or <kbd>Shift</kbd> + arrows | Tilts the cube |
| Spin arrows, or <kbd>Q</kbd> / <kbd>E</kbd> | Spins the cube about the vertical |
| **Level** | Eases the cube back upright and home |
| Scroll wheel | Zooms |

## Getting started

Requires Node.js 20.19+ or 22.12+ (for Vite 8).

```sh
npm install
npm run dev       # start the dev server (http://localhost:5173)
npm test          # run unit tests (Vitest)
npm run bench     # time a simulation step of the default scene
npm run profile   # time each stage of a step
npm run build     # typecheck and build static files into dist/
```

In dev, `/boulders.html` shows a gallery of boulders (different seeds and sizes) for tuning the boulder model.

See [`docs/design.md`](docs/design.md) for the design and [`docs/performance.md`](docs/performance.md) for measurements and optimizations.
