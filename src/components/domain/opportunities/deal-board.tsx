"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  applyMoves,
  BOARD_PAGE_SIZE,
  type BoardCard as BoardCardData,
  type BoardData,
} from "@/domain/opportunities/board";
import type { Stage, TerminalType } from "@/domain/stages/types";
import { useStageTranslation } from "@/lib/i18n/use-stage-translation";
import type { ActionResult } from "@/lib/actions";
import { moveOpportunityStageAction } from "@/app/(dashboard)/opportunities/actions";
import { CloseOpportunityDialog } from "./close-opportunity-dialog";
import { BoardCardBody, type MoveTarget } from "./board-card";
import { BoardColumn, TerminalColumn } from "./board-column";

type Props = {
  data: BoardData;
  /** Every stage of the agency, in order. */
  stages: Stage[];
  viewer: { userId: string; role: string };
  /** Display names by user id (active and deactivated owners). */
  ownerNames: Record<string, string>;
  /** The server's clock for the page: overdue days must not depend on the browser's. */
  now: string;
  timeZone: string;
  currency: string;
};

const NO_MOVES: Record<string, string> = {};

type PendingClose = { card: BoardCardData; stageId: string; outcome: TerminalType };

/**
 * The deal board (FR-OPP-18/19/20): open stages as columns, three terminal drop targets. A move to
 * an open stage is optimistic and rolled back with a toast on an error; a drop on a terminal stage
 * opens the close dialog first and moves nothing until it is confirmed.
 */
export function DealBoard({ data, stages, viewer, ownerNames, now, timeZone, currency }: Props) {
  const t = useTranslations("Board");
  const getStageName = useStageTranslation();
  // Optimistic moves belong to the data they were made on: fresh data from the server (the action
  // revalidates the page) replaces them, so none can outlive the move it stands for.
  const [moveState, setMoveState] = useState<{ base: BoardData; moves: Record<string, string> }>({ base: data, moves: {} });
  const moves = moveState.base === data ? moveState.moves : NO_MOVES;
  function updateMoves(change: (current: Record<string, string>) => Record<string, string>) {
    setMoveState((prev) => ({ base: data, moves: change(prev.base === data ? prev.moves : {}) }));
  }
  const [shown, setShown] = useState<Record<string, number>>({});
  const [dragging, setDragging] = useState<BoardCardData | null>(null);
  const [pending, setPending] = useState<PendingClose | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const shownData = useMemo(() => applyMoves(data, moves), [data, moves]);
  const stageById = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);

  const allCards = useMemo(() => {
    const map = new Map<string, BoardCardData>();
    for (const card of [...data.columns.flatMap((c) => c.cards), ...data.terminals.flatMap((c) => c.cards)]) map.set(card.id, card);
    return map;
  }, [data]);

  function currentStageId(card: BoardCardData) {
    return moves[card.id] ?? card.stageId;
  }

  function targetsFor(card: BoardCardData): MoveTarget[] {
    return stages
      .filter((stage) => stage.id !== currentStageId(card))
      .map((stage) => ({ stageId: stage.id, label: getStageName(stage.name) }));
  }

  async function moveTo(card: BoardCardData, stageId: string) {
    const stage = stageById.get(stageId);
    if (!stage || stageId === currentStageId(card)) return;
    if (stage.is_terminal && stage.terminal_type) {
      setPending({ card, stageId, outcome: stage.terminal_type });
      return;
    }
    const before = moves[card.id];
    updateMoves((m) => ({ ...m, [card.id]: stageId }));
    const result = await moveOpportunityStageAction({ opportunity_id: card.id, stage_id: stageId });
    if (!result.success) {
      updateMoves((m) => {
        const rest = { ...m };
        delete rest[card.id];
        return before === undefined ? rest : { ...rest, [card.id]: before };
      });
      toast.error(result.error || t("moveFailed"));
    }
  }

  function handleDragStart(event: DragStartEvent) {
    setDragging(allCards.get(String(event.active.id)) ?? null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setDragging(null);
    const card = allCards.get(String(event.active.id));
    if (card && event.over) void moveTo(card, String(event.over.id));
  }

  // The dialog's form action: the board's move with the close the stage's type asks for.
  function closeAction(p: PendingClose) {
    return async (_prev: ActionResult, formData: FormData): Promise<ActionResult> => {
      const result = await moveOpportunityStageAction({
        opportunity_id: p.card.id,
        stage_id: p.stageId,
        close: { outcome: p.outcome, lost_reason: (formData.get("lost_reason") as string | null) || null },
      });
      return result.success ? { success: true, data: undefined } : result;
    };
  }

  return (
    <>
      <DndContext
        id="deal-board"
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div
          role="region"
          aria-label={t("boardLabel")}
          className="flex snap-x snap-mandatory gap-3 overflow-x-auto p-3 sm:snap-none sm:p-4"
        >
          {shownData.columns.map((column) => (
            <BoardColumn
              key={column.stageId}
              stageId={column.stageId}
              name={getStageName(stageById.get(column.stageId)?.name)}
              cards={column.cards}
              count={column.count}
              sum={column.sum}
              withoutValue={column.withoutValue}
              shown={shown[column.stageId] ?? BOARD_PAGE_SIZE}
              onShowMore={() => setShown((s) => ({ ...s, [column.stageId]: (s[column.stageId] ?? BOARD_PAGE_SIZE) + BOARD_PAGE_SIZE }))}
              ownerNames={ownerNames}
              viewer={viewer}
              targetsFor={targetsFor}
              onMove={(card, stageId) => void moveTo(card, stageId)}
              now={now}
              timeZone={timeZone}
              currency={currency}
            />
          ))}
          {shownData.terminals.map((terminal) => (
            <TerminalColumn
              key={terminal.stageId}
              stageId={terminal.stageId}
              name={getStageName(stageById.get(terminal.stageId)?.name)}
              cards={terminal.cards}
              count={terminal.count}
              ownerNames={ownerNames}
              now={now}
              timeZone={timeZone}
              currency={currency}
            />
          ))}
        </div>
        <DragOverlay>
          {dragging && (
            <BoardCardBody
              card={dragging}
              ownerName={dragging.assignedTo ? (ownerNames[dragging.assignedTo] ?? null) : null}
              now={now}
              timeZone={timeZone}
              currency={currency}
              className="shadow-float"
            />
          )}
        </DragOverlay>
      </DndContext>

      {pending && (
        <CloseOpportunityDialog
          key={`${pending.card.id}:${pending.stageId}`}
          open
          presetOutcome={pending.outcome}
          onOpenChange={(open) => {
            if (!open) setPending(null);
          }}
          closeAction={closeAction(pending)}
          onSuccess={() => {
            updateMoves((m) => ({ ...m, [pending.card.id]: pending.stageId }));
            setPending(null);
          }}
        />
      )}
    </>
  );
}
