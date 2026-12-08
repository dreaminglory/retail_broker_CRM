import { z } from 'zod';
import { BELL_ROWS_READ, NOTIFICATION_KINDS } from './types';

/** The ids of one bell line (a group is at most the rows the bell reads), or of a few lines. */
export const markReadSchema = z.array(z.string().uuid()).min(1).max(BELL_ROWS_READ * 2);

/** A grouped line to mark read: its kind, actor and time span (at most the grouping minute). */
export const markGroupReadSchema = z
  .object({
    kind: z.enum(NOTIFICATION_KINDS),
    actorId: z.string().uuid(),
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
  })
  .refine((span) => Date.parse(span.from) <= Date.parse(span.to), 'validation.failed');
