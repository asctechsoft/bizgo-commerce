export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_KEY = 'bizgo-theme';

export function parseTheme(v: string | null | undefined): ThemeChoice {
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** The theme actually shown: "system" follows the OS setting. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  return choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
}

/**
 * Runs in <head> before first paint so a dark-theme user never sees a white flash. Kept as plain ES5 text:
 * it is inlined, so it must not depend on the bundle.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var c=localStorage.getItem('${THEME_KEY}');var d=c==='dark'||((c!=='light')&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})()`;
