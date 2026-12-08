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

/** One line of the bell: a single row, or rows of one kind by one actor within a minute. */
export type BellItem = {
  /** Every row the line stands for; reading the line marks them all. */
  ids: string[];
  kind: NotificationKind;
  actorName: string | null;
  /** The newest row's time. */
  createdAt: string;
  unread: boolean;
  /** The record for a single row; null for a group, which links to `href` (the filtered list). */
  title: string | null;
  href: string;
  count: number;
};

/** The bell list: the newest 20 lines. */
export const BELL_ITEMS_SHOWN = 20;
/** Rows read for those lines, so a big handover doesn't hide older lines. */
export const BELL_ROWS_READ = 100;
