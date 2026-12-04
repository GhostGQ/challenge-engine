// 7. SSR-style import: Node without window/document. Informational.
// Two ways: plain Node import, and Vite SSR (ssrLoadModule), which handles CSS like an SSR framework does.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test, expect, evidence } from './fixtures.mjs';

const cwd = fileURLToPath(new URL('..', import.meta.url));

const PLAIN = (id) => `await import(${JSON.stringify(id)});`;
const VITE_SSR = (id) => `
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: false, root: process.cwd(), logLevel: 'silent', appType: 'custom',
    // Own cache: the shared one belongs to the running dev server of the timing test.
    cacheDir: 'node_modules/.vite-ssr-probe',
    server: { middlewareMode: true, hmr: false, ws: false },
    ssr: { noExternal: ['monaco-editor'] },
  });
  try { await server.ssrLoadModule(${JSON.stringify(id)}); } finally { await server.close(); }`;

/** Runs the import in a fresh Node process: Monaco must not leak globals into the test runner. */
async function tryImport(body) {
  const code = `try { ${body} console.log(JSON.stringify({ ok: true })); }
    catch (e) { console.log(JSON.stringify({ ok: false, error: String(e.message).split('\\n')[0].slice(0, 120) })); }`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { cwd });
  return JSON.parse(stdout.trim().split('\n').at(-1));
}

// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern here
test('7. import in Node without a DOM', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chrome', 'Node only, one run is enough');
  const results = {
    'plain: monaco-editor/editor': await tryImport(PLAIN('monaco-editor/editor')),
    'plain: @challenge-engine/core': await tryImport(PLAIN('@challenge-engine/core')),
    'vite ssr: monaco-editor/editor': await tryImport(VITE_SSR('monaco-editor/editor')),
    'vite ssr: src/workspace.js (adapter)': await tryImport(VITE_SSR('/src/workspace.js')),
    'vite ssr: src/react.js (wrapper, imports the adapter)': await tryImport(VITE_SSR('/src/react.js')),
  };
  evidence(testInfo, 'ssr-import', { node: process.version, results });
  expect(results['plain: @challenge-engine/core'].ok).toBe(true);
  // Plain Node stops at Monaco's CSS imports, before any DOM access.
  expect(results['plain: monaco-editor/editor'].error).toMatch(/Unknown file extension "\.css"/);
  // With CSS handled, Monaco touches `window` at import time: the adapter must be loaded lazily on the client.
  expect(results['vite ssr: monaco-editor/editor'].error).toMatch(/window is not defined/);
  expect(results['vite ssr: src/react.js (wrapper, imports the adapter)'].ok).toBe(false);
});
