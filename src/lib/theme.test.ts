import { describe, expect, it } from 'vitest';
import { isDarkTheme, nextTheme, parseTheme, THEME_SCRIPT } from './theme';

describe('parseTheme (AD-079)', () => {
  it('reads the three states', () => {
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('system')).toBe('system');
  });

  it('defaults to light for a missing or unknown cookie', () => {
    expect(parseTheme(undefined)).toBe('light');
    expect(parseTheme('')).toBe('light');
    expect(parseTheme('DARK')).toBe('light');
    expect(parseTheme('blue')).toBe('light');
  });
});

describe('nextTheme', () => {
  it('cycles light → dark → system → light', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
    expect(nextTheme('system')).toBe('light');
  });
});

describe('isDarkTheme', () => {
  it('is dark for dark, never for light, and follows the OS for system', () => {
    expect(isDarkTheme('dark', false)).toBe(true);
    expect(isDarkTheme('light', true)).toBe(false);
    expect(isDarkTheme('system', true)).toBe(true);
    expect(isDarkTheme('system', false)).toBe(false);
  });
});

describe('THEME_SCRIPT', () => {
  function run(theme: string, prefersDark: boolean) {
    const classes = new Set<string>();
    const listeners: (() => void)[] = [];
    const media = { matches: prefersDark, addEventListener: (_: string, fn: () => void) => listeners.push(fn) };
    const html = {
      dataset: { theme },
      classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
    };
    new Function('document', 'window', THEME_SCRIPT)({ documentElement: html }, { matchMedia: () => media });
    return { classes, media, html, listeners };
  }

  it('applies the same rule as isDarkTheme for every state', () => {
    for (const theme of ['light', 'dark', 'system'] as const) {
      for (const prefersDark of [false, true]) {
        expect(run(theme, prefersDark).classes.has('dark')).toBe(isDarkTheme(theme, prefersDark));
      }
    }
  });

  it('follows an OS change in system, from data-theme rather than the cookie', () => {
    const page = run('system', false);
    page.media.matches = true;
    page.listeners.forEach((fn) => fn());
    expect(page.classes.has('dark')).toBe(true);
    page.html.dataset.theme = 'light';
    page.listeners.forEach((fn) => fn());
    expect(page.classes.has('dark')).toBe(false);
  });
});
