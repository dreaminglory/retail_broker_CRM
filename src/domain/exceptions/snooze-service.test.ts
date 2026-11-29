import { describe, expect, it } from 'vitest';
import { snoozeWriteFailure } from './snooze-service';

describe('snoozeWriteFailure', () => {
  it('passes the RPC refusals through as their i18n keys', () => {
    expect(snoozeWriteFailure({ code: 'P0001', message: 'ExceptionsPage.snooze.errors.critical' }).code).toBe('ExceptionsPage.snooze.errors.critical');
    expect(snoozeWriteFailure({ code: 'P0001', message: 'errors.forbidden' }).code).toBe('errors.forbidden');
  });

  it('turns two snoozes of one deal at the same moment into "someone just snoozed it" (review finding 3)', () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "uq_exception_snoozes_open"' };
    expect(snoozeWriteFailure(error).code).toBe('ExceptionsPage.snooze.errors.concurrent');
  });

  it('anything else is a save failure', () => {
    expect(snoozeWriteFailure({ code: '23505', message: 'duplicate key value violates unique constraint "other"' }).code).toBe('errors.saveFailed');
    expect(snoozeWriteFailure({ code: 'P0001', message: 'some text' }).code).toBe('errors.saveFailed');
  });
});
