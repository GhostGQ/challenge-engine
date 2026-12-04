// Test-only host fixture: bundles the built runner-js and core (from their dist) into one module.
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    target: 'es2022',
    outDir: 'e2e/dist/host',
    minify: false,
    lib: { entry: 'e2e/host/host.js', formats: ['es'], fileName: () => 'host.js' },
  },
});
