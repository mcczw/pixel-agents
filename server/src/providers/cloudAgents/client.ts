/**
 * Read-only Cloud Agents API client. GET only. The key is sent as a Bearer
 * token and never logged; error messages carry a status code, never the key
 * or a response body that could hold reply text.
 */

import type { CloudAgentRecord, CloudProjectRecord, CloudRunRecord } from './parse.js';
import { parseCloudAgent, parseCloudPage, parseCloudProject, parseCloudRun } from './parse.js';

export const CLOUD_AGENTS_API_BASE = 'https://api.cursor.com';

export class CloudAgentsHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(status: number, retryAfterMs?: number) {
    super(`Cloud agents API ${status}`);
    this.name = 'CloudAgentsHttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export type CloudAgentsFetch = (url: string, init: RequestInit) => Promise<Response>;

function retryAfterMs(headers: Headers): number | undefined {
  const raw = headers.get('retry-after');
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(raw);
  if (!Number.isFinite(date)) return undefined;
  return Math.max(0, date - Date.now());
}

async function getJson(fetchImpl: CloudAgentsFetch, key: string, path: string): Promise<unknown> {
  const response = await fetchImpl(`${CLOUD_AGENTS_API_BASE}${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new CloudAgentsHttpError(response.status, retryAfterMs(response.headers));
  }
  return response.json() as Promise<unknown>;
}

async function listAll<T>(
  fetchImpl: CloudAgentsFetch,
  key: string,
  path: string,
  parseItem: (item: unknown) => T | null,
  maxPages: number,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const join = path.includes('?') ? '&' : '?';
    const cursorQuery = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const raw = await getJson(fetchImpl, key, `${path}${join}limit=100${cursorQuery}`);
    const parsed = parseCloudPage(raw, parseItem);
    items.push(...parsed.items);
    if (!parsed.nextCursor) break;
    cursor = parsed.nextCursor;
  }
  return items;
}

export async function listCloudProjects(
  fetchImpl: CloudAgentsFetch,
  key: string,
): Promise<CloudProjectRecord[]> {
  return listAll(fetchImpl, key, '/v1/projects?includeArchived=false', parseCloudProject, 10);
}

export async function listProjectAgents(
  fetchImpl: CloudAgentsFetch,
  key: string,
  projectId: string,
): Promise<CloudAgentRecord[]> {
  return listAll(
    fetchImpl,
    key,
    `/v1/projects/${encodeURIComponent(projectId)}/agents`,
    parseCloudAgent,
    10,
  );
}

export async function listUserAgents(
  fetchImpl: CloudAgentsFetch,
  key: string,
): Promise<CloudAgentRecord[]> {
  return listAll(fetchImpl, key, '/v1/agents?includeArchived=false', parseCloudAgent, 5);
}

export async function getCloudAgent(
  fetchImpl: CloudAgentsFetch,
  key: string,
  id: string,
): Promise<CloudAgentRecord | null> {
  const raw = await getJson(fetchImpl, key, `/v1/agents/${encodeURIComponent(id)}`);
  return parseCloudAgent(raw);
}

export async function getCloudRun(
  fetchImpl: CloudAgentsFetch,
  key: string,
  agentId: string,
  runId: string,
): Promise<CloudRunRecord | null> {
  const raw = await getJson(
    fetchImpl,
    key,
    `/v1/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}`,
  );
  return parseCloudRun(raw);
}
