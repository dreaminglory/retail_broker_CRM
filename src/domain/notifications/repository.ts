import type { SupabaseClient } from '@supabase/supabase-js';
import { agencySettingsSchema } from '@/domain/agencies/settings';
import type { MemberRole } from '@/domain/members/types';
import { DomainError } from '@/lib/errors';
import { ExceptionsRepository } from '@/domain/exceptions/repository';
import { ExceptionRulesRepository } from '@/domain/exceptions/rules-repository';
import { ExceptionSnoozeService } from '@/domain/exceptions/snooze-service';
import { buildExceptionsView } from '@/domain/exceptions/view';
import { topExceptionRules, type ExceptionSummary, type ReportedWeek, type WeeklyReportData } from './weekly-report';
import type {
  DeliveryStatus,
  DigestInquiryInput,
  DigestRecipient,
  DigestTaskInput,
  NotificationKind,
  NotificationLocale,
} from './types';

/** PostgREST returns at most 1,000 rows a request, so larger sets are read page by page. */
const PAGE_SIZE = 1000;

type Page<Row> = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

async function fetchAll<Row>(label: string, page: (from: number, to: number) => Page<Row>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load ${label}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

export type AgencyToNotify = { id: string; timezone: string; name?: string; logoPath?: string | null };

export type Claim = { kind: NotificationKind; periodKey: string; entityId?: string | null };

export type Settlement = { status: Exclude<DeliveryStatus, 'pending'>; providerId?: string | null; error?: string | null };

/**
 * Database access for notifications (AD-042). It takes the service-role client, which bypasses
 * RLS, so every query filters by `agency_id` itself.
 */
export class NotificationRepository {
  constructor(private readonly db: SupabaseClient) {}

  async listAgencies(): Promise<AgencyToNotify[]> {
    const rows = await fetchAll<{ id: string; name: string; settings: unknown; logo_path: string | null }>('agencies', (from, to) =>
      this.db.from('agencies').select('id, name, settings, logo_path').order('id').range(from, to),
    );
    return rows.map((row) => ({ id: row.id, timezone: parseTimezone(row.settings), name: row.name, logoPath: row.logo_path }));
  }

  /** Reads the agency's timezone without a user session, which `getAgencySettings` needs. */
  async getTimezone(agencyId: string): Promise<string> {
    const { data, error } = await this.db.from('agencies').select('settings').eq('id', agencyId).single();
    if (error) throw new DomainError('errors.loadFailed', `Failed to load agency ${agencyId}: ${error.message}`);
    return parseTimezone(data.settings);
  }

  /** Active members whose daily digest is on. */
  async getDigestRecipients(agencyId: string): Promise<DigestRecipient[]> {
    return this.recipientsWith(agencyId, 'digest_enabled');
  }

  /** Active owners and managers whose weekly report is on (AD-087); never brokers. */
  async getWeeklyReportRecipients(agencyId: string): Promise<DigestRecipient[]> {
    return this.recipientsWith(agencyId, 'weekly_report_enabled', ['owner', 'manager']);
  }

  /** One week's figures and the week before, for this agency only (`weekly_report_data`, service role). */
  async getWeeklyReportData(agencyId: string, week: ReportedWeek): Promise<WeeklyReportData> {
    const { data, error } = await this.db.rpc('weekly_report_data', {
      p_agency: agencyId,
      p_from: week.from,
      p_to: week.to,
      p_prev_from: week.prevFrom,
      p_prev_to: week.prevTo,
    });
    if (error) throw new DomainError('errors.loadFailed', `Failed to load the weekly report: ${error.message}`);
    return data as WeeklyReportData;
  }

  /**
   * The Exceptions page's open count now and its three fullest rules, under the agency's rules
   * and snoozes, as an owner sees the page with no filter. Every query filters by the agency.
   */
  async getExceptionSummary(agencyId: string, timezone: string, now: Date): Promise<ExceptionSummary> {
    const [rules, snoozes] = await Promise.all([
      new ExceptionRulesRepository(this.db).resolve(agencyId),
      new ExceptionSnoozeService(this.db).listActive(agencyId, now),
    ]);
    const data = await new ExceptionsRepository(this.db).getDashboardData(agencyId, timezone, rules, now);
    const view = buildExceptionsView(data, rules, snoozes, now);
    return { open: view.tiles.open, topRules: topExceptionRules(view.sections) };
  }

  private async recipientsWith(
    agencyId: string,
    flag: 'digest_enabled' | 'weekly_report_enabled',
    roles?: readonly MemberRole[],
  ): Promise<DigestRecipient[]> {
    let query = this.db
      .from('agency_memberships')
      .select('user_id, role')
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .not('user_id', 'is', null);
    if (roles) query = query.in('role', [...roles]);
    const { data: memberships, error } = await query;
    if (error) throw new DomainError('errors.loadFailed', `Failed to load members: ${error.message}`);
    if (!memberships || memberships.length === 0) return [];

    const roleOf = new Map<string, MemberRole>(memberships.map((m) => [m.user_id as string, m.role as MemberRole]));
    const { data: profiles, error: profileError } = await this.db
      .from('profiles')
      .select('id, email, display_name, locale')
      .in('id', [...roleOf.keys()])
      .eq(flag, true);
    if (profileError) throw new DomainError('errors.loadFailed', `Failed to load profiles: ${profileError.message}`);

    return (profiles ?? [])
      .filter((profile) => profile.email)
      .map((profile) => toRecipient(profile, roleOf.get(profile.id as string)!))
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  /** The member to email about an assignment, whatever their digest setting. Null unless they're active in this agency. */
  async getActiveRecipient(agencyId: string, userId: string): Promise<DigestRecipient | null> {
    const { data: membership, error } = await this.db
      .from('agency_memberships')
      .select('role')
      .eq('agency_id', agencyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to load member: ${error.message}`);
    if (!membership) return null;

    const { data: profile, error: profileError } = await this.db
      .from('profiles')
      .select('id, email, display_name, locale')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) throw new DomainError('errors.loadFailed', `Failed to load profile: ${profileError.message}`);
    return profile?.email ? toRecipient(profile, membership.role as MemberRole) : null;
  }

  /** Every assigned pending task due before `dueBefore` (agency midnight), overdue ones included. */
  async getTasksDueBefore(agencyId: string, dueBefore: string): Promise<DigestTaskInput[]> {
    const rows = await fetchAll<{ id: string; title: string; due_at: string; assigned_to: string }>('tasks', (from, to) =>
      this.db
        .from('tasks')
        .select('id, title, due_at, assigned_to')
        .eq('agency_id', agencyId)
        .eq('status', 'pending')
        .not('assigned_to', 'is', null)
        .not('due_at', 'is', null)
        .lt('due_at', dueBefore)
        .order('due_at')
        .order('id')
        .range(from, to),
    );
    return rows.map((row) => ({ id: row.id, title: row.title, dueAt: row.due_at, assignedTo: row.assigned_to }));
  }

  /** Every `new` inquiry. The unassigned ones feed the owner and manager counts. */
  async getNewInquiries(agencyId: string): Promise<DigestInquiryInput[]> {
    const rows = await fetchAll<{ id: string; caller_name: string | null; received_at: string; assigned_to: string | null }>(
      'inquiries',
      (from, to) =>
        this.db
          .from('inquiries')
          .select('id, caller_name, received_at, assigned_to')
          .eq('agency_id', agencyId)
          .eq('status', 'new')
          .order('received_at')
          .order('id')
          .range(from, to),
    );
    return rows.map((row) => ({
      id: row.id,
      callerName: row.caller_name,
      receivedAt: row.received_at,
      assignedTo: row.assigned_to,
    }));
  }

  /** How many `new` inquiries an import gave each assignee, as the import preview counts them. */
  async getImportAssigneeCounts(agencyId: string, jobId: string): Promise<Map<string, number>> {
    const rows = await fetchAll<{ assigned_to: string }>('imported inquiries', (from, to) =>
      this.db
        .from('inquiries')
        .select('assigned_to')
        .eq('agency_id', agencyId)
        .eq('import_job_id', jobId)
        .eq('status', 'new')
        .not('assigned_to', 'is', null)
        .order('id')
        .range(from, to),
    );
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.assigned_to, (counts.get(row.assigned_to) ?? 0) + 1);
    return counts;
  }

  /**
   * Takes the right to send this email (AD-051). Returns the delivery id when this caller won,
   * or null when a `sent` or `pending` row already holds the key. A `failed` or `skipped` row
   * is taken over in one conditional update, so two runs can't both win it.
   */
  async claim(agencyId: string, userId: string, { kind, periodKey, entityId }: Claim): Promise<string | null> {
    const { data: inserted, error } = await this.db
      .from('notification_deliveries')
      .upsert(
        { agency_id: agencyId, user_id: userId, kind, period_key: periodKey, entity_id: entityId ?? null, status: 'pending' },
        { onConflict: 'user_id,kind,period_key', ignoreDuplicates: true },
      )
      .select('id');
    if (error) throw new DomainError('errors.saveFailed', `Failed to claim delivery: ${error.message}`);
    if (inserted && inserted.length > 0) return inserted[0].id as string;

    const { data: retaken, error: retakeError } = await this.db
      .from('notification_deliveries')
      .update({ status: 'pending', error: null, provider_id: null })
      .eq('agency_id', agencyId)
      .eq('user_id', userId)
      .eq('kind', kind)
      .eq('period_key', periodKey)
      .in('status', ['failed', 'skipped'])
      .select('id');
    if (retakeError) throw new DomainError('errors.saveFailed', `Failed to retake delivery: ${retakeError.message}`);
    return retaken && retaken.length > 0 ? (retaken[0].id as string) : null;
  }

  async settle(agencyId: string, deliveryId: string, { status, providerId, error }: Settlement): Promise<void> {
    const { error: updateError } = await this.db
      .from('notification_deliveries')
      .update({ status, provider_id: providerId ?? null, error: error ?? null })
      .eq('agency_id', agencyId)
      .eq('id', deliveryId);
    if (updateError) throw new DomainError('errors.saveFailed', `Failed to record delivery: ${updateError.message}`);
  }
}

type ProfileRow = { id: unknown; email: unknown; display_name: unknown; locale: unknown };

function toRecipient(profile: ProfileRow, role: MemberRole): DigestRecipient {
  return {
    userId: profile.id as string,
    email: profile.email as string,
    name: (profile.display_name as string | null)?.trim() || (profile.email as string).split('@')[0],
    locale: (profile.locale === 'en' ? 'en' : 'bg') as NotificationLocale,
    role,
  };
}

function parseTimezone(settings: unknown): string {
  const parsed = agencySettingsSchema.safeParse(settings);
  return (parsed.success ? parsed.data : agencySettingsSchema.parse({})).timezone;
}
