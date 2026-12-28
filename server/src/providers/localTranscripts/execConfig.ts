/**
 * The folder an Agents Window session runs in, before `meta.json` exists.
 *
 * A new session writes `sessions/<id>/session.sqlite` and its WAL first.
 * `meta.json` and the JSONL transcript appear at the end of the turn. Until
 * then the host database `data.sqlite` holds `agentHostDaemon:execConfig:<id>`
 * with `workspacePaths`. Reading it is best-effort: Node without `node:sqlite`,
 * a locked database, or an unexpected value leaves the session for the next
 * scan, once `meta.json` is there.
 */

import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';

import { isAgentHostProjectPath } from './hostPath.js';

const nodeRequire = createRequire(__filename);

function usableWorkspace(item: string): string | undefined {
  if (!item || isAgentHostProjectPath(item)) return undefined;
  return item;
}

function workspaceFrom(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    try {
      return workspaceFrom(JSON.parse(value) as unknown);
    } catch {
      return undefined;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const paths = record.workspacePaths ?? record.workspace_paths;
  if (Array.isArray(paths)) {
    const first = paths.find((item): item is string => typeof item === 'string' && item.length > 0);
    const workspace = first ? usableWorkspace(first) : undefined;
    if (workspace) return workspace;
  }
  for (const key of ['cwd', 'projectDir', 'workspacePath']) {
    const item = record[key];
    if (typeof item === 'string' && item.length > 0 && path.isAbsolute(item)) {
      const workspace = usableWorkspace(item);
      if (workspace) return workspace;
    }
  }
  return undefined;
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8');
  return undefined;
}

/** `workspacePaths[0]` for `sessionId` from the host database, if readable. */
export function execConfigWorkspace(root: string, sessionId: string): string | undefined {
  const dbPath = path.join(root, 'data.sqlite');
  if (!fs.existsSync(dbPath)) return undefined;
  let DatabaseSync: new (
    path: string,
    options?: { readOnly?: boolean },
  ) => {
    prepare(sql: string): { get(...params: unknown[]): unknown };
    close(): void;
  };
  try {
    ({ DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: typeof DatabaseSync });
  } catch {
    return undefined;
  }
  let db: InstanceType<typeof DatabaseSync> | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db
      .prepare('SELECT value FROM ItemTable WHERE key = ?')
      .get(`agentHostDaemon:execConfig:${sessionId}`) as { value?: unknown } | undefined;
    const text = asText(row?.value);
    return text ? workspaceFrom(text) : workspaceFrom(row?.value);
  } catch {
    return undefined;
  } finally {
    try {
      db?.close();
    } catch {
      // The next scan tries again.
    }
  }
}
