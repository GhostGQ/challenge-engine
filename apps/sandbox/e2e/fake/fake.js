// Test-only fake sandbox. Plays a broken, incompatible or hostile bootstrap. Never part of the sandbox build.
// ?mode=ready-wire | hello-wire | no-profile | bad-nonce | silent | evil | xss | rogue, &runtime=<hello.runtime>
'use strict';
(() => {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode');
  // The server puts the release of the real sandbox here: a fake must pass the version check to play its part.
  const runtime = params.get('runtime') ?? '__CE_RUNTIME__';
  // `rogue` is a stray iframe that is not the runner's: it only announces itself with a bad version.
  if (mode === 'ready-wire' || mode === 'rogue') return window.parent.postMessage({ type: 'ce:ready', wire: 999 }, '*');

  function result(request, message, extra = {}) {
    return {
      protocolVersion: 1,
      runId: request.runId,
      challengeId: request.challengeId,
      revision: request.revision,
      executionProfileId: request.executionProfileId,
      executionProfileVersion: request.executionProfileVersion,
      status: 'infrastructure_error',
      trust: 'client_reported',
      durationMs: 0,
      tests: [],
      diagnostics: [{ severity: 'error', message }],
      logs: [],
      truncated: false,
      incomplete: true,
      ...extra,
    };
  }

  function evil(send, request) {
    const log = (text, runId = request.runId) => ({ type: 'event', event: { type: 'log', runId, log: { level: 'log', text } } });
    send(log('wrong-run', 'other-run'));
    send({ type: 'result', result: result(request, 'wrong-run', { runId: 'other-run' }) });
    send({ type: 'result', result: result(request, 'server-verified', { trust: 'server_verified' }) });
    const unknownTest = { testId: 'not-in-request', title: '', phase: 'runtime', status: 'failed' };
    send({ type: 'result', result: result(request, 'unknown-test', { status: 'wrong_answer', incomplete: false, tests: [unknownTest] }) });
    send({ type: 'result', result: result(request, 'extra-key'), extra: 1 });
    send({ type: 'debug', result: result(request, 'unknown-type') });
    send(42);
    send(null);
    send('result');
    send(log('<b>valid log</b>'));
    send({ type: 'result', result: result(request, 'evil-first', { logs: [{ level: 'log', text: '<b>valid log</b>' }] }) });
    send({ type: 'result', result: result(request, 'evil-duplicate') });
    setTimeout(() => {
      send(log('late'));
      send({ type: 'result', result: result(request, 'evil-late') });
    }, 100);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.ports.length !== 1 || event.data?.type !== 'ce:connect') return;
    const [port] = event.ports;
    const send = (message) => port.postMessage(message);
    const hello = { type: 'hello', wire: 1, nonce: event.data.nonce, runtime, profiles: [{ id: 'js-function', version: 1 }] };
    if (mode === 'hello-wire') hello.wire = 999;
    if (mode === 'no-profile') hello.profiles = [{ id: 'js-function', version: 2 }, { id: 'other', version: 1 }];
    if (mode === 'bad-nonce') hello.nonce = 'not-the-nonce';
    send(hello);
    port.onmessage = ({ data }) => {
      if (data?.type !== 'run' || mode === 'silent') return;
      if (mode === 'evil') return evil(send, data.request);
      if (mode === 'xss') {
        const xss = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
        send({ type: 'event', event: { type: 'log', runId: data.request.runId, log: { level: 'error', text: xss } } });
        send({ type: 'result', result: result(data.request, xss, { logs: [{ level: 'error', text: xss }] }) });
      }
    };
  });
  window.parent.postMessage({ type: 'ce:ready', wire: 1 }, '*');
})();
