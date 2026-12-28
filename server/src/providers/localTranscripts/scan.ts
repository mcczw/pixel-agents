/**
 * Find recently written local transcripts and the folder each session runs in.
 *
 * Agents Window sessions under `agent-host-daemon` create the session folder
 * and its WAL at the start of a turn. `meta.json` and the JSONL arrive when
 * the turn ends, so a scan that waited for the transcript would miss the
 * character while the agent is working.
 */

import * as fs from 'fs';
import * as path from 'path';

import { EXTERNAL_ACTIVE_THRESHOLD_MS } from '../../constants.js';
import { execConfigWorkspace } from './execConfig.js';
import type { TranscriptRoot, TranscriptSurface } from './roots.js';

export interface LocalTranscriptSession {
  sessionId: string;
  surface: TranscriptSurface;
  transcriptPath: string;
  cwd: string;
  mtimeMs: number;
  /** The WAL is newer than the JSONL, or the JSONL is not written yet. */
  inFlight: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readJson(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function workspaceOf(meta: Record<string, unknown> | null): string | undefined {
  if (!meta) return undefined;
  const paths = meta.workspacePaths ?? meta.workspace_paths;
  if (Array.isArray(paths)) {
    const first = paths.find((item): item is string => typeof item === 'string' && item.length > 0);
    if (first) return first;
  }
  for (const key of ['cwd', 'workspacePath', 'workspace_path', 'projectPath', 'project_path']) {
    const value = meta[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function listDirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function listFiles(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function statMs(file: string): number | undefined {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
}

function newestMs(files: string[]): number | undefined {
  let newest: number | undefined;
  for (const file of files) {
    const ms = statMs(file);
    if (ms === undefined) continue;
    if (newest === undefined || ms > newest) newest = ms;
  }
  return newest;
}

function pushSession(
  into: LocalTranscriptSession[],
  session: LocalTranscriptSession,
  now: number,
  activeWithinMs: number,
): void {
  if (session.sessionId.startsWith('bc-')) return;
  if (!session.cwd) return;
  if (now - session.mtimeMs > activeWithinMs) return;
  into.push(session);
}

function transcriptCandidates(projectDir: string, sessionId: string): string[] {
  const nested = path.join(projectDir, 'agent-transcripts', sessionId, `${sessionId}.jsonl`);
  const flat = path.join(projectDir, 'agent-transcripts', `${sessionId}.jsonl`);
  return [nested, flat];
}

function findTranscript(
  root: string,
  sessionId: string,
): { file: string; mtimeMs: number } | undefined {
  const projectsDir = path.join(root, 'projects');
  for (const slug of listDirs(projectsDir)) {
    const file = transcriptCandidates(path.join(projectsDir, slug), sessionId).find((candidate) =>
      fs.existsSync(candidate),
    );
    if (!file) continue;
    const mtimeMs = statMs(file);
    if (mtimeMs === undefined) continue;
    return { file, mtimeMs };
  }
  return undefined;
}

function scanAgentHost(
  root: string,
  surface: TranscriptSurface,
  now: number,
  activeWithinMs: number,
  into: LocalTranscriptSession[],
): void {
  const sessionsDir = path.join(root, 'sessions');
  const seen = new Set<string>();

  for (const sessionId of listDirs(sessionsDir)) {
    if (!UUID.test(sessionId)) continue;
    const sessionDir = path.join(sessionsDir, sessionId);
    const metaPath = path.join(sessionDir, 'meta.json');
    const meta = readJson(metaPath);
    if (meta?.isArchived === true) continue;
    const cwd = workspaceOf(meta) ?? execConfigWorkspace(root, sessionId);
    if (!cwd) continue;
    const transcript = findTranscript(root, sessionId);
    const walMs = statMs(path.join(sessionDir, 'session.sqlite-wal'));
    const sqliteMs = statMs(path.join(sessionDir, 'session.sqlite'));
    const metaMs = typeof meta?.updatedAtMs === 'number' ? meta.updatedAtMs : statMs(metaPath);
    const mtimeMs = newestMs(
      [
        transcript?.file,
        metaPath,
        path.join(sessionDir, 'session.sqlite-wal'),
        path.join(sessionDir, 'session.sqlite'),
      ].filter((file): file is string => typeof file === 'string'),
    );
    const activityMs = Math.max(mtimeMs ?? 0, metaMs ?? 0, walMs ?? 0, sqliteMs ?? 0);
    if (activityMs === 0) continue;
    const inFlight =
      walMs !== undefined && (transcript === undefined || walMs > transcript.mtimeMs);
    seen.add(sessionId);
    pushSession(
      into,
      {
        sessionId,
        surface,
        transcriptPath: transcript?.file ?? metaPath,
        cwd,
        mtimeMs: activityMs,
        inFlight,
      },
      now,
      activeWithinMs,
    );
  }

  const projectsDir = path.join(root, 'projects');
  for (const slug of listDirs(projectsDir)) {
    const transcripts = path.join(projectsDir, slug, 'agent-transcripts');
    for (const name of [...listDirs(transcripts), ...listFiles(transcripts)]) {
      const sessionId = name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : name;
      if (!UUID.test(sessionId) || seen.has(sessionId)) continue;
      const file = transcriptCandidates(path.join(projectsDir, slug), sessionId).find((candidate) =>
        fs.existsSync(candidate),
      );
      if (!file) continue;
      const mtimeMs = statMs(file);
      if (mtimeMs === undefined) continue;
      const cwd = execConfigWorkspace(root, sessionId);
      if (!cwd) continue;
      pushSession(
        into,
        {
          sessionId,
          surface,
          transcriptPath: file,
          cwd,
          mtimeMs,
          inFlight: false,
        },
        now,
        activeWithinMs,
      );
    }
  }
}

function scanCursorProjects(
  root: string,
  now: number,
  activeWithinMs: number,
  into: LocalTranscriptSession[],
): void {
  for (const slug of listDirs(root)) {
    const transcripts = path.join(root, slug, 'agent-transcripts');
    for (const name of [...listDirs(transcripts), ...listFiles(transcripts)]) {
      const sessionId = name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : name;
      if (!UUID.test(sessionId)) continue;
      const file = transcriptCandidates(path.join(root, slug), sessionId).find((candidate) =>
        fs.existsSync(candidate),
      );
      if (!file) continue;
      const mtimeMs = statMs(file);
      if (mtimeMs === undefined) continue;
      const sidecar = readJson(path.join(root, slug, 'workspace.json'));
      const cwd = workspaceOf(sidecar) ?? slug;
      pushSession(
        into,
        { sessionId, surface: 'cursor', transcriptPath: file, cwd, mtimeMs, inFlight: false },
        now,
        activeWithinMs,
      );
    }
  }
}

function scanLegacyGrokSessions(
  root: string,
  now: number,
  activeWithinMs: number,
  into: LocalTranscriptSession[],
): void {
  for (const group of listDirs(root)) {
    const groupDir = path.join(root, group);
    const cwdFile = path.join(groupDir, '.cwd');
    let cwd = group;
    try {
      cwd = decodeURIComponent(group);
    } catch {
      cwd = group;
    }
    try {
      const recorded = fs.readFileSync(cwdFile, 'utf8').trim();
      if (recorded) cwd = recorded;
    } catch {
      // Encoded folder name is the fallback.
    }
    for (const sessionId of listDirs(groupDir)) {
      if (!UUID.test(sessionId)) continue;
      const updates = path.join(groupDir, sessionId, 'updates.jsonl');
      const history = path.join(groupDir, sessionId, 'chat_history.jsonl');
      const file = fs.existsSync(updates) ? updates : history;
      if (!fs.existsSync(file)) continue;
      const mtimeMs = statMs(file);
      if (mtimeMs === undefined) continue;
      pushSession(
        into,
        {
          sessionId,
          surface: 'grok-build',
          transcriptPath: file,
          cwd,
          mtimeMs,
          inFlight: false,
        },
        now,
        activeWithinMs,
      );
    }
  }
}

/** Recently written local sessions under `roots`. */
export function scanLocalTranscripts(
  roots: readonly TranscriptRoot[],
  now: number = Date.now(),
  activeWithinMs: number = EXTERNAL_ACTIVE_THRESHOLD_MS,
): LocalTranscriptSession[] {
  const found: LocalTranscriptSession[] = [];
  for (const root of roots) {
    if (!fs.existsSync(root.path)) continue;
    if (root.surface === 'cursor') {
      scanCursorProjects(root.path, now, activeWithinMs, found);
      continue;
    }
    if (path.basename(root.path) === 'sessions') {
      scanLegacyGrokSessions(root.path, now, activeWithinMs, found);
      continue;
    }
    scanAgentHost(root.path, root.surface, now, activeWithinMs, found);
  }
  return found;
}
