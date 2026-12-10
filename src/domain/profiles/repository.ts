import { DomainError } from '@/lib/errors';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NotificationKind } from '@/domain/notifications/in-app/types';
import type { Profile, UpdateProfileInput } from './types';

/**
 * Profile repository — database access layer for user profiles.
 * AD-023: Profiles are user-level (no agency_id scoping).
 * RLS ensures any authenticated user can SELECT, only owner can UPDATE.
 */
export class ProfileRepository {
  constructor(private readonly db: SupabaseClient) {}

  /**
   * Get a single profile by user ID.
   */
  async getProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await this.db
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null; // Not found
      throw new DomainError('errors.loadFailed', `Failed to fetch profile: ${error.message}`);
    }
    return data as Profile;
  }

  /**
   * Get multiple profiles by user IDs (batch resolution for timelines).
   * Returns a Map<userId, Profile> for O(1) lookup.
   */
  async getProfilesByIds(userIds: string[]): Promise<Map<string, Profile>> {
    if (userIds.length === 0) return new Map();

    // Deduplicate IDs
    const uniqueIds = [...new Set(userIds)];

    const { data, error } = await this.db
      .from('profiles')
      .select('*')
      .in('id', uniqueIds);

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch profiles: ${error.message}`);

    const map = new Map<string, Profile>();
    (data ?? []).forEach((profile) => {
      map.set((profile as Profile).id, profile as Profile);
    });
    return map;
  }

  /**
   * Update a profile (display_name, avatar_url).
   * RLS ensures only the profile owner can call this.
   */
  async updateProfile(userId: string, input: UpdateProfileInput): Promise<Profile> {
    const { data, error } = await this.db
      .from('profiles')
      .update({
        display_name: input.display_name,
      })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to update profile: ${error.message}`);
    return data as Profile;
  }

  /**
   * Update a user's locale.
   */
  async updateLocale(userId: string, locale: string): Promise<Profile> {
    const { data, error } = await this.db
      .from('profiles')
      .update({ locale })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to update locale: ${error.message}`);
    return data as Profile;
  }

  /**
   * Turn a user's daily digest on or off. RLS lets only the profile owner do this, so another
   * user's id matches no row and `.single()` makes that an error.
   */
  async updateDigestEnabled(userId: string, enabled: boolean): Promise<Profile> {
    const { data, error } = await this.db
      .from('profiles')
      .update({ digest_enabled: enabled })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to update digest setting: ${error.message}`);
    return data as Profile;
  }

  /** Turn a user's Monday weekly report on or off. Same RLS rule as the digest: own row only. */
  async updateWeeklyReportEnabled(userId: string, enabled: boolean): Promise<Profile> {
    const { data, error } = await this.db
      .from('profiles')
      .update({ weekly_report_enabled: enabled })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to update weekly report setting: ${error.message}`);
    return data as Profile;
  }

  /**
   * Turns one in-app notification kind on or off for the signed-in user, in one statement
   * (`set_notification_pref`), so two quick toggles can't overwrite each other.
   */
  async setNotificationPref(kind: NotificationKind, enabled: boolean): Promise<void> {
    const { error } = await this.db.rpc('set_notification_pref', { p_kind: kind, p_enabled: enabled });
    if (error) {
      throw new DomainError(
        error.message.startsWith('errors.') || error.message.startsWith('validation.') ? error.message : 'errors.saveFailed',
        `Failed to update notification settings: ${error.message}`,
      );
    }
  }

  /**
   * Get all profiles for members of a given agency.
   * Joins agency_memberships → profiles to get team members.
   */
  async getAgencyMemberProfiles(agencyId: string): Promise<Profile[]> {
    const { data: memberships, error: memberError } = await this.db
      .from('agency_memberships')
      .select('user_id')
      .eq('agency_id', agencyId)
      .eq('status', 'active');

    if (memberError) throw new DomainError('errors.loadFailed', `Failed to fetch members: ${memberError.message}`);

    const userIds = (memberships ?? []).map((m) => m.user_id as string);
    if (userIds.length === 0) return [];

    const { data, error } = await this.db
      .from('profiles')
      .select('*')
      .in('id', userIds);

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch member profiles: ${error.message}`);
    return (data ?? []) as Profile[];
  }
}
