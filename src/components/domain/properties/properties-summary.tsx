import { useTranslations } from "next-intl";
import type { PropertyListCounts } from "@/domain/properties/types";

/**
 * "94 активни · 6 с капаро · 4 с намалена цена тази седмица" (spec app-polish rule 9): the
 * agency's figures, not the filtered list's. Zero parts are left out; nothing when all are zero.
 */
export function PropertiesSummary({ counts }: { counts: PropertyListCounts }) {
  const t = useTranslations("PropertiesPage.summary");
  const parts = [
    counts.active > 0 && <span key="active">{t("active", { count: counts.active })}</span>,
    counts.reserved > 0 && <span key="reserved">{t("reserved", { count: counts.reserved })}</span>,
    counts.droppedThisWeek > 0 && <span key="dropped">{t("dropped", { count: counts.droppedThisWeek })}</span>,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="mt-1 text-body text-muted-foreground" data-testid="properties-summary">
      {parts.flatMap((part, i) => (i === 0 ? [part] : [<span key={`sep-${i}`} aria-hidden> · </span>, part]))}
    </p>
  );
}
