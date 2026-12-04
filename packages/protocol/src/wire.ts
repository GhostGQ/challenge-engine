// Transport contract between the host runner and the sandbox bootstrap (ADR-002).
// Window messages carry only the handshake. Everything else goes over the transferred MessagePort.
// Both sides treat every incoming message as untrusted and parse it with these functions.
import * as v from 'valibot';
import { count, fail, id, list, parse, type ParseResult } from './parse.js';
import { parseExecutionEvent, parseExecutionRequest, parseExecutionResult } from './schema.js';
import type { ExecutionEvent, ExecutionRequest, ExecutionResult } from './types.js';

export const WIRE_VERSION = 1;

export const WIRE_LIMITS = { nonce: 64, runtime: 64, profiles: 20 } as const;

export interface WireProfile {
  readonly id: string;
  readonly version: number;
}

/** Sandbox → host, through `window.parent.postMessage`. */
export interface SandboxReady {
  readonly type: 'ce:ready';
  readonly wire: number;
}

/** Host → sandbox, through the iframe window, with exactly one transferred `MessagePort`. */
export interface HostConnect {
  readonly type: 'ce:connect';
  readonly wire: number;
  readonly nonce: string;
}

/** Sandbox → host, the first message on the port. */
export interface SandboxHello {
  readonly type: 'hello';
  readonly wire: number;
  readonly nonce: string;
  /** Sandbox release. */
  readonly runtime: string;
  readonly profiles: readonly WireProfile[];
}

/** Host → sandbox, over the port. */
export type HostMessage =
  | { readonly type: 'run'; readonly request: ExecutionRequest }
  | { readonly type: 'cancel'; readonly runId: string };

/** Sandbox → host, over the port, after `hello`. */
export type SandboxMessage =
  | { readonly type: 'event'; readonly event: ExecutionEvent }
  | { readonly type: 'result'; readonly result: ExecutionResult };

// Any version is accepted by the schema, so a mismatch is reported as such, not as a broken message.
const wire = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const nonce = v.pipe(v.string(), v.minLength(1), v.maxLength(WIRE_LIMITS.nonce));

const readySchema = v.strictObject({ type: v.literal('ce:ready'), wire });

const connectSchema = v.strictObject({ type: v.literal('ce:connect'), wire, nonce });

const helloSchema = v.strictObject({
  type: v.literal('hello'),
  wire,
  nonce,
  runtime: v.pipe(v.string(), v.minLength(1), v.maxLength(WIRE_LIMITS.runtime)),
  profiles: list(v.strictObject({ id, version: count }), WIRE_LIMITS.profiles),
});

// Payloads are checked by the protocol parsers below, which also need the current request.
const hostSchema = v.variant('type', [
  v.strictObject({ type: v.literal('run'), request: v.unknown() }),
  v.strictObject({ type: v.literal('cancel'), runId: id }),
]);

const sandboxSchema = v.variant('type', [
  v.strictObject({ type: v.literal('event'), event: v.unknown() }),
  v.strictObject({ type: v.literal('result'), result: v.unknown() }),
]);

function nested<T, U>(parsed: ParseResult<T>, key: string, wrap: (value: T) => U): ParseResult<U> {
  if (!parsed.ok) return fail(parsed.error.path ? `${key}.${parsed.error.path}` : key, parsed.error.rule);
  return { ok: true, value: wrap(parsed.value) };
}

export function parseSandboxReady(value: unknown): ParseResult<SandboxReady> {
  return parse(readySchema, value);
}

export function parseHostConnect(value: unknown): ParseResult<HostConnect> {
  return parse(connectSchema, value);
}

export function parseSandboxHello(value: unknown): ParseResult<SandboxHello> {
  return parse(helloSchema, value);
}

export function parseHostMessage(value: unknown): ParseResult<HostMessage> {
  const parsed = parse(hostSchema, value);
  if (!parsed.ok) return parsed;
  const message = parsed.value;
  if (message.type === 'cancel') return { ok: true, value: message };
  return nested(parseExecutionRequest(message.request), 'request', (request) => ({ type: 'run', request }));
}

/** Also rejects events and results that do not belong to `request`. */
export function parseSandboxMessage(value: unknown, request: ExecutionRequest): ParseResult<SandboxMessage> {
  const parsed = parse(sandboxSchema, value);
  if (!parsed.ok) return parsed;
  if (parsed.value.type === 'event') {
    return nested(parseExecutionEvent(parsed.value.event, request.runId), 'event', (event) => ({ type: 'event', event }));
  }
  return nested(parseExecutionResult(parsed.value.result, request), 'result', (result) => ({ type: 'result', result }));
}
