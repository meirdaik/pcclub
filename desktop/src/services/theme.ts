import { useEffect, useState } from 'react';

export type ArenaTheme = 'cyan' | 'crimson' | 'emerald';

const THEME_KEY = 'pcclub_arena_theme';

export const THEME_SWATCHES: Array<{ id: ArenaTheme; label: string; color: string }> = [
  { id: 'cyan', label: 'Cyber Cyan', color: '#00f0ff' },
  { id: 'crimson', label: 'Crimson Esports', color: '#ff2e63' },
  { id: 'emerald', label: 'Matrix Emerald', color: '#00ff88' },
];

export function applyArenaTheme(theme: ArenaTheme): void {
  try {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    window.dispatchEvent(new CustomEvent('pcclub:theme-change', { detail: theme }));
  } catch {}
}

export function getSavedArenaTheme(): ArenaTheme {
  try {
    const val = localStorage.getItem(THEME_KEY) as ArenaTheme | null;
    if (val === 'cyan' || val === 'crimson' || val === 'emerald') return val;
  } catch {}
  return 'cyan';
}

export function useArenaTheme() {
  const [theme, setThemeState] = useState<ArenaTheme>(getSavedArenaTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<ArenaTheme>).detail;
      if (detail) setThemeState(detail);
    };
    window.addEventListener('pcclub:theme-change', onChange);
    return () => window.removeEventListener('pcclub:theme-change', onChange);
  }, [theme]);

  const setTheme = (next: ArenaTheme) => {
    setThemeState(next);
    applyArenaTheme(next);
  };

  return { theme, setTheme };
}
