import { describe, expect, it } from 'vitest';
import { isViewingTask } from './viewing-task';

describe('isViewingTask (AD-073: every viewing completes through its dialog)', () => {
  it('follows the loaded viewing when the list embeds it', () => {
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: 'o', viewing: { id: 'v', status: 'scheduled' } })).toBe(true);
    // A legacy viewing task with a property but no viewing record (no due date): a plain task.
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: 'o', viewing: null })).toBe(false);
  });

  it('falls back to the fields when the viewing was not loaded', () => {
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: 'o' })).toBe(true);
    expect(isViewingTask({ task_type: 'viewing', property_id: null, opportunity_id: 'o' })).toBe(false);
    expect(isViewingTask({ task_type: 'call', property_id: 'p', opportunity_id: 'o' })).toBe(false);
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: null })).toBe(false);
  });
});
