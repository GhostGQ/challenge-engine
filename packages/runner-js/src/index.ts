// Host side of the JS sandbox (ADR-002). Never runs user code: it only talks to a sandboxed
// cross-site iframe. Everything that comes from the iframe is untrusted and parsed first.
import {
  parseSandboxHello,
  parseSandboxMessage,
  parseSandboxReady,
  WIRE_VERSION,
  type ChallengeRunner,
  type ExecutionEvent,
  type ExecutionRequest,
  type ExecutionResult,
  type HostConnect,
  type HostMessage,
} from '@challenge-engine/core';

export const jsFunctionProfile = Object.freeze({ id: 'js-function', version: 1 });

/**
 * The oldest sandbox release (`hello.runtime`, the version of @challenge-engine/sandbox) this runner accepts.
 * The accepted range is `^MIN_SANDBOX_RUNTIME`: the same major and, while it is 0, the same minor,
 * and not older than this. Keep its major.minor equal to the version of runner-js (a test checks it):
 * when all packages go to 0.2.0, this becomes '0.2.0' and a 0.1.x sandbox is refused.
 */
export const MIN_SANDBOX_RUNTIME = '0.1.0';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/** True if a sandbox reporting `runtime` may run code for this runner: a valid semver in `^MIN_SANDBOX_RUNTIME`. */
export function isSupportedSandboxRuntime(runtime: string): boolean {
  const have = SEMVER.exec(runtime);
  const min = SEMVER.exec(MIN_SANDBOX_RUNTIME)!;
  if (!have) return false;
  const [a, b] = [have, min].map((match) => [1, 2, 3].map((index) => Number(match[index]))) as [number[], number[]];
  if (a[0] !== b[0] || (b[0] === 0 && a[1] !== b[1])) return false;
  for (let index = 0; index < 3; index++) if (a[index] !== b[index]) return a[index]! > b[index]!;
  // The same version: a prerelease of it is older.
  return have[4] === undefined;
}

export interface JsRunnerOptions {
  /** `bootstrap.html` on the sandbox origin. Must come from host config, never from challenge content. */
  readonly sandboxUrl: string;
  /** Where the hidden iframe goes. Default: `document.body`. */
  readonly container?: Element;
  /** Time for the iframe to load and finish the handshake. Default: 15 s. */
  readonly initTimeoutMs?: number;
}

const DEFAULT_INIT_TIMEOUT_MS = 15_000;
const MAX_TIMER_MS = 2 ** 31 - 1;

interface ActiveRun {
  readonly request: ExecutionRequest;
  readonly onEvent: (event: ExecutionEvent) => void;
  readonly resolve: (result: ExecutionResult) => void;
  readonly reject: (error: Error) => void;
}

/** Fails closed: the sandbox must be http(s) and never on the host origin. */
function checkSandboxUrl(raw: string): string {
  const url = new URL(raw, location.href);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('sandboxUrl must be an http(s) URL');
  if (url.username || url.password) throw new Error('sandboxUrl must not contain credentials');
  if (url.origin === location.origin) throw new Error('sandboxUrl must not be on the host origin');
  return url.href;
}

function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Every run gets its own iframe and handshake: no sandbox document serves two runs (ADR-002, ENG-016).
 * `initialize` makes the frame for the first run; the frame goes with the result of its run.
 * After an abort or `dispose` the runner is finished: the core creates a new one for the next run.
 */
export function createJsRunner(options: JsRunnerOptions): ChallengeRunner {
  const sandboxUrl = checkSandboxUrl(options.sandboxUrl);
  const initTimeoutMs = options.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS;
  if (!(initTimeoutMs >= 1 && initTimeoutMs <= MAX_TIMER_MS)) throw new Error('Invalid initTimeoutMs');

  let iframe: HTMLIFrameElement | null = null;
  let port: MessagePort | null = null;
  let onWindowMessage: ((event: MessageEvent) => void) | null = null;
  /** The handshake of the next frame: pending, or done and waiting for its run. */
  let connecting: Promise<void> | null = null;
  let failInit: ((error: Error) => void) | null = null;
  let initialized = false;
  let finished = false;
  let current: ActiveRun | null = null;

  /** Removes the frame and its channel. The runner itself stays usable. */
  function drop(): void {
    if (onWindowMessage) window.removeEventListener('message', onWindowMessage);
    onWindowMessage = null;
    if (port) {
      port.onmessage = null;
      port.close();
      port = null;
    }
    iframe?.remove();
    iframe = null;
    connecting = null;
  }

  /** Destroys the sandbox physically and settles whatever is pending. Final. */
  function kill(reason: string): void {
    finished = true;
    drop();
    const error = new Error(reason);
    failInit?.(error);
    const run = current;
    current = null;
    run?.reject(error);
  }

  function onRunMessage(data: unknown): void {
    const run = current;
    if (!run) return; // Late or unexpected: there is no run to answer.
    const parsed = parseSandboxMessage(data, run.request);
    if (!parsed.ok) return;
    if (parsed.value.type === 'event') return run.onEvent(parsed.value.event);
    current = null; // The first valid result wins. Duplicates find no run.
    run.resolve(parsed.value.result);
  }

  /** A new frame and a full handshake. Any failure kills the runner. */
  function connect(): Promise<void> {
    connecting ??= new Promise<void>((resolve, reject) => {
      if (finished) return reject(new Error('The runner is disposed'));
      const nonce = newNonce();
      const timer = setTimeout(() => kill('The sandbox did not start in time'), initTimeoutMs);
      failInit = (error) => {
        clearTimeout(timer);
        failInit = null;
        reject(error);
      };

      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('allow', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('title', 'Challenge Engine sandbox');
      frame.hidden = true;
      frame.src = sandboxUrl;
      iframe = frame;

      function onHello(data: unknown, own: MessagePort): void {
        const hello = parseSandboxHello(data);
        if (!hello.ok || hello.value.nonce !== nonce) return kill('Invalid sandbox handshake');
        const { wire, runtime, profiles } = hello.value;
        const supported = profiles.some(
          (profile) => profile.id === jsFunctionProfile.id && profile.version === jsFunctionProfile.version,
        );
        if (wire !== WIRE_VERSION || !isSupportedSandboxRuntime(runtime) || !supported) return kill('Incompatible sandbox');
        clearTimeout(timer);
        failInit = null;
        own.onmessage = (event: MessageEvent) => onRunMessage(event.data);
        resolve();
      }

      onWindowMessage = (event) => {
        // The origin of the iframe is opaque ('null'), so only the exact window identifies it.
        const target = frame.contentWindow;
        if (target === null || event.source !== target) return;
        const ready = parseSandboxReady(event.data);
        if (!ready.ok) return;
        window.removeEventListener('message', onWindowMessage!);
        onWindowMessage = null;
        if (ready.value.wire !== WIRE_VERSION) return kill('Incompatible sandbox');
        const channel = new MessageChannel();
        const own = channel.port1;
        port = own;
        own.onmessage = (message: MessageEvent) => onHello(message.data, own);
        const connect: HostConnect = { type: 'ce:connect', wire: WIRE_VERSION, nonce };
        // An opaque origin cannot be named, so '*' is the only target. Only a nonce and a port go
        // to this exact window; everything else goes over the port.
        target.postMessage(connect, '*', [channel.port2]);
      };
      window.addEventListener('message', onWindowMessage);
      (options.container ?? document.body).append(frame);
    });
    return connecting;
  }

  function initialize(): Promise<void> {
    return connect().then(() => {
      initialized = true;
    });
  }

  function run(request: ExecutionRequest, context: Parameters<ChallengeRunner['run']>[1]): Promise<ExecutionResult> {
    if (!initialized || finished) return Promise.reject(new Error('The runner is not ready'));
    if (current) return Promise.reject(new Error('A run is already in progress'));
    const { signal, onEvent } = context;
    return new Promise<ExecutionResult>((resolve, reject) => {
      // Hard kill: the sandbox is destroyed, not asked to stop.
      const onAbort = () => kill('The run was aborted');
      // The frame served this run: it goes with the result.
      const done = () => {
        signal.removeEventListener('abort', onAbort);
        drop();
      };
      current = {
        request,
        onEvent,
        resolve: (result) => {
          done();
          resolve(result);
        },
        reject: (error) => {
          done();
          reject(error);
        },
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      // The first run takes the frame of `initialize`, every later run makes a new one.
      // A failed handshake kills the runner, and that rejects this run.
      connect().then(
        () => {
          if (current?.request !== request || !port) return;
          const message: HostMessage = { type: 'run', request };
          port.postMessage(message);
        },
        () => {},
      );
    });
  }

  return {
    initialize,
    run,
    dispose() {
      kill('The runner is disposed');
      return Promise.resolve();
    },
  };
}
