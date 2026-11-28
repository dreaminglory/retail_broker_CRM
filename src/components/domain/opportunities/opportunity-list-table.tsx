"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { Opportunity } from "@/domain/opportunities/types";
import type { Stage } from "@/domain/stages/types";
import { RequirementSummaryLine } from "@/components/domain/requirements/requirement-summary-line";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import { StageBadge } from "./stage-badge";
import { ChevronRight, Briefcase, Calendar } from "lucide-react";
import { useTranslations, useFormatter } from "next-intl";

interface OpportunityListTableProps {
  opportunities: Opportunity[];
  /** Buyer and tenant deals' requirement summary lines by opportunity id, shown under the title. */
  requirementSummaries?: Record<string, string>;
  stages: Stage[];
  /** New matches by opportunity id, shown on the row (the new-matches smart list). */
  newMatches?: Record<string, number>;
  /** Owner display names by user id; shown as an initials avatar on the row. */
  brokerNames?: Map<string, string>;
  /** Owners deactivated since, by user id: shown as "Name · deactivated" (rule 13). */
  deactivatedOwners?: Record<string, string>;
  /** Inside a card that already has the border (the deals page): no border of its own. */
  embedded?: boolean;
  /** Row checkboxes for bulk actions (owners and managers on the deals page, FR-OPP-17). */
  selection?: RowSelection;
}

export type RowSelection = {
  selected: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
};

export function OpportunityListTable({
  opportunities,
  requirementSummaries = {},
  stages,
  newMatches,
  brokerNames,
  deactivatedOwners = {},
  embedded = false,
  selection,
}: OpportunityListTableProps) {
  const t = useTranslations("OpportunityListTable");

  if (opportunities.length === 0) {
    return (
      <div className={cn("py-16 text-center", !embedded && "rounded-lg border border-dashed")}>
        <Briefcase className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm font-medium text-muted-foreground">
          {t("noOpportunities")}
        </p>
        <p className="mt-1 text-xs text-muted-foreground/70">
          {t("noOpportunitiesDesc")}
        </p>
      </div>
    );
  }

  const allSelected = selection !== undefined && opportunities.every((opp) => selection.selected.has(opp.id));

  return (
    <div className={cn("divide-y divide-border", !embedded && "rounded-lg border border-border bg-card")}>
      {selection && (
        <label className="flex cursor-pointer items-center gap-3 px-4 py-2 text-small text-muted-foreground sm:px-5">
          <input
            type="checkbox"
            className="size-4 rounded border-border-strong accent-primary"
            checked={allSelected}
            onChange={(e) => selection.onToggleAll(e.target.checked)}
            data-testid="select-all-deals"
          />
          {t("selectAllOnPage")}
        </label>
      )}
      {opportunities.map((opp) => {
        const stage = stages.find((s) => s.id === opp.stage_id);
        const owner = opp.assigned_to ? brokerNames?.get(opp.assigned_to) : undefined;
        const row = (
          <OpportunityRow
            key={opp.id}
            opportunity={opp}
            stage={stage}
            requirementSummary={requirementSummaries[opp.id]}
            newMatches={newMatches?.[opp.id]}
            owner={owner}
            deactivatedOwner={opp.assigned_to && !owner ? deactivatedOwners[opp.assigned_to] : undefined}
          />
        );
        if (!selection) return row;
        const checked = selection.selected.has(opp.id);
        return (
          <div key={opp.id} className={cn("flex items-center pl-4 sm:pl-5", checked && "bg-accent/40")}>
            <input
              type="checkbox"
              className="size-4 shrink-0 rounded border-border-strong accent-primary"
              checked={checked}
              onChange={(e) => selection.onToggle(opp.id, e.target.checked)}
              aria-label={t("selectDeal", { title: opp.title })}
              data-testid="select-deal"
            />
            <div className="min-w-0 flex-1">{row}</div>
          </div>
        );
      })}
    </div>
  );
}

function OpportunityRow({
  opportunity,
  stage,
  requirementSummary,
  newMatches,
  owner,
  deactivatedOwner,
}: {
  opportunity: Opportunity;
  stage?: Stage;
  requirementSummary?: string;
  newMatches?: number;
  owner?: string;
  deactivatedOwner?: string;
}) {
  const format = useFormatter();
  const enums = useTranslations("Enums");
  const t = useTranslations("OpportunityListTable");

  return (
    <Link
      href={`/opportunities/${opportunity.id}`}
      className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-accent/50 sm:px-5"
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <p className="truncate text-body-strong text-ink">{opportunity.title}</p>
          {stage && <StageBadge stage={stage} />}
          {opportunity.temperature === "hot" && <span title={enums("opportunityTemperature.hot")}>🔥</span>}
          {opportunity.temperature === "warm" && <span title={enums("opportunityTemperature.warm")}>⚡</span>}
          {opportunity.temperature === "cold" && <span title={enums("opportunityTemperature.cold")}>❄️</span>}
        </div>

        <RequirementSummaryLine summary={requirementSummary} className="mb-1" />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted-foreground">
          <span>{enums(`opportunityType.${opportunity.type}`)}</span>

          {opportunity.next_action_at && (
            <span className="flex items-center gap-1 text-primary tabular-nums">
              <Calendar className="size-3" aria-hidden />
              {format.dateTime(new Date(opportunity.next_action_at), { month: "short", day: "numeric" })}
            </span>
          )}
        </div>
      </div>

      {newMatches !== undefined && newMatches > 0 && (
        <Badge variant="secondary" className="shrink-0">
          {t("newMatches", { count: newMatches })}
        </Badge>
      )}

      {opportunity.expected_value && (
        <span className="shrink-0 text-body-strong text-ink tabular-nums">
          {format.number(opportunity.expected_value, {
            style: "currency",
            currency: opportunity.currency || "EUR",
            maximumFractionDigits: 0,
          })}
        </span>
      )}

      {owner && (
        <span
          title={owner}
          className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-accent text-small font-semibold text-primary sm:flex"
        >
          {initials(owner)}
        </span>
      )}

      {deactivatedOwner && (
        <span className="shrink-0 text-xs text-muted-foreground" data-testid="deactivated-owner">
          {enums("deactivatedMember", { name: deactivatedOwner })}
        </span>
      )}

      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
