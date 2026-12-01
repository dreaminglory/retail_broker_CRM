import { describe, expect, it } from 'vitest';
import { chosenAttendees, ownerChoices } from './attendees';

const ivan = { contact_id: 'c-ivan', name: 'Ivan' };
const maria = { contact_id: 'c-maria', name: 'Maria' };
const owner = { contact_id: 'c-owner', name: 'Owner' };

describe('ownerChoices', () => {
  it('lists an owner who is also the deal contact once, as the client', () => {
    expect(ownerChoices([ivan], [owner, ivan])).toEqual([owner]);
  });
});

describe('chosenAttendees', () => {
  it('takes every deal contact as client by default and no owner', () => {
    expect(chosenAttendees([ivan, maria], [owner], new Set(), new Set())).toEqual([
      { contact_id: 'c-ivan', role: 'client' },
      { contact_id: 'c-maria', role: 'client' },
    ]);
  });

  it('drops an unticked client and adds a ticked owner', () => {
    expect(chosenAttendees([ivan, maria], [owner], new Set(['c-maria']), new Set(['c-owner']))).toEqual([
      { contact_id: 'c-ivan', role: 'client' },
      { contact_id: 'c-owner', role: 'owner' },
    ]);
  });
});
