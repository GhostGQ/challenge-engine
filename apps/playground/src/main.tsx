import { createRunnerRegistry } from '@challenge-engine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDemoRunner, demoLimits, demoProfile } from './demo-runner';
import { CodeEditor } from './editor';
import { Playground } from './playground';
import './style.css';

// Made once, outside render. Every screen gets its own runner from the factory.
const registry = createRunnerRegistry([
  { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
]);

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <Playground registry={registry} Editor={CodeEditor} />
  </StrictMode>,
);
