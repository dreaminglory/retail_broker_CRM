"use client";

import Link from "next/link";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, MoreHorizontal } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { overdueDays, type BoardCard as BoardCardData } from "@/domain/opportunities/board";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";

export type MoveTarget = { stageId: string; label: string };

type CardProps = {
  card: BoardCardData;
  ownerName: string | null;
  /** Whether the caller may move this deal (O7): no drag handle and no menu otherwise. */
  canMove: boolean;
  /** Every stage the deal could move to (not its own). */
  targets: MoveTarget[];
  onMove: (card: BoardCardData, stageId: string) => void;
  now: string;
  timeZone: string;
  currency: string;
};

/** The coloured next-action line, as the rows of deals.png. */
function NextActionLine({ card, now, timeZone }: Pick<CardProps, "card" | "now" | "timeZone">) {
  const t = useTranslations("Board");
  const format = useFormatter();
  if (card.state === "none" || !card.nextActionAt) {
    return (
      <p className="mt-2 rounded-md border border-danger px-2 py-0.5 text-small font-medium text-danger">
        {t("noNextAction")}
      </p>
    );
  }
  const due = new Date(card.nextActionAt);
  if (card.state === "overdue") {
    return (
      <p className="mt-2 text-small font-medium text-danger tabular-nums">
        {t("overdueDays", { days: overdueDays(card.nextActionAt, new Date(now)) })}
      </p>
    );
  }
  if (card.state === "today") {
    return (
      <p className="mt-2 text-small font-medium text-warning-ink tabular-nums">
        {t("todayAt", { time: format.dateTime(due, { hour: "2-digit", minute: "2-digit", timeZone }) })}
      </p>
    );
  }
  return (
    <p className="mt-2 text-small text-muted-foreground tabular-nums">
      {t("later", { date: format.dateTime(due, { day: "numeric", month: "short", timeZone }) })}
    </p>
  );
}

/** The card's content, shared by the column and the drag overlay. */
export function BoardCardBody({
  card,
  ownerName,
  now,
  timeZone,
  currency,
  handle,
  menu,
  className,
  hideNextAction = false,
}: Pick<CardProps, "card" | "ownerName" | "now" | "timeZone" | "currency"> & {
  hideNextAction?: boolean;
  handle?: React.ReactNode;
  menu?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations("Board");
  const format = useFormatter();
  return (
    <div
      className={cn(
        "rounded-lg border bg-surface p-3",
        card.state === "overdue" ? "border-danger/40" : "border-border",
        className
      )}
    >
      <div className="flex items-start gap-1.5">
        {handle}
        <div className="min-w-0 flex-1">
          <Link href={`/opportunities/${card.id}`} className="block text-body-strong text-ink hover:underline">
            {card.title}
          </Link>
          <p className="truncate text-small text-muted-foreground">{card.contactName ?? t("noContact")}</p>
        </div>
        {menu}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-body-strong text-ink tabular-nums">
          {card.value === null
            ? <span className="font-normal text-muted-foreground">{t("noValue")}</span>
            : format.number(card.value, { style: "currency", currency: card.currency || currency, maximumFractionDigits: 0 })}
        </span>
        <span
          title={ownerName ? t("owner", { name: ownerName }) : t("unassigned")}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-small font-semibold text-primary"
        >
          {ownerName ? initials(ownerName) : "–"}
        </span>
      </div>
      {!hideNextAction && <NextActionLine card={card} now={now} timeZone={timeZone} />}
    </div>
  );
}

/** An open-stage card: draggable by its handle where the caller may move it, with "Премести в…". */
export function BoardCard({ card, ownerName, canMove, targets, onMove, now, timeZone, currency }: CardProps) {
  const t = useTranslations("Board");
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, disabled: !canMove });

  const handle = canMove ? (
    <button
      type="button"
      aria-label={t("dragHandle", { title: card.title })}
      className="mt-0.5 hidden shrink-0 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:text-ink focus-visible:outline-2 active:cursor-grabbing md:block"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" aria-hidden />
    </button>
  ) : null;

  const menu = canMove ? (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-1.5 text-muted-foreground"
            aria-label={t("moveToLabel", { title: card.title })}
            title={t("moveTo")}
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-52">
        {targets.map((target) => (
          <DropdownMenuItem key={target.stageId} onClick={() => onMove(card, target.stageId)}>
            {target.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <div ref={setNodeRef} className={cn(isDragging && "opacity-40")}>
      <BoardCardBody
        card={card}
        ownerName={ownerName}
        now={now}
        timeZone={timeZone}
        currency={currency}
        handle={handle}
        menu={menu}
      />
    </div>
  );
}
