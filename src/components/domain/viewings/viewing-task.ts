import type { Task } from '@/domain/tasks/types';

/**
 * A `viewing` task with a deal and a property is a viewing (AD-073): it completes through the
 * viewing dialog. A viewing task without a property stays a plain task.
 */
export function isViewingTask(task: Pick<Task, 'task_type' | 'property_id' | 'opportunity_id'>): boolean {
  return task.task_type === 'viewing' && !!task.property_id && !!task.opportunity_id;
}
