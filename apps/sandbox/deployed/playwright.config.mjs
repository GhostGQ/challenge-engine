// `pnpm test:deployed`: a real sandbox deployment (docs/DEPLOY_SANDBOX.md). Not part of `test:e2e`.
// Project `check` runs the CLI check first; the browser projects depend on it.
// With CE_SERVE_DIR (local proof run, `test:deployed:local`) the folder is served by ../serve.mjs.
import { resolve } from 'node:path';
import process from 'node:process';
import { defineConfig, devices } from '@playwright/test';
import { ALLOW_HTTP, MISSING, SANDBOX_URL } from './env.mjs';

const serve = process.env.CE_SERVE_DIR;
if (MISSING) process.stderr.write(`test:deployed: ${MISSING}\n`);

/**
 * Local proof run only: the host page is served by Playwright, so Chromium treats it as public and its
 * Local Network Access check blocks the iframe on 127.0.0.1. A real deployment is public: no flag there.
 */
const local = (name) => (ALLOW_HTTP && name === 'chromium' ? { launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } } : {});

export default defineConfig({
  testDir: '.',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  webServer: serve
    ? {
        command: 'node ../serve.mjs',
        port: Number(new URL(SANDBOX_URL).port),
        env: { CE_SANDBOX_DIR: resolve(serve) },
        reuseExistingServer: false,
        stdout: 'ignore',
      }
    : undefined,
  projects: [
    { name: 'check', testMatch: 'check.spec.mjs' },
    ...[
      ['chromium', 'Desktop Chrome'],
      ['firefox', 'Desktop Firefox'],
      ['webkit', 'Desktop Safari'],
    ].map(([name, device]) => ({ name, testMatch: 'sandbox.spec.mjs', dependencies: ['check'], use: { ...devices[device], ...local(name) } })),
  ],
});
