import { defineConfig } from 'vite';

// BASE must match where the site is served: /<repo>/ for a GitHub Pages
// project site (www.andrewklong.com/IsleOfSavreen/), / locally.
export default defineConfig({
  base: process.env.BASE ?? '/',
  // three.js alone is about 500 kB; one chunk is fine for a single page.
  build: { chunkSizeWarningLimit: 800 },
});
