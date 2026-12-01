import { afterAll, describe, expect, it, vi } from 'vitest';
import { assertLocalUrl, createRowCleanup, describeServices, retryUnsentRequests, signInAs } from './supabase-test-client';

describe('assertLocalUrl', () => {
  it('accepts a local stack', () => {
    expect(() => assertLocalUrl('http://127.0.0.1:54321')).not.toThrow();
    expect(() => assertLocalUrl('http://localhost:54321')).not.toThrow();
  });

  it('refuses a hosted project', () => {
    expect(() => assertLocalUrl('https://abc.supabase.co')).toThrow(/local/);
  });

  it('refuses a local-looking name on another host', () => {
    expect(() => assertLocalUrl('https://localhost.example.com')).toThrow(/local/);
  });
});

describe('retryUnsentRequests', () => {
  const UNSENT = JSON.stringify({ message: 'An invalid response was received from the upstream server' });
  const response = (status: number, body: string) => new Response(body, { status });

  it("sends again a request Kong could not deliver, the 502 of a keep-alive connection PostgREST closed", async () => {
    const inner = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(502, UNSENT))
      .mockResolvedValueOnce(response(201, '[{"id":"x"}]'));

    const result = await retryUnsentRequests(inner)('http://127.0.0.1:54321/rest/v1/tasks', { method: 'POST', body: '{}' });

    expect(result.status).toBe(201);
    expect(await result.text()).toBe('[{"id":"x"}]');
    expect(inner).toHaveBeenCalledTimes(2);
    expect(inner.mock.calls[1]).toEqual(inner.mock.calls[0]);
  });

  it('gives up after two more tries, with the last answer', async () => {
    const inner = vi.fn<typeof fetch>().mockImplementation(async () => response(502, UNSENT));

    const result = await retryUnsentRequests(inner)('http://127.0.0.1:54321/rest/v1/tasks');

    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({ message: 'An invalid response was received from the upstream server' });
    expect(inner).toHaveBeenCalledTimes(3);
  });

  it('never repeats a request whose body is a stream: it was read the first time', async () => {
    const inner = vi.fn<typeof fetch>().mockResolvedValue(response(502, UNSENT));
    const body = new ReadableStream({ start: (controller) => controller.close() });

    const result = await retryUnsentRequests(inner)('http://127.0.0.1:54321/rest/v1/tasks', { method: 'POST', body });

    expect(result.status).toBe(502);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it('never repeats any other answer, a 502 from PostgREST itself included', async () => {
    for (const [status, body] of [[500, UNSENT], [502, '{"message":"bad gateway"}'], [409, '{}'], [200, '[]']] as const) {
      const inner = vi.fn<typeof fetch>().mockResolvedValue(response(status, body));
      const result = await retryUnsentRequests(inner)('http://127.0.0.1:54321/rest/v1/tasks', { method: 'PATCH', body: '{}' });
      expect(result.status).toBe(status);
      expect(await result.text()).toBe(body);
      expect(inner).toHaveBeenCalledTimes(1);
    }
  });
});

describeServices('signInAs', () => {
  const cleanup = createRowCleanup();
  afterAll(() => cleanup.run());

  it('returns the seeded user with their agency', async () => {
    const { userId, agencyId } = await signInAs('broker@alpha.bg');
    const { agencyId: otherAgencyId } = await signInAs('broker@beta.bg');

    expect(userId).toBeTruthy();
    expect(agencyId).toBeTruthy();
    expect(agencyId).not.toBe(otherAgencyId);
  });

  it('keeps another agency out of reach, as RLS does in the app', async () => {
    const alpha = await signInAs('broker@alpha.bg');
    const beta = await signInAs('broker@beta.bg');

    const { data: inserted, error } = await alpha.db
      .from('contacts')
      .insert({ agency_id: alpha.agencyId, type: 'person', first_name: 'Tenant', display_name: 'Tenant Check', created_by: alpha.userId })
      .select('id')
      .single();
    expect(error).toBeNull();
    cleanup.track('contacts', inserted!.id);

    const { data: seenByBeta } = await beta.db.from('contacts').select('id').eq('id', inserted!.id);
    expect(seenByBeta).toEqual([]);
  });
});
