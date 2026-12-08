"use client";
import { useTranslations } from "next-intl";

import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { LeadSourceForm } from "@/components/domain/lead-sources/lead-source-form";
import type { LeadSource } from "@/domain/lead-sources/types";
import {
  createLeadSourceAction,
  updateLeadSourceAction,
  deactivateLeadSourceAction,
  reorderLeadSourcesAction,
} from "./actions";
import { Plus, Pencil, ToggleLeft, ToggleRight, GripVertical, ChevronUp, ChevronDown } from "lucide-react";
import type { ActionResult } from "@/lib/actions";

const CHANNEL_LABELS: Record<string, string> = {
  portal: "Portal",
  referral: "Referral",
  website: "Website",
  phone: "Phone",
  social: "Social",
  email: "Email",
  walk_in: "Walk-in",
  other: "Other",
};

interface LeadSourceListClientProps {
  leadSources: LeadSource[];
}

export function LeadSourceListClient({ leadSources }: LeadSourceListClientProps) {
  const t = useTranslations("SettingsLeadSources");
  const [addOpen, setAddOpen] = useState(false);
  const [editSource, setEditSource] = useState<LeadSource | null>(null);

  // FR-SRC-03: the new order shows at once and falls back to the server's order
  // when the transition ends, so a failed save rolls back by itself.
  const [active, setOptimisticActive] = useOptimistic(
    leadSources.filter((s) => s.is_active),
    (_current, next: LeadSource[]) => next
  );
  const inactive = leadSources.filter((s) => !s.is_active);
  const [isSavingOrder, startOrderTransition] = useTransition();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const dndAccessibility = {
    screenReaderInstructions: { draggable: t("dnd.instructions") },
    announcements: {
      onDragStart: () => t("dnd.started"),
      onDragOver: () => t("dnd.moved"),
      onDragEnd: () => t("dnd.dropped"),
      onDragCancel: () => t("dnd.cancelled"),
    },
  };

  function saveOrder(next: LeadSource[]) {
    startOrderTransition(async () => {
      setOptimisticActive(next);
      const result = await reorderLeadSourcesAction(
        next.map((source, index) => ({ id: source.id, sort_order: index }))
      );
      if (!result.success) toast.error(t("reorderFailed"));
    });
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= active.length) return;
    saveOrder(arrayMove(active, index, target));
  }

  function handleDragEnd({ active: dragged, over }: DragEndEvent) {
    if (!over || dragged.id === over.id) return;
    const from = active.findIndex((s) => s.id === dragged.id);
    const to = active.findIndex((s) => s.id === over.id);
    if (from < 0 || to < 0) return;
    saveOrder(arrayMove(active, from, to));
  }

  return (
    <div className="space-y-6">
      {/* Add new */}
      <div className="flex justify-end">
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger
            render={
              <Button size="sm" emphasis="action">
                <Plus className="mr-1.5 h-4 w-4" />
                {t("addLeadSource")}
              </Button>
            }
          />
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("addLeadSource")}</DialogTitle>
            </DialogHeader>
            <LeadSourceForm
              createAction={createLeadSourceAction}
              onSuccess={() => setAddOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </div>

      {/* Active sources */}
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-label uppercase text-muted-foreground">
            {t("activeCount", { count: active.length })}
          </h2>
          {active.length > 1 && (
            <p className="text-xs text-muted-foreground">
              {isSavingOrder ? t("savingOrder") : t("orderHint")}
            </p>
          )}
        </div>
        {active.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t("noActive")}
          </p>
        ) : (
          <DndContext
            id="lead-sources-dnd"
            accessibility={dndAccessibility}
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
              <SortableContext items={active.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                {active.map((source, i) => (
                  <SortableSourceRow
                    key={source.id}
                    source={source}
                    isFirst={i === 0}
                    isLast={i === active.length - 1}
                    onMoveUp={() => move(i, -1)}
                    onMoveDown={() => move(i, 1)}
                    onEdit={() => setEditSource(source)}
                  />
                ))}
              </SortableContext>
            </div>
          </DndContext>
        )}
      </div>

      {/* Inactive sources */}
      {inactive.length > 0 && (
        <div>
          <h2 className="mb-3 text-label uppercase text-muted-foreground">
            {t("inactiveCount", { count: inactive.length })}
          </h2>
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface opacity-60">
            {inactive.map((source) => (
              <SourceRow
                key={source.id}
                source={source}
                onEdit={() => setEditSource(source)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Edit dialog */}
      <Dialog open={!!editSource} onOpenChange={(o) => !o && setEditSource(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("editLeadSource")}</DialogTitle>
          </DialogHeader>
          {editSource && (
            <LeadSourceForm
              leadSource={editSource}
              createAction={createLeadSourceAction}
              updateAction={updateLeadSourceAction.bind(null, editSource.id)}
              onSuccess={() => setEditSource(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SortableSourceRow({
  source,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
  onEdit,
}: {
  source: LeadSource;
  isFirst: boolean;
  isLast: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: () => void;
}) {
  const t = useTranslations("SettingsLeadSources");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: source.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 10 : 1,
        boxShadow: isDragging ? "var(--bright-shadow-float)" : "none",
      }}
      className={`group relative flex items-center gap-1 pl-2 ${isDragging ? "bg-background" : ""}`}
    >
      <div className="flex shrink-0 items-center text-muted-foreground">
        <div
          {...attributes}
          {...listeners}
          className="cursor-grab rounded p-1 hover:bg-muted active:cursor-grabbing"
          aria-label={t("dragToReorder")}
        >
          <GripVertical className="h-4 w-4 opacity-40 group-hover:opacity-70" />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onMoveUp}
          disabled={isFirst}
          aria-label={t("moveUp", { name: source.name })}
          title={t("moveUp", { name: source.name })}
        >
          <ChevronUp className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onMoveDown}
          disabled={isLast}
          aria-label={t("moveDown", { name: source.name })}
          title={t("moveDown", { name: source.name })}
        >
          <ChevronDown className="h-4 w-4" />
        </Button>
      </div>
      <div className="min-w-0 flex-1">
        <SourceRow source={source} onEdit={onEdit} />
      </div>
    </div>
  );
}

function SourceRow({
  source,
  onEdit,
}: {
  source: LeadSource;
  onEdit: () => void;
}) {
  const t = useTranslations("SettingsLeadSources");

  const [toggling, setToggling] = useState(false);

  async function handleToggle() {
    setToggling(true);
    try {
      await deactivateLeadSourceAction(source.id);
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="flex items-center justify-between px-4 py-3">
      <div className="flex items-center gap-3">
        <div>
          <p className="text-sm font-medium">{source.name}</p>
          <p className="text-xs text-muted-foreground">
            {t(`channels.${source.channel}` as any)}
          </p>
        </div>
        {!source.is_active && (
          <Badge variant="secondary" className="text-xs">
            {t("inactiveBadge")}
          </Badge>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={onEdit}
          aria-label={t("editName", { name: source.name })}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        {source.is_active && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleToggle}
            disabled={toggling}
            aria-label={t("deactivateTitle")}
            title={t("deactivateTitle")}
          >
            <ToggleRight className="h-4 w-4 text-primary" />
          </Button>
        )}
        {!source.is_active && <ReactivateButton source={source} />}
      </div>
    </div>
  );
}

function ReactivateButton({ source }: { source: LeadSource }) {
  const t = useTranslations("SettingsLeadSources");

  const [pending, setPending] = useState(false);

  async function handleReactivate() {
    setPending(true);
    try {
      const formData = new FormData();
      formData.set("is_active", "true");
      const prevState: ActionResult = { success: false, error: "" };
      await updateLeadSourceAction(source.id, prevState, formData);
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleReactivate}
      disabled={pending}
      aria-label={t("reactivateTitle")}
      title={t("reactivateTitle")}
    >
      <ToggleLeft className="h-4 w-4 text-muted-foreground" />
    </Button>
  );
}
