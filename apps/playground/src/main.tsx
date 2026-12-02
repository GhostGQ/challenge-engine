import { createRunnerRegistry, createRunSession } from '@challenge-engine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { createDemoRunner, demoLimits, demoProfile } from './demo-runner';
import { TextEditor } from './editor';
import './style.css';

const session = createRunSession({
  registry: createRunnerRegistry([
    { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
  ]),
  profile: demoProfile,
  onError: (error) => console.error(error),
});

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <App session={session} Editor={TextEditor} />
  </StrictMode>,
);
