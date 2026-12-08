/**
 * The theme cookie (AD-079): `light` | `dark` | `system`, default `light`, per browser like
 * `NEXT_LOCALE`. The root layout renders the cookie as `data-theme` on `<html>`; the `dark` class
 * is never in React's `className` (a server re-render would wipe a class the browser added for
 * `system`). The inline script below sets it before the first paint and follows OS changes, and
 * the toggle sets it on click.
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

/** Whether `<html>` gets `dark`: always for `dark`, for `system` when the OS prefers dark. */
export function isDarkTheme(theme: Theme, prefersDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && prefersDark);
}

/**
 * Inline in `<head>` on every load: puts `dark` on `<html>` from its `data-theme` before the
 * first paint (the same rule as `isDarkTheme`) and keeps following the OS. Static text, no user
 * input.
 */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia('(prefers-color-scheme: dark)');var a=function(){var t=d.dataset.theme;d.classList.toggle('dark',t==='dark'||(t==='system'&&m.matches))};a();m.addEventListener('change',a)}catch(e){}})();`;
