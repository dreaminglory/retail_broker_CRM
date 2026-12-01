import type { Task } from '@/domain/tasks/types';

/**
 * Whether a task completes through the viewing dialog (AD-073). Task lists embed the task's
 * viewing, so a task with one does; one without (a viewing task with no property, or a legacy one
 * with no due date that the backfill left alone) stays a plain task. Where the viewing wasn't
 * loaded, a `viewing` task with a deal and a property counts as one.
 */
export function isViewingTask(task: Pick<Task, 'task_type' | 'property_id' | 'opportunity_id' | 'viewing'>): boolean {
  if (task.viewing !== undefined) return task.viewing !== null;
  return task.task_type === 'viewing' && !!task.property_id && !!task.opportunity_id;
}
