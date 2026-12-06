import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';

export default defineConfig({
  // Rapier ships its physics as a .wasm file: the plugin serves it as its own asset, so the browser
  // streams and compiles it in parallel with the JS (the compat build inlined it as base64 JS).
  // Vite 8 builds for browsers with top-level await, so vite-plugin-top-level-await is not needed.
  plugins: [wasm()],
  build: {
    // The game code (~1 MB) and three (~0.7 MB) are single chunks by design: split vendor caching above.
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        // Separate vendor chunks: game-code deploys don't invalidate the cached engine files.
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /@dimforge/ }, // JS glue only: the wasm is its own hashed asset
            { name: 'three', test: /node_modules[\/]three/ },
          ],
        },
      },
    },
  },
});
