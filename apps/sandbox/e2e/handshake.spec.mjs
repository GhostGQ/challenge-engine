// a. handshake and the end-to-end path; c. source and nonce checks; d. version and profile mismatch.
import { expect, MANIFEST, openHost, SECURITY, test } from './fixtures.mjs';

test('a. handshake works and runs end to end through the real harness', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    await runner.initialize();
    const framesAfterInit = window.ce.frames();
    await runner.dispose();
    const t = window.ce.controller([window.ce.SANDBOX]);
    const first = await t.controller.run();
    const second = await t.controller.run();
    const framesAfterRuns = window.ce.frames();
    await t.controller.dispose();
    return {
      framesAfterInit,
      first,
      second,
      results: t.results.length,
      runners: t.created(),
      errors: t.errors,
      framesAfterRuns,
      framesAfterDispose: window.ce.frames(),
    };
  });
  for (const result of [out.first, out.second]) {
    expect(result).toMatchObject({
      status: 'accepted',
      trust: 'client_reported',
      incomplete: false,
      truncated: false,
      tests: [{ testId: 't1', title: 'sum(2, 3) is 5', phase: 'answer', status: 'passed' }],
      logs: [],
      diagnostics: [],
    });
  }
  expect(out).toMatchObject({ framesAfterInit: 1, results: 2, runners: 1, errors: [], framesAfterRuns: 0, framesAfterDispose: 0 });
  await expect(page.locator('#status')).toHaveText('accepted:');
});

test('c. a fake ce:ready from another window or iframe is ignored', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    const init = runner.initialize();
    // Both announce an incompatible version: if the runner listened to them, initialize would reject.
    window.postMessage({ type: 'ce:ready', wire: 999 }, '*');
    const rogue = document.createElement('iframe');
    rogue.setAttribute('sandbox', 'allow-scripts');
    rogue.src = `${window.ce.FAKES}/fake.html?mode=rogue`;
    document.body.append(rogue);
    const initialized = await init.then(() => 'ok', (error) => error.message);
    const result = await runner.run(window.ce.request(), { signal: new AbortController().signal, onEvent() {} });
    await runner.dispose();
    return { initialized, status: result.status };
  });
  expect(out).toEqual({ initialized: 'ok', status: 'accepted' });
});

test('c. a hello with a wrong nonce rejects initialize', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const runner = window.ce.createJsRunner({ sandboxUrl: `${window.ce.FAKES}/fake.html?mode=bad-nonce` });
    const initialized = await runner.initialize().then(() => 'ok', (error) => error.message);
    return { initialized, frames: window.ce.frames() };
  });
  expect(out).toEqual({ initialized: 'Invalid sandbox handshake', frames: 0 });
});

test('c. the bootstrap answers only the first valid connect from its parent', SECURITY, async ({ page }) => {
  await openHost(page);
  // A manual handshake, without the runner, to reach the bootstrap checks directly.
  const readyOrigin = await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.id = 'manual';
    frame.src = window.ce.SANDBOX;
    const sibling = document.createElement('iframe');
    sibling.name = 'sibling';
    document.body.append(sibling);
    const ready = new Promise((resolve) => {
      window.addEventListener('message', (event) => {
        if (event.source === frame.contentWindow && event.data?.type === 'ce:ready') resolve(event.origin);
      });
    });
    document.body.append(frame);
    return ready;
  });
  expect(readyOrigin).toBe('null');

  // A window with the allowed origin that is not the parent: the sibling iframe of the host.
  const fromSibling = await page.frame({ name: 'sibling' }).evaluate(
    () =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve('answered');
        const target = window.parent.document.getElementById('manual').contentWindow;
        target.postMessage({ type: 'ce:connect', wire: 1, nonce: 'sibling' }, '*', [channel.port2]);
        setTimeout(() => resolve('ignored'), 500);
      }),
  );
  expect(fromSibling).toBe('ignored');

  const out = await page.evaluate(async () => {
    const target = document.getElementById('manual').contentWindow;
    const wait = (port) =>
      new Promise((resolve) => {
        port.onmessage = (event) => resolve(event.data);
        setTimeout(() => resolve(null), 500);
      });
    async function connect(data, ports = 1) {
      const channels = Array.from({ length: ports }, () => new MessageChannel());
      const answer = wait(channels[0]?.port1 ?? new MessageChannel().port1);
      target.postMessage(data, '*', channels.map((channel) => channel.port2));
      return { answer: await answer, port: channels[0]?.port1 };
    }
    const valid = { type: 'ce:connect', wire: 1, nonce: 'n1' };
    const ignored = {
      wrongWire: (await connect({ ...valid, wire: 2 })).answer,
      extraKey: (await connect({ ...valid, url: 'https://example.com' })).answer,
      noPort: (await connect(valid, 0)).answer,
      twoPorts: (await connect(valid, 2)).answer,
    };
    const first = await connect(valid);
    const second = (await connect({ ...valid, nonce: 'n2' })).answer;

    const port = first.port;
    const send = async (message) => {
      const answer = wait(port);
      port.postMessage(message);
      return answer;
    };
    const request = window.ce.request('manual-run');
    const run = {
      badRequest: await send({ type: 'run', request: { ...request, files: [] } }),
      otherProfile: await send({ type: 'run', request: { ...request, executionProfileVersion: 2 } }),
      unknownType: await send({ type: 'exec', request }),
      cancel: await send({ type: 'cancel', runId: 'manual-run' }),
      valid: await send({ type: 'run', request }),
    };
    return { ignored, hello: first.answer, second, run };
  });
  expect(out.ignored).toEqual({ wrongWire: null, extraKey: null, noPort: null, twoPorts: null });
  expect(out.hello).toEqual({
    type: 'hello',
    wire: 1,
    nonce: 'n1',
    runtime: MANIFEST.version,
    profiles: [{ id: 'js-function', version: 1 }],
  });
  expect(out.second).toBeNull();
  expect(out.run).toMatchObject({ badRequest: null, otherProfile: null, unknownType: null, cancel: null });
  expect(out.run.valid).toMatchObject({ type: 'event', event: { type: 'phase', runId: 'manual-run', phase: 'running' } });
});

// hello.runtime must be in the release line of runner-js: `^MIN_SANDBOX_RUNTIME` (ENG-018).
const [major, minor, patch] = MANIFEST.version.split(/[.+-]/).map(Number);
const incompatible = {
  'ready-wire': 'mode=ready-wire',
  'hello-wire': 'mode=hello-wire',
  'no-profile': 'mode=no-profile',
  'old runtime 0.0.1': 'runtime=0.0.1',
  [`next 0.x line ${major}.${minor + 1}.0`]: `runtime=${major}.${minor + 1}.0`,
  [`next major ${major + 1}.0.0`]: `runtime=${major + 1}.0.0`,
  'prerelease of the minimum': `runtime=${major}.${minor}.0-rc.1`,
  'garbage runtime': 'runtime=fake',
  'partial runtime': `runtime=${major}.${minor}`,
};

for (const [name, query] of Object.entries(incompatible)) {
  test(`d. an incompatible sandbox (${name}) is refused, nothing runs`, SECURITY, async ({ page }) => {
    await openHost(page);
    const out = await page.evaluate(async (url) => {
      const runner = window.ce.createJsRunner({ sandboxUrl: url });
      const initialized = await runner.initialize().then(() => 'ok', (error) => error.message);
      const frames = window.ce.frames();
      const run = await runner
        .run(window.ce.request(), { signal: new AbortController().signal, onEvent() {} })
        .then(() => 'ran', (error) => error.message);
      const t = window.ce.controller([url]);
      const viaCore = await t.controller.run();
      await t.controller.dispose();
      return { initialized, frames, run, viaCore, framesAfter: window.ce.frames() };
    }, `http://127.0.0.1:5323/fake.html?${query}`);
    expect(out).toMatchObject({
      initialized: 'Incompatible sandbox',
      frames: 0,
      run: 'The runner is not ready',
      viaCore: { status: 'infrastructure_error', diagnostics: [{ code: 'runner_init_failed' }] },
      framesAfter: 0,
    });
  });
}

test('d. a newer patch release of the sandbox is accepted', SECURITY, async ({ page }) => {
  await openHost(page);
  const initialized = await page.evaluate(async (url) => {
    const runner = window.ce.createJsRunner({ sandboxUrl: url });
    const out = await runner.initialize().then(() => 'ok', (error) => error.message);
    await runner.dispose();
    return out;
  }, `http://127.0.0.1:5323/fake.html?mode=silent&runtime=${major}.${minor}.${patch + 1}`);
  expect(initialized).toBe('ok');
});
