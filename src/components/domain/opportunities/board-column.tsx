"use client";

import { useDroppable } from "@dnd-kit/core";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { BOARD_PAGE_SIZE, canMoveDeal, type BoardCard as BoardCardData } from "@/domain/opportunities/board";
import { cn } from "@/lib/utils";
import { BoardCard, BoardCardBody, type MoveTarget } from "./board-card";

type Shared = {
  ownerNames: Record<string, string>;
  viewer: { userId: string; role: string };
  targetsFor: (card: BoardCardData) => MoveTarget[];
  onMove: (card: BoardCardData, stageId: string) => void;
  now: string;
  timeZone: string;
  currency: string;
};

/** An open stage: name, count and sum over its cards, 50 at a time. */
export function BoardColumn({
  stageId,
  name,
  cards,
  count,
  sum,
  withoutValue,
  shown,
  onShowMore,
  ...shared
}: Shared & {
  stageId: string;
  name: string;
  cards: BoardCardData[];
  count: number;
  sum: number;
  withoutValue: number;
  shown: number;
  onShowMore: () => void;
}) {
  const t = useTranslations("Board");
  const format = useFormatter();
  const { setNodeRef, isOver } = useDroppable({ id: stageId });
  const visible = cards.slice(0, shown);
  const hidden = cards.length - visible.length;

  return (
    <section
      ref={setNodeRef}
      aria-label={name}
      className={cn(
        "flex w-[88%] shrink-0 snap-start flex-col rounded-lg bg-muted/40 p-2 sm:w-72",
        isOver && "ring-2 ring-primary"
      )}
    >
      <header className="px-1 pb-2">
        <h2 className="text-body-strong text-ink">{name}</h2>
        <p className="text-small text-muted-foreground tabular-nums">
          <span>{t("columnCount", { count })}</span>
          <span aria-hidden> · </span>
          <span title={t("sumLabel")}>
            {format.number(sum, { style: "currency", currency: shared.currency, notation: "compact", maximumFractionDigits: 1 })}
          </span>
          {withoutValue > 0 && <span> · {t("withoutValue", { count: withoutValue })}</span>}
        </p>
      </header>
      <div className="flex flex-col gap-2">
        {visible.length === 0 && <p className="px-1 py-4 text-center text-small text-muted-foreground">{t("empty")}</p>}
        {visible.map((card) => (
          <BoardCard
            key={card.id}
            card={card}
            ownerName={card.assignedTo ? (shared.ownerNames[card.assignedTo] ?? null) : null}
            canMove={canMoveDeal(shared.viewer, card.assignedTo)}
            targets={shared.targetsFor(card)}
            onMove={shared.onMove}
            now={shared.now}
            timeZone={shared.timeZone}
            currency={shared.currency}
          />
        ))}
        {hidden > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={onShowMore}>
            {t("showMore", { count: Math.min(hidden, BOARD_PAGE_SIZE) })}
          </Button>
        )}
      </div>
    </section>
  );
}

/** A terminal drop target: the deals closed into it in the last 30 days, greyed and not draggable. */
export function TerminalColumn({
  stageId,
  name,
  cards,
  count,
  ownerNames,
  now,
  timeZone,
  currency,
}: Pick<Shared, "ownerNames" | "now" | "timeZone" | "currency"> & {
  stageId: string;
  name: string;
  cards: BoardCardData[];
  count: number;
}) {
  const t = useTranslations("Board");
  const format = useFormatter();
  const { setNodeRef, isOver } = useDroppable({ id: stageId });
  return (
    <section
      ref={setNodeRef}
      aria-label={name}
      className={cn(
        "flex w-[88%] shrink-0 snap-start flex-col rounded-lg border border-dashed border-border bg-muted/20 p-2 sm:w-56",
        isOver && "border-primary bg-accent/40"
      )}
    >
      <header className="px-1 pb-2">
        <h2 className="text-body-strong text-ink">{name}</h2>
        <p className="text-small text-muted-foreground tabular-nums">
          {t("columnCount", { count })} · {t("dropToClose")}
        </p>
      </header>
      <div className="flex flex-col gap-2">
        {cards.length === 0 && <p className="px-1 py-4 text-center text-small text-muted-foreground">{t("closedEmpty")}</p>}
        {cards.map((card) => (
          <div key={card.id} className="opacity-70">
            <BoardCardBody
              card={card}
              ownerName={card.assignedTo ? (ownerNames[card.assignedTo] ?? null) : null}
              now={now}
              timeZone={timeZone}
              currency={currency}
              hideNextAction
            />
            {card.closedAt && (
              <p className="px-1 pt-0.5 text-small text-muted-foreground tabular-nums">
                {t("closedOn", { date: format.dateTime(new Date(card.closedAt), { day: "numeric", month: "short", timeZone }) })}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
