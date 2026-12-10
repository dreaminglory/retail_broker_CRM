/**
 * Real Supabase clients for service integration tests (AD-043).
 *
 * The suites run against the local stack as the seeded users, so RLS and triggers apply as they
 * do in the app. Without SUPABASE_TEST_URL they skip: `npm run test:services` sets it.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe } from 'vitest';

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const SEEDED_PASSWORD = 'password123';

export type SeededLogin = `${'owner' | 'manager' | 'broker'}@${'alpha' | 'beta'}.bg`;

export type TestSession = { db: SupabaseClient; userId: string; agencyId: string };

export const describeServices = describe.skipIf(!process.env.SUPABASE_TEST_URL);

/** The suites sign in with the seeded password and delete rows, so a hosted project is refused. */
export function assertLocalUrl(url: string): void {
  if (!LOCAL_HOSTS.includes(new URL(url).hostname)) {
    throw new Error(`Service tests only run against a local stack, not ${url}`);
  }
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run the suites with npm run test:services.`);
  return value;
}

/** Kong's answer when its upstream closed the connection before reading the request. */
const UNSENT_MESSAGE = 'An invalid response was received from the upstream server';
const UNSENT_RETRIES = 2;

/**
 * The local stack's Kong keeps idle connections to PostgREST for 60 s, and PostgREST closes them
 * after 60 s idle. Now and then Kong sends a request on a connection PostgREST is closing at that
 * moment: PostgREST never reads it, and Kong answers 502 with UNSENT_MESSAGE. Under a full
 * `npm run test:services` run that failed about one test in two runs, each time a different one.
 * Only that answer is sent again (the request was never handled); any other one, a 502 from
 * PostgREST itself included, is returned as it is.
 */
export function retryUnsentRequests(inner: typeof fetch): typeof fetch {
  return async (input, init) => {
    const body = init?.body;
    const resendable = body === undefined || body === null || typeof body === 'string';
    for (let attempt = 0; ; attempt++) {
      const response = await inner(input, init);
      if (response.status !== 502 || !resendable || attempt === UNSENT_RETRIES) return response;
      const text = await response.clone().text();
      if (!text.includes(UNSENT_MESSAGE)) return response;
    }
  };
}

function newClient(key: string): SupabaseClient {
  const url = env('SUPABASE_TEST_URL');
  assertLocalUrl(url);
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: retryUnsentRequests(fetch) },
  });
}

/** A seeded login, or a member a test made with the seeded password. */
export async function signInAs(email: SeededLogin | (string & {})): Promise<TestSession> {
  const db = newClient(env('SUPABASE_TEST_ANON_KEY'));

  const { data, error } = await db.auth.signInWithPassword({ email, password: SEEDED_PASSWORD });
  if (error) throw new Error(`Could not sign in as ${email}: ${error.message}`);

  // The stack's containers can run a second or two behind the host, so PostgREST sometimes
  // answers a fresh token with "JWT issued at future". Waiting a moment clears it.
  let membership: { agency_id: string } | null = null;
  let membershipError: { message: string } | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    ({ data: membership, error: membershipError } = await db
      .from('agency_memberships')
      .select('agency_id')
      .eq('user_id', data.user.id)
      .eq('status', 'active')
      .single());
    if (!membershipError || !membershipError.message.includes('issued at future')) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (membershipError || !membership) {
    throw new Error(`${email} has no active membership: ${membershipError?.message}`);
  }

  return { db, userId: data.user.id, agencyId: membership.agency_id };
}

/** Each suite tracks the rows it creates, and removes them with the service role afterwards. */
export function createRowCleanup() {
  const rows: { table: string; id: string }[] = [];

  return {
    track(table: string, id: string | null | undefined): void {
      if (id) rows.push({ table, id });
    },
    async run(): Promise<void> {
      if (rows.length === 0) return;
      const admin = newClient(env('SUPABASE_TEST_SERVICE_ROLE_KEY'));
      for (const { table, id } of rows.splice(0).reverse()) {
        const { error } = await admin.from(table).delete().eq('id', id);
        if (error) throw new Error(`Cleanup of ${table} ${id} failed: ${error.message}`);
      }
    },
  };
}

/** The service-role client, for what the app does through the admin client: setup and the cron route. */
export function adminClient(): SupabaseClient {
  return newClient(env('SUPABASE_TEST_SERVICE_ROLE_KEY'));
}

export type ScratchMember = TestSession & { email: string };

/**
 * An agency of the suite's own, for a test that counts every row of an agency (a tab count, a
 * health figure, everyone a digest run reaches). The suites run in parallel against one database
 * and write Alpha and Beta all the time, so such a count in a seeded agency moves under the test.
 * `remove()` deletes the agency (its rows cascade) and then the members it made.
 */
export async function createScratchAgency(label: string) {
  const admin = adminClient();
  const tag = `${label}-${crypto.randomUUID().slice(0, 8)}`;
  const { data, error } = await admin
    .from('agencies')
    .insert({ name: `Scratch ${tag}`, slug: `scratch-${tag}`, settings: { timezone: 'Europe/Sofia' } })
    .select('id')
    .single();
  if (error) throw new Error(`Could not create a scratch agency: ${error.message}`);
  const agencyId: string = data.id;
  const userIds: string[] = [];

  return {
    agencyId,

    /** A member made with the seeded password, signed in. */
    async addMember(role: 'owner' | 'manager' | 'broker'): Promise<ScratchMember> {
      const email = `${tag}-${role}-${userIds.length}@scratch.test`;
      const created = await admin.auth.admin.createUser({ email, password: SEEDED_PASSWORD, email_confirm: true });
      if (created.error) throw new Error(`Could not create ${email}: ${created.error.message}`);
      userIds.push(created.data.user.id);
      const { error: membershipError } = await admin
        .from('agency_memberships')
        .insert({ agency_id: agencyId, user_id: created.data.user.id, role, status: 'active' });
      if (membershipError) throw new Error(`Could not add ${email}: ${membershipError.message}`);
      return { ...(await signInAs(email)), email };
    },

    /** One open pipeline stage: a new agency has none. */
    async addOpenStage(): Promise<string> {
      const { data: stage, error: stageError } = await admin
        .from('stages')
        .insert({ agency_id: agencyId, name: 'Open', sort_order: 1 })
        .select('id')
        .single();
      if (stageError) throw new Error(`Could not add a stage: ${stageError.message}`);
      return stage.id;
    },

    async remove(): Promise<void> {
      const { error: agencyError } = await admin.from('agencies').delete().eq('id', agencyId);
      if (agencyError) throw new Error(`Cleanup of scratch agency ${agencyId} failed: ${agencyError.message}`);
      for (const id of userIds.splice(0)) {
        const { error: userError } = await admin.auth.admin.deleteUser(id);
        if (userError) throw new Error(`Cleanup of scratch user ${id} failed: ${userError.message}`);
      }
    },
  };
}
