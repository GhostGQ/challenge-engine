import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/dist/']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked, reactHooks.configs.flat.recommended],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // SP-01 spike: plain JS for browser, worker and Node. Only globals are added; rules stay the same.
    files: ['spikes/sp-01-js-worker/**/*.{js,mjs}'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'Blob', 'MessageChannel', 'URL', 'URLSearchParams', 'Worker', 'clearTimeout', 'console', 'crypto',
          'document', 'fetch', 'location', 'performance', 'process', 'self', 'setInterval', 'setTimeout',
          'structuredClone', 'window',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    // packages/sandbox and apps/sandbox: plain JS for Node (CLI, headers, servers, configs) and browser
    // (harness, e2e fixtures). Only globals are added.
    files: ['packages/sandbox/**/*.{js,mjs}', 'apps/sandbox/**/*.{js,mjs}'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'AbortController', 'AbortSignal', 'Blob', 'MessageChannel', 'URL', 'URLSearchParams', 'document', 'fetch',
          'TextEncoder', 'location', 'performance', 'process', 'self', 'setInterval', 'setTimeout', 'window',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    // apps/playground and examples: Playwright tests and config, plain JS for Node and browser. Only globals are added.
    files: ['apps/playground/**/*.mjs', 'examples/*/**/*.mjs'],
    languageOptions: { globals: { URL: 'readonly', navigator: 'readonly' } },
  },
  {
    // SP-05 spike: plain JS for browser, Playwright tests and Node. Only globals are added; rules stay the same.
    files: ['spikes/sp-05-monaco/**/*.{js,mjs}'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'URL', 'URLSearchParams', 'console', 'document', 'getComputedStyle', 'location', 'navigator',
          'performance', 'process', 'requestAnimationFrame', 'setTimeout', 'structuredClone', 'window',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
);
