import { z } from 'zod';
import { REPORT_PERIODS } from './periods';

/** `?period=` and `?broker=` may repeat in a URL; the first value counts. */
const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/**
 * Табло and Отчети search params. Anything invalid falls back instead of failing the page:
 * an unknown period is the month, a malformed broker is "all".
 */
export const reportParamsSchema = z.object({
  period: z.preprocess(first, z.enum(REPORT_PERIODS)).catch('month'),
  broker: z.preprocess(first, z.string().uuid().optional()).catch(undefined),
});

export type ReportParams = z.infer<typeof reportParamsSchema>;
