import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { AGENCY_LOGO_BUCKET } from '@/lib/agency-logo';
import { isTimeZone } from '@/lib/time/is-time-zone';

/** The bucket's own limits (migration 20261208000007): checked in the form first. */
export const LOGO_MAX_BYTES = 512 * 1024;
export const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
export type LogoType = keyof typeof LOGO_TYPES;

const FILE_NAME = /^[A-Za-z0-9._-]{1,100}$/;

/** The profile as `update_agency_profile` takes it (FR-SET-07); the logo is in the agency's folder. */
export function agencyProfileSchema(agencyId: string) {
  return z.object({
    name: z.string().trim().min(2, 'validation.name_too_short').max(100, 'validation.name_too_long'),
    timezone: z.string().refine(isTimeZone, 'validation.failed'),
    logo_path: z
      .string()
      .refine((path) => {
        const [folder, file, ...rest] = path.split('/');
        return folder === agencyId && rest.length === 0 && !!file && FILE_NAME.test(file) && !path.includes('..');
      }, 'validation.failed')
      .nullable(),
  });
}

export type AgencyProfileInput = z.infer<ReturnType<typeof agencyProfileSchema>>;

/** An i18n key under `SettingsAgency` when the file can't be a logo, else null. */
export function logoFileError(file: { type: string; size: number }): 'logoTooLarge' | 'logoWrongType' | null {
  if (!(file.type in LOGO_TYPES)) return 'logoWrongType';
  if (file.size > LOGO_MAX_BYTES) return 'logoTooLarge';
  return null;
}

/** `<agency id>/<random>.<ext>`: random so the public URL can't be guessed (AD-078). */
export function logoObjectPath(agencyId: string, type: LogoType, random: () => string = () => crypto.randomUUID()): string {
  return `${agencyId}/${random()}.${LOGO_TYPES[type]}`;
}

export type AgencyProfile = { id: string; name: string; timezone: string; logoPath: string | null };

export class AgencyProfileService {
  constructor(private readonly db: SupabaseClient) {}

  async get(agencyId: string): Promise<AgencyProfile> {
    const { data, error } = await this.db.from('agencies').select('id, name, settings, logo_path').eq('id', agencyId).single();
    if (error || !data) throw new DomainError('errors.loadFailed', `Failed to load agency ${agencyId}: ${error?.message}`);
    const timezone = (data.settings as { timezone?: string } | null)?.timezone;
    return {
      id: data.id as string,
      name: data.name as string,
      timezone: timezone && isTimeZone(timezone) ? timezone : 'Europe/Sofia',
      logoPath: (data.logo_path as string | null) ?? null,
    };
  }

  /**
   * Saves through the owner-only RPC, then removes the replaced logo file. A failed removal leaves
   * an orphan file, never a broken profile, so it is logged and not raised.
   */
  async update(agencyId: string, input: AgencyProfileInput): Promise<void> {
    const before = await this.get(agencyId);
    const { error } = await this.db.rpc('update_agency_profile', {
      p_name: input.name,
      p_timezone: input.timezone,
      p_logo_path: input.logo_path,
    });
    if (error) {
      throw new DomainError(error.message.startsWith('errors.') ? error.message : 'errors.saveFailed', `update_agency_profile: ${error.message}`);
    }
    if (before.logoPath && before.logoPath !== input.logo_path) {
      const removed = await this.db.storage.from(AGENCY_LOGO_BUCKET).remove([before.logoPath]);
      if (removed.error) console.error('Failed to remove the replaced agency logo:', removed.error.message);
    }
  }
}
