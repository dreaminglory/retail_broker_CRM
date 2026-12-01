/**
 * Viewings (spec: property-deals, AD-073). A viewing is a record with exactly one `viewing`
 * task: the task carries Today, the deal's next action and the digest; the viewing carries the
 * attendees, the interest and the feedback. Written only through RPCs and the task sync trigger.
 */

export type ViewingStatus = 'scheduled' | 'done' | 'cancelled' | 'no_show';

export type ViewingInterest = 'high' | 'medium' | 'low' | 'none';

export type ViewingAttendeeRole = 'client' | 'owner' | 'co_broker' | 'other';

export type Viewing = {
  id: string;
  agency_id: string;
  opportunity_id: string;
  property_id: string;
  task_id: string;
  scheduled_at: string;
  duration_minutes: number;
  assigned_to: string | null;
  status: ViewingStatus;
  /** Set on `done`; NULL only on a migrated `done` viewing. */
  interest: ViewingInterest | null;
  feedback: string | null;
  cancel_reason: string | null;
  completed_at: string | null;
  /** Backfilled from a viewing task made before the module. */
  migrated: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Exactly one of `contact_id` and `user_id` is set. */
export type ViewingAttendee = {
  id: string;
  viewing_id: string;
  contact_id: string | null;
  user_id: string | null;
  role: ViewingAttendeeRole;
  /** The contact's display name, or the member's profile name. */
  name: string | null;
};

export type ViewingWithAttendees = Viewing & { attendees: ViewingAttendee[] };
