/**
 * Cloud agent ids and the one office link we will open.
 */

/** Provider id of the Cloud agents polling source. */
export const CLOUD_AGENTS_PROVIDER_ID = 'cursor-cloud';

/** Cursor cloud agent and Project ids. */
const CLOUD_AGENT_ID = /^bc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Run ids the API returns. */
const CLOUD_RUN_ID = /^run-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCloudAgentId(id: string): boolean {
  return CLOUD_AGENT_ID.test(id);
}

export function isCloudRunId(id: string): boolean {
  return CLOUD_RUN_ID.test(id);
}

/** The agent's page, only when it is exactly `https://cursor.com/agents/bc-…`. */
export function cloudAgentPageUrl(id: string, url?: string): string | null {
  if (!isCloudAgentId(id)) return null;
  const expected = `https://cursor.com/agents/${id}`;
  if (url === undefined || url === expected) return expected;
  return null;
}

/** Dismissal key for a cloud agent: they have no transcript path. */
export function cloudDismissKey(sessionId: string): string {
  return `cloud:${sessionId}`;
}
