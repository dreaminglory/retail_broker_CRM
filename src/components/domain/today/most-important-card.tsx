"use client";

import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { ArrowRight, Flag } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ContactLinks } from "@/components/domain/calls/contact-links";
import { taskCallTarget, taskOpportunityTitle } from "@/components/domain/tasks/task-card";
import { relativeTimeBase } from "@/lib/time/relative-time";
import { cn } from "@/lib/utils";
import type { Inquiry } from "@/domain/inquiries/types";
import type { Task } from "@/domain/tasks/types";
import type { MostImportant } from "@/domain/tasks/most-important";

/** Where "Open" takes a task that is not a call: its deal, else its inquiry, else its contact. */
function taskHref(task: Task): string | null {
  if (task.opportunity_id) return `/opportunities/${task.opportunity_id}`;
  if (task.inquiry_id) return `/inquiries?id=${task.inquiry_id}`;
  if (task.contact_id) return `/contacts?id=${task.contact_id}`;
  return null;
}

/**
 * "Най-важно сега" above Закъсняло (spec work-views rule 7, `today.png`): one item, its context
 * and its own row action. A call uses the same phone-loop links as its row, so the post-call
 * prompt opens under that row and logs the same call.
 */
export function MostImportantCard({ pick, timeZone }: { pick: MostImportant<Inquiry, Task>; timeZone: string }) {
  const t = useTranslations("Today.mostImportant");
  const tTask = useTranslations("TaskCard");
  const tCall = useTranslations("phoneLoop");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const relative = (iso: string) => {
    const date = new Date(iso);
    return format.relativeTime(date, relativeTimeBase(date, now));
  };

  let title: string;
  let context: (string | null | undefined)[];
  let action: React.ReactNode = null;
  const open = (href: string, label: string) => (
    <Link href={href} className={cn(buttonVariants({ size: "sm" }), "shrink-0")}>
      {label}
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  );

  if (pick.kind === "inquiry") {
    const inquiry = pick.item;
    const name = inquiry.caller_name || inquiry.caller_phone || inquiry.caller_email || t("unknownCaller");
    title = t("inquiryTitle", { name });
    context = [inquiry.subject, t("received", { relative: relative(inquiry.received_at) })];
    action = open(`/inquiries?id=${inquiry.id}`, t("open"));
  } else {
    const task = pick.item;
    const due = task.due_at;
    title = task.title;
    context = [
      task.task_type === "call" ? task.call_phone?.name : null,
      taskOpportunityTitle(task) ?? (task.property ? task.property.address ?? `#${task.property.code}` : null),
      due &&
        (pick.kind === "overdue"
          ? tTask("overdueSince", { relative: relative(due) })
          : t("dueBy", { time: format.dateTime(new Date(due), { hour: "2-digit", minute: "2-digit", timeZone }) })),
    ];
    const href = taskHref(task);
    if (task.task_type === "call" && task.call_phone) {
      const unknownName = tCall("unknownName");
      action = (
        <ContactLinks
          value={task.call_phone.value}
          type={task.call_phone.type}
          name={task.call_phone.name || unknownName}
          showLabels
          callTarget={taskCallTarget(task, unknownName)}
        />
      );
    } else if (href) {
      action = open(href, t("open"));
    }
  }

  return (
    <section
      aria-label={t("label")}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-info-line bg-info-soft px-4 py-4 sm:px-5"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
        <Flag className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-small font-semibold uppercase tracking-wide text-warning-ink">{t("label")}</p>
        <p className="mt-0.5 text-body-strong text-ink [overflow-wrap:anywhere]">{title}</p>
        <p className="mt-0.5 text-small text-muted-foreground [overflow-wrap:anywhere]">
          {context.filter(Boolean).join(" · ")}
        </p>
      </div>
      {action}
    </section>
  );
}
