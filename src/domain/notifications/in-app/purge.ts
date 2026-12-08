import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';

const KEEP_DAYS = 90;

/**
 * Deletes read bell rows older than 90 days, every agency in one statement (AD-076). Runs with
 * the service role from the daily-digest cron (AD-042); unread rows stay however old.
 */
export async function purgeReadNotifications(admin: SupabaseClient, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  const { count, error } = await admin
    .from('notifications')
    .delete({ count: 'exact' })
    .not('read_at', 'is', null)
    .lt('created_at', cutoff);
  if (error) throw new DomainError('errors.saveFailed', `Failed to purge notifications: ${error.message}`);
  return count ?? 0;
}
