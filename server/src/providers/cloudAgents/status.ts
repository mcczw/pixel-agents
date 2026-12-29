/**
 * Live Cloud agents source status, for Settings. Never holds the key.
 */

export const CLOUD_AGENTS_STATUSES = [
  'noKey',
  'connected',
  'offline',
  'badKey',
  'noAccess',
] as const;

export type CloudAgentsStatus = (typeof CLOUD_AGENTS_STATUSES)[number];

let status: CloudAgentsStatus = 'noKey';

export function cloudAgentsStatus(): CloudAgentsStatus {
  return status;
}

export function setCloudAgentsStatus(next: CloudAgentsStatus): void {
  status = next;
}

/** Tests: back to no key. */
export function resetCloudAgentsStatusForTests(): void {
  status = 'noKey';
}
