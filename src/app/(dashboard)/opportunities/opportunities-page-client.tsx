"use client";

import { useState, useTransition, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useNewParamDialog } from "@/lib/new-flow/use-new-param-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { OpportunityListTable } from "@/components/domain/opportunities/opportunity-list-table";
import { BulkActionBar } from "@/components/domain/opportunities/bulk-action-bar";
import { ListPager } from "@/components/ui/list-pager";
import type { PageInfo } from "@/lib/pagination";
import { OpportunityForm } from "@/components/domain/opportunities/opportunity-form";
import { createOpportunityAction, searchOpportunitiesQuickAction } from "./actions";
import type { Opportunity } from "@/domain/opportunities/types";
import type { Stage } from "@/domain/stages/types";
import { useStageTranslation } from "@/lib/i18n/use-stage-translation";
import type { LeadSource } from "@/domain/lead-sources/types";
import type { ActiveBroker } from "@/domain/members/types";
import { Search, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { DealBoard } from "@/components/domain/opportunities/deal-board";
import { ViewSwitch, type DealView } from "@/components/domain/opportunities/view-switch";
import type { BoardData } from "@/domain/opportunities/board";
import { SaveListDialog, UpdateListBar } from "@/components/domain/smart-lists/save-list-dialog";

const STATUS_FILTER_KEYS = ["allStatuses", "active", "won", "lost", "nurture", "archived"];
const TEMPERATURE_FILTER_KEYS = ["allTemperatures", "hot", "warm", "cold"] as const;
const TYPE_FILTER_KEYS = ["allTypes", "buyer", "seller", "tenant", "landlord"];
const NEXT_ACTION_FILTERS = [
  ["all", "anyNextAction"],
  ["none", "nextNone"],
  ["overdue", "nextOverdue"],
  ["today", "nextToday"],
  ["upcoming", "nextUpcoming"],
] as const;
const UNTOUCHED_DAY_OPTIONS = ["3", "7", "14", "30"];

/** A filter pill: named until one is picked, then tinted as in deals.png (the default choice is not a pick). */
function pill(value: string, unset = "all") {
  return cn("h-9 min-w-28 rounded-full", value !== unset && "border-primary bg-accent text-primary");
}

interface OpportunitiesPageClientProps {
  opportunities: Opportunity[];
  /** The requirement summary lines of this page's buyer and tenant deals, by opportunity id. */
  requirementSummaries: Record<string, string>;
  pageInfo: PageInfo;
  /** The open stages (filters, the form, bulk moves). */
  stages: Stage[];
  /** Every stage, terminal ones too: the board's columns and drop targets. */
  allStages: Stage[];
  /** The deal board's data; null in the list view. */
  board: BoardData | null;
  boardNow: string;
  boardTimeZone: string;
  boardCurrency: string;
  viewer: { userId: string; role: string };
  initialView: DealView;
  leadSources: LeadSource[];
  brokers: ActiveBroker[];
  initialSearch: string;
  initialStatus: string;
  initialStage: string;
  initialType: string;
  initialBroker: string;
  initialTemperature: string;
  initialSource: string;
  initialNextAction: string;
  /** Days as a string, or "all". */
  initialUntouched: string;
  initialMatches: string;
  /** property-deals Task 14: `feedback` or `all`; `pending` or `all`. */
  initialViewings: string;
  initialOffers: string;
  /** The saved list whose filters are being edited, if any. */
  editingList: { id: string; name: string; shownExactly: boolean } | null;
  /** Names of deactivated owners of the rows, by user id (rule 13). */
  deactivatedOwners: Record<string, string>;
  /** Owners and managers get row checkboxes and the bulk bar (FR-OPP-17, rule 15). */
  canBulkEdit: boolean;
}

export function OpportunitiesPageClient({
  opportunities,
  requirementSummaries,
  pageInfo,
  stages,
  allStages,
  board,
  boardNow,
  boardTimeZone,
  boardCurrency,
  viewer,
  initialView,
  leadSources,
  brokers,
  initialSearch,
  initialStatus,
  initialStage,
  initialType,
  initialBroker,
  initialTemperature,
  initialSource,
  initialNextAction,
  initialUntouched,
  initialMatches,
  initialViewings,
  initialOffers,
  editingList,
  deactivatedOwners,
  canBulkEdit,
}: OpportunitiesPageClientProps) {
  // A day count from a link that isn't a preset still shows as selected.
  const untouchedOptions =
    initialUntouched === "all" || UNTOUCHED_DAY_OPTIONS.includes(initialUntouched)
      ? UNTOUCHED_DAY_OPTIONS
      : [...UNTOUCHED_DAY_OPTIONS, initialUntouched];
  const t = useTranslations("OpportunitiesPage");
  const tBoard = useTranslations("Board");
  const getStageName = useStageTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const [createOpen, setCreateOpen] = useNewParamDialog();
  const [search, setSearch] = useState(initialSearch);

  const [quickResults, setQuickResults] = useState<Opportunity[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    if (search.length < 2) {
      setTimeout(() => setQuickResults([]), 0);
      return;
    }
    const handler = setTimeout(async () => {
      try {
        const results = await searchOpportunitiesQuickAction(search);
        setQuickResults(results);
      } catch (err) {
        console.error(err);
      }
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  function updateParams(patch: Record<string, string>) {
    const params = new URLSearchParams(
      typeof window !== "undefined" ? window.location.search : ""
    );
    Object.entries(patch).forEach(([k, v]) => {
      if (v && v !== "all") params.set(k, v);
      else params.delete(k);
    });
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }

  const brokerNames = new Map(brokers.map((b) => [b.id, b.display_name]));
  const ownerNames = { ...deactivatedOwners, ...Object.fromEntries(brokerNames) };
  const boardTotal = board ? board.columns.reduce((sum, column) => sum + column.count, 0) : 0;

  // Only rows shown on this page count as selected, so a bulk change never touches a deal off-screen.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const selectedIds = opportunities.map((o) => o.id).filter((id) => checked.has(id));
  const selection = canBulkEdit
    ? {
        selected: new Set(selectedIds),
        onToggle: (id: string, on: boolean) =>
          setChecked((prev) => {
            const next = new Set(prev);
            if (on) next.add(id);
            else next.delete(id);
            return next;
          }),
        onToggleAll: (on: boolean) => setChecked(on ? new Set(opportunities.map((o) => o.id)) : new Set()),
      }
    : undefined;

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowSuggestions(false);
    updateParams({ search, page: "" });
  }

  return (
    <>
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-title text-ink">{t("title")}</h1>
          <p className="mt-1 text-body text-muted-foreground">
            {board ? tBoard("count", { count: boardTotal }) : t("count", { count: pageInfo.total })}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
        <SaveListDialog entity="opportunity" />
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger
            render={
              <Button type="button" emphasis="action">
                <Plus className="size-4" aria-hidden />
                {t("newBtn")}
              </Button>
            }
          />
          <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("newTitle")}</DialogTitle>
            </DialogHeader>
            <OpportunityForm
              createAction={createOpportunityAction}
              stages={stages}
              leadSources={leadSources}
              brokers={brokers}
              onSuccess={(id) => {
                setCreateOpen(false);
                if (id) {
                  router.push(`/opportunities/${id}`);
                } else {
                  router.refresh();
                }
              }}
            />
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {editingList && <UpdateListBar list={editingList} />}

      {/* One card: filters on top, the rows, the pager in its footer (deals.png). */}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
      {/* ── Filters ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-[200px] flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder={t("searchPlaceholder")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
              autoComplete="off"
            />
            {showSuggestions && search.length > 1 && quickResults.length > 0 && (
              <div className="absolute top-full mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-float outline-none z-50 max-h-[300px] overflow-y-auto">
                <div className="p-1">
                  {quickResults.map((opportunity) => (
                    <div
                      key={opportunity.id}
                      className="px-2 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground cursor-pointer flex flex-col"
                      onClick={() => {
                        setSearch(opportunity.title);
                        setShowSuggestions(false);
                        updateParams({ search: opportunity.title, page: "" });
                      }}
                    >
                      <span className="font-medium">{opportunity.title}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <Button type="submit" variant="secondary">{t("searchBtn")}</Button>
        </form>

        {initialView !== "board" && (
        <Select value={initialStatus} onValueChange={(v) => updateParams({ status: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialStatus, "active")}>
            <SelectValue>
              {(val: string) => val ? t(`filters.${val === "all" ? "allStatuses" : val}` as any) : t("filters.allStatuses")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTER_KEYS.map((k) => (
              <SelectItem key={k} value={k === "allStatuses" ? "all" : k}>
                {t(`filters.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        )}

        <Select value={initialType} onValueChange={(v) => updateParams({ type: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialType)}>
            <SelectValue>
              {(val: string) => val ? t(`filters.${val === "all" ? "allTypes" : val}` as any) : t("filters.allTypes")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TYPE_FILTER_KEYS.map((k) => (
              <SelectItem key={k} value={k === "allTypes" ? "all" : k}>
                {t(`filters.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialBroker} onValueChange={(v) => updateParams({ broker: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialBroker)}>
            <SelectValue>
              {(val: string) =>
                val && val !== "all"
                  ? (brokers.find((b) => b.id === val)?.display_name ?? t("filters.unknownBroker"))
                  : t("filters.allBrokers")
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.allBrokers")}</SelectItem>
            {brokers.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.display_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialTemperature} onValueChange={(v) => updateParams({ temperature: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialTemperature)}>
            <SelectValue>
              {(val: string) => t(`filters.${TEMPERATURE_FILTER_KEYS.find((k) => k === val) ?? "allTemperatures"}`)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TEMPERATURE_FILTER_KEYS.map((k) => (
              <SelectItem key={k} value={k === "allTemperatures" ? "all" : k}>
                {t(`filters.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialStage} onValueChange={(v) => updateParams({ stage: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialStage)}>
            <SelectValue placeholder={t("filters.allStages")}>
              {initialStage === "all" 
                ? t("filters.allStages")
                : getStageName(stages.find(s => s.id === initialStage)?.name ?? "") || t("filters.unknownStage")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.allStages")}</SelectItem>
            {stages.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {getStageName(s.name)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialSource} onValueChange={(v) => updateParams({ source: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialSource)}>
            <SelectValue>
              {(val: string) =>
                val && val !== "all"
                  ? (leadSources.find((s) => s.id === val)?.name ?? t("filters.unknownSource"))
                  : t("filters.allSources")
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.allSources")}</SelectItem>
            {leadSources.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialNextAction} onValueChange={(v) => updateParams({ next: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialNextAction)}>
            <SelectValue>
              {(val: string) =>
                t(`filters.${NEXT_ACTION_FILTERS.find(([value]) => value === val)?.[1] ?? "anyNextAction"}`)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {NEXT_ACTION_FILTERS.map(([value, key]) => (
              <SelectItem key={value} value={value}>
                {t(`filters.${key}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialUntouched} onValueChange={(v) => updateParams({ untouched: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialUntouched)}>
            <SelectValue>
              {(val: string) =>
                val && val !== "all"
                  ? t("filters.untouchedDays", { days: Number(val) })
                  : t("filters.anyTouch")
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.anyTouch")}</SelectItem>
            {untouchedOptions.map((days) => (
              <SelectItem key={days} value={days}>
                {t("filters.untouchedDays", { days: Number(days) })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={initialMatches} onValueChange={(v) => updateParams({ matches: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialMatches)}>
            <SelectValue>
              {(val: string) => (val === "new" ? t("filters.newMatches") : t("filters.anyMatches"))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.anyMatches")}</SelectItem>
            <SelectItem value="new">{t("filters.newMatches")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={initialViewings} onValueChange={(v) => updateParams({ viewings: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialViewings)}>
            <SelectValue>
              {(val: string) => (val === "feedback" ? t("filters.viewingsFeedback") : t("filters.anyViewings"))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.anyViewings")}</SelectItem>
            <SelectItem value="feedback">{t("filters.viewingsFeedback")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={initialOffers} onValueChange={(v) => updateParams({ offers: (v as string) || "all", page: "" })}>
          <SelectTrigger className={pill(initialOffers)}>
            <SelectValue>
              {(val: string) => (val === "pending" ? t("filters.offersPending") : t("filters.anyOffers"))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("filters.anyOffers")}</SelectItem>
            <SelectItem value="pending">{t("filters.offersPending")}</SelectItem>
          </SelectContent>
        </Select>

        <ViewSwitch view={initialView} onChange={(view) => updateParams({ view: view === "board" ? "board" : "", page: "" })} />
      </div>

      {board ? (
        <div className={cn(isPending && "pointer-events-none opacity-60")}>
          <DealBoard
            data={board}
            stages={allStages}
            viewer={viewer}
            ownerNames={ownerNames}
            now={boardNow}
            timeZone={boardTimeZone}
            currency={boardCurrency}
          />
        </div>
      ) : (
      <div className={cn(isPending && "opacity-60 pointer-events-none", selectedIds.length > 0 && "pb-20 sm:pb-0")}>
        {canBulkEdit && (
          <BulkActionBar selectedIds={selectedIds} brokers={brokers} stages={stages} onClear={() => setChecked(new Set())} />
        )}
        <OpportunityListTable embedded opportunities={opportunities} requirementSummaries={requirementSummaries} stages={stages} brokerNames={brokerNames} deactivatedOwners={deactivatedOwners} selection={selection} />
        <div className="border-t border-border px-4 sm:px-5">
          <ListPager page={pageInfo.page} pageSize={pageInfo.pageSize} total={pageInfo.total} />
        </div>
      </div>
      )}
      </div>
    </>
  );
}
