"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import type { ContactListRow } from "@/domain/contacts/types";
import { User, Archive, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/initials";
import { hrefWithParam } from "@/lib/url-state";
import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import { RolePill } from "./role-pill";
import { TemperaturePill } from "./temperature-pill";

/** A member who can be a contact's responsible broker, by user id. */
export type ResponsibleMember = { name: string; active: boolean };

interface ContactListTableProps {
  contacts: ContactListRow[];
  /** Names of the members the rows' responsible ids point at. */
  members: Record<string, ResponsibleMember>;
  /** Whether a tab, filter or search narrows the list, for the empty message. */
  filtered: boolean;
  /** The contact in `?id=`, shown in the panel. */
  selectedId?: string | null;
}

/** Below this width there is no panel: a row opens the contact page (spec ui-bright). */
const PANEL_QUERY = "(min-width: 1024px)";

/**
 * The contacts list (contacts.png): initials, name with the role pills, company, the temperature
 * pill, last activity and the responsible broker's initials (spec app-polish rule 2). From
 * 1024 px a row selects the contact into `?id=` for the panel (replace, not push); below it, the
 * row opens `/contacts/[id]`.
 */
export function ContactListTable({ contacts, members, filtered, selectedId = null }: ContactListTableProps) {
  const t = useTranslations("ContactListTable");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const ago = useRelativeTime();

  if (contacts.length === 0) {
    return (
      <div className="py-16 text-center">
        <User className="mx-auto mb-3 size-10 text-muted-foreground/40" />
        <p className="text-body-strong text-muted-foreground">{filtered ? t("noMatchesTitle") : t("emptyTitle")}</p>
        <p className="mt-1 text-small text-muted-foreground">{filtered ? t("noMatchesDescription") : t("emptyDescription")}</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border">
      {contacts.map((contact) => {
        const selected = contact.id === selectedId;
        const responsible = contact.responsible_id ? members[contact.responsible_id] : undefined;
        return (
          <li key={contact.id}>
            <Link
              href={hrefWithParam(pathname, search, "id", contact.id)}
              replace
              scroll={false}
              aria-current={selected ? "true" : undefined}
              data-testid="contact-row"
              onClick={(event) => {
                // A phone has no room for the panel: go to the contact page instead.
                if (event.metaKey || event.ctrlKey || event.shiftKey || window.matchMedia(PANEL_QUERY).matches) return;
                event.preventDefault();
                router.push(`/contacts/${contact.id}`);
              }}
              className={cn(
                "flex items-center gap-3 border-l-2 px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 sm:px-5",
                selected ? "border-l-primary bg-accent" : "border-l-transparent hover:bg-muted"
              )}
            >
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sea-light text-small font-semibold text-primary">
                {initials(contact.display_name)}
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate text-body-strong text-ink">{contact.display_name}</span>
                  {contact.roles.map((role) => (
                    <RolePill key={role} role={role} />
                  ))}
                  {contact.status === "archived" && (
                    <Badge variant="outline" className="shrink-0">
                      <Archive aria-hidden />
                      {t("archived")}
                    </Badge>
                  )}
                </span>
                {contact.company_name && contact.type === "person" && (
                  <span className="block truncate text-small text-muted-foreground">{contact.company_name}</span>
                )}
                {contact.temperature && <TemperaturePill temperature={contact.temperature} className="mt-1 sm:hidden" />}
              </span>

              {contact.temperature && <TemperaturePill temperature={contact.temperature} className="max-sm:hidden" />}
              <span className="hidden shrink-0 whitespace-nowrap text-right text-small tabular-nums text-muted-foreground sm:block">{ago(contact.updated_at)}</span>
              <ResponsibleAvatar member={responsible} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground max-sm:hidden" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The responsible broker's initials; a dash with none, greyed for a deactivated member. */
function ResponsibleAvatar({ member }: { member: ResponsibleMember | undefined }) {
  const t = useTranslations("ContactListTable");
  if (!member) {
    return (
      <span title={t("noResponsible")} className="flex size-7 shrink-0 items-center justify-center text-small text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only">{t("noResponsible")}</span>
      </span>
    );
  }
  const label = member.active ? t("responsible", { name: member.name }) : t("responsibleDeactivated", { name: member.name });
  return (
    <span
      title={label}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold",
        member.active ? "bg-sea-light text-primary" : "border border-dashed border-border-strong bg-muted text-muted-foreground"
      )}
    >
      <span aria-hidden>{initials(member.name)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
