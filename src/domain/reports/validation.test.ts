import { describe, expect, it } from 'vitest';
import { reportParamsSchema } from './validation';

const UUID = '3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60';

describe('reportParamsSchema', () => {
  it('defaults to the month with no broker', () => {
    expect(reportParamsSchema.parse({})).toEqual({ period: 'month', broker: undefined });
  });

  it('accepts each period and a broker uuid', () => {
    for (const period of ['week', 'month', 'quarter', 'year']) {
      expect(reportParamsSchema.parse({ period, broker: UUID })).toEqual({ period, broker: UUID });
    }
  });

  it('falls back to the month on an invalid period', () => {
    expect(reportParamsSchema.parse({ period: 'decade' }).period).toBe('month');
    expect(reportParamsSchema.parse({ period: '' }).period).toBe('month');
  });

  it('drops an invalid broker instead of failing', () => {
    expect(reportParamsSchema.parse({ broker: 'not-a-uuid' }).broker).toBeUndefined();
    expect(reportParamsSchema.parse({ broker: '' }).broker).toBeUndefined();
  });

  it('takes the first value of a repeated param', () => {
    expect(reportParamsSchema.parse({ period: ['year', 'week'], broker: [UUID, 'x'] })).toEqual({
      period: 'year',
      broker: UUID,
    });
  });
});
