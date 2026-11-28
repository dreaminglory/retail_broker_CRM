import type { Profile } from "@/domain/profiles/types";

export type MemberRole = "owner" | "manager" | "broker";
export type MemberStatus = "active" | "invited" | "deactivated";

/** Shown in place of a member with no display name. It isn't anyone's actual name. */
export const UNKNOWN_MEMBER_NAME = "Unknown Member";

export interface AgencyMembership {
  id: string;
  user_id: string;
  agency_id: string;
  role: MemberRole;
  status: MemberStatus;
  invited_by: string | null;
  invitation_email: string | null;
  invited_at: string | null;
  invitation_sent_at: string | null;
  joined_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgencyMember extends AgencyMembership {
  profile: Profile | null;
}

/**
 * A member's open work (AD-068): active deals, new or contacted inquiries, active properties and
 * pending tasks. Also what `deactivate_member` returns as moved.
 */
export type OpenWork = { deals: number; inquiries: number; properties: number; tasks: number };

export interface ActiveBroker {
  id: string; // user_id
  display_name: string;
  email: string;
  role: MemberRole;
}
