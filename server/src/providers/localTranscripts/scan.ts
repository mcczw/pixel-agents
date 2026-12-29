/**
 * Find recently written local transcripts and the folder each session runs in.
 *
 * Agents Window sessions under `agent-host-daemon` grow a non-empty WAL while
 * a turn runs. `meta.json` and the JSONL arrive when the turn ends, so a scan
 * that waited for the transcript would miss the character while the agent is
 * working. Opening a chat can create a 0-byte WAL; that is not a turn.
 */

import * as fs from 'fs';
import * as path from 'path';

import { EXTERNAL_ACTIVE_THRESHOLD_MS, NO_FOLDER_LABEL } from '../../constants.js';
import { activityWithinDay } from '../../sessionActivity.js';
import { isSessionId } from '../../sessionId.js';
import { execConfigWorkspace } from './execConfig.js';
import { isAgentHostProjectPath } from './hostPath.js';
import type { TranscriptRoot, TranscriptSurface } from './roots.js';

export interface LocalTranscriptSession {
  sessionId: string;
  surface: TranscriptSurface;
  transcriptPath: string;
  /** The user's workspace folder, or empty when the session has none. */
  cwd: string;
  /** Folder basename, else the session title, else `No folder`. */
  label: string;
  mtimeMs: number;
  /** A non-empty WAL is newer than the JSONL, or the JSONL is not written yet. */
  inFlight: boolean;
  /** The Agents Window session's WAL, where its running turn is written. */
  walPath?: string;
}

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

function usableWorkspace(value: string | undefined): string | undefined {
  if (!value || isAgentHostProjectPath(value)) return undefined;
  return value;
}

function workspaceOf(meta: Record<string, unknown> | null): string | undefined {
  if (!meta) return undefined;
  const paths = meta.workspacePaths ?? meta.workspace_paths;
  if (Array.isArray(paths)) {
    const first = paths.find((item): item is string => typeof item === 'string' && item.length > 0);
    const workspace = usableWorkspace(first);
    if (workspace) return workspace;
  }
  for (const key of ['cwd', 'workspacePath', 'workspace_path', 'projectPath', 'project_path']) {
    const value = meta[key];
    if (typeof value === 'string' && value.length > 0) {
      const workspace = usableWorkspace(value);
      if (workspace) return workspace;
    }
  }
  return undefined;
}

function titleOf(meta: Record<string, unknown> | null): string | undefined {
  const title = meta?.title;
  return typeof title === 'string' && title.trim().length > 0 ? title.trim() : undefined;
}

function labelOf(cwd: string | undefined, title: string | undefined): string {
  if (cwd) return path.basename(cwd) || cwd;
  return title ?? NO_FOLDER_LABEL;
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

function statOf(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file);
  } catch {
    return undefined;
  }
}

/** A WAL written by a running turn. Opening a chat can leave a 0-byte WAL. */
function liveWal(file: string): { mtimeMs: number } | undefined {
  const stat = statOf(file);
  if (!stat || stat.size === 0) return undefined;
  return { mtimeMs: stat.mtimeMs };
}

function pushSession(
  into: LocalTranscriptSession[],
  session: LocalTranscriptSession,
  now: number,
  activeWithinMs: number,
): void {
  if (session.sessionId.startsWith('bc-')) return;
  if (!session.cwd && !session.label) return;
  if (!activityWithinDay(session.mtimeMs, now)) return;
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
    if (!isSessionId(sessionId)) continue;
    const sessionDir = path.join(sessionsDir, sessionId);
    const metaPath = path.join(sessionDir, 'meta.json');
    const meta = readJson(metaPath);
    if (meta?.isArchived === true) continue;
    const cwd = workspaceOf(meta) ?? execConfigWorkspace(root, sessionId);
    const transcript = findTranscript(root, sessionId);
    const walPath = path.join(sessionDir, 'session.sqlite-wal');
    const wal = liveWal(walPath);
    const activityMs = Math.max(transcript?.mtimeMs ?? 0, wal?.mtimeMs ?? 0);
    if (activityMs === 0) continue;
    const inFlight =
      wal !== undefined && (transcript === undefined || wal.mtimeMs > transcript.mtimeMs);
    const label = labelOf(cwd, titleOf(meta));
    seen.add(sessionId);
    pushSession(
      into,
      {
        sessionId,
        surface,
        transcriptPath: transcript?.file ?? walPath,
        cwd: cwd ?? '',
        label,
        mtimeMs: activityMs,
        inFlight,
        walPath,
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
      if (!isSessionId(sessionId) || seen.has(sessionId)) continue;
      const file = transcriptCandidates(path.join(projectsDir, slug), sessionId).find((candidate) =>
        fs.existsSync(candidate),
      );
      if (!file) continue;
      const mtimeMs = statMs(file);
      if (mtimeMs === undefined) continue;
      const meta = readJson(path.join(root, 'sessions', sessionId, 'meta.json'));
      const cwd = workspaceOf(meta) ?? execConfigWorkspace(root, sessionId);
      pushSession(
        into,
        {
          sessionId,
          surface,
          transcriptPath: file,
          cwd: cwd ?? '',
          label: labelOf(cwd, titleOf(meta)),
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
      if (!isSessionId(sessionId)) continue;
      const file = transcriptCandidates(path.join(root, slug), sessionId).find((candidate) =>
        fs.existsSync(candidate),
      );
      if (!file) continue;
      const mtimeMs = statMs(file);
      if (mtimeMs === undefined) continue;
      const sidecar = readJson(path.join(root, slug, 'workspace.json'));
      const cwd = usableWorkspace(workspaceOf(sidecar)) ?? slug;
      pushSession(
        into,
        {
          sessionId,
          surface: 'cursor',
          transcriptPath: file,
          cwd,
          label: labelOf(cwd, undefined),
          mtimeMs,
          inFlight: false,
        },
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
      if (!isSessionId(sessionId)) continue;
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
          label: labelOf(cwd, undefined),
          mtimeMs,
          inFlight: false,
        },
        now,
        activeWithinMs,
      );
    }
  }
}

/** Whether `sessionId` is an Agents Window session of one of the Grok Build `roots` (the
 *  older `sessions` folder holds the CLI's, which no window shows). */
export function hasAgentsWindowSession(
  sessionId: string,
  roots: readonly TranscriptRoot[],
): boolean {
  return roots.some(
    (root) =>
      root.surface === 'grok-build' &&
      path.basename(root.path) !== 'sessions' &&
      (fs.existsSync(path.join(root.path, 'sessions', sessionId)) ||
        findTranscript(root.path, sessionId) !== undefined),
  );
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
