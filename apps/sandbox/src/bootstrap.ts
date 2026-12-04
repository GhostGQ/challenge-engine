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

// Set at build time from CE_ALLOWED_ORIGINS and package.json (vite.config.js).
declare const __CE_ALLOWED_ORIGINS__: readonly string[];
declare const __CE_RUNTIME__: string;

const ALLOWED_ORIGINS: ReadonlySet<string> = new Set(__CE_ALLOWED_ORIGINS__);
// The same profile as `jsFunctionProfile` in @challenge-engine/runner-js.
const PROFILE = { id: 'js-function', version: 1 } as const;

function unavailable(request: ExecutionRequest, startedAt: number): ExecutionResult {
  return {
    protocolVersion: 1,
    runId: request.runId,
    challengeId: request.challengeId,
    revision: request.revision,
    executionProfileId: request.executionProfileId,
    executionProfileVersion: request.executionProfileVersion,
    status: 'infrastructure_error',
    trust: 'client_reported',
    durationMs: performance.now() - startedAt,
    tests: [],
    diagnostics: [
      {
        severity: 'error',
        code: 'harness_unavailable',
        message: 'The JS harness is not available yet (ENG-011). The code was not run.',
      },
    ],
    logs: [],
    truncated: false,
    incomplete: true,
  };
}

function onHostMessage(port: MessagePort, data: unknown): void {
  const startedAt = performance.now();
  const parsed = parseHostMessage(data);
  // `cancel`: nothing runs yet. ENG-011 terminates the worker here.
  if (!parsed.ok || parsed.value.type !== 'run') return;
  const { request } = parsed.value;
  if (request.executionProfileId !== PROFILE.id || request.executionProfileVersion !== PROFILE.version) return;
  const message: SandboxMessage = { type: 'result', result: unavailable(request, startedAt) };
  port.postMessage(message);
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
