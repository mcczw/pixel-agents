/**
 * The one-day activity cap on creating a character for a chat.
 *
 * Opening a chat can touch files (an empty WAL, a database open) without a
 * turn. Those writes do not count. A transcript whose last write is older
 * than a day is not restored and not adopted.
 */

import * as fs from 'fs';

import { SESSION_ACTIVITY_MAX_AGE_MS } from './constants.js';

/** True when `writtenAtMs` is within the last day of `now`. */
export function activityWithinDay(writtenAtMs: number, now: number = Date.now()): boolean {
  return now - writtenAtMs <= SESSION_ACTIVITY_MAX_AGE_MS;
}

/** True when `file` exists and was written within the last day. */
export function transcriptActiveWithinDay(file: string, now: number = Date.now()): boolean {
  try {
    return activityWithinDay(fs.statSync(file).mtimeMs, now);
  } catch {
    return false;
  }
}
