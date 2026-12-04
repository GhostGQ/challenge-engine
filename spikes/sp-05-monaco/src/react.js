// Tiny React wrapper over the adapter. No JSX: no extra build plugin for a spike.
import { createElement, useEffect, useRef } from 'react';
import { createMonacoWorkspace } from './workspace.js';

/** Files are read once at mount, like a draft: later prop changes are ignored on purpose. */
export function MonacoWorkspace({ workspaceId, files, onChange }) {
  const host = useRef(null);
  const change = useRef(onChange);
  const initial = useRef(files);
  useEffect(() => {
    change.current = onChange;
  });
  useEffect(() => {
    const ws = createMonacoWorkspace({
      container: host.current,
      workspaceId,
      files: initial.current,
      onChange: (path, content) => change.current?.(path, content),
    });
    return () => ws.dispose();
  }, [workspaceId]);
  return createElement('div', { ref: host, className: 'ws', 'data-react-ws': workspaceId });
}
