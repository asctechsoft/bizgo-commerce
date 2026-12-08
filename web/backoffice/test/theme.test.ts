import { describe, expect, it } from 'vitest';
import { THEME_INIT_SCRIPT, parseTheme, resolveTheme } from '../src/lib/theme';

describe('theme', () => {
  it('treats unknown or missing values as system', () => {
    expect(parseTheme(null)).toBe('system');
    expect(parseTheme('purple')).toBe('system');
    expect(parseTheme('dark')).toBe('dark');
  });
  it('lets an explicit choice win over the OS setting', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
  it('init script is valid JS and reads the same storage key', () => {
    expect(() => new Function(THEME_INIT_SCRIPT)).not.toThrow();
    expect(THEME_INIT_SCRIPT).toContain('bizgo-theme');
  });
});
