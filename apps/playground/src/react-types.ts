import csstype from 'csstype/index.d.ts?raw';
import global from 'react-types/global.d.ts?raw';
import react from 'react-types/index.d.ts?raw';
import jsxRuntime from 'react-types/jsx-runtime.d.ts?raw';
import type { EditorLib } from './editor';

/** Real types as text for the editor. A separate lazy chunk: about 1 MB. */
export const reactTypes: readonly EditorLib[] = [
  { path: 'file:///node_modules/@types/react/index.d.ts', content: react },
  { path: 'file:///node_modules/@types/react/global.d.ts', content: global },
  { path: 'file:///node_modules/@types/react/jsx-runtime.d.ts', content: jsxRuntime },
  { path: 'file:///node_modules/csstype/index.d.ts', content: csstype },
];
