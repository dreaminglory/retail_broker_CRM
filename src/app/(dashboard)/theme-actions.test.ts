import { beforeEach, describe, expect, it, vi } from 'vitest';

const set = vi.fn();
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));

const { setThemeAction } = await import('./theme-actions');

describe('setThemeAction (FR-SHL-03, AD-079)', () => {
  beforeEach(() => set.mockReset());

  it('writes the theme cookie for a year, SameSite=Lax', async () => {
    const result = await setThemeAction('dark');
    expect(result).toEqual({ success: true, data: undefined });
    expect(set).toHaveBeenCalledWith('theme', 'dark', { path: '/', maxAge: 31_536_000, sameSite: 'lax' });
  });

  it('refuses anything but light, dark or system', async () => {
    const result = await setThemeAction('blue');
    expect(result.success).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });
});
