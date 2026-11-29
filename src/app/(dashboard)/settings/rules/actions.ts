"use server";

import { revalidatePath } from "next/cache";
import { ExceptionRulesRepository } from "@/domain/exceptions/rules-repository";
import { exceptionRulesSchema } from "@/domain/exceptions/validation";
import { CONFIG_ROLES, getAuthContext, requireRole, toActionError, type ActionResult } from "@/lib/actions";

/**
 * "Запази промените" on Правила и изключения (spec rule 19, AD-070): all five rules in one
 * upsert, owners and managers only. Takes effect on the next load of every page that reads a rule
 * (rule 20): Exceptions, the inquiry desk's target, and Today's "Най-важно сега" threshold.
 */
export async function saveExceptionRulesAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const parsed = exceptionRulesSchema.safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);

    await new ExceptionRulesRepository(ctx.supabase).saveAll(ctx.agencyId, ctx.userId, parsed.data);
    for (const path of ["/settings/rules", "/exceptions", "/inquiries", "/today"]) revalidatePath(path);
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
