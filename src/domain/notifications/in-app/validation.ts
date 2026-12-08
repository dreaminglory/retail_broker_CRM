import { z } from 'zod';
import { BELL_ROWS_READ } from './types';

/** The ids of one bell line (a group is at most the rows the bell reads), or of a few lines. */
export const markReadSchema = z.array(z.string().uuid()).min(1).max(BELL_ROWS_READ * 2);
