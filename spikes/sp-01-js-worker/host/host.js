// SP-01 host. Trusted page. Never executes user code.
// Everything from the sandbox is untrusted: shapes are checked, output is shown with textContent only.
const SANDBOX_ORIGIN = '__SANDBOX_ORIGIN__';
const WIRE = 1;
const INIT_DEADLINE_MS = 15000;
const HOST_MARGIN_MS = 1000; // host deadline = run deadline + margin
const CANCEL_MARGIN_MS = 1000; // cancel must be confirmed within this time, else hard kill
const MAX_CODE = 100 * 1024;
const MAX_LOGS = 200;
const MAX_LOG_CHARS = 64 * 1024;
const MAX_VALUE_CHARS = 256 * 1024;
const MAX_ERROR_CHARS = 4096;
const STATUSES = new Set(['ok', 'error', 'timeout', 'cancelled']);
const LEVELS = new Set(['log', 'info', 'warn', 'error', 'debug']);

// Spike-only test hook: ?mode=stuck|spin|evil is passed to the bootstrap URL.
// Only the page URL controls it; user code runs in a worker and cannot change it.
const MODE = new URLSearchParams(location.search).get('mode');
const BOOTSTRAP_URL =
  `${SANDBOX_ORIGIN}/bootstrap.html` + (['stuck', 'spin', 'evil'].includes(MODE) ? `?mode=${MODE}` : '');

const stats = {
  sandboxes: 0,
  connectsSent: 0,
  handshakes: 0,
  readyIgnored: 0,
  portIgnored: 0,
  hardKills: 0,
  initMs: [],
};
const results = []; // every terminal result accepted by the host, in order

let sandbox = null; // { iframe, port, ready, nonce }
let current = null; // { runId, resolve, timer, t0 }
let busy = false;
let pendingStats = null;

function isPlainObject(d) {
  return typeof d === 'object' && d !== null && !Array.isArray(d);
}

function validResult(d) {
  if (!isPlainObject(d) || d.type !== 'result') return false;
  if (typeof d.runId !== 'string' || !STATUSES.has(d.status)) return false;
  if (d.status === 'ok' && (typeof d.value !== 'string' || d.value.length > MAX_VALUE_CHARS)) return false;
  if (d.error !== undefined && (typeof d.error !== 'string' || d.error.length > MAX_ERROR_CHARS)) return false;
  if (!Array.isArray(d.logs) || d.logs.length > MAX_LOGS || typeof d.logsTruncated !== 'boolean') return false;
  let chars = 0;
  for (const l of d.logs) {
    if (!isPlainObject(l) || !LEVELS.has(l.level) || typeof l.text !== 'string') return false;
    chars += l.text.length;
  }
  return chars <= MAX_LOG_CHARS && typeof d.ms === 'number';
}

function onPortMessage(sb, e) {
  const d = e.data;
  if (sb !== sandbox) return; // late message from a destroyed sandbox
  if (!sb.connected) {
    if (isPlainObject(d) && d.type === 'hello' && d.nonce === sb.nonce && d.wire === WIRE) {
      sb.connected = true;
      stats.handshakes++;
      stats.initMs.push(Math.round(performance.now() - sb.t0));
      clearTimeout(sb.initTimer);
      sb.resolveReady();
    } else {
      stats.portIgnored++;
    }
    return;
  }
  if (isPlainObject(d) && d.type === 'stats' && pendingStats) {
    pendingStats(d);
    pendingStats = null;
    return;
  }
  if (!current || !validResult(d) || d.runId !== current.runId) {
    stats.portIgnored++;
    return;
  }
  finishRun({
    runId: d.runId,
    status: d.status,
    value: d.value,
    error: d.error,
    logs: d.logs,
    logsTruncated: d.logsTruncated,
    sandboxMs: d.ms,
  });
}

// Window listener lives forever: it only accepts 'ready' from the exact iframe being connected.
window.addEventListener('message', (e) => {
  const sb = sandbox;
  if (!sb || sb.connectSent || e.source !== sb.iframe.contentWindow) {
    stats.readyIgnored++;
    return;
  }
  const d = e.data;
  if (!isPlainObject(d) || d.type !== 'ready' || d.v !== WIRE) {
    stats.readyIgnored++;
    return;
  }
  sb.connectSent = true;
  const ch = new MessageChannel();
  sb.port = ch.port1;
  ch.port1.onmessage = (ev) => onPortMessage(sb, ev);
  // Opaque origin is serialized as 'null', so targetOrigin must be '*'.
  // We send only a nonce and a port, to the exact WindowProxy we created.
  e.source.postMessage({ type: 'connect', nonce: sb.nonce }, '*', [ch.port2]);
  stats.connectsSent++;
});

function createSandbox() {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('allow', '');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('title', 'sandbox');
  iframe.src = BOOTSTRAP_URL;
  const sb = { iframe, port: null, nonce: crypto.randomUUID(), connected: false, connectSent: false, t0: 0 };
  sb.ready = new Promise((resolve, reject) => {
    sb.resolveReady = resolve;
    sb.initTimer = setTimeout(() => {
      reject(new Error('sandbox init timeout'));
      destroySandbox(sb);
    }, INIT_DEADLINE_MS);
  });
  sb.ready.catch(() => {});
  sandbox = sb;
  stats.sandboxes++;
  sb.t0 = performance.now();
  document.getElementById('frame-slot').append(iframe);
  return sb;
}

function destroySandbox(sb) {
  clearTimeout(sb.initTimer);
  if (sb.port) {
    sb.port.onmessage = null;
    sb.port.close();
  }
  sb.iframe.remove();
  if (sandbox === sb) sandbox = null;
}

function hardKill(status) {
  stats.hardKills++;
  const run = current;
  if (sandbox) destroySandbox(sandbox);
  createSandbox();
  if (run) {
    finishRun({ runId: run.runId, status, error: 'host deadline: sandbox destroyed', logs: [], logsTruncated: false, hostKilled: true });
  }
}

function finishRun(r) {
  const run = current;
  clearTimeout(run.timer);
  current = null;
  busy = false;
  r.hostMs = Math.round(performance.now() - run.t0);
  results.push(r);
  render(r);
  run.resolve(r);
}

function render(r) {
  document.getElementById('status').textContent =
    `${r.status} ${r.status === 'ok' ? r.value : (r.error ?? '')} (${r.hostMs} ms${r.logsTruncated ? ', logs truncated' : ''})`;
  const out = document.getElementById('out');
  out.textContent = '';
  for (const l of r.logs) {
    const div = document.createElement('div');
    div.textContent = `[${l.level}] ${l.text}`;
    out.append(div);
  }
}

async function run(code, { deadlineMs = 3000, input = null } = {}) {
  if (busy) throw new Error('busy: one run at a time');
  if (typeof code !== 'string' || code.length > MAX_CODE) throw new Error('code too large');
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 30000) throw new Error('bad deadline');
  busy = true;
  try {
    if (!sandbox) createSandbox();
    await sandbox.ready;
  } catch (err) {
    busy = false;
    throw err;
  }
  const runId = crypto.randomUUID();
  return new Promise((resolve) => {
    current = { runId, resolve, t0: performance.now() };
    current.timer = setTimeout(() => hardKill('timeout'), deadlineMs + HOST_MARGIN_MS);
    sandbox.port.postMessage({ type: 'run', runId, code, input, deadlineMs });
  });
}

function cancel() {
  if (!current) return false;
  clearTimeout(current.timer);
  current.timer = setTimeout(() => hardKill('cancelled'), CANCEL_MARGIN_MS);
  sandbox.port.postMessage({ type: 'cancel', runId: current.runId });
  return current.runId;
}

// Spike diagnostics: bootstrap counters (late worker messages, workers created).
function sandboxStats() {
  return new Promise((resolve) => {
    pendingStats = resolve;
    sandbox.port.postMessage({ type: 'stats' });
  });
}

// Responsiveness ticker: max gap between interval callbacks.
let lastTick = performance.now();
let maxGap = 0;
setInterval(() => {
  const now = performance.now();
  maxGap = Math.max(maxGap, now - lastTick);
  lastTick = now;
  document.getElementById('gap').textContent = `max gap ${Math.round(maxGap)} ms`;
}, 16);

let clicks = 0;
document.getElementById('counter').addEventListener('click', (e) => {
  clicks++;
  e.currentTarget.textContent = `Clicks: ${clicks}`;
});
document.getElementById('run').addEventListener('click', () => {
  run(document.getElementById('code').value, { input: { a: 2, b: 3 } }).catch((err) => {
    document.getElementById('status').textContent = String(err);
  });
});
document.getElementById('cancel').addEventListener('click', cancel);

// Test hooks (spike only).
window.sp01 = {
  run,
  cancel,
  sandboxStats,
  results: () => structuredClone(results),
  stats: () => structuredClone(stats),
  clicks: () => clicks,
  resetTicker: () => {
    lastTick = performance.now();
    maxGap = 0;
  },
  maxGap: () => Math.round(Math.max(maxGap, performance.now() - lastTick)),
  recreate: () => {
    if (sandbox) destroySandbox(sandbox);
    return createSandbox().ready;
  },
  frame: () => sandbox?.iframe ?? null,
};

createSandbox();
