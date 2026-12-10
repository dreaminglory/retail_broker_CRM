"use server";

import { createSupabaseServer } from "@/lib/supabase/server";
import { ExceptionsRepository } from "@/domain/exceptions/repository";
import type { ExceptionData } from "@/domain/exceptions/repository";
import { ExceptionRulesRepository } from "@/domain/exceptions/rules-repository";
import { buildExceptionsView, type ExceptionFilters, type ExceptionsView } from "@/domain/exceptions/view";
import { ExceptionSnoozeService } from "@/domain/exceptions/snooze-service";
import { snoozeDateError, snoozeSchema } from "@/domain/exceptions/validation";
import { agencyDateKey } from "@/lib/time/agency-day";
import { buildTrend, ExceptionTrendRepository, trendStart, type Trend } from "@/domain/exceptions/trend";
import { DomainError } from "@/lib/errors";

import { getAgencySettings } from "@/domain/agencies/settings";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CONFIG_ROLES, getAuthContext, requireRole, toActionError, type ActionResult } from "@/lib/actions";
import { OpportunityService } from "@/domain/opportunities/service";
import { PropertyService } from "@/domain/properties/service";
import { TaskService } from "@/domain/tasks/service";

/**
 * The Exceptions page under its filters (`?kind=`, `?mine=1`, `?broker=`, spec rules 14-16): `view.data`
 * holds the rows to show, `data` the whole agency's. Requires manager/owner role.
 */
export async function getExceptionDataAction(
  filters: Pick<ExceptionFilters, "kind" | "mine" | "broker"> = {},
): Promise<{ data: ExceptionData; view: ExceptionsView; today: string; trend: Trend } | null> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("agency_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!membership || !["owner", "manager"].includes(membership.role)) {
    return null; // Unauthorized
  }

  // The agency's rules (AD-070) decide what each section holds and how it shows; snoozes
  // (AD-071) move deal rows to their section's "Отложени" list. One `now` for all of it.
  const now = new Date();
  const [settings, rules, snoozes] = await Promise.all([
    getAgencySettings(membership.agency_id),
    new ExceptionRulesRepository(supabase).resolve(membership.agency_id),
    new ExceptionSnoozeService(supabase).listActive(membership.agency_id, now),
  ]);
  const data = await new ExceptionsRepository(supabase).getDashboardData(membership.agency_id, settings.timezone, rules, now);
  const view = buildExceptionsView(data, rules, snoozes, now, { ...filters, userId: user.id });
  // The trend follows "Само моите" and the panel row the view accepted; read with the caller's own client.
  const today = agencyDateKey(settings.timezone, now);
  const snapshotRows = await new ExceptionTrendRepository(supabase).rowsSince(membership.agency_id, trendStart(today));
  const trend = buildTrend(snapshotRows, today, { broker: filters.mine ? user.id : view.broker });
  return { data, view, today, trend };
}

const reassignSchema = z.object({ id: z.string().uuid(), assignedTo: z.string().uuid() });

/**
 * "Owner deactivated" (spec data-history rule 12): give a deal to an active member. Its pending
 * tasks of the deactivated owner follow (trigger, AD-068). Owners and managers, as the page.
 */
export async function reassignDealAction(id: string, assignedTo: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = reassignSchema.safeParse({ id, assignedTo });
    if (!parsed.success) return toActionError(parsed.error);

    await new OpportunityService(ctx.supabase).reassign(parsed.data.id, ctx.agencyId, parsed.data.assignedTo);
    revalidatePath('/exceptions');
    revalidatePath(`/opportunities/${parsed.data.id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/** As reassignDealAction, for a left-behind task that moves with no listed row. */
export async function reassignTaskAction(id: string, assignedTo: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = reassignSchema.safeParse({ id, assignedTo });
    if (!parsed.success) return toActionError(parsed.error);

    const { timezone } = await getAgencySettings(ctx.agencyId);
    const task = await new TaskService(ctx.supabase, { timezone }).reassign(parsed.data.id, ctx.agencyId, parsed.data.assignedTo);
    revalidatePath('/exceptions');
    revalidatePath('/today');
    if (task.opportunity_id) revalidatePath(`/opportunities/${task.opportunity_id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/** As reassignDealAction, for a property. */
export async function reassignPropertyAction(id: string, assignedTo: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = reassignSchema.safeParse({ id, assignedTo });
    if (!parsed.success) return toActionError(parsed.error);

    await new PropertyService(ctx.supabase).reassign(parsed.data.id, ctx.agencyId, parsed.data.assignedTo);
    revalidatePath('/exceptions');
    revalidatePath(`/properties/${parsed.data.id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/**
 * "Отложи до" (spec rule 17, AD-071): snooze a deal item until the agency midnight starting the
 * chosen date, tomorrow to 31 days ahead. Owners and managers, as the page.
 */
export async function snoozeExceptionAction(input: {
  opportunityId: string;
  ruleKey: string;
  date: string;
  reason?: string;
}): Promise<ActionResult<string>> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = snoozeSchema.safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);

    const { timezone } = await getAgencySettings(ctx.agencyId);
    const dateError = snoozeDateError(parsed.data.date, agencyDateKey(timezone));
    if (dateError) throw new DomainError(dateError);

    const id = await new ExceptionSnoozeService(ctx.supabase).snooze(parsed.data, timezone);
    revalidatePath('/exceptions');
    return { success: true, data: id };
  } catch (error) { return toActionError(error); }
}

const snoozeIdSchema = z.string().uuid();

/** "Върни сега": the item is back on Exceptions at once. */
export async function endSnoozeAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = snoozeIdSchema.safeParse(id);
    if (!parsed.success) return toActionError(parsed.error);

    await new ExceptionSnoozeService(ctx.supabase).end(parsed.data);
    revalidatePath('/exceptions');
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}
