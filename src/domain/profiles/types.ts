/**
 * Profile domain types.
 * AD-023: User Profiles — synced from auth.users via database trigger.
 * Profiles are user-level (no agency_id) because identity transcends tenants.
 */

export interface Profile {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  locale: string;
  digest_enabled: boolean;
  /** Monday weekly owner report email; only owners and managers get it (manager-insight). */
  weekly_report_enabled: boolean;
  /** In-app notification kinds turned off (`kind: false`); a missing key means on (AD-076). */
  notification_prefs: Partial<Record<'inquiry_assigned' | 'deal_assigned' | 'task_assigned' | 'property_assigned', boolean>>;
  created_at: string;
  updated_at: string;
}

export interface UpdateProfileInput {
  display_name: string;
}
