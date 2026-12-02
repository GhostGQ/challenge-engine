import { createRunnerRegistry } from '@challenge-engine/core';
import { ChallengeProvider } from '@challenge-engine/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, demoChallenge } from './app';
import { createDemoRunner, demoLimits, demoProfile } from './demo-runner';
import { TextEditor } from './editor';
import './style.css';

// Made once, outside render. Every screen gets its own runner from the factory.
const registry = createRunnerRegistry([
  { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
]);

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <ChallengeProvider
      challenge={demoChallenge}
      registry={registry}
      onError={(error) => console.error(error)}
    >
      <App Editor={TextEditor} />
    </ChallengeProvider>
  </StrictMode>,
);
