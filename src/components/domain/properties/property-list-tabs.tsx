"use client";

import { useTranslations } from "next-intl";
import { CountTabs } from "@/components/ui/count-tabs";
import { PROPERTY_TABS, type PropertyTab } from "@/domain/properties/list-filters";
import type { PropertyListCounts } from "@/domain/properties/types";

/**
 * Активни · С капаро · Сключени · Архив (spec app-polish rule 5), in `?status=`; Активни is the
 * default. The counts are the agency's and follow no filter.
 */
export function PropertyListTabs({ active, counts }: { active: PropertyTab; counts: PropertyListCounts }) {
  const t = useTranslations("PropertiesPage.tabs");
  return (
    <CountTabs
      label={t("label")}
      param="status"
      active={active === "active" ? null : active}
      tabs={PROPERTY_TABS.map((tab) => ({ value: tab === "active" ? null : tab, label: t(tab), count: counts[tab] }))}
    />
  );
}
