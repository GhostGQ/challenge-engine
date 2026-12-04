import {
  parseHostConnect,
  parseHostMessage,
  parseSandboxHello,
  parseSandboxMessage,
  parseSandboxReady,
  WIRE_LIMITS,
  WIRE_VERSION,
  type ExecutionRequest,
  type ExecutionResult,
} from '@challenge-engine/protocol';
import { describe, expect, test } from 'vitest';

const request: ExecutionRequest = {
  protocolVersion: 1,
  runId: 'run-1',
  challengeId: 'c',
  revision: 1,
  executionProfileId: 'js-function',
  executionProfileVersion: 1,
  files: [{ path: 'solution.js', content: '' }],
  tests: { id: 'b', files: [], requiredTestIds: ['t1'] },
};

const result: ExecutionResult = {
  protocolVersion: 1,
  runId: 'run-1',
  challengeId: 'c',
  revision: 1,
  executionProfileId: 'js-function',
  executionProfileVersion: 1,
  status: 'infrastructure_error',
  trust: 'client_reported',
  durationMs: 0,
  tests: [],
  diagnostics: [{ severity: 'error', message: 'x' }],
  logs: [],
  truncated: false,
  incomplete: true,
};

const hello = {
  type: 'hello',
  wire: WIRE_VERSION,
  nonce: 'n'.repeat(WIRE_LIMITS.nonce),
  runtime: '0.1.0',
  profiles: [{ id: 'js-function', version: 1 }],
};

const bad = [null, undefined, 1, 'ce:ready', [], {}, { type: 'unknown' }];

describe('handshake', () => {
  test('accepts ready, connect and hello', () => {
    expect(parseSandboxReady({ type: 'ce:ready', wire: 1 }).ok).toBe(true);
    expect(parseHostConnect({ type: 'ce:connect', wire: 1, nonce: 'abc' }).ok).toBe(true);
    expect(parseSandboxHello(hello)).toEqual({ ok: true, value: hello });
  });

  test('keeps a foreign wire version, so the caller can report the mismatch', () => {
    expect(parseSandboxReady({ type: 'ce:ready', wire: 999 })).toMatchObject({ ok: true, value: { wire: 999 } });
    expect(parseSandboxHello({ ...hello, wire: 2 }).ok).toBe(true);
  });

  test.each(bad)('rejects %j', (value) => {
    expect(parseSandboxReady(value).ok).toBe(false);
    expect(parseHostConnect(value).ok).toBe(false);
    expect(parseSandboxHello(value).ok).toBe(false);
  });

  test.each([
    ['extra key', { ...hello, url: 'https://example.com' }],
    ['wire 0', { ...hello, wire: 0 }],
    ['wire as text', { ...hello, wire: '1' }],
    ['empty nonce', { ...hello, nonce: '' }],
    ['long nonce', { ...hello, nonce: 'n'.repeat(WIRE_LIMITS.nonce + 1) }],
    ['empty runtime', { ...hello, runtime: '' }],
    ['long runtime', { ...hello, runtime: 'r'.repeat(WIRE_LIMITS.runtime + 1) }],
    ['bad profile', { ...hello, profiles: [{ id: 'js-function', version: -1 }] }],
    ['profile with extra key', { ...hello, profiles: [{ id: 'js-function', version: 1, module: 'x' }] }],
    ['too many profiles', { ...hello, profiles: Array.from({ length: WIRE_LIMITS.profiles + 1 }, () => hello.profiles[0]) }],
  ])('rejects hello with %s', (_, value) => {
    expect(parseSandboxHello(value).ok).toBe(false);
  });

  test('rejects connect with a long nonce or an extra key', () => {
    expect(parseHostConnect({ type: 'ce:connect', wire: 1, nonce: 'n'.repeat(WIRE_LIMITS.nonce + 1) }).ok).toBe(false);
    expect(parseHostConnect({ type: 'ce:connect', wire: 1, nonce: 'a', html: '<b>' }).ok).toBe(false);
    expect(parseSandboxReady({ type: 'ce:ready', wire: 1, nonce: 'a' }).ok).toBe(false);
  });
});

describe('host messages', () => {
  test('accepts run and cancel', () => {
    expect(parseHostMessage({ type: 'run', request })).toEqual({ ok: true, value: { type: 'run', request } });
    expect(parseHostMessage({ type: 'cancel', runId: 'run-1' }).ok).toBe(true);
  });

  test.each(bad)('rejects %j', (value) => {
    expect(parseHostMessage(value).ok).toBe(false);
  });

  test('checks the request and reports where it failed', () => {
    expect(parseHostMessage({ type: 'run' })).toMatchObject({ ok: false, error: { path: 'request' } });
    expect(parseHostMessage({ type: 'run', request: { ...request, runId: '' } })).toMatchObject({
      ok: false,
      error: { path: 'request.runId' },
    });
    expect(parseHostMessage({ type: 'run', request, extra: 1 }).ok).toBe(false);
    expect(parseHostMessage({ type: 'cancel', runId: '' }).ok).toBe(false);
  });
});

describe('sandbox messages', () => {
  const parse = (value: unknown) => parseSandboxMessage(value, request);

  test('accepts an event and a result of the current run', () => {
    const event = { type: 'phase', runId: 'run-1', phase: 'running' };
    expect(parse({ type: 'event', event })).toEqual({ ok: true, value: { type: 'event', event } });
    expect(parse({ type: 'result', result })).toEqual({ ok: true, value: { type: 'result', result } });
  });

  test.each(bad)('rejects %j', (value) => {
    expect(parse(value).ok).toBe(false);
  });

  test('rejects events and results of another run', () => {
    const event = { type: 'phase', runId: 'run-2', phase: 'running' };
    expect(parse({ type: 'event', event })).toMatchObject({ ok: false, error: { path: 'event.runId', rule: 'request_mismatch' } });
    expect(parse({ type: 'result', result: { ...result, runId: 'run-2' } })).toMatchObject({
      ok: false,
      error: { path: 'result.runId', rule: 'request_mismatch' },
    });
  });

  test('rejects invalid payloads and extra keys', () => {
    expect(parse({ type: 'result', result: { ...result, trust: 'server_verified' } }).ok).toBe(false);
    expect(parse({ type: 'result' }).ok).toBe(false);
    expect(parse({ type: 'result', result, runId: 'run-1' }).ok).toBe(false);
    expect(parse(hello).ok).toBe(false);
  });
});
