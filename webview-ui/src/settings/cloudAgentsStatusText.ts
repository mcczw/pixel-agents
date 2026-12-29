/** Shown while a reload has not yet said whether the saved key is still there. */
export const CLOUD_AGENTS_LOADING_TEXT = 'Still loading the cloud agents key.';

const STATUS_TEXT: Record<string, string> = {
  loading: CLOUD_AGENTS_LOADING_TEXT,
  noKey: 'No key is stored. Cloud agents stay hidden.',
  connected: 'Connected. The office lists your cloud agents.',
  offline: 'Cloud agents offline. The office is not showing old statuses.',
  badKey: 'The key was refused. Enter a new one.',
  noAccess: 'This key cannot read cloud agents.',
};

/** The line under the key field. A saved key that has not been read yet is loading, never cleared. */
export function cloudAgentsStatusText(ready: boolean, keySet: boolean, status: string): string {
  if (!ready || status === 'loading' || (keySet && status === 'noKey')) {
    return CLOUD_AGENTS_LOADING_TEXT;
  }
  return STATUS_TEXT[status] ?? CLOUD_AGENTS_LOADING_TEXT;
}
