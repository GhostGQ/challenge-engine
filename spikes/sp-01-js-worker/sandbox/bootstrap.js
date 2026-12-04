// SP-01 sandbox bootstrap. Runs in an opaque-origin iframe (sandbox="allow-scripts").
// Starts one disposable (classic) worker per run, enforces the deadline and cancel with terminate().
// Worker messages are untrusted: they are checked before anything goes to the host.
'use strict';
(() => {
  const HOST_ORIGIN = '__HOST_ORIGIN__';
  const WIRE = 1;
  const MAX_CODE = 100 * 1024;
  const MAX_LOGS = 200;
  const MAX_LOG_CHARS = 64 * 1024;
  const MAX_VALUE_CHARS = 256 * 1024;
  const MAX_ERROR_CHARS = 4096;
  const LEVELS = new Set(['log', 'info', 'warn', 'error', 'debug']);

  // Spike-only test modes, set by the page that frames us, never by user code:
  // stuck = ignore deadline and cancel (host hard kill must step in),
  // spin  = block this frame's main thread for 2 s on each run (is the host still responsive?),
  // evil  = act as a compromised bootstrap that sends bad, duplicate and late results.
  const MODE = new URLSearchParams(location.search).get('mode');

  // Runs inside the worker. Serialized with toString(), so it must not use outer variables.
  function harness() {
    const LIMIT_LOGS = 200;
    const LIMIT_CHARS = 64 * 1024;
    const LIMIT_VALUE = 256 * 1024;
    const LIMIT_ERROR = 4096;
    const stringify = JSON.stringify;
    const createURL = URL.createObjectURL;
    const revokeURL = URL.revokeObjectURL;
    const BlobCtor = Blob;
    const StringCtor = String;

    function errorText(e) {
      try {
        const s = e instanceof Error || (e && typeof e === 'object' && 'message' in e)
          ? `${StringCtor(e.name ?? 'Error')}: ${StringCtor(e.message)}`
          : `Thrown: ${StringCtor(e)}`;
        return s.slice(0, LIMIT_ERROR);
      } catch {
        return 'Error: <unprintable>';
      }
    }

    self.onmessage = async (event) => {
      self.onmessage = null;
      const { port, code, input } = event.data;
      // Bound before user code runs: patching MessagePort.prototype later does not affect it.
      const send = port.postMessage.bind(port);
      let count = 0;
      let chars = 0;
      let truncated = false;
      for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
        console[level] = (...args) => {
          if (truncated) return;
          let text;
          try {
            text = args.map((a) => (typeof a === 'string' ? a : stringify(a) ?? StringCtor(a))).join(' ');
          } catch {
            text = '<unprintable>';
          }
          if (count >= LIMIT_LOGS || chars + text.length > LIMIT_CHARS) {
            truncated = true;
            send({ type: 'log', truncated: true });
            return;
          }
          count++;
          chars += text.length;
          send({ type: 'log', level, text });
        };
      }
      const url = createURL(new BlobCtor([code], { type: 'text/javascript' }));
      try {
        const mod = await import(url);
        const fn = typeof mod.solve === 'function' ? mod.solve : mod.default;
        if (typeof fn !== 'function') throw new TypeError('module must export solve() or a default function');
        const value = await fn(input);
        const json = stringify(value === undefined ? null : value);
        if (json.length > LIMIT_VALUE) throw new RangeError('result is too large');
        send({ type: 'done', status: 'ok', value: json });
      } catch (e) {
        send({ type: 'done', status: 'error', error: errorText(e) });
      } finally {
        revokeURL(url);
      }
    };
  }
  const HARNESS_SRC = `(${harness.toString()})();`;

  let port = null;
  let run = null;
  const counters = { workersCreated: 0, lateWorkerMessages: 0, invalidWorkerMessages: 0, ignoredHostMessages: 0 };

  function onWindowMessage(e) {
    if (e.source !== window.parent || e.origin !== HOST_ORIGIN) return;
    const d = e.data;
    if (!d || d.type !== 'connect' || typeof d.nonce !== 'string' || d.nonce.length > 64 || e.ports.length !== 1) return;
    window.removeEventListener('message', onWindowMessage); // first valid connect wins
    port = e.ports[0];
    port.onmessage = onHostMessage;
    port.postMessage({ type: 'hello', nonce: d.nonce, wire: WIRE });
  }
  window.addEventListener('message', onWindowMessage);
  window.parent.postMessage({ type: 'ready', v: WIRE }, '*');

  function onHostMessage(e) {
    const d = e.data;
    if (!d || typeof d !== 'object') return void counters.ignoredHostMessages++;
    if (d.type === 'stats') return void port.postMessage({ type: 'stats', ...counters, running: !!run });
    if (d.type === 'cancel') {
      if (run && d.runId === run.runId && MODE !== 'stuck') finish(run, 'cancelled');
      else counters.ignoredHostMessages++;
      return;
    }
    if (
      d.type !== 'run' || run ||
      typeof d.runId !== 'string' || d.runId.length > 64 ||
      typeof d.code !== 'string' || d.code.length > MAX_CODE ||
      !Number.isInteger(d.deadlineMs) || d.deadlineMs < 1 || d.deadlineMs > 30000
    ) {
      counters.ignoredHostMessages++;
      return;
    }
    if (MODE === 'evil') return evil(d.runId);
    if (MODE === 'spin') {
      const until = performance.now() + 2000;
      while (performance.now() < until) { /* block this frame's main thread */ }
    }
    start(d);
  }

  function start({ runId, code, input, deadlineMs }) {
    const url = URL.createObjectURL(new Blob([HARNESS_SRC], { type: 'text/javascript' }));
    const r = { runId, url, done: false, logs: [], logChars: 0, logsTruncated: false, t0: performance.now() };
    run = r;
    try {
      // Classic worker on purpose: in Chrome 158 a module worker from a blob: URL created in an
      // opaque-origin frame fails with "Refused to cross-origin redirects of the top-level worker script".
      // Classic workers still support import(), which loads the user module (see README).
      r.worker = new Worker(url, { name: `sp01-run-${runId}` });
    } catch (err) {
      return finish(r, 'error', { error: `worker start failed: ${err?.name}: ${err?.message}` });
    }
    counters.workersCreated++;
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => onWorkerMessage(r, e.data);
    r.workerPort = ch.port1;
    r.worker.onerror = (e) => {
      e.preventDefault();
      finish(r, 'error', { error: `worker error: ${String(e.message || 'unknown').slice(0, 1000)}` });
    };
    r.worker.postMessage({ port: ch.port2, code, input }, [ch.port2]);
    if (MODE !== 'stuck') r.timer = setTimeout(() => finish(r, 'timeout'), deadlineMs);
  }

  function onWorkerMessage(r, d) {
    if (r.done) return void counters.lateWorkerMessages++;
    if (!d || typeof d !== 'object') return void counters.invalidWorkerMessages++;
    if (d.type === 'log') {
      if (d.truncated === true) r.logsTruncated = true;
      else if (LEVELS.has(d.level) && typeof d.text === 'string') {
        if (r.logs.length >= MAX_LOGS || r.logChars + d.text.length > MAX_LOG_CHARS) r.logsTruncated = true;
        else {
          r.logs.push({ level: d.level, text: d.text });
          r.logChars += d.text.length;
        }
      } else counters.invalidWorkerMessages++;
      return;
    }
    if (d.type === 'done' && d.status === 'ok' && typeof d.value === 'string' && d.value.length <= MAX_VALUE_CHARS) {
      return finish(r, 'ok', { value: d.value });
    }
    if (d.type === 'done' && d.status === 'error' && typeof d.error === 'string') {
      return finish(r, 'error', { error: d.error.slice(0, MAX_ERROR_CHARS) });
    }
    counters.invalidWorkerMessages++;
  }

  // Exactly one terminal message per run.
  function finish(r, status, extra = {}) {
    if (r.done) return;
    r.done = true;
    clearTimeout(r.timer);
    r.worker?.terminate();
    URL.revokeObjectURL(r.url);
    // Keep the worker port open: anything that still arrives is counted as late (evidence for tests).
    if (run === r) run = null;
    port.postMessage({
      type: 'result',
      runId: r.runId,
      status,
      ...extra,
      logs: r.logs,
      logsTruncated: r.logsTruncated,
      ms: Math.round(performance.now() - r.t0),
    });
  }

  function evil(runId) {
    const ok = (value) => ({ type: 'result', runId, status: 'ok', value, logs: [], logsTruncated: false, ms: 1 });
    port.postMessage({ ...ok('"wrong-run"'), runId: 'not-the-run' });
    port.postMessage({ ...ok('"bad-status"'), status: 'pwned' });
    port.postMessage({ ...ok('"too-many-logs"'), logs: Array.from({ length: 1000 }, () => ({ level: 'log', text: 'x' })) });
    port.postMessage({ ...ok('"huge-log"'), logs: [{ level: 'log', text: 'x'.repeat(70000) }] });
    port.postMessage({ ...ok(42) });
    port.postMessage(ok('"evil-but-valid"'));
    port.postMessage(ok('"duplicate"'));
    setTimeout(() => port.postMessage(ok('"late"')), 100);
  }
})();
