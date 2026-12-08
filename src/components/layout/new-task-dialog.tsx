"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Briefcase, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TaskCreateForm } from "@/components/domain/tasks/task-create-form";
import { searchOpportunitiesQuickAction } from "@/app/(dashboard)/opportunities/actions";
import { createTaskAction, listTaskAssigneesAction } from "@/app/(dashboard)/opportunities/[id]/tasks/actions";
import type { ActiveBroker } from "@/domain/members/types";

const SEARCH_DEBOUNCE_MS = 250;

type DealChoice = { id: string; title: string };

/**
 * + Ново → Задача: a task always belongs to a deal, so the deal comes first, then the deal page's
 * own task fields (FR-SHL-01).
 */
export function NewTaskDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("NewMenu");
  const router = useRouter();
  const [deal, setDeal] = useState<DealChoice | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<DealChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [brokers, setBrokers] = useState<ActiveBroker[] | null>(null);
  const latest = useRef(0);

  // The assignees, once per open.
  useEffect(() => {
    if (!open || brokers) return;
    let live = true;
    listTaskAssigneesAction().then((result) => {
      if (!live) return;
      if (result.success) setBrokers(result.data);
      else toast.error(result.error);
    });
    return () => {
      live = false;
    };
  }, [open, brokers]);

  useEffect(() => {
    if (!open || deal || query.trim().length < 2) return;
    const request = ++latest.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const rows = await searchOpportunitiesQuickAction(query.trim());
        if (request === latest.current) setFound(rows.map((row) => ({ id: row.id, title: row.title })));
      } catch {
        if (request === latest.current) setFound([]);
      } finally {
        if (request === latest.current) setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, open, deal]);

  function handleOpenChange(next: boolean) {
    if (!next) {
      setDeal(null);
      setQuery("");
      setFound([]);
    }
    onOpenChange(next);
  }

  const searching = query.trim().length >= 2;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("taskTitle")}</DialogTitle>
        </DialogHeader>
        {deal ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-body">
                <Briefcase className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate font-medium text-ink">{deal.title}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => setDeal(null)}>
                {t("changeDeal")}
              </Button>
            </div>
            {brokers ? (
              <TaskCreateForm
                opportunityId={deal.id}
                brokers={brokers}
                createAction={createTaskAction}
                onCreated={() => {
                  toast.success(t("taskCreated"));
                  handleOpenChange(false);
                  router.refresh();
                }}
              />
            ) : (
              <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" aria-label={t("loading")} />
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="new-task-deal">{t("dealLabel")}</Label>
            <Input
              id="new-task-deal"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("dealPlaceholder")}
              autoComplete="off"
            />
            <div role="status" className="sr-only">
              {searching && !loading ? t("dealResults", { count: found.length }) : ""}
            </div>
            {searching && (
              <ul className="max-h-64 overflow-y-auto rounded-md border border-border">
                {loading && found.length === 0 ? (
                  <li className="px-3 py-2 text-body text-muted-foreground">{t("searching")}</li>
                ) : found.length === 0 ? (
                  <li className="px-3 py-2 text-body text-muted-foreground">{t("noDeals")}</li>
                ) : (
                  found.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => setDeal(row)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-body text-ink hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      >
                        <Briefcase className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{row.title}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
