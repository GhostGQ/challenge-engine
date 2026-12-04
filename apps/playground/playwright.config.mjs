import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

// `pnpm test:e2e` builds both sites first (`build:e2e`). Ports differ from apps/sandbox/e2e (5321–5324).
// The page is on localhost, the sandbox on 127.0.0.1: another site, as the runner requires.
const PAGE = 'http://localhost:5331';
const SANDBOX_PORT = '5332';

export default defineConfig({
  testDir: 'e2e',
  // Runs take real time and CPU: one test at a time keeps timings stable.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { baseURL: PAGE, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'vite preview --outDir e2e/dist/playground --port 5331 --strictPort',
      url: `${PAGE}/`,
      reuseExistingServer: false,
      stdout: 'ignore',
    },
    {
      command: 'pnpm --filter sandbox serve',
      url: `http://127.0.0.1:${SANDBOX_PORT}/bootstrap.html`,
      env: {
        CE_SANDBOX_PORT: SANDBOX_PORT,
        CE_ALLOWED_ORIGINS: PAGE,
        CE_SANDBOX_DIR: fileURLToPath(new URL('e2e/dist/sandbox', import.meta.url)),
      },
      reuseExistingServer: false,
      stdout: 'ignore',
    },
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
