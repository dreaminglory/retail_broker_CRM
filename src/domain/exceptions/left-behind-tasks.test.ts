import { describe, expect, it } from 'vitest';
import { leftBehindTasks } from './repository';

const task = (id: string, links: { opportunity_id?: string; inquiry_id?: string; property_id?: string; contact_id?: string }, assigned_to = 'gone') => ({
  id,
  title: id,
  assigned_to,
  opportunity_id: links.opportunity_id ?? null,
  inquiry_id: links.inquiry_id ?? null,
  property_id: links.property_id ?? null,
  contact_id: links.contact_id ?? null,
});

describe('leftBehindTasks (Owner deactivated, AD-068)', () => {
  const owners = {
    deals: new Map([['d1', 'gone']]),
    inquiries: new Map([['i1', 'gone']]),
    properties: new Map([['p1', 'gone']]),
  };

  it('leaves out tasks that move with a listed deal, inquiry or property', () => {
    const tasks = [task('on-deal', { opportunity_id: 'd1' }), task('on-inquiry', { inquiry_id: 'i1' }), task('on-property', { property_id: 'p1' })];

    expect(leftBehindTasks(tasks, owners)).toEqual([]);
  });

  it('keeps tasks on nothing, on a contact, or on a record nobody lists', () => {
    const tasks = [task('alone', {}), task('on-contact', { contact_id: 'c1' }), task('closed-deal', { opportunity_id: 'd-won' })];

    expect(leftBehindTasks(tasks, owners).map((t) => t.id)).toEqual(['alone', 'on-contact', 'closed-deal']);
  });

  it("keeps a task on a listed record owned by another deactivated member: the trigger moves only the owner's own", () => {
    expect(leftBehindTasks([task('other-gone', { opportunity_id: 'd1' }, 'gone-too')], owners).map((t) => t.id)).toEqual(['other-gone']);
  });
});
