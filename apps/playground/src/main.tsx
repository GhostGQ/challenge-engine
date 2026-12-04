import { createRunnerRegistry, type RunnerRegistration } from '@challenge-engine/core';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDemoRunner, demoLimits, demoProfile } from './demo-runner';
import { CodeEditor } from './editor';
import { Playground } from './playground';
import { sandboxUrl } from './sandbox';
import './style.css';

// The sandbox has its own 3 s limit; the host limit is only the safety net (ADR-009).
const jsLimits = { initMs: 15_000, totalMs: 20_000 };

// Made once, outside render. Every screen gets its own runner from the factory.
const registrations: RunnerRegistration[] = [
  { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
];
if (sandboxUrl) {
  const url = sandboxUrl;
  registrations.push({
    profile: jsFunctionProfile,
    limits: jsLimits,
    createRunner: () => createJsRunner({ sandboxUrl: url, initTimeoutMs: jsLimits.initMs }),
  });
}
const registry = createRunnerRegistry(registrations);

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <Playground registry={registry} Editor={CodeEditor} />
  </StrictMode>,
);
