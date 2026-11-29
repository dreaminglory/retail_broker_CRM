import { beforeAll, expect, it } from 'vitest';
import { describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { OpportunityRepository } from './repository';

/** Seeded (supabase/seed.sql): the known buyers' deals. */
const ALPHA_OPP_1 = '11111111-6666-6666-6666-666666666661';
const BETA_OPP_2 = '22222222-6666-6666-6666-666666666662';

/** The deal temperatures "Най-важно сега" breaks ties with (spec work-views rule 7). */
describeServices('OpportunityRepository.findTemperatures against the local stack', () => {
  let manager: TestSession;

  beforeAll(async () => {
    manager = await signInAs('manager@alpha.bg');
  });

  it("gives the agency's deals their temperature and leaves others out", async () => {
    const { data: own } = await manager.db.from('opportunities').select('temperature').eq('id', ALPHA_OPP_1).single();

    const temperatures = await new OpportunityRepository(manager.db).findTemperatures([ALPHA_OPP_1, BETA_OPP_2], manager.agencyId);

    expect(temperatures).toEqual({ [ALPHA_OPP_1]: own!.temperature });
  });

  it('asks nothing for no ids', async () => {
    expect(await new OpportunityRepository(manager.db).findTemperatures([], manager.agencyId)).toEqual({});
  });
});
