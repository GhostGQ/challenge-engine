import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';
import { readArtifact } from '../serve.mjs';

export const HOST = 'http://localhost:5321';
export const FOREIGN_HOST = 'http://127.0.0.1:5321';
export const SANDBOX = 'http://127.0.0.1:5322';
/** The one build in e2e/dist/sandbox (`pnpm build:e2e`): its page URL, script URL, release. */
export const [MANIFEST] = readArtifact(fileURLToPath(new URL('dist/sandbox', import.meta.url))).manifests;
const PROBE = 'http://127.0.0.1:5324/__admin/requests';

/** Requests seen by the test servers since the start of the test. */
export async function requests(method = 'GET') {
  const res = await fetch(PROBE, { method, headers: { 'x-ce-admin': '1' } });
  return res.json();
}

export const test = base.extend({
  // Every test starts with an empty request log and must end without page errors.
  guard: [
    async ({ page }, use) => {
      await requests('DELETE');
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await use();
      expect(errors, 'uncaught errors on the host page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The release gate of docs/EXECUTION_SECURITY.md: `pnpm test:security` runs only tests with this tag. */
export const SECURITY = { tag: '@security' };

export async function openHost(page, origin = HOST) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => window.ce);
}
