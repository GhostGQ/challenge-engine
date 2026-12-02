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

test('core resolves protocol through its published exports', () => {
  expect(PROTOCOL_VERSION).toBe(1);
});

test('returns the factory for an exact match', () => {
  const other: RunnerFactory = () => unused();
  const registry = createRunnerRegistry([
    { profile, createRunner: unused },
    { profile: { ...profile, version: 2 }, createRunner: other },
  ]);
  expect(registry.resolve({ ...profile })).toBe(unused);
  expect(registry.resolve({ ...profile, version: 2 })).toBe(other);
});

test.each([
  { id: 'unknown', version: 1 },
  { id: 'js-function-v1', version: 2 },
  { id: 'js-function-v1', version: 0 },
  { id: '__proto__', version: 1 },
  { id: 'constructor', version: 1 },
])('rejects unsupported profile $id@$version', (requested) => {
  const registry = createRunnerRegistry([{ profile, createRunner: unused }]);
  expect(() => registry.resolve(requested)).toThrow(UnsupportedProfileError);
  expect(() => registry.resolve(requested)).toThrow(
    expect.objectContaining({ code: 'unsupported_profile', profile: requested }),
  );
});

test('rejects the same profile registered twice', () => {
  const entry = { profile, createRunner: unused };
  expect(() => createRunnerRegistry([entry, entry])).toThrow('registered twice');
});

test('later changes to the registration list have no effect', () => {
  const list = [{ profile: { ...profile }, createRunner: unused }];
  const registry = createRunnerRegistry(list);
  list[0]!.profile.version = 9;
  list.length = 0;
  expect(registry.resolve(profile)).toBe(unused);
});
