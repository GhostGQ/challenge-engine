import { isSupportedSandboxRuntime, MIN_SANDBOX_RUNTIME } from '@challenge-engine/runner-js';
import { expect, test } from 'vitest';

// A path in a variable: the check project has no JSON modules, Vitest loads it at run time.
const manifest = '../package.json';
const { version } = ((await import(manifest, { with: { type: 'json' } })) as { default: { version: string } }).default;

test('the minimum sandbox release follows the release line of runner-js', () => {
  // Bump them together: a runner 0.2.x must not accept a 0.1.x sandbox, and must accept its own release.
  expect(MIN_SANDBOX_RUNTIME.split('.').slice(0, 2)).toEqual(version.split('.').slice(0, 2));
  expect(isSupportedSandboxRuntime(version)).toBe(true);
});

test('accepts ^MIN_SANDBOX_RUNTIME and nothing else', () => {
  const [major, minor, patch] = MIN_SANDBOX_RUNTIME.split('.').map(Number) as [number, number, number];
  const accepted = [MIN_SANDBOX_RUNTIME, `${major}.${minor}.${patch + 1}`, `${major}.${minor}.${patch + 12}+build.5`, `${major}.${minor}.${patch + 1}-rc.1`];
  const refused = [
    `${major}.${minor}.${patch}-rc.1`,
    `${major}.${minor + 1}.0`,
    `${major + 1}.0.0`,
    major === 0 && minor > 0 ? `0.${minor - 1}.9` : '0.0.0-old',
    `${major}.${minor}`,
    `v${MIN_SANDBOX_RUNTIME}`,
    ` ${MIN_SANDBOX_RUNTIME}`,
    `0${major}.${minor}.${patch}`,
    'fake',
    '',
  ];
  for (const runtime of accepted) expect(isSupportedSandboxRuntime(runtime), runtime).toBe(true);
  for (const runtime of refused) expect(isSupportedSandboxRuntime(runtime), runtime).toBe(false);
});
