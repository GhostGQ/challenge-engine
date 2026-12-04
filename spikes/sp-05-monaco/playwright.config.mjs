import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.SP05_PORT ?? 5311);
const DEV_PORT = 5312;

export default defineConfig({
  testDir: 'tests',
  // Timings are part of the evidence: one test at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  // `pnpm test` builds dist/ first. The dev server is used only by the timing test.
  webServer: [
    { command: 'node server.mjs', url: `http://127.0.0.1:${PORT}/open/`, reuseExistingServer: false, stdout: 'ignore' },
    {
      command: `vite --port ${DEV_PORT} --strictPort --host 127.0.0.1`,
      url: `http://127.0.0.1:${DEV_PORT}/`,
      reuseExistingServer: false,
      stdout: 'ignore',
    },
  ],
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
