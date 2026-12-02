import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The package `exports` hide its .d.ts files, and the editor needs them as text.
const reactTypes = dirname(createRequire(import.meta.url).resolve('@types/react/package.json'));

// Relative base: the page also works under https://<user>.github.io/<repo>/.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { 'react-types': reactTypes } },
  // Text files, nothing to pre-bundle in dev.
  optimizeDeps: { exclude: ['react-types', 'csstype'] },
  worker: { format: 'es' },
});
