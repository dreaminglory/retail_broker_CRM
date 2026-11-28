import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { OpportunityService } from './service';

/** A client whose rpc returns these rows, as smart_list_opportunities would. */
function rpcReturning(rows: Record<string, unknown>[]) {
  return { rpc: async () => ({ data: rows, error: null }) } as unknown as SupabaseClient;
}

describe('OpportunityService.listPage: the agency check in code (AGENTS.md)', () => {
  it('returns the rows of the agency it was asked for', async () => {
    const service = new OpportunityService(rpcReturning([{ id: 'd1', agency_id: 'alpha', total_count: 1 }]));

    const page = await service.listPage('alpha', { limit: 50 });

    expect(page.rows.map((r) => r.id)).toEqual(['d1']);
    expect(page.total).toBe(1);
  });

  it('refuses rows of another agency rather than showing them', async () => {
    const service = new OpportunityService(
      rpcReturning([
        { id: 'd1', agency_id: 'alpha', total_count: 2 },
        { id: 'd2', agency_id: 'beta', total_count: 2 },
      ])
    );

    await expect(service.listPage('alpha', { limit: 50 })).rejects.toMatchObject({ code: 'errors.loadFailed' });
  });
});

describe('OpportunityService.bulkUpdate (FR-OPP-17)', () => {
  const IDS = ['d1', 'd2'];

  /** A client whose agency check finds these ids and whose rpc records its call. */
  function bulkClient(found: string[], rpc: { data?: unknown; error?: { code?: string; message: string } | null }) {
    const calls: { fn: string; args: unknown }[] = [];
    const filters: Record<string, unknown> = {};
    const chunks: number[] = [];
    const query = {
      select: () => query,
      eq: (col: string, val: unknown) => { filters[col] = val; return query; },
      // Answers each chunk with the ids of it the agency has, as PostgREST would.
      in: (col: string, val: string[]) => {
        filters[col] = val;
        chunks.push(val.length);
        return Promise.resolve({ data: val.filter((id) => found.includes(id)).map((id) => ({ id })), error: null });
      },
    };
    const db = {
      from: () => query,
      rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return { data: rpc.data ?? null, error: rpc.error ?? null }; },
    } as unknown as SupabaseClient;
    return { db, calls, filters, chunks };
  }

  it('checks the ids against the agency, then calls the RPC with one change', async () => {
    const { db, calls, filters } = bulkClient(IDS, { data: { updated: 2, unchanged: 0, skipped: 0 } });

    const result = await new OpportunityService(db).bulkUpdate('alpha', IDS, { assigned_to: 'u1' });

    expect(result).toEqual({ updated: 2, unchanged: 0, skipped: 0 });
    expect(filters.agency_id).toBe('alpha');
    expect(calls).toEqual([{ fn: 'bulk_update_opportunities', args: { p_ids: IDS, p_change: { assigned_to: 'u1' } } }]);
  });

  it('refuses a selection with a deal of another agency without calling the RPC', async () => {
    const { db, calls } = bulkClient(['d1'], { data: { updated: 1, skipped: 0 } });

    await expect(new OpportunityService(db).bulkUpdate('alpha', IDS, { stage_id: 's1' })).rejects.toMatchObject({
      code: 'errors.not_found',
    });
    expect(calls).toEqual([]);
  });

  it('passes the RPC error key on', async () => {
    const { db } = bulkClient(IDS, { error: { code: 'P0001', message: 'errors.assignee_not_member' } });

    await expect(new OpportunityService(db).bulkUpdate('alpha', IDS, { assigned_to: 'u9' })).rejects.toMatchObject({
      code: 'errors.assignee_not_member',
    });
  });

  it('checks a large selection in chunks, so the query URL stays short', async () => {
    const ids = Array.from({ length: 150 }, (_, n) => `d${n}`);
    const { db, calls, chunks } = bulkClient(ids, { data: { updated: 150, unchanged: 0, skipped: 0 } });

    await new OpportunityService(db).bulkUpdate('alpha', ids, { assigned_to: 'u1' });

    expect(chunks).toEqual([100, 50]);
    expect(calls).toHaveLength(1);
  });
});
