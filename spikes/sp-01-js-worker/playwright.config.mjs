import { defineConfig, devices } from '@playwright/test';

const HOST_PORT = Number(process.env.SP01_HOST_PORT ?? 5301);

export default defineConfig({
  testDir: 'tests',
  // One shared probe server: tests must not overlap, or hits from one test leak into another.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${HOST_PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server.mjs',
    url: `http://localhost:${HOST_PORT}/`,
    reuseExistingServer: false,
    stdout: 'ignore',
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
