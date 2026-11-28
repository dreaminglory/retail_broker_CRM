import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import type { ActiveBroker, AgencyMember } from "@/domain/members/types";
import { RoleBadge } from "./role-badge";
import { MemberActions } from "./member-actions";
import { ResendInvitationButton } from "./resend-invitation-button";
import { format } from "date-fns";
import { useTranslations, useFormatter } from "next-intl";

interface MemberListProps {
  members: AgencyMember[];
  currentUserId: string;
  currentUserRole: string;
}

export function MemberList({ members, currentUserId, currentUserRole }: MemberListProps) {
  const t = useTranslations("SettingsTeam");
  const formatLoc = useFormatter();
  const canManage = currentUserRole === "owner";
  // Whoever may invite a role may resend that invitation: owners any role, managers brokers.
  const canResend = (member: AgencyMember) =>
    member.status === "invited" && (currentUserRole === "owner" || (currentUserRole === "manager" && member.role === "broker"));
  const showActionsColumn = canManage || currentUserRole === "manager";
  const nameOf = (member: AgencyMember) =>
    member.profile?.display_name || member.profile?.email || member.invitation_email || t("unknown");
  // Who can take a leaver's work: the active members (each row leaves its own member out).
  const activeMembers: ActiveBroker[] = members
    .filter((member) => member.status === "active")
    .map((member) => ({ id: member.user_id, display_name: nameOf(member), email: member.profile?.email ?? "", role: member.role }));

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("columns.member")}</TableHead>
            <TableHead>{t("columns.role")}</TableHead>
            <TableHead>{t("columns.status")}</TableHead>
            <TableHead>{t("columns.joined")}</TableHead>
            {showActionsColumn && <TableHead className="w-[50px]"></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            const isSelf = member.user_id === currentUserId;
            const displayName = nameOf(member);
            const email = member.profile?.email || member.invitation_email || t("noEmail");
            const initials = displayName.substring(0, 2).toUpperCase();

            return (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={member.profile?.avatar_url || ""} />
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="font-medium">
                        {displayName} {isSelf && <span className="text-muted-foreground font-normal">{t("you")}</span>}
                      </span>
                      <span className="text-xs text-muted-foreground">{email}</span>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <RoleBadge role={member.role} />
                </TableCell>
                <TableCell>
                  {member.status === "active" ? (
                    <Badge variant="outline" className="bg-success-soft text-success hover:bg-success-soft border-success/30">{t("status.active")}</Badge>
                  ) : member.status === "invited" ? (
                    <Badge variant="outline" className="bg-warning-soft text-warning-ink hover:bg-warning-soft border-warning/30">{t("status.invited")}</Badge>
                  ) : (
                    <Badge variant="outline" className="bg-muted text-muted-foreground hover:bg-muted border-border">{t("status.deactivated")}</Badge>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {member.joined_at ? formatLoc.dateTime(new Date(member.joined_at), { month: "short", day: "numeric", year: "numeric" }) : 
                   member.status === "invited" && (member.invitation_sent_at ?? member.invited_at)
                    ? t("resend.sentOn", { date: formatLoc.dateTime(new Date((member.invitation_sent_at ?? member.invited_at)!), { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) })
                    : member.invited_at ? t("invited", { date: formatLoc.dateTime(new Date(member.invited_at), { month: "short", day: "numeric", year: "numeric" }) }) : "-"}
                </TableCell>
                {showActionsColumn && (
                  <TableCell>
                    <div className="flex items-center justify-end gap-2">
                      {canResend(member) && <ResendInvitationButton membershipId={member.id} />}
                      <MemberActions
                        membershipId={member.id}
                        currentRole={member.role}
                        status={member.status}
                        canManage={canManage}
                        isSelf={isSelf}
                        memberName={displayName}
                        activeMembers={activeMembers.filter((other) => other.id !== member.user_id)}
                        currentUserId={currentUserId}
                      />
                    </div>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
