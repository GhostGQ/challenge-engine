import { PROTOCOL_VERSION } from '@challenge-engine/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <h1>Challenge Engine Playground</h1>
    <p>Protocol version: {PROTOCOL_VERSION}</p>
  </StrictMode>,
);
