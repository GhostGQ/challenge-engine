import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // One shared request log: tests must not overlap.
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5321', trace: 'retain-on-failure' },
  webServer: {
    command: 'node e2e/server.mjs',
    url: 'http://localhost:5321/',
    reuseExistingServer: false,
    stdout: 'ignore',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
