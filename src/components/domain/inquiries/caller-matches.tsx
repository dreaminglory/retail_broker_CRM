"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { propertyCode, propertyHeadline } from "@/components/domain/properties/property-labels";
import { priceVsBudget } from "@/domain/inquiries/caller-contact";
import type { CallerMatchGroup } from "@/domain/inquiries/types";
import type { PropertyMatch } from "@/domain/matching/types";

/**
 * "Подходящи имоти · N" on the inquiry panel (inquiries.png, FR-INQ-20): the top matches of the
 * known caller's open buyer or tenant deal, grouped by deal when there are two. Hidden when
 * there is nothing to show (rule 2).
 */
export function CallerMatches({ groups }: { groups: CallerMatchGroup[] }) {
  const t = useTranslations("InquiryCard.matches");
  if (groups.length === 0) return null;

  const total = groups.reduce((sum, group) => sum + group.total, 0);
  const grouped = groups.length > 1;

  return (
    <section aria-labelledby="caller-matches-title" className="border-t border-border px-4 py-3" data-testid="caller-matches">
      <h3 id="caller-matches-title" className="text-label uppercase text-muted-foreground">
        {t("title", { count: total })}
      </h3>
      <div className="mt-2 space-y-3">
        {groups.map((group) => (
          <div key={group.opportunityId} data-testid="caller-matches-group">
            {grouped && <p className="truncate text-small font-medium text-ink">{group.title}</p>}
            <ul className="divide-y divide-border">
              {group.matches.map((match) => (
                <CallerMatchRow key={match.property_id} match={match} group={group} />
              ))}
            </ul>
            <Link
              href={`/opportunities/${group.opportunityId}?tab=properties#opportunity-matches`}
              className="mt-1 inline-block text-small text-primary hover:underline"
              aria-label={t("allFor", { title: group.title })}
            >
              {t("all")}
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}

function CallerMatchRow({ match, group }: { match: PropertyMatch; group: CallerMatchGroup }) {
  const t = useTranslations("InquiryCard.matches");
  const tMatching = useTranslations("matching");
  const enums = useTranslations("Enums");
  const format = useFormatter();

  const code = propertyCode(match);
  const place = [match.settlement_name, match.area_name].filter(Boolean).join(" · ");
  const size = match.property_type === "plot" ? match.plot_m2 : match.area_m2;
  const price = Number(match.price);
  const budget = priceVsBudget(price, group.budgetMin, group.budgetMax);
  const details = [
    propertyHeadline(enums, { type: match.property_type, rooms: match.rooms }),
    size != null ? tMatching("areaM2", { value: format.number(Number(size)) }) : null,
    format.number(price, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }),
    budget ? (budget.kind === "within" ? t("withinBudget") : t(budget.kind === "over" ? "overBudget" : "underBudget", { percent: budget.percent })) : null,
  ].filter(Boolean);

  return (
    <li className="py-2" data-testid="caller-match-row">
      <Link
        href={`/properties/${match.property_id}`}
        className="flex items-start justify-between gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-label={tMatching("openProperty", { code })}
      >
        <span className="min-w-0">
          <span className="block truncate text-body text-ink hover:underline">
            {t("property", { code: String(match.code) })}
            {place && ` · ${place}`}
          </span>
          <span className="block text-xs text-muted-foreground">{details.join(" · ")}</span>
        </span>
        <Badge className="shrink-0 bg-info-soft text-primary">{t("score", { score: match.score })}</Badge>
      </Link>
    </li>
  );
}
