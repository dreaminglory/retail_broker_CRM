import { DomainError } from '@/lib/errors';
import type { SupabaseClient } from "@supabase/supabase-js";
import { UNKNOWN_MEMBER_NAME, type AgencyMember, type AgencyMembership, type MemberRole, type MemberStatus, type OpenWork } from "./types";
import { ProfileRepository } from "../profiles/repository";

export class MemberRepository {
  private readonly profileRepo: ProfileRepository;

  constructor(private readonly db: SupabaseClient) {
    this.profileRepo = new ProfileRepository(db);
  }

  /**
   * Gets all agency members (memberships joined with profiles) for the given agency.
   */
  async getAgencyMembers(agencyId: string): Promise<AgencyMember[]> {
    const { data: memberships, error } = await this.db
      .from("agency_memberships")
      .select("*")
      .eq("agency_id", agencyId)
      .order("created_at", { ascending: true });

    if (error) {
      throw new DomainError('errors.loadFailed', `Failed to fetch agency members: ${error.message}`);
    }

    if (!memberships || memberships.length === 0) {
      return [];
    }

    const userIds = memberships.map((m) => m.user_id).filter(Boolean) as string[];
    const profilesMap = await this.profileRepo.getProfilesByIds(userIds);

    return (memberships as AgencyMembership[]).map((m) => ({
      ...m,
      profile: m.user_id ? profilesMap.get(m.user_id) ?? null : null,
    }));
  }

  /**
   * Updates a member's role.
   */
  async updateMemberRole(membershipId: string, role: MemberRole): Promise<void> {
    const { error } = await this.db
      .from("agency_memberships")
      .update({ role })
      .eq("id", membershipId);

    if (error) {
      throw new DomainError('errors.saveFailed', `Failed to update member role: ${error.message}`);
    }
  }

  /**
   * Updates a member's status (e.g. deactivation, reactivation).
   */
  async updateMemberStatus(membershipId: string, status: MemberStatus): Promise<void> {
    const { error } = await this.db
      .from("agency_memberships")
      .update({ status })
      .eq("id", membershipId);

    if (error) {
      throw new DomainError('errors.saveFailed', `Failed to update member status: ${error.message}`);
    }
  }

  /**
   * Gets a single membership by ID
   */
  async getMembership(membershipId: string): Promise<AgencyMembership | null> {
    const { data, error } = await this.db
      .from("agency_memberships")
      .select("*")
      .eq("id", membershipId)
      .single();

    if (error) {
      if (error.code === "PGRST116") return null;
      throw new DomainError('errors.loadFailed', `Failed to fetch membership: ${error.message}`);
    }

    return data as AgencyMembership;
  }

  /**
   * Creates an invitation membership.
   */
  async createInvitation(
    agencyId: string,
    email: string,
    role: MemberRole,
    userId: string,
    invitedBy: string
  ): Promise<AgencyMembership> {
    const sentAt = new Date().toISOString();
    const { data, error } = await this.db
      .from("agency_memberships")
      .insert({
        agency_id: agencyId,
        user_id: userId,
        role: role,
        status: "invited",
        invitation_email: email.toLowerCase(),
        invited_by: invitedBy,
        invited_at: sentAt,
        invitation_sent_at: sentAt,
      })
      .select()
      .single();

    if (error) {
      throw new DomainError('errors.saveFailed', `Failed to create invitation: ${error.message}`);
    }

    return data as AgencyMembership;
  }

  /**
   * Deletes an invitation membership.
   */
  async deleteInvitation(membershipId: string): Promise<void> {
    const { error } = await this.db
      .from("agency_memberships")
      .delete()
      .eq("id", membershipId)
      .eq("status", "invited");

    if (error) {
      throw new DomainError('errors.saveFailed', `Failed to cancel invitation: ${error.message}`);
    }
  }

  /**
   * Names of the given users who are deactivated in the agency, by user id (spec data-history
   * rule 13): a record they still own shows "Name · deactivated" instead of a blank. Anyone else
   * (active, never a member, another agency) is left out.
   */
  async getDeactivatedNames(agencyId: string, userIds: (string | null)[]): Promise<Record<string, string>> {
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return {};

    const { data, error } = await this.db
      .from("agency_memberships")
      .select("user_id")
      .eq("agency_id", agencyId)
      .eq("status", "deactivated")
      .in("user_id", ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch deactivated members: ${error.message}`);

    const deactivated = (data ?? []).map((m) => m.user_id as string);
    const profiles = await this.profileRepo.getProfilesByIds(deactivated);
    return Object.fromEntries(
      deactivated.map((id) => {
        const profile = profiles.get(id);
        return [id, profile?.display_name || profile?.email || UNKNOWN_MEMBER_NAME];
      }),
    );
  }

  /** Counts of the member's open work (AD-068), the same filters `deactivate_member` moves. */
  async countOpenWork(agencyId: string, userId: string): Promise<OpenWork> {
    const count = async (table: string, statuses: string[]) => {
      const { count: n, error } = await this.db
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("agency_id", agencyId)
        .eq("assigned_to", userId)
        .in("status", statuses);
      if (error) throw new DomainError('errors.loadFailed', `Failed to count open ${table}: ${error.message}`);
      return n ?? 0;
    };

    const [deals, inquiries, properties, tasks] = await Promise.all([
      count("opportunities", ["active"]),
      count("inquiries", ["new", "contacted"]),
      count("properties", ["active"]),
      count("tasks", ["pending"]),
    ]);
    return { deals, inquiries, properties, tasks };
  }

  async isActiveMember(agencyId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("agency_memberships")
      .select("user_id")
      .eq("agency_id", agencyId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();

    if (error) {
      throw new DomainError('errors.loadFailed', `Failed to check membership: ${error.message}`);
    }

    return data !== null;
  }

  /**
   * Gets all active brokers (including managers/owners who act as brokers)
   * for the given agency, mapped to a simplified interface for dropdowns.
   */
  async getActiveBrokers(agencyId: string): Promise<{ id: string; display_name: string; email: string; role: MemberRole }[]> {
    const { data: memberships, error } = await this.db
      .from("agency_memberships")
      .select("*")
      .eq("agency_id", agencyId)
      .eq("status", "active");

    if (error) {
      throw new DomainError('errors.loadFailed', `Failed to fetch active brokers: ${error.message}`);
    }

    if (!memberships || memberships.length === 0) {
      return [];
    }

    const userIds = memberships.map((m) => m.user_id).filter(Boolean) as string[];
    const profilesMap = await this.profileRepo.getProfilesByIds(userIds);

    const brokers = (memberships as AgencyMembership[]).map((m) => {
      const profile = m.user_id ? profilesMap.get(m.user_id) : null;
      return {
        id: m.user_id,
        display_name: profile?.display_name || UNKNOWN_MEMBER_NAME,
        email: profile?.email || "",
        role: m.role,
      };
    });

    return brokers.sort((a, b) => a.display_name.localeCompare(b.display_name));
  }
}
