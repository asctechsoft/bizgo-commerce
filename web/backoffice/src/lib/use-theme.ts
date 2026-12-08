'use client';

import { useCallback, useEffect, useState } from 'react';
import { THEME_KEY, parseTheme, resolveTheme, type ThemeChoice } from './theme';

const EVENT = 'bizgo-theme-change';

/**
 * The light/dark/system choice shared by the avatar menu and the settings screen. The choice lives in
 * localStorage; 'system' follows the OS live; every mounted copy of this hook updates when one changes it.
 */
export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [theme, setThemeState] = useState<ThemeChoice>('system');

  useEffect(() => {
    const read = () => {
      try {
        setThemeState(parseTheme(localStorage.getItem(THEME_KEY)));
      } catch {
        /* storage blocked */
      }
    };
    read();
    window.addEventListener(EVENT, read);
    return () => window.removeEventListener(EVENT, read);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      document.documentElement.classList.toggle('dark', resolveTheme(theme, mq.matches) === 'dark');
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const setTheme = useCallback((c: ThemeChoice) => {
    setThemeState(c);
    try {
      if (c === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, c);
    } catch {
      /* private mode: applies for this visit only */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return [theme, setTheme];
}
