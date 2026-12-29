/**
 * Keep only the Cloud Agents API fields the office needs. Reply text (`result`)
 * and anything else is dropped and never logged.
 */

import { isRecord } from '../../../../core/src/isRecord.js';
import { isCloudAgentId, isCloudRunId } from './ids.js';

export interface CloudAgentRecord {
  id: string;
  name: string;
  status: string;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
  latestRunId?: string;
  envType?: string;
  repos: string[];
}

export interface CloudProjectRecord {
  id: string;
  name: string;
  status: string;
  coordinatorAgentId: string;
  url?: string;
  updatedAt?: string;
}

export interface CloudRunRecord {
  id: string;
  agentId: string;
  status: string;
  updatedAt?: string;
}

export interface CloudPage<T> {
  items: T[];
  nextCursor?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function repoUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const url = str(item.url);
    if (url) out.push(url);
  }
  return out;
}

export function parseCloudAgent(raw: unknown): CloudAgentRecord | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id);
  if (!id || !isCloudAgentId(id)) return null;
  const latestRunId = str(raw.latestRunId);
  return {
    id,
    name: str(raw.name) ?? id,
    status: str(raw.status) ?? '',
    ...(str(raw.url) ? { url: str(raw.url) } : {}),
    ...(str(raw.createdAt) ? { createdAt: str(raw.createdAt) } : {}),
    ...(str(raw.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
    ...(latestRunId && isCloudRunId(latestRunId) ? { latestRunId } : {}),
    ...(isRecord(raw.env) && str(raw.env.type) ? { envType: str(raw.env.type) } : {}),
    repos: repoUrls(raw.repos),
  };
}

export function parseCloudProject(raw: unknown): CloudProjectRecord | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id);
  const coordinator = str(raw.coordinatorAgentId) ?? id;
  if (!id || !isCloudAgentId(id) || !coordinator || !isCloudAgentId(coordinator)) return null;
  return {
    id,
    name: str(raw.name) ?? id,
    status: str(raw.status) ?? '',
    coordinatorAgentId: coordinator,
    ...(str(raw.url) ? { url: str(raw.url) } : {}),
    ...(str(raw.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
  };
}

export function parseCloudRun(raw: unknown): CloudRunRecord | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id);
  const agentId = str(raw.agentId);
  const status = str(raw.status);
  if (!id || !agentId || !status || !isCloudRunId(id) || !isCloudAgentId(agentId)) return null;
  // `result` is reply text: never kept.
  return {
    id,
    agentId,
    status,
    ...(str(raw.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
  };
}

export function parseCloudPage<T>(
  raw: unknown,
  parseItem: (item: unknown) => T | null,
): CloudPage<T> {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return { items: [] };
  const items: T[] = [];
  for (const item of raw.items) {
    const parsed = parseItem(item);
    if (parsed) items.push(parsed);
  }
  const next = str(raw.nextCursor);
  return next ? { items, nextCursor: next } : { items };
}

/** Repo display name: the last path segment of a git URL, without `.git`. */
export function repoLabel(url: string): string {
  const trimmed = url.replace(/\.git$/i, '').replace(/\/+$/, '');
  const slash = trimmed.lastIndexOf('/');
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}
