/**
 * Loads the Today Screen for a signed-in member. Throws on query errors, so
 * the page's error boundary shows them; Server Actions wrap it in ActionResult.
 */

import { z } from 'zod';
import type { AuthContext } from '@/lib/actions';
import { hasRole, MANAGER_ROLES } from '@/lib/roles';
import { TaskService } from "@/domain/tasks/service";
import type { Task } from "@/domain/tasks/types";
import type { AtRiskOpportunity } from "@/domain/tasks/repository";
import { InquiryService } from "@/domain/inquiries/service";
import type { Inquiry } from "@/domain/inquiries/types";
import { getAgencySettings } from "@/domain/agencies/settings";
import { agencyDateKey, parseAgencyDay, weekWindow } from "@/lib/time/agency-day";
import { OpportunityRepository } from "@/domain/opportunities/repository";
import { ExceptionRulesRepository } from "@/domain/exceptions/rules-repository";
import { pickMostImportant, type MostImportant } from "@/domain/tasks/most-important";

const uuid = z.string().uuid();

export type TodayScope = "mine" | "agency";

export type TodayScreenData = {
  scope: TodayScope;
  /** `?broker=` in Agency scope (owner/manager): the member whose work is shown; null = everyone. */
  broker: string | null;
  /** The agency's timezone, for the UI's Intl formatting. */
  timeZone: string;
  overdue: Task[];
  dueToday: Task[];
  upcoming: Task[];
  atRisk: AtRiskOpportunity[];
  newInquiries: Inquiry[];
  /** The week strip (spec work-views rule 9): agency dates as `YYYY-MM-DD`. */
  week: {
    today: string;
    selected: string;
    days: { date: string; count: number }[];
    prev: string | null;
    next: string;
  };
  /** The tasks of a future day picked on the strip, in place of Днес; null on today. */
  dayTasks: Task[] | null;
  /** "Най-важно сега" (rule 7): mine, on today only; null in Agency scope or when nothing waits. */
  mostImportant: MostImportant<Inquiry, Task> | null;
};

/** Owners and managers can switch Today to the whole agency (AD-044). */
export function canSwitchTodayScope(role: string): boolean {
  return hasRole(role, MANAGER_ROLES);
}

/**
 * AD-044: brokers see their own work. Owners and managers see their own by
 * default and everyone's with `scope = 'agency'`.
 */
export async function loadTodayScreenData(
  { supabase, userId, agencyId, role }: AuthContext,
  requested?: string,
  requestedDay?: string,
  requestedBroker?: string
): Promise<TodayScreenData> {
  const scope: TodayScope = requested === "agency" && canSwitchTodayScope(role) ? "agency" : "mine";
  // Табло's workload rows open Agency scope for one member; a malformed id is everyone.
  const broker = scope === "agency" && uuid.safeParse(requestedBroker).success ? (requestedBroker as string) : null;
  const assignedTo = scope === "mine" ? userId : (broker ?? undefined);

  const { timezone } = await getAgencySettings(agencyId);
  const taskService = new TaskService(supabase, { timezone });
  const inquiryService = new InquiryService(supabase);

  // An invalid or past `?day=` is today; the strip shows the seven days holding it.
  const today = agencyDateKey(timezone);
  const selected = parseAgencyDay(requestedDay, today);
  const { days, prev, next } = weekWindow(selected, today);

  const [tasks, atRisk, newInquiries, counts, dayTasks] = await Promise.all([
    taskService.listToday(agencyId, assignedTo),
    taskService.listAtRisk(agencyId, assignedTo),
    inquiryService.list(agencyId, { status: "new", assignedTo }),
    taskService.listWeek(agencyId, days[0], assignedTo),
    selected === today ? null : taskService.listDay(agencyId, selected, assignedTo),
  ]);

  // A personal aid: not in Agency scope, not on a picked future day.
  let mostImportant: MostImportant<Inquiry, Task> | null = null;
  if (scope === "mine" && selected === today) {
    const candidates = [...tasks.overdue, ...tasks.dueToday];
    const dealIds = candidates.map((task) => task.opportunity_id).filter((id): id is string => !!id);
    const [dealTemperature, rules] = await Promise.all([
      dealIds.length ? new OpportunityRepository(supabase).findTemperatures(dealIds, agencyId) : {},
      new ExceptionRulesRepository(supabase).resolve(agencyId),
    ]);
    mostImportant = pickMostImportant({
      userId,
      newInquiries,
      overdue: tasks.overdue,
      dueToday: tasks.dueToday,
      dealTemperature,
      // The agency's "Unassigned inquiry" rule, saved or default (AD-070).
      thresholdMinutes: rules.unassigned_inquiry.threshold,
      now: new Date(),
    });
  }

  return {
    scope,
    broker,
    timeZone: timezone,
    ...tasks,
    atRisk,
    newInquiries,
    week: { today, selected, days: counts, prev, next },
    dayTasks,
    mostImportant,
  };
}
