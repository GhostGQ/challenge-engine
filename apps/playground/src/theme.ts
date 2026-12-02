import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
export type ThemeChoice = 'system' | Theme;

const KEY = 'challenge-engine-theme';
const DARK = '(prefers-color-scheme: dark)';

function readChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

function watchSystem(listener: () => void) {
  const query = matchMedia(DARK);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

export function useTheme() {
  const [choice, setChoice] = useState(readChoice);
  const systemDark = useSyncExternalStore(watchSystem, () => matchMedia(DARK).matches);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = choice;
  }, [choice]);

  function choose(next: ThemeChoice) {
    setChoice(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage can be closed. The choice still works until reload.
    }
  }

  const theme: Theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
  return { choice, theme, choose };
}
