import {
  createRunnerRegistry,
  PROTOCOL_VERSION,
  UnsupportedProfileError,
  type RunnerFactory,
} from '@challenge-engine/core';
import { expect, test } from 'vitest';

const unused: RunnerFactory = () => {
  throw new Error('not used');
};
const profile = { id: 'js-function-v1', version: 1 };
const limits = { initMs: 15_000, totalMs: 20_000 };

test('core resolves protocol through its published exports', () => {
  expect(PROTOCOL_VERSION).toBe(1);
});

test('returns the registration for an exact match', () => {
  const other: RunnerFactory = () => unused();
  const registry = createRunnerRegistry([
    { profile, limits, createRunner: unused },
    { profile: { ...profile, version: 2 }, limits, createRunner: other },
  ]);
  expect(registry.resolve({ ...profile })).toEqual({ profile, limits, createRunner: unused });
  expect(registry.resolve({ ...profile, version: 2 }).createRunner).toBe(other);
});

test.each([
  { id: 'unknown', version: 1 },
  { id: 'js-function-v1', version: 2 },
  { id: 'js-function-v1', version: 0 },
  { id: '__proto__', version: 1 },
  { id: 'constructor', version: 1 },
])('rejects unsupported profile $id@$version', (requested) => {
  const registry = createRunnerRegistry([{ profile, limits, createRunner: unused }]);
  expect(() => registry.resolve(requested)).toThrow(UnsupportedProfileError);
  expect(() => registry.resolve(requested)).toThrow(
    expect.objectContaining({ code: 'unsupported_profile', profile: requested }),
  );
});

test('rejects the same profile registered twice', () => {
  const entry = { profile, limits, createRunner: unused };
  expect(() => createRunnerRegistry([entry, entry])).toThrow('registered twice');
});

test('later changes to the registration list have no effect', () => {
  const list = [{ profile: { ...profile }, limits: { ...limits }, createRunner: unused }];
  const registry = createRunnerRegistry(list);
  list[0]!.profile.version = 9;
  list[0]!.limits.totalMs = 1;
  list.length = 0;
  expect(registry.resolve(profile)).toEqual({ profile, limits, createRunner: unused });
});

test.each([0, -1, NaN, Infinity, 2 ** 31])('rejects time limit %s', (ms) => {
  for (const bad of [{ ...limits, initMs: ms }, { ...limits, totalMs: ms }]) {
    const entry = { profile, limits: bad, createRunner: unused };
    expect(() => createRunnerRegistry([entry])).toThrow('Invalid time limit');
  }
});
