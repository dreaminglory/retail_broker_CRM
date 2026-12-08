import { z } from 'zod';
import { RECENT_ENTITY_TYPES } from './types';

export const recordViewSchema = z.object({
  type: z.enum(RECENT_ENTITY_TYPES),
  id: z.string().uuid(),
});
