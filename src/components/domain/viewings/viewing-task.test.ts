import { describe, expect, it } from 'vitest';
import { isViewingTask } from './viewing-task';

describe('isViewingTask (AD-073: every viewing completes through its dialog)', () => {
  it('is a viewing task with a deal and a property', () => {
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: 'o' })).toBe(true);
  });

  it('leaves a viewing task without a property, and other types, as plain tasks', () => {
    expect(isViewingTask({ task_type: 'viewing', property_id: null, opportunity_id: 'o' })).toBe(false);
    expect(isViewingTask({ task_type: 'call', property_id: 'p', opportunity_id: 'o' })).toBe(false);
    expect(isViewingTask({ task_type: 'viewing', property_id: 'p', opportunity_id: null })).toBe(false);
  });
});
