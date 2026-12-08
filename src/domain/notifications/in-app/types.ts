/**
 * In-app notifications (the bell; spec app-polish rules 13–16, AD-076). Rows are written by the
 * `notify_assignment()` trigger; the text is built at read time from i18n keys and the title.
 */
export const NOTIFICATION_KINDS = ['inquiry_assigned', 'deal_assigned', 'task_assigned', 'property_assigned'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationEntityType = 'inquiry' | 'opportunity' | 'task' | 'property';

/** A row of `notifications` as the bell reads it. */
export type NotificationRow = {
  id: string;
  kind: NotificationKind;
  entity_type: NotificationEntityType;
  entity_id: string;
  actor_id: string | null;
  created_at: string;
  read_at: string | null;
};

/** What a row points at, resolved under RLS at read time. */
export type NotificationTarget = {
  /** The record's current title; empty for an inquiry that names nobody ("Unknown caller"). */
  title: string;
  href: string;
};

/**
 * The rows a grouped line stands for: one actor, one kind, created in [from, to]. A handover can
 * write more rows than the bell reads, so a group is counted and marked read by this span in SQL,
 * never by the ids read.
 */
export type BellGroupSpan = {
  kind: NotificationKind;
  actorId: string;
  from: string;
  to: string;
};

/** One line of the bell: a single row, or rows of one kind by one actor within a minute. */
export type BellItem = {
  /** The rows read for the line (a single row: its id; reading it marks it). */
  ids: string[];
  /** The span of a grouped line, read by `markGroupRead`; null for a single row. */
  group: BellGroupSpan | null;
  kind: NotificationKind;
  actorName: string | null;
  /** The newest row's time. */
  createdAt: string;
  unread: boolean;
  /** The record for a single row; null for a group, which links to `href` (the filtered list). */
  title: string | null;
  href: string;
  /** For a group, every row in its span, also those past the rows read. */
  count: number;
};

/** The bell list: the newest 20 lines. */
export const BELL_ITEMS_SHOWN = 20;
/** Rows read for those lines, so a big handover doesn't hide older lines. */
export const BELL_ROWS_READ = 100;
