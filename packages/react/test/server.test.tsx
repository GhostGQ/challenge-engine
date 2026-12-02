import { renderToString } from 'react-dom/server';
import { expect, test } from 'vitest';
import { ChallengeProvider, useChallenge } from '@challenge-engine/react';
import { challenge, makeRegistry } from './support.js';

function Probe() {
  return <p>{useChallenge().files[0]!.content}</p>;
}

test('server rendering works without a DOM and creates no runner', () => {
  expect(typeof window).toBe('undefined');
  const t = makeRegistry();
  const html = renderToString(
    <ChallengeProvider challenge={challenge} registry={t.registry}>
      <Probe />
    </ChallengeProvider>,
  );
  expect(html).toBe('<p>start</p>');
  expect(t.runners).toHaveLength(0);
});

test('useChallenge outside a Provider throws a clear error', () => {
  expect(() => renderToString(<Probe />)).toThrow(/ChallengeProvider/);
});
