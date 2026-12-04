// Sandbox bootstrap (ADR-002). Runs in an opaque-origin iframe on its own site.
// Keep it small: in Firefox and WebKit it shares the main thread with the host page.
// Every message is untrusted. Invalid ones get no reply.
import {
  parseHostConnect,
  parseHostMessage,
  WIRE_VERSION,
  type ExecutionRequest,
  type ExecutionResult,
  type SandboxHello,
  type SandboxMessage,
} from '@challenge-engine/protocol';
// The harness as text: it runs only inside the worker, never on this page.
import HARNESS from './harness.js?raw';
// The assertions for the tests, an ES module with no imports. The harness imports it from blob: in the worker.
import ASSERTIONS from './expect.js?raw';
import { createRun, ENTRY, RUNTIME_MS } from './result.js';

// Set at build time (vite.config.js). The host list is a placeholder in the template:
// `challenge-engine-sandbox build` replaces it with the exact origins of one deployment.
declare const __CE_ALLOWED_ORIGINS__: readonly string[];
declare const __CE_RUNTIME__: string;
declare const __CE_PROFILE__: { readonly id: string; readonly version: number };

const ALLOWED_ORIGINS: ReadonlySet<string> = new Set(__CE_ALLOWED_ORIGINS__);
const PROFILE = __CE_PROFILE__;

/** The run in progress. One at a time: the host never sends a second one. */
let active: { readonly runId: string; readonly stop: () => void } | null = null;

function start(host: MessagePort, request: ExecutionRequest): void {
  const startedAt = performance.now();
  const elapsed = () => performance.now() - startedAt;
  const send = (message: SandboxMessage) => host.postMessage(message);
  const run = createRun(request);
  const entry = request.files.find((file) => file.path === ENTRY);
  if (!entry) {
    const result = run.fail(elapsed(), 'infrastructure_error', {
      code: 'missing_entry',
      message: `The request has no ${ENTRY}. The code was not run.`,
    });
    return send({ type: 'result', result });
  }

  const url = URL.createObjectURL(new Blob([HARNESS], { type: 'text/javascript' }));
  const channel = new MessageChannel();
  let worker: Worker | null = null;
  // Exactly one terminal per run: the first call wins, the worker is gone after it.
  const end = (result: ExecutionResult | null) => {
    if (active?.runId !== request.runId) return;
    active = null;
    clearTimeout(deadline);
    worker?.terminate();
    channel.port1.onmessage = null;
    channel.port1.close();
    URL.revokeObjectURL(url);
    if (result) send({ type: 'result', result });
  };
  active = { runId: request.runId, stop: () => end(null) };
  // The soft deadline: the worker goes, the tests that finished stay. The host deadline is the backstop.
  const deadline = setTimeout(() => end(run.timeout(elapsed())), RUNTIME_MS);
  const broken = (code: string, message: string) => end(run.fail(elapsed(), 'infrastructure_error', { code, message }));

  try {
    // Classic, not module: a module worker from blob: does not start in this iframe in Chromium (ADR-002).
    worker = new Worker(url, { name: 'challenge-engine-run' });
  } catch {
    return broken('worker_failed', 'The worker could not start.');
  }
  // Only the private port counts. `self.postMessage` from user code lands on the worker and is dropped.
  channel.port1.onmessage = (event: MessageEvent) => {
    const out = run.receive(event.data, elapsed());
    // A checked log goes to the host at once. After the log limit nothing more is sent.
    if (out && 'log' in out) send({ type: 'event', event: { type: 'log', runId: request.runId, log: out.log } });
    else if (out) end(out.result);
  };
  worker.onerror = (event) => {
    // The harness catches errors of user code itself. This one means the harness did not load or broke.
    event.preventDefault();
    broken('worker_failed', 'The worker stopped unexpectedly.');
  };
  const { tests } = request;
  const job = {
    port: channel.port2,
    assertions: ASSERTIONS,
    solution: entry.content,
    // Path order, so every run evaluates the test files the same way.
    tests: [...tests.files].sort((a, b) => (a.path < b.path ? -1 : 1)),
    requiredTestIds: tests.requiredTestIds,
    optionalTestIds: tests.optionalTestIds ?? [],
  };
  worker.postMessage(job, [channel.port2]);
  send({ type: 'event', event: { type: 'phase', runId: request.runId, phase: 'running' } });
}

function onHostMessage(port: MessagePort, data: unknown): void {
  const parsed = parseHostMessage(data);
  if (!parsed.ok) return;
  const message = parsed.value;
  // No result for a cancel: the host has already settled the run and removes the iframe anyway.
  if (message.type === 'cancel') {
    if (active?.runId === message.runId) active.stop();
    return;
  }
  const { request } = message;
  if (request.executionProfileId !== PROFILE.id || request.executionProfileVersion !== PROFILE.version) return;
  if (active) return;
  start(port, request);
}

function onWindowMessage(event: MessageEvent): void {
  if (event.source !== window.parent || !ALLOWED_ORIGINS.has(event.origin) || event.ports.length !== 1) return;
  const connect = parseHostConnect(event.data);
  if (!connect.ok || connect.value.wire !== WIRE_VERSION) return;
  // Only the first valid connect: from now on the host talks over its port.
  window.removeEventListener('message', onWindowMessage);
  const port = event.ports[0]!;
  port.onmessage = (message: MessageEvent) => onHostMessage(port, message.data);
  const hello: SandboxHello = {
    type: 'hello',
    wire: WIRE_VERSION,
    nonce: connect.value.nonce,
    runtime: __CE_RUNTIME__,
    profiles: [PROFILE],
  };
  port.postMessage(hello);
}

if (window.parent !== window) {
  window.addEventListener('message', onWindowMessage);
  // Only the wire version goes out: the host origin is unknown until `ce:connect` is checked.
  window.parent.postMessage({ type: 'ce:ready', wire: WIRE_VERSION }, '*');
}
