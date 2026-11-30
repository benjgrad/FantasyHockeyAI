import { archiveBehind } from '@fha/tools';
import type { Services } from '../services.js';
import type { JobOutcome } from './jobs.js';

/**
 * Standings catch-up (D-045). The archive (D-038) runs at 06:10, and a week Yahoo has not made
 * final by then used to wait a whole day, so the standings every agent reads stopped a week
 * short until Tuesday. Now each fresh snapshot (a successful pull or refresh) checks whether a
 * finished week is missing and, at most once per `archiveRetryMs`, asks for another archive run.
 * A not-yet-final week costs that run a single scoreboard read, so this stays within Yahoo's
 * limits; once the week is in, nothing more is queued.
 */
export const catchUpKey = (userId: string) => `daemon.archiveCatchUp:${userId}`;

/** The reason to queue a catch-up archive run after this outcome, or undefined for none. */
export function archiveCatchUp(
  s: Services,
  userId: string,
  o: Pick<JobOutcome, 'job' | 'status'>,
  now: Date,
): string | undefined {
  if ((o.job !== 'pull' && o.job !== 'refresh') || o.status !== 'success') return undefined;
  const view = s.league.peek(userId)?.view;
  if (view === undefined) return undefined;
  let week: number | undefined;
  try {
    week = archiveBehind(view, s.store);
  } catch {
    return undefined; // P9: the 06:10 run still archives it
  }
  if (week === undefined) return undefined;
  const last = s.store.kv.get(catchUpKey(userId));
  const since = last === undefined ? Infinity : now.getTime() - Date.parse(last);
  if (Number.isFinite(since) && since < s.config.freshness.archiveRetryMs) return undefined;
  s.store.kv.set(catchUpKey(userId), now.toISOString());
  return `catch-up: week ${week} not archived`;
}
