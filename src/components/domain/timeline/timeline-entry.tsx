"use client";

import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import { MessageSquare, CheckCircle2, ClipboardList, ArrowRightLeft, UserCircle2, Flag, Mail, Plus, Link2, Tag, ListChecks, Phone, MessageCircle, PencilLine, ContactRound, Eye, HandCoins, Banknote, FilePen } from "lucide-react";
import type { TaskChannel } from "@/domain/tasks/types";
import { NoteCard } from "@/components/domain/notes/note-card";
import { Badge } from "@/components/ui/badge";
import type { TimelineEntry } from "@/domain/timeline/types";
import { describeAudit } from "@/domain/timeline/audit-event";
import { useFormatter, useTranslations } from "next-intl";
import { AuditEventBody, auditEventTitle } from "./audit-event-view";
import { useTaskOutcome } from "@/components/domain/tasks/task-outcome";

/** A logged call's channel on the timeline (spec phone-loop rule 10). */
const CHANNEL_ICONS: Record<TaskChannel, React.ComponentType<{ className?: string }>> = {
  phone: Phone,
  viber: MessageCircle,
  whatsapp: MessageCircle,
  email: Mail,
};
const CHANNEL_TINT: Partial<Record<TaskChannel, string>> = {
  viber: "text-primary",
  whatsapp: "text-primary",
};

interface TimelineEntryProps {
  entry: TimelineEntry;
  currentUserId?: string;
  onUpdateNote?: (noteId: string, content: string, isPinned: boolean) => Promise<void>;
  onDeleteNote?: (noteId: string) => Promise<void>;
  /** On the property timeline, link rows name their deal instead of the property. */
  showDeal?: boolean;
}

export function TimelineEntryItem({ entry, currentUserId, onUpdateNote, onDeleteNote, showDeal }: TimelineEntryProps) {
  const t = useTranslations("Timeline");
  const outcomeText = useTaskOutcome();
  const ago = useRelativeTime();
  const format = useFormatter();
  const tInquiry = useTranslations("InquiryCard");
  const tChannel = useTranslations("phoneLoop.sheet.channels");
  // A logged call shows how it happened on its completion (rule 10).
  const channel = entry.type === "task" && entry.isCompletionEvent ? (entry.data.channel ?? null) : null;
  const ChannelIcon = channel ? CHANNEL_ICONS[channel] : null;
  const event = entry.type === 'audit' ? describeAudit(entry.data) : null;

  const getIcon = () => {
    switch (entry.type) {
      case 'note': return <MessageSquare className="h-4 w-4 text-primary" />;
      case 'task': 
        return entry.isCompletionEvent 
          ? <CheckCircle2 className="h-4 w-4 text-done" />
          : <ClipboardList className="h-4 w-4 text-muted-foreground" />;
      case 'audit':
        switch (event?.kind) {
          case 'created':
          case 'propertyCreated':
          case 'listingCreated':
            return <Plus className="h-4 w-4 text-muted-foreground" />;
          case 'stage':
            return <ArrowRightLeft className="h-4 w-4 text-muted-foreground" />;
          case 'assignment':
            return <UserCircle2 className="h-4 w-4 text-muted-foreground" />;
          case 'listingPrice':
            return <Tag className="h-4 w-4 text-muted-foreground" />;
          case 'propertyLink':
            return <Link2 className="h-4 w-4 text-muted-foreground" />;
          case 'requirement':
            return <ListChecks className="h-4 w-4 text-muted-foreground" />;
          case 'contactDetails':
            return <PencilLine className="h-4 w-4 text-muted-foreground" />;
          case 'contactMethod':
            return <ContactRound className="h-4 w-4 text-muted-foreground" />;
          case 'viewing':
            return <Eye className={event.event === 'done' ? 'h-4 w-4 text-primary' : 'h-4 w-4 text-muted-foreground'} />;
          case 'offerDeposit':
            return <Banknote className="h-4 w-4 text-primary" />;
          case 'mandate':
            return <FilePen className={event.event === 'added' || event.event === 'renewed' ? 'h-4 w-4 text-primary' : 'h-4 w-4 text-muted-foreground'} />;
          case 'offer':
            return <HandCoins className={event.event === 'accepted' ? 'h-4 w-4 text-primary' : 'h-4 w-4 text-muted-foreground'} />;
          default:
            return <Flag className="h-4 w-4 text-muted-foreground" />;
        }
      case 'inquiry': return <Mail className="h-4 w-4 text-muted-foreground" />;
      default: return <MessageSquare className="h-4 w-4" />;
    }
  };

  return (
    <div className="relative pl-8 py-4">
      {/* Timeline line */}
      <div className="absolute left-[15px] top-0 bottom-0 w-px bg-border" />
      
      {/* Icon node */}
      <div className="absolute left-0 top-5 h-8 w-8 rounded-full border bg-background flex items-center justify-center z-10">
        {getIcon()}
      </div>

      <div className="space-y-2">
        {entry.type === 'note' && onUpdateNote && onDeleteNote ? (
          <NoteCard 
            note={entry.data}
            currentUserId={currentUserId}
            onUpdate={onUpdateNote}
            onDelete={onDeleteNote}
          />
        ) : (
          <div className="p-4 rounded-lg border bg-card text-sm" data-testid="timeline-entry">
            <div className="flex justify-between items-start mb-2">
              <div className="font-semibold text-foreground">
                {entry.type === 'task' && (
                  entry.isCompletionEvent ? t("events.taskCompleted") : t("events.taskCreated")
                )}
                {event && auditEventTitle(t, event)}
                {entry.type === 'inquiry' && (entry.data.joined ? t("events.joinedInquiry") : t("events.newInquiry"))}
              </div>
              <div className="text-xs text-muted-foreground flex flex-col items-end gap-1">
                <span>{ago(entry.timestamp)}</span>
                {/* Author Info — uses display_name from profiles (Slice 4.2) */}
                {'author' in entry.data && entry.data.author && (
                  <span className="text-xs">
                    {entry.data.author.display_name || entry.data.author.email}
                  </span>
                )}
                {/* No user behind an audit row: an import job or a cron (data-history rule 4). */}
                {entry.type === 'audit' && !entry.data.performed_by && (
                  <span className="text-xs">{t("system")}</span>
                )}
              </div>
            </div>

            {/* Entry Content */}
            {entry.type === 'task' && (
              <div className="text-muted-foreground">
                <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  {entry.data.title}
                  {channel && ChannelIcon && (
                    <Badge variant="outline" className="gap-1 font-normal" data-testid="call-channel">
                      <ChannelIcon className={`h-3 w-3 ${CHANNEL_TINT[channel] ?? ""}`} aria-hidden />
                      {tChannel(channel)}
                    </Badge>
                  )}
                </p>
                {entry.isCompletionEvent && entry.data.outcome && (
                  <p className="mt-2 text-foreground p-3 bg-muted/30 rounded border border-dashed">
                    <span className="text-muted-foreground block text-xs mb-1 uppercase tracking-wider font-semibold">{t("outcomeLabel")}</span>
                    {outcomeText(entry.data.outcome)}
                  </p>
                )}
              </div>
            )}

            {entry.type === 'audit' && event && (
              <div className="text-muted-foreground space-y-1">
                <AuditEventBody event={event} data={entry.data} showDeal={showDeal} />
              </div>
            )}

            {entry.type === 'inquiry' && (
              <div className="text-muted-foreground space-y-2">
                <div className="flex gap-2">
                  <Badge variant="secondary">{tInquiry(`status.${entry.data.status}` as never)}</Badge>
                  {entry.data.source_description && <Badge variant="outline">{entry.data.source_description}</Badge>}
                </div>
                {entry.data.joined && entry.data.joined_at && (
                  <p className="text-xs" data-testid="inquiry-joined-on">
                    {t("inquiryJoinedOn", {
                      date: format.dateTime(new Date(entry.data.joined_at), { dateStyle: "medium", timeStyle: "short" }),
                    })}
                  </p>
                )}
                {entry.data.subject && <p className="font-medium text-foreground">{entry.data.subject}</p>}
                {entry.data.description && <p className="text-sm border-l-2 pl-3 py-1 text-muted-foreground/80 italic">{entry.data.description}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
