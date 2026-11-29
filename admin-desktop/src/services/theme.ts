import { useEffect, useState } from 'react';

export type AdminTheme = 'cyan' | 'crimson' | 'emerald';

const THEME_KEY = 'pcclub_admin_theme';

export const ADMIN_THEME_SWATCHES: Array<{ id: AdminTheme; label: string; color: string }> = [
  { id: 'cyan', label: 'Cyber Cyan', color: '#00f0ff' },
  { id: 'crimson', label: 'Crimson Esports', color: '#ff2e63' },
  { id: 'emerald', label: 'Matrix Emerald', color: '#00ff88' },
];

export function getSavedAdminTheme(): AdminTheme {
  try {
    const val = localStorage.getItem(THEME_KEY) as AdminTheme | null;
    if (val === 'cyan' || val === 'crimson' || val === 'emerald') return val;
  } catch {}
  return 'cyan';
}

export function useAdminTheme() {
  const [theme, setThemeState] = useState<AdminTheme>(getSavedAdminTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const setTheme = (next: AdminTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  };

  return { theme, setTheme };
}
