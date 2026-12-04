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
);
