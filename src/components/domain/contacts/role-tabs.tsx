"use client";

import { useTranslations } from "next-intl";
import { CountTabs } from "@/components/ui/count-tabs";
import type { ContactListCounts, ContactRole } from "@/domain/contacts/types";

/**
 * Всички · Купувачи · Собственици · Наематели (spec app-polish rule 1), in `?role=`. The counts
 * are over the agency's active contacts and follow no filter.
 */
export function RoleTabs({ active, counts }: { active: ContactRole | undefined; counts: ContactListCounts }) {
  const t = useTranslations("ContactsPage.tabs");
  return (
    <CountTabs
      label={t("label")}
      param="role"
      active={active ?? null}
      tabs={[
        { value: null, label: t("all"), count: counts.all },
        { value: "buyer", label: t("buyer"), count: counts.buyer },
        { value: "owner", label: t("owner"), count: counts.owner },
        { value: "tenant", label: t("tenant"), count: counts.tenant },
      ]}
    />
  );
}
