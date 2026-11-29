import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/**
 * AD-071, spec rule 18: a snooze touches only Exceptions. Today, the deal list, Smart Lists and the
 * daily digest never read snoozes, so only the Exceptions domain and its page may name them.
 */
describe('snoozes are read by Exceptions only (AD-071)', () => {
  it('no module outside src/domain/exceptions and the Exceptions page reads exception_snoozes or the snooze service', () => {
    const allowed = [`domain${sep}exceptions${sep}`, `app${sep}(dashboard)${sep}exceptions${sep}`, `components${sep}domain${sep}exceptions${sep}`];
    const offenders = sourceFiles(SRC)
      .filter((path) => !allowed.some((prefix) => relative(SRC, path).startsWith(prefix)))
      .filter((path) => /exception_snoozes|snooze-service|ExceptionSnoozeService/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC, path));

    expect(offenders).toEqual([]);
  });
});
