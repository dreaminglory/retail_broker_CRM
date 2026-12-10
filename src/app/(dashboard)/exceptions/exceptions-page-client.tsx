"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { useTranslations, useFormatter } from "next-intl";
import Link from "next/link";
import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import {
  AlertCircle,
  Clock,
  Timer,
  BarChart,
  UserPlus,
  ChevronDown,
  UserX,
  SlidersHorizontal,
  FileClock,
  Banknote,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import type { OwnerDeactivatedItem, OwnerDeactivatedTaskLink } from "@/domain/exceptions/repository";
import type { RuleKey, Severity } from "@/domain/exceptions/rules";
import type { ExceptionSectionView, ExceptionsView } from "@/domain/exceptions/view";
import type { ActiveBroker } from "@/domain/members/types";
import { reassignInquiryAction } from "../inquiries/actions";
import { reassignDealAction, reassignPropertyAction, reassignTaskAction } from "./actions";
import { SnoozeButton, SnoozedList } from "@/components/domain/exceptions/snooze-dialog";
import { FilterChips, type KindFilter } from "@/components/domain/exceptions/filter-chips";
import { KpiTiles } from "@/components/domain/exceptions/kpi-tiles";
import { TrendChart } from "@/components/domain/exceptions/trend-chart";
import type { Trend } from "@/domain/exceptions/trend";
import { ByBrokerPanel, HowItWorks } from "@/components/domain/exceptions/by-broker-panel";

type LinkKind = NonNullable<OwnerDeactivatedTaskLink>["kind"];

const HREF: Record<LinkKind, (id: string) => string> = {
  deal: (id) => `/opportunities/${id}`,
  inquiry: (id) => `/inquiries?id=${id}`,
  property: (id) => `/properties/${id}`,
  contact: (id) => `/contacts/${id}`,
};

/** A row links to its record; a task to the record it is on, or nowhere. */
function itemHref(item: OwnerDeactivatedItem): string | null {
  if (item.kind !== "task") return HREF[item.kind](item.id);
  return item.task_link ? HREF[item.task_link.kind](item.task_link.id) : null;
}

const REASSIGN: Record<OwnerDeactivatedItem["kind"], (id: string, to: string) => ReturnType<typeof reassignDealAction>> = {
  deal: reassignDealAction,
  inquiry: reassignInquiryAction,
  property: reassignPropertyAction,
  task: reassignTaskAction,
};

/** "Owner deactivated" row: the existing owner picker, active members only (rule 12). */
function ReassignOwnerSelect({ item, brokers }: { item: OwnerDeactivatedItem; brokers: ActiveBroker[] }) {
  const t = useTranslations("ExceptionsPage.ownerDeactivated");
  const [isPending, startTransition] = useTransition();
  const [selectedId, setSelectedId] = useState("");

  function handleAssign(brokerId: string) {
    setSelectedId(brokerId);
    startTransition(async () => {
      const result = await REASSIGN[item.kind](item.id, brokerId);
      if (!result.success) {
        toast.error(result.error);
        setSelectedId("");
      }
    });
  }

  return (
    <BrokerSelect
      brokers={brokers}
      value={selectedId}
      allowUnassigned={false}
      placeholder={t("reassignPlaceholder")}
      ariaLabel={t("reassignPlaceholder")}
      onValueChange={handleAssign}
      disabled={isPending}
    />
  );
}

interface ExceptionsPageClientProps {
  /** The rows to show are `view.data`: the agency's after `?kind=` and `?mine=1`. */
  view: ExceptionsView;
  /** The agency's today, for the snooze dialog's dates. */
  today: string;
  brokers: ActiveBroker[];
  kind: KindFilter;
  mine: boolean;
  /** "Последни 12 седмици": from the daily snapshots, under the same filters. */
  trend: Trend;
}

function AssignInquirySelect({ inquiryId, brokers }: { inquiryId: string; brokers: ActiveBroker[] }) {
  const t = useTranslations("ExceptionsPage");
  const [isPending, startTransition] = useTransition();
  const [selectedId, setSelectedId] = useState("");

  function handleAssign(brokerId: string) {
    setSelectedId(brokerId);
    startTransition(async () => {
      const result = await reassignInquiryAction(inquiryId, brokerId);
      if (!result.success) {
        toast.error(result.error);
        setSelectedId("");
      }
    });
  }

  return (
    <BrokerSelect
      brokers={brokers}
      value={selectedId}
      allowUnassigned={false}
      placeholder={t('unassigned.assignPlaceholder')}
      ariaLabel={t('unassigned.assignPlaceholder')}
      onValueChange={handleAssign}
      disabled={isPending}
    />
  );
}

/** The rule line under a card (spec rule 12): the setting in words, 0 = "at once". */
function useRuleLine() {
  const t = useTranslations("ExceptionsPage.ruleLine");
  return (section: ExceptionSectionView): string => {
    switch (section.rule) {
      case "unassigned_inquiry":
        return section.threshold === 0 ? t("unassigned_inquiryNow") : t("unassigned_inquiry", { minutes: section.threshold });
      case "overdue_tasks":
        return section.threshold === 0 ? t("overdue_tasksNow") : t("overdue_tasks", { days: section.threshold });
      case "deal_stale":
      case "mandate_expiring":
      case "deposit_no_contract":
        return t(section.rule, { days: section.threshold });
      case "deal_no_next_action":
      case "owner_deactivated":
        return t(section.rule);
    }
  };
}

export function ExceptionsPageClient({ view, today, brokers, kind, mine, trend }: ExceptionsPageClientProps) {
  const t = useTranslations("ExceptionsPage");
  const data = view.data;
  const formatLoc = useFormatter();
  // Agency dates (`YYYY-MM-DD`) shown as such, as the mandate chip does: noon UTC, read in UTC.
  const day = (key: string) => formatLoc.dateTime(new Date(`${key}T12:00:00Z`), { month: "short", day: "numeric", timeZone: "UTC" });
  const ago = useRelativeTime();
  const ruleLine = useRuleLine();

  // Snoozed deal rows sit in their section's "Отложени" list, not among its rows (AD-071); the
  // clock shows only on a non-critical deal card.
  const sectionOf = (rule: RuleKey) => view.sections.find((s) => s.rule === rule);
  const snoozedIds = new Set(view.sections.flatMap((s) => s.snoozed.map((item) => item.opportunityId)));
  const atRisk = data.atRiskOpportunities.filter((opp) => !snoozedIds.has(opp.id));
  const stale = data.staleOpportunities.filter((opp) => !snoozedIds.has(opp.id));
  const canSnooze = (rule: "deal_no_next_action" | "deal_stale") => sectionOf(rule)?.severity !== "critical";

  // One card per rule in force; the view has dropped the rules that are off and set the order.
  const card: Record<RuleKey, { icon: React.ReactNode; title: string; description: string; body: React.ReactNode }> = {
    unassigned_inquiry: {
      icon: <UserPlus className="size-5" />,
      title: t('unassigned.title'),
      description: t('unassigned.description'),
      body:
        data.unassignedInquiries.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('unassigned.empty')}</p>
        ) : (
          <div className="space-y-3">
            {data.unassignedInquiries.map((inq) => (
              <div key={inq.id} className="flex flex-col gap-1 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div className="flex justify-between items-start">
                  <Link href={`/inquiries?id=${inq.id}`} className="font-semibold text-ink hover:text-primary hover:underline">
                    {inq.caller_name || t('unassigned.unknownCaller')}
                  </Link>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {ago(inq.received_at)}
                  </span>
                </div>
                <p className="text-muted-foreground truncate">{inq.subject || inq.source_description || t('unassigned.noSubject')}</p>
                <AssignInquirySelect inquiryId={inq.id} brokers={brokers} />
              </div>
            ))}
          </div>
        ),
    },
    // Owner deactivated (FR-TEM-10): the view lists it only while work is left with such a member.
    owner_deactivated: {
      icon: <UserX className="size-5" />,
      title: t('ownerDeactivated.title'),
      description:
        data.ownerDeactivated && data.ownerDeactivated.pendingTasks > 0
          ? `${t('ownerDeactivated.description')} · ${t('ownerDeactivated.tasks', { count: data.ownerDeactivated.pendingTasks })}`
          : t('ownerDeactivated.description'),
      body: (
        <div className="space-y-3" data-testid="owner-deactivated">
          {(data.ownerDeactivated?.items ?? []).map((item) => {
            const href = itemHref(item);
            const label = item.label ?? t('ownerDeactivated.unknownCaller');
            return (
              <div key={`${item.kind}-${item.id}`} className="flex flex-col gap-1 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant="outline" className="shrink-0 font-normal">{t(`ownerDeactivated.kinds.${item.kind}`)}</Badge>
                    {href ? (
                      <Link href={href} className="truncate font-semibold text-ink hover:text-primary hover:underline">{label}</Link>
                    ) : (
                      <span className="truncate font-semibold text-ink">{label}</span>
                    )}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{t('ownerDeactivated.owner', { name: item.owner_name })}</span>
                </div>
                <ReassignOwnerSelect item={item} brokers={brokers} />
              </div>
            );
          })}
        </div>
      ),
    },
    overdue_tasks: {
      icon: <Clock className="size-5" />,
      title: t('overdue.title'),
      description: t('overdue.description'),
      body:
        data.overdueTasksByBroker.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('overdue.empty')}</p>
        ) : (
          <div className="space-y-3">
            {data.overdueTasksByBroker.map((broker) => (
              <div key={broker.broker_id} className="flex items-center justify-between gap-3 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div>
                  <p className="font-medium">{broker.broker_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('overdue.mostOverdue', { title: broker.most_overdue_task?.title ?? '', time: ago(broker.most_overdue_task!.due_at as string) })}
                  </p>
                </div>
                <Badge variant="overdue">{t('overdue.overdueBadge', { count: broker.overdue_count })}</Badge>
              </div>
            ))}
          </div>
        ),
    },
    deal_no_next_action: {
      icon: <AlertCircle className="size-5" />,
      title: t('atRisk.title'),
      description: t('atRisk.description'),
      body:
        atRisk.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('atRisk.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('atRisk.columns.opportunity')}</TableHead>
                  <TableHead>{t('atRisk.columns.stage')}</TableHead>
                  <TableHead>{t('atRisk.columns.broker')}</TableHead>
                  <TableHead className="text-right">{t('atRisk.columns.created')}</TableHead>
                  {canSnooze("deal_no_next_action") && <TableHead className="w-10"><span className="sr-only">{t('snooze.button')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {atRisk.map((opp) => (
                  <TableRow key={opp.id}>
                    <TableCell className="font-medium">
                      <Link href={`/opportunities/${opp.id}`} className="hover:underline">
                        {opp.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="font-normal">{opp.stage_name}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{opp.assigned_to_name || t('atRisk.unassigned')}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground whitespace-nowrap">
                      {formatLoc.dateTime(new Date(opp.created_at), { month: "short", day: "numeric" })}
                    </TableCell>
                    {canSnooze("deal_no_next_action") && (
                      <TableCell className="w-10 text-right">
                        <SnoozeButton opportunityId={opp.id} ruleKey="deal_no_next_action" title={opp.title} today={today} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ),
    },
    deal_stale: {
      icon: <Timer className="size-5" />,
      title: t('stale.title'),
      description: t('stale.description'),
      body:
        stale.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('stale.empty')}</p>
        ) : (
          <div className="space-y-3">
            {stale.map((opp) => (
              <div key={opp.id} className="flex flex-col gap-1 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div className="flex justify-between items-start">
                  <Link href={`/opportunities/${opp.id}`} className="font-medium hover:underline truncate mr-2">
                    {opp.title}
                  </Link>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {t('stale.updated', { date: formatLoc.dateTime(new Date(opp.updated_at), { month: "short", day: "numeric" }) })}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-normal text-[10px]">{opp.stage_name}</Badge>
                  <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t('stale.broker', { name: opp.assigned_to_name || t('stale.none') })}</span>
                  {canSnooze("deal_stale") && <SnoozeButton opportunityId={opp.id} ruleKey="deal_stale" title={opp.title} today={today} />}
                </div>
              </div>
            ))}
          </div>
        ),
    },
    // property-deals (FR-MGR-09): on the property's broker; not snoozable (X2).
    mandate_expiring: {
      icon: <FileClock className="size-5" />,
      title: t('mandateExpiring.title'),
      description: t('mandateExpiring.description'),
      body:
        data.expiringMandates.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('mandateExpiring.empty')}</p>
        ) : (
          <div className="space-y-3" data-testid="expiring-mandates">
            {data.expiringMandates.map((m) => (
              <div key={m.id} className="flex items-start justify-between gap-2 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div className="min-w-0">
                  <Link href={`/properties/${m.property_id}`} className="font-semibold text-ink hover:text-primary hover:underline">
                    #{m.property_code}
                  </Link>
                  <p className="text-xs text-muted-foreground">{t('mandateExpiring.broker', { name: m.assigned_to_name || t('mandateExpiring.none') })}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground whitespace-nowrap">
                  {m.expires_on < today ? t('mandateExpiring.expired', { date: day(m.expires_on) }) : t('mandateExpiring.expires', { date: day(m.expires_on) })}
                </span>
              </div>
            ))}
          </div>
        ),
    },
    // property-deals (FR-MGR-10): on the deal's owner; not snoozable (X2).
    deposit_no_contract: {
      icon: <Banknote className="size-5" />,
      title: t('depositNoContract.title'),
      description: t('depositNoContract.description'),
      body:
        data.depositsWithoutContract.length === 0 ? (
          <p className="py-4 text-center text-body text-muted-foreground">{t('depositNoContract.empty')}</p>
        ) : (
          <div className="space-y-3" data-testid="deposits-without-contract">
            {data.depositsWithoutContract.map((d) => (
              <div key={d.offer_id} className="flex items-start justify-between gap-2 border-b border-border pb-3 text-body last:border-0 last:pb-0">
                <div className="min-w-0">
                  <Link href={`/opportunities/${d.opportunity_id}`} className="block truncate font-semibold text-ink hover:text-primary hover:underline">
                    {d.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">{t('depositNoContract.broker', { name: d.assigned_to_name || t('depositNoContract.none') })}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground whitespace-nowrap">
                  {t('depositNoContract.paid', {
                    amount: formatLoc.number(d.deposit_amount, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }),
                    date: day(d.deposit_paid_on),
                  })}
                </span>
              </div>
            ))}
          </div>
        ),
    },
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-title text-ink">{t('title')}</h1>
          <p className="mt-1 text-body text-muted-foreground">
            {t('description')}
          </p>
        </div>
        <Link
          href="/settings/rules"
          className="inline-flex shrink-0 items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-body font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          {t('rulesLink')}
        </Link>
      </div>

      <KpiTiles tiles={view.tiles} />
      <TrendChart trend={trend} />
      <FilterChips chips={view.chips} kind={kind} mine={mine} broker={view.broker} />

      {/* exceptions.png: the rule cards, with the by-broker panel on the right (below at 390 px). */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {view.sections.map((section) => (
          <ExceptionSection
            key={section.rule}
            icon={card[section.rule].icon}
            title={card[section.rule].title}
            description={card[section.rule].description}
            severity={section.severity}
            count={section.count}
            rule={{ key: section.rule, line: ruleLine(section) }}
          >
            {card[section.rule].body}
            <SnoozedList items={section.snoozed} />
          </ExceptionSection>
        ))}

        {view.sections.length === 0 && (
          <p className="rounded-lg border border-border bg-surface px-5 py-8 text-center text-body text-muted-foreground">{t('filters.empty')}</p>
        )}

        {/* Workload: information, not a rule; last, and only on the unfiltered page. */}
        {kind === "all" && !mine && view.broker === null && (
        <ExceptionSection
          icon={<BarChart className="size-5" />}
          title={t('workload.title')}
          description={t('workload.description')}
          severity="info"
        >
            {data.workloadDistribution.length === 0 ? (
              <p className="py-4 text-center text-body text-muted-foreground">{t('workload.empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('workload.columns.broker')}</TableHead>
                      <TableHead className="text-center">{t('workload.columns.activeOpps')}</TableHead>
                      <TableHead className="text-center">{t('workload.columns.pendingTasks')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.workloadDistribution.map((broker) => (
                      <TableRow key={broker.broker_id}>
                        <TableCell className="text-xs font-medium">{broker.broker_name}</TableCell>
                        <TableCell className="text-center tabular-nums">{broker.active_opportunities}</TableCell>
                        <TableCell className="text-center tabular-nums">{broker.pending_tasks}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </ExceptionSection>
        )}
      </div>
      <div className="space-y-4">
        <ByBrokerPanel rows={view.byBroker} selected={view.broker} kind={kind} mine={mine} />
        <HowItWorks />
      </div>
      </div>
    </div>
  );
}

const SEVERITY: Record<Severity, { edge: string; icon: string; count: string; pill: string }> = {
  critical: { edge: "border-overdue/40", icon: "text-overdue", count: "bg-overdue-soft text-overdue", pill: "bg-overdue text-on-primary" },
  attention: { edge: "border-at-risk/50", icon: "text-at-risk", count: "bg-at-risk-soft text-at-risk-ink", pill: "bg-at-risk-soft text-at-risk-ink" },
  info: { edge: "border-border", icon: "text-primary", count: "bg-accent text-primary", pill: "bg-accent text-primary" },
};

/**
 * One exception rule as a card (exceptions.png): severity pill, icon, title, description, count;
 * the rows fold away, with the rule line and "Change the rule" at the foot.
 */
function ExceptionSection({
  icon,
  title,
  description,
  severity,
  count,
  rule,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  severity: Severity;
  count?: number;
  /** Absent for Workload, which is not a rule. */
  rule?: { key: RuleKey; line: string };
  children: React.ReactNode;
}) {
  const t = useTranslations("ExceptionsPage");
  const [open, setOpen] = useState(true);
  const id = useId();
  const tone = SEVERITY[severity];
  // A rule with nothing to show is not a problem: neutral, whatever its severity.
  const quiet = count === 0;

  return (
    <section
      aria-labelledby={`${id}-title`}
      data-rule={rule?.key}
      data-severity={rule ? severity : undefined}
      className={cn("rounded-lg border bg-surface", quiet ? "border-border" : tone.edge)}
    >
      <h2 id={`${id}-title`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-start gap-3 rounded-lg px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className={cn("mt-0.5 shrink-0", quiet ? "text-muted-foreground" : tone.icon)}>{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              {rule && (
                <span className={cn("rounded-sm px-1.5 py-0.5 text-xs font-semibold", tone.pill)}>{t(`severity.${severity}`)}</span>
              )}
              <span className="text-section text-ink">{title}</span>
            </span>
            <span className="block text-small text-muted-foreground">{description}</span>
          </span>
          {count !== undefined && (
            <span className={cn("rounded-full px-2.5 py-0.5 text-small font-semibold tabular-nums", quiet ? "bg-muted text-muted-foreground" : tone.count)}>
              {count}
            </span>
          )}
          <ChevronDown className={cn("mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      <div id={`${id}-body`} hidden={!open} className="border-t border-border px-5 py-4">
        {children}
        {rule && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-small text-muted-foreground">
            <span>{rule.line}</span>
            <Link href={`/settings/rules#${rule.key}`} className="text-primary underline underline-offset-2 hover:text-primary/80">
              {t('changeRule')}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
