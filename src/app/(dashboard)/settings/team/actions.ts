"use server";

import { revalidatePath } from "next/cache";
import { MemberService } from "@/domain/members/service";
import { getAuthContext, requireRole, toActionError, type ActionResult } from '@/lib/actions';
import type { OpenWork } from "@/domain/members/types";
import {
  updateMemberRoleSchema,
  deactivateMemberSchema,
  reactivateMemberSchema,
  inviteMemberSchema,
  resendInvitationSchema,
} from "@/domain/members/validation";
import { DomainError } from "@/lib/errors";
import { getAgencySettings } from "@/domain/agencies/settings";

export async function updateMemberRole(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();

    const rawData = {
      membershipId: formData.get("membershipId") as string,
      role: formData.get("role") as string,
    };

    const parsed = updateMemberRoleSchema.safeParse(rawData);
    if (!parsed.success) return toActionError(parsed.error);

    const memberService = new MemberService(ctx.supabase);
    await memberService.updateMemberRole(parsed.data.membershipId, parsed.data.role, ctx.userId);
    revalidatePath("/settings/team");
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/** The member's open work, shown in the deactivate dialog (spec data-history rule 9). Owner only. */
export async function getMemberOpenWork(membershipId: string): Promise<ActionResult<OpenWork>> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, ["owner"]);
    const parsed = reactivateMemberSchema.safeParse({ membershipId });
    if (!parsed.success) return toActionError(parsed.error);

    const work = await new MemberService(ctx.supabase).getOpenWorkForMembership(ctx.agencyId, parsed.data.membershipId);
    return { success: true, data: work };
  } catch (error) { return toActionError(error); }
}

/**
 * Deactivates a member and hands their open work to `handToUserId` (empty: keep it with them),
 * in one transaction (AD-068). Owner only (FR-TEM-03). No assignment emails: the receiver's
 * next digest lists the work (spec rule 14).
 */
export async function deactivateMember(formData: FormData): Promise<ActionResult<OpenWork>> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, ["owner"]);

    const rawData = {
      membershipId: formData.get("membershipId") as string,
      handToUserId: formData.get("handToUserId"),
    };

    const parsed = deactivateMemberSchema.safeParse(rawData);
    if (!parsed.success) return toActionError(parsed.error);

    const memberService = new MemberService(ctx.supabase);
    const moved = await memberService.deactivateMember(parsed.data.membershipId, parsed.data.handToUserId);
    revalidatePath("/settings/team");
    return { success: true, data: moved };
  } catch (error) { return toActionError(error); }
}

export async function reactivateMember(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();

    const rawData = {
      membershipId: formData.get("membershipId") as string,
    };

    const parsed = reactivateMemberSchema.safeParse(rawData);
    if (!parsed.success) return toActionError(parsed.error);

    const memberService = new MemberService(ctx.supabase);
    await memberService.reactivateMember(parsed.data.membershipId);
    revalidatePath("/settings/team");
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function inviteMember(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();

    const email = formData.get("email") as string;
    const role = formData.get("role") as string;

    if (!email || !role) {
      return toActionError(new DomainError("validation.required"));
    }

    const parsed = inviteMemberSchema.safeParse({ email, role });
    if (!parsed.success) return toActionError(parsed.error);

    const memberService = new MemberService(ctx.supabase);
    await memberService.inviteMember(ctx, parsed.data.email, parsed.data.role);
    revalidatePath("/settings/team");
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function cancelInvitation(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();

    const membershipId = formData.get("membershipId") as string;
    if (!membershipId) {
      return toActionError(new DomainError("validation.required"));
    }

    const memberService = new MemberService(ctx.supabase);
    await memberService.cancelInvitation(ctx, membershipId);
    
    revalidatePath("/settings/team");
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function resendInvitation(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();

    const parsed = resendInvitationSchema.safeParse({ membershipId: formData.get("membershipId") });
    if (!parsed.success) return toActionError(parsed.error);

    const { timezone } = await getAgencySettings(ctx.agencyId);
    await new MemberService(ctx.supabase).resendInvitation(ctx, parsed.data.membershipId, timezone);

    revalidatePath("/settings/team");
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}
