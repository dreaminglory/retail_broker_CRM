"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Briefcase, Building2, CheckSquare, ChevronDown, Inbox, Plus, UserPlus, type LucideIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { NEW_PARAM, shouldOpenNewMenu } from "@/lib/new-flow/new-flow";
import { cn } from "@/lib/utils";
import { NewTaskDialog } from "./new-task-dialog";

type Entry = { key: "inquiry" | "contact" | "deal" | "property" | "task"; icon: LucideIcon; href: string | null };

/** The five create flows (spec rule 10). Task has no page of its own: it opens a dialog. */
const ENTRIES: readonly Entry[] = [
  { key: "inquiry", icon: Inbox, href: `/inquiries?${NEW_PARAM}=1` },
  { key: "contact", icon: UserPlus, href: `/contacts?${NEW_PARAM}=1` },
  { key: "deal", icon: Briefcase, href: `/opportunities?${NEW_PARAM}=1` },
  { key: "property", icon: Building2, href: "/properties/new" },
  { key: "task", icon: CheckSquare, href: null },
];

/**
 * + Ново in the header on every page (FR-SHL-01): primary, without the yellow offset that marks
 * the page's own main action. `N` opens it when no field has focus.
 */
export function NewMenu() {
  const t = useTranslations("NewMenu");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!shouldOpenNewMenu(event)) return;
      // Not while a dialog or another menu is open.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          aria-label={t("open")}
          aria-keyshortcuts="N"
          className={cn(buttonVariants({ size: "sm" }), "gap-1.5 px-2.5 sm:px-3")}
        >
          <Plus className="size-4" aria-hidden />
          <span className="hidden sm:inline">{t("button")}</span>
          <ChevronDown className="hidden size-3.5 opacity-80 sm:block" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {ENTRIES.map(({ key, icon: Icon, href }) => (
            <DropdownMenuItem
              key={key}
              onClick={() => {
                if (href) router.push(href);
                else setTaskOpen(true);
              }}
            >
              <Icon className="size-4 text-muted-foreground" aria-hidden />
              {t(`items.${key}`)}
            </DropdownMenuItem>
          ))}
          <div className="mt-1 border-t border-border px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
            {t("shortcutHint")} <kbd className="ml-1 rounded border border-border px-1 font-sans">N</kbd>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewTaskDialog open={taskOpen} onOpenChange={setTaskOpen} />
    </>
  );
}
