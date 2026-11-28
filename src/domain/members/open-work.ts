import type { OpenWork } from './types';

export type OpenWorkKind = keyof OpenWork;

/** The order the deactivate dialog and its toast name the kinds in (spec rule 9). */
const KINDS: readonly OpenWorkKind[] = ['deals', 'inquiries', 'properties', 'tasks'];

/** The kinds with any open work, in order, for "12 deals · 4 properties · 27 tasks". */
export function openWorkParts(work: OpenWork): { kind: OpenWorkKind; count: number }[] {
  return KINDS.filter((kind) => work[kind] > 0).map((kind) => ({ kind, count: work[kind] }));
}

export function hasOpenWork(work: OpenWork): boolean {
  return openWorkParts(work).length > 0;
}
