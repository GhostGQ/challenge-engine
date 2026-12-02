import { PROTOCOL_VERSION } from '@challenge-engine/core';
import { expect, test } from 'vitest';

test('core resolves protocol through its published exports', () => {
  expect(PROTOCOL_VERSION).toBe(1);
});
