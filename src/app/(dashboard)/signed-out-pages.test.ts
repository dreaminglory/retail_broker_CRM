import { describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

/**
 * A page renders in parallel with the dashboard layout, so the layout's redirect does not guard
 * it: with a stale session (a user removed by `supabase db reset`), `getUser()` is null and each
 * page must send the visitor to sign in itself, not crash on `user.id`.
 */
vi.mock('server-only', () => ({}));

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  getLocale: async () => 'bg',
}));
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const ID = '11111111-6666-6666-6666-666666666661';
const list = { searchParams: Promise.resolve({}) };
const detail = { params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) };

// Loaded here, not inside each test: under the parallel coverage run, loading a page's module
// graph alone can take longer than the 5 s test timeout.
const [inquiries, contacts, contact, dashboard, opportunities, opportunity] = await Promise.all([
  import('./inquiries/page'),
  import('./contacts/page'),
  import('./contacts/[id]/page'),
  import('./dashboard/page'),
  import('./opportunities/page'),
  import('./opportunities/[id]/page'),
]);

const pages: [string, () => Promise<unknown>][] = [
  ['inquiries', () => inquiries.default(list)],
  ['contacts', () => contacts.default(list)],
  ['contacts/[id]', () => contact.default(detail)],
  ['dashboard', () => dashboard.default(list)],
  ['opportunities', () => opportunities.default(list)],
  ['opportunities/[id]', () => opportunity.default(detail)],
];

describe('dashboard pages, signed out', () => {
  it.each(pages)('%s sends the visitor to sign in', async (_name, render) => {
    fake = createFakeSupabase({ role: 'broker', signedOut: true });
    redirect.mockClear();

    await expect(render()).rejects.toThrow('NEXT_REDIRECT /login');
    expect(redirect).toHaveBeenCalledWith('/login');
  });
});
