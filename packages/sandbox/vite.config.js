// Builds the sandbox template: dist/bootstrap.html, dist/bootstrap.js and dist/template.json.
// The host list is not known here: bootstrap.js carries one placeholder, and the CLI (`cli.mjs build`)
// writes the real list into a copy for each deployment.
import { readFileSync } from 'node:fs';
import { WIRE_VERSION } from '@challenge-engine/protocol';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
// The same profile as `jsFunctionProfile` in @challenge-engine/runner-js.
const PROFILE = { id: 'js-function', version: 1 };
const PLACEHOLDER = '__CE_ALLOWED_ORIGINS_PLACEHOLDER__';

/**
 * Writes template.json and fails the build unless the placeholder survived minification exactly once.
 * `placeholder` in template.json is the exact string literal, with the quotes the minifier chose.
 */
const template = {
  name: 'challenge-engine-template',
  generateBundle(_, bundle) {
    const code = bundle['bootstrap.js']?.code ?? '';
    const literals = code.match(new RegExp(`(["'\`])${PLACEHOLDER}\\1`, 'g')) ?? [];
    if (literals.length !== 1 || code.split(PLACEHOLDER).length !== 2) {
      this.error(`bootstrap.js must contain the string "${PLACEHOLDER}" exactly once`);
    }
    const meta = { runtime: version, wire: WIRE_VERSION, profiles: [PROFILE], placeholder: literals[0] };
    this.emitFile({ type: 'asset', fileName: 'template.json', source: `${JSON.stringify(meta, null, 2)}\n` });
  },
};

// One classic script with no imports: a module script in an opaque-origin iframe would need CORS.
export default defineConfig({
  define: {
    __CE_ALLOWED_ORIGINS__: JSON.stringify(PLACEHOLDER),
    __CE_RUNTIME__: JSON.stringify(version),
    __CE_PROFILE__: JSON.stringify(PROFILE),
  },
  plugins: [template],
  build: {
    target: 'es2022',
    lib: { entry: 'src/bootstrap.ts', formats: ['iife'], name: 'challengeEngineSandbox', fileName: () => 'bootstrap.js' },
  },
});
