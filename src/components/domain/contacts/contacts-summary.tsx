import { useTranslations } from "next-intl";
import type { ContactListCounts } from "@/domain/contacts/types";

/**
 * "212 активни купувачи · 96 собственици · 14 без отговорник" (spec app-polish rule 4): the
 * agency's figures, not the filtered list's. Zero parts are left out; nothing when all are zero.
 */
export function ContactsSummary({ counts }: { counts: ContactListCounts }) {
  const t = useTranslations("ContactsPage.summary");
  const parts = [
    counts.buyer > 0 && <span key="buyer">{t("buyers", { count: counts.buyer })}</span>,
    counts.owner > 0 && <span key="owner">{t("owners", { count: counts.owner })}</span>,
    counts.noResponsible > 0 && (
      <span key="none" className="text-warning-ink">{t("noResponsible", { count: counts.noResponsible })}</span>
    ),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="mt-1 text-body text-muted-foreground" data-testid="contacts-summary">
      {parts.flatMap((part, i) => (i === 0 ? [part] : [<span key={`sep-${i}`} aria-hidden> · </span>, part]))}
    </p>
  );
}
