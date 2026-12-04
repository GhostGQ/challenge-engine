import { readFileSync } from 'node:fs';
import process from 'node:process';
import { defineConfig } from 'vite';
import { parseOrigins } from './headers.mjs';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
// Build-time config only: the bootstrap never takes origins from its URL or from messages.
const allowedOrigins = parseOrigins(process.env.CE_ALLOWED_ORIGINS ?? '');
if (allowedOrigins.length === 0) {
  process.stderr.write('sandbox: CE_ALLOWED_ORIGINS is empty, this build accepts no host\n');
}

// One classic script with no imports: a module script in an opaque-origin iframe would need CORS.
export default defineConfig({
  define: {
    __CE_ALLOWED_ORIGINS__: JSON.stringify(allowedOrigins),
    __CE_RUNTIME__: JSON.stringify(version),
  },
  build: {
    target: 'es2022',
    lib: { entry: 'src/bootstrap.ts', formats: ['iife'], name: 'challengeEngineSandbox', fileName: () => 'bootstrap.js' },
  },
});
