import { describe, expect, it } from 'vitest';
import { nextTheme, parseTheme, themeClass } from './theme';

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

describe('themeClass', () => {
  it('puts dark on <html> on the server only for dark; system is resolved before paint by the script', () => {
    expect(themeClass('dark')).toBe('dark');
    expect(themeClass('light')).toBe('');
    expect(themeClass('system')).toBe('');
  });
});
