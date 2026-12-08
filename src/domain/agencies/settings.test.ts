import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServer: vi.fn() }));

const { agencySettingsSchema } = await import('./settings');

describe('agencySettingsSchema timezone', () => {
  it('defaults to Europe/Sofia and keeps a known IANA zone', () => {
    expect(agencySettingsSchema.parse({}).timezone).toBe('Europe/Sofia');
    expect(agencySettingsSchema.parse({ timezone: 'Europe/London' }).timezone).toBe('Europe/London');
  });

  it('refuses a zone that does not exist, so agency-local days never fail', () => {
    expect(agencySettingsSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(agencySettingsSchema.safeParse({ timezone: '' }).success).toBe(false);
  });
});
