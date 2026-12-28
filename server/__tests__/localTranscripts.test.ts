import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { SESSION_ACTIVITY_MAX_AGE_MS } from '../src/constants.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { execConfigWorkspace } from '../src/providers/localTranscripts/execConfig.js';
import { readTranscriptActivity } from '../src/providers/localTranscripts/parse.js';
import { localTranscriptPoller } from '../src/providers/localTranscripts/poller.js';
import { localTranscriptRoots } from '../src/providers/localTranscripts/roots.js';
import { scanLocalTranscripts } from '../src/providers/localTranscripts/scan.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const SESSION = '822217c0-2a41-42be-a9d3-cfc6f2386a66';
const UNROOTED = '1e0da7bd-680a-432f-9c6a-55caec4ee65e';

let home: string;
let project: string;
const savedHome = process.env.HOME;
const savedProfile = process.env.USERPROFILE;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-transcripts-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  project = path.join(home, 'source', 'repos', 'ReportBuilder');
  fs.mkdirSync(project, { recursive: true });
});

afterEach(() => {
  process.env.HOME = savedHome;
  process.env.USERPROFILE = savedProfile;
  removeTempDir(home);
});

function writeSession(opts: {
  sessionId?: string;
  meta?: boolean;
  title?: string;
  workspace?: boolean;
  transcript?: string;
  wal?: boolean | 'empty';
  projectSlug?: string;
}): string {
  const sessionId = opts.sessionId ?? SESSION;
  const root = path.join(home, '.grok', 'agent-host-daemon');
  const sessionDir = path.join(root, 'sessions', sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'session.sqlite'), '');
  if (opts.wal === 'empty') fs.writeFileSync(path.join(sessionDir, 'session.sqlite-wal'), '');
  else if (opts.wal) fs.writeFileSync(path.join(sessionDir, 'session.sqlite-wal'), 'wal');
  if (opts.meta) {
    fs.writeFileSync(
      path.join(sessionDir, 'meta.json'),
      JSON.stringify({
        sessionId,
        ...(opts.workspace === false ? {} : { workspacePaths: [project] }),
        ...(opts.title ? { title: opts.title } : {}),
        updatedAtMs: Date.now(),
        isArchived: false,
      }),
    );
  }
  if (opts.transcript) {
    const slug =
      opts.projectSlug ??
      (opts.workspace === false
        ? `unrooted-${sessionId}`
        : 'c-Users-mczwornog-source-repos-ReportBuilder');
    const dir = path.join(root, 'projects', slug, 'agent-transcripts', sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${sessionId}.jsonl`);
    fs.writeFileSync(file, opts.transcript);
    return file;
  }
  return sessionDir;
}

async function writeExecConfig(sessionId: string, value: unknown): Promise<void> {
  const root = path.join(home, '.grok', 'agent-host-daemon');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(root, 'data.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)').run(
    `agentHostDaemon:execConfig:${sessionId}`,
    JSON.stringify(value),
  );
  db.close();
}

function ageFile(file: string, ageMs: number): void {
  const when = (Date.now() - ageMs) / 1000;
  fs.utimesSync(file, when, when);
}

describe('local transcript roots', () => {
  it('scans the Agents Window store first', () => {
    expect(localTranscriptRoots(home).map((root) => root.path)).toEqual([
      path.join(home, '.grok', 'agent-host-daemon'),
      path.join(home, '.grok', 'agent-host'),
      path.join(home, '.grok', 'sessions'),
      path.join(home, '.cursor', 'projects'),
    ]);
  });
});

describe('readTranscriptActivity', () => {
  it('reads role rows and the latest tool_use, and ends a text-only reply', () => {
    const text = [
      JSON.stringify({ role: 'user', message: { content: 'status?' } }),
      JSON.stringify({
        role: 'assistant',
        message: {
          content: [{ type: 'tool_use', id: 't1', name: 'Shell', input: { command: 'ls' } }],
        },
      }),
      JSON.stringify({ role: 'assistant', message: { content: [{ type: 'text', text: 'done' }] } }),
    ].join('\n');
    expect(readTranscriptActivity(text)).toEqual({
      tool: { id: 't1', name: 'Shell', input: { command: 'ls' } },
      turnEnded: true,
      sawTurn: true,
    });
  });
});

describe('scanLocalTranscripts', () => {
  it('finds an Agents Window session from meta.json and its transcript', () => {
    writeSession({
      meta: true,
      wal: true,
      transcript: `${JSON.stringify({ role: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } })}\n`,
    });
    const found = scanLocalTranscripts(localTranscriptRoots(home));
    expect(found).toEqual([
      expect.objectContaining({
        sessionId: SESSION,
        cwd: project,
        surface: 'grok-build',
      }),
    ]);
  });

  it('finds a session whose WAL is live before meta.json exists', async () => {
    writeSession({ wal: true });
    await writeExecConfig(SESSION, { workspacePaths: [project] });
    const found = scanLocalTranscripts(localTranscriptRoots(home));
    expect(found).toEqual([
      expect.objectContaining({ sessionId: SESSION, cwd: project, inFlight: true }),
    ]);
  });

  it('does not treat a 0-byte WAL from opening a chat as a running turn', () => {
    const transcript = writeSession({
      meta: true,
      wal: 'empty',
      transcript: `${JSON.stringify({
        role: 'assistant',
        message: { content: [{ type: 'text', text: 'done' }] },
      })}\n`,
    });
    ageFile(transcript, 10 * 24 * 60 * 60 * 1000);
    const wal = path.join(
      home,
      '.grok',
      'agent-host-daemon',
      'sessions',
      SESSION,
      'session.sqlite-wal',
    );
    fs.utimesSync(wal, new Date(), new Date());
    expect(scanLocalTranscripts(localTranscriptRoots(home))).toEqual([]);
  });

  it('skips a chat whose last real activity is older than a day', () => {
    const transcript = writeSession({
      meta: true,
      transcript: `${JSON.stringify({
        role: 'assistant',
        message: { content: [{ type: 'text', text: 'done' }] },
      })}\n`,
    });
    ageFile(transcript, SESSION_ACTIVITY_MAX_AGE_MS + 60_000);
    expect(scanLocalTranscripts(localTranscriptRoots(home))).toEqual([]);
    expect(
      scanLocalTranscripts(localTranscriptRoots(home), Date.now(), SESSION_ACTIVITY_MAX_AGE_MS * 2),
    ).toEqual([]);
  });

  it('labels a session with no workspace from its title, not the unrooted host folder', async () => {
    writeSession({
      sessionId: UNROOTED,
      meta: true,
      title: 'Threat detected report',
      workspace: false,
      wal: true,
    });
    await writeExecConfig(UNROOTED, {
      workspacePaths: [],
      projectDir: path.join(home, '.grok', 'agent-host-daemon', 'projects', `unrooted-${UNROOTED}`),
    });
    expect(
      execConfigWorkspace(path.join(home, '.grok', 'agent-host-daemon'), UNROOTED),
    ).toBeUndefined();
    const found = scanLocalTranscripts(localTranscriptRoots(home));
    expect(found).toEqual([
      expect.objectContaining({
        sessionId: UNROOTED,
        cwd: '',
        label: 'Threat detected report',
        inFlight: true,
      }),
    ]);
  });

  it('skips a cloud session id and an archived session', () => {
    const root = path.join(home, '.grok', 'agent-host-daemon');
    const cloud = 'bc-not-a-local-session';
    fs.mkdirSync(path.join(root, 'sessions', cloud), { recursive: true });
    writeSession({ meta: true });
    fs.writeFileSync(
      path.join(root, 'sessions', SESSION, 'meta.json'),
      JSON.stringify({ workspacePaths: [project], isArchived: true, updatedAtMs: Date.now() }),
    );
    expect(scanLocalTranscripts(localTranscriptRoots(home))).toEqual([]);
  });
});

describe('localTranscriptPoller', () => {
  it('shows a live Agents Window session, then ends the turn from its transcript', async () => {
    writeSession({ meta: true, wal: true });
    const poller = localTranscriptPoller('grok-build');
    const first = await poller.poll();
    expect(first.map((event) => event.event.kind)).toEqual(['sessionStart', 'toolActivity']);
    expect(first[0]?.where?.cwd).toBe(project);

    const transcript = writeSession({
      meta: true,
      transcript: `${JSON.stringify({
        role: 'assistant',
        message: { content: [{ type: 'text', text: 'done' }] },
      })}\n`,
    });
    const later = Date.now() + 5_000;
    fs.utimesSync(transcript, later / 1000, later / 1000);
    const second = await poller.poll();
    expect(second.some((event) => event.event.kind === 'turnEnd')).toBe(true);
  });

  it('shows a finished transcript as Done, not Thinking', async () => {
    writeSession({
      meta: true,
      transcript: `${JSON.stringify({
        role: 'assistant',
        message: { content: [{ type: 'text', text: 'done' }] },
      })}\n`,
    });
    const first = await localTranscriptPoller('grok-build').poll();
    expect(first.map((event) => event.event.kind)).toEqual(['sessionStart', 'turnEnd']);
  });

  it('shows an unrooted live chat under Watch All Sessions, labelled with its title', async () => {
    writeSession({
      sessionId: UNROOTED,
      meta: true,
      title: 'Threat detected report',
      workspace: false,
      wal: true,
    });
    const store = new AgentStateStore();
    const runtime = new AgentRuntime(store, claudeProvider);
    runtime.watchAllSessions.current = true;
    const handle = runtime.addPollingProvider(localTranscriptPoller('grok-build'));
    try {
      await handle.pollNow();
      expect([...store.values()]).toEqual([
        expect.objectContaining({
          sessionId: UNROOTED,
          nickname: 'Grok Build',
          directoryName: 'Threat detected report',
        }),
      ]);
    } finally {
      runtime.dispose();
    }
  });
});
