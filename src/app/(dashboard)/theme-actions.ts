"use server";

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { THEME_COOKIE, THEME_COOKIE_MAX_AGE, THEMES } from '@/lib/theme';
import { toActionError, type ActionResult } from '@/lib/actions';

/**
 * Stores the theme for this browser (AD-079). Not tied to the user: like `NEXT_LOCALE`, a cookie
 * the root layout reads, so it needs no session.
 */
export async function setThemeAction(theme: string): Promise<ActionResult> {
  const parsed = z.enum(THEMES).safeParse(theme);
  if (!parsed.success) return toActionError(parsed.error);
  try {
    const store = await cookies();
    store.set(THEME_COOKIE, parsed.data, { path: '/', maxAge: THEME_COOKIE_MAX_AGE, sameSite: 'lax' });
    revalidatePath('/', 'layout');
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
