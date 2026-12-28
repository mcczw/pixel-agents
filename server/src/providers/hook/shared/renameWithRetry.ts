/**
 * Rename a temp file over a hooks file, retried while Windows refuses it: an
 * editor that holds the file open (Cursor watching ~/.cursor/hooks.json)
 * makes the rename fail with EPERM / EACCES / EBUSY for a moment.
 */

import * as fs from 'fs';

const RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY']);
const ATTEMPTS = 8;
const FIRST_DELAY_MS = 25;

export async function renameWithRetry(
  from: string,
  to: string,
  rename: (from: string, to: string) => void = fs.renameSync,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= ATTEMPTS || !code || !RETRYABLE.has(code)) throw e;
      await sleep(FIRST_DELAY_MS * 2 ** (attempt - 1));
    }
  }
}
