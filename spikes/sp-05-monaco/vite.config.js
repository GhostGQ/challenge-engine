import { defineConfig } from 'vite';

// Relative base: the built stand is served under several path prefixes with different CSP.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  server: { port: 5312, strictPort: true },
  // Dev only: pre-bundle lazy deps up front, so Vite does not re-optimize and reload in the middle of a test.
  optimizeDeps: { include: ['react', 'react-dom/client'] },
  // Monaco and the TS worker are big on purpose; sizes are measured by the tests.
  build: { chunkSizeWarningLimit: 8000 },
});
