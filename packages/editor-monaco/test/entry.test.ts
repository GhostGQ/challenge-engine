import { expect, test } from 'vitest';

test('the entry loads without a DOM and without Monaco', async () => {
  expect(typeof window).toBe('undefined');
  const entry = await import('@challenge-engine/editor-monaco');
  expect(Object.keys(entry)).toEqual(['createMonacoEditor']);
  expect(typeof entry.createMonacoEditor().mount).toBe('function');
});
