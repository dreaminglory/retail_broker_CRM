"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import type { ContactListCounts, ContactRole } from "@/domain/contacts/types";
import { cn } from "@/lib/utils";

const TABS: { role: ContactRole | null; count: keyof ContactListCounts }[] = [
  { role: null, count: "all" },
  { role: "buyer", count: "buyer" },
  { role: "owner", count: "owner" },
  { role: "tenant", count: "tenant" },
];

/**
 * Всички · Купувачи · Собственици · Наематели (spec app-polish rule 1). A tab keeps the other
 * filters and goes back to page 1; one with 0 is shown, disabled. The counts are over the
 * agency's active contacts and follow no filter.
 */
export function RoleTabs({ active, counts }: { active: ContactRole | undefined; counts: ContactListCounts }) {
  const t = useTranslations("ContactsPage.tabs");
  const format = useFormatter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function href(role: ContactRole | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (role) params.set("role", role);
    else params.delete("role");
    params.delete("page");
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  return (
    <nav aria-label={t("label")} className="flex gap-5 overflow-x-auto border-b border-border px-4 pt-3 [scrollbar-width:none] sm:px-5">
      {TABS.map(({ role, count }) => {
        const current = (active ?? null) === role;
        const n = counts[count];
        const label = (
          <>
            {t(role ?? "all")}
            <span className={cn("ml-1.5 tabular-nums", current ? "text-ink" : "text-muted-foreground")}>{format.number(n)}</span>
          </>
        );
        const className = cn(
          "-mb-px shrink-0 border-b-2 pb-2.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          current ? "border-primary font-semibold text-ink" : "border-transparent text-muted-foreground hover:text-ink"
        );
        if (n === 0 && !current) {
          return (
            <span key={count} aria-disabled="true" className={cn(className, "cursor-not-allowed opacity-50 hover:text-muted-foreground")}>
              {label}
            </span>
          );
        }
        return (
          <Link key={count} href={href(role)} aria-current={current ? "page" : undefined} className={className}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
