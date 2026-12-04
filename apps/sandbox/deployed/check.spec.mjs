// (a) The CLI check of the deployment: headers, files, hashes, versions. The browser projects wait for it.
import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { ALLOW_HTTP, HOST, MISSING, SANDBOX_URL } from './env.mjs';

test('challenge-engine-sandbox check passes', () => {
  test.skip(Boolean(MISSING), MISSING);
  const args = ['check', SANDBOX_URL, '--host', HOST, ...(ALLOW_HTTP ? ['--allow-http'] : [])];
  const run = spawnSync('challenge-engine-sandbox', args, { encoding: 'utf8', timeout: 60_000 });
  for (const line of run.stderr.split('\n').filter(Boolean)) test.info().annotations.push({ type: 'check', description: line });
  expect(run.stderr).not.toMatch(/^error:/m);
  expect(run).toMatchObject({ status: 0, stdout: `ok: ${SANDBOX_URL}\n` });
});
