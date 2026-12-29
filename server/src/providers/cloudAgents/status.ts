/**
 * Live Cloud agents source status, for Settings. Never holds the key.
 */

export const CLOUD_AGENTS_STATUSES = [
  'loading',
  'noKey',
  'connected',
  'offline',
  'badKey',
  'noAccess',
] as const;

export type CloudAgentsStatus = (typeof CLOUD_AGENTS_STATUSES)[number];

/** Unread until the first poll. A saved key must not look cleared meanwhile. */
let status: CloudAgentsStatus = 'loading';
const listeners = new Set<(next: CloudAgentsStatus) => void>();

export function cloudAgentsStatus(): CloudAgentsStatus {
  return status;
}

export function setCloudAgentsStatus(next: CloudAgentsStatus): void {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener(next);
}

/** Hear each status change, so Settings can leave the loading line. */
export function onCloudAgentsStatusChange(
  listener: (next: CloudAgentsStatus) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tests: back to unread, and drop listeners. */
export function resetCloudAgentsStatusForTests(): void {
  status = 'loading';
  listeners.clear();
}
