import { describe, expect, it } from 'vitest';
import { pickMostImportant, type MostImportantInput } from './most-important';

const NOW = new Date('2026-11-23T10:00:00Z');
const ME = 'me';
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const inMinutes = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString();

const inquiry = (id: string, waited: number, assigned_to: string | null = ME) => ({ id, received_at: minutesAgo(waited), assigned_to });
const task = (id: string, due_at: string, opportunity_id: string | null = null) => ({ id, due_at, opportunity_id });

function input(overrides: Partial<MostImportantInput> = {}): MostImportantInput {
  return {
    userId: ME,
    newInquiries: [inquiry('inq-1', 20)],
    overdue: [task('late-1', minutesAgo(60 * 24))],
    dueToday: [task('today-1', inMinutes(90))],
    dealTemperature: {},
    thresholdMinutes: 15,
    now: NOW,
    ...overrides,
  };
}

describe('pickMostImportant (spec work-views rule 7, AC-5, FR-TOD-08)', () => {
  it('picks, in turn as each is removed: a waiting inquiry, the most overdue task, the next task today, nothing', () => {
    expect(pickMostImportant(input())).toMatchObject({ kind: 'inquiry', item: { id: 'inq-1' } });
    expect(pickMostImportant(input({ newInquiries: [] }))).toMatchObject({ kind: 'overdue', item: { id: 'late-1' } });
    expect(pickMostImportant(input({ newInquiries: [], overdue: [] }))).toMatchObject({ kind: 'today', item: { id: 'today-1' } });
    expect(pickMostImportant(input({ newInquiries: [], overdue: [], dueToday: [] }))).toBeNull();
  });

  it('skips an inquiry under the threshold, or at it exactly', () => {
    expect(pickMostImportant(input({ newInquiries: [inquiry('inq-1', 10)] }))?.kind).toBe('overdue');
    expect(pickMostImportant(input({ newInquiries: [inquiry('inq-1', 15)] }))?.kind).toBe('overdue');
    expect(pickMostImportant(input({ newInquiries: [inquiry('inq-1', 16)], thresholdMinutes: 15 }))?.kind).toBe('inquiry');
  });

  it("skips an inquiry that isn't mine", () => {
    expect(pickMostImportant(input({ newInquiries: [inquiry('inq-1', 60, 'someone'), inquiry('inq-2', 60, null)] }))?.kind).toBe('overdue');
  });

  it('picks the oldest waiting inquiry, then the lower id', () => {
    const picked = pickMostImportant(input({ newInquiries: [inquiry('inq-b', 30), inquiry('inq-c', 90), inquiry('inq-a', 90)] }));
    expect(picked).toMatchObject({ kind: 'inquiry', item: { id: 'inq-a' } });
  });

  it('picks the most overdue task', () => {
    const picked = pickMostImportant(
      input({ newInquiries: [], overdue: [task('late-1', minutesAgo(60)), task('late-2', minutesAgo(600))] }),
    );
    expect(picked?.item.id).toBe('late-2');
  });

  // Founder decision 4 (2026-11-29): the time decides; a hot deal only breaks a tie on the same time.
  it('keeps the most overdue task first, even against a hot deal', () => {
    const overdue = [task('hot', minutesAgo(1), 'hot-deal'), task('cold', minutesAgo(60 * 24 * 10), 'cold-deal')];
    const temperatures = { 'hot-deal': 'hot', 'cold-deal': 'cold' } as const;
    expect(pickMostImportant(input({ newInquiries: [], overdue, dealTemperature: temperatures }))?.item.id).toBe('cold');

    const dueToday = [task('later-hot', inMinutes(120), 'hot-deal'), task('sooner', inMinutes(30), 'cold-deal')];
    expect(pickMostImportant(input({ newInquiries: [], overdue: [], dueToday, dealTemperature: temperatures }))?.item.id).toBe('sooner');
  });

  it('breaks a tie on the same time with the hot deal, then the id', () => {
    const same = minutesAgo(60);
    const overdue = [task('b', same, 'cold-deal'), task('c', same, 'hot-deal'), task('a', same, 'warm-deal')];
    const temperatures = { 'hot-deal': 'hot', 'cold-deal': 'cold', 'warm-deal': 'warm' } as const;
    expect(pickMostImportant(input({ newInquiries: [], overdue, dealTemperature: temperatures }))?.item.id).toBe('c');
    expect(pickMostImportant(input({ newInquiries: [], overdue }))?.item.id).toBe('a');
  });
});
