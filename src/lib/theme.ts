/**
 * The theme cookie (AD-079): `light` | `dark` | `system`, default `light`, per browser like
 * `NEXT_LOCALE`. The root layout puts `dark` on `<html>` for `dark`; for `system` the inline
 * script below resolves `prefers-color-scheme` before paint and follows later OS changes.
 */
export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_COOKIE = 'theme';
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseTheme(value: string | undefined | null): Theme {
  return (THEMES as readonly string[]).includes(value ?? '') ? (value as Theme) : 'light';
}

export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
}

/** The class the server renders on `<html>`. */
export function themeClass(theme: Theme): string {
  return theme === 'dark' ? 'dark' : '';
}

/**
 * Inline in `<head>` when the cookie is `system`: sets `dark` before the first paint and keeps
 * following the OS. Static text, no user input.
 */
export const SYSTEM_THEME_SCRIPT = `(function(){try{var m=window.matchMedia('(prefers-color-scheme: dark)');var a=function(){if(document.cookie.indexOf('theme=system')===-1)return;document.documentElement.classList.toggle('dark',m.matches)};a();m.addEventListener('change',a)}catch(e){}})();`;
