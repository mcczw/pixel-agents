import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readTranscriptActivity } from '../src/providers/localTranscripts/parse.js';
import { localTranscriptPoller } from '../src/providers/localTranscripts/poller.js';
import { localTranscriptRoots } from '../src/providers/localTranscripts/roots.js';
import { scanLocalTranscripts } from '../src/providers/localTranscripts/scan.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const SESSION = '822217c0-2a41-42be-a9d3-cfc6f2386a66';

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

function writeSession(opts: { meta?: boolean; transcript?: string; wal?: boolean }): string {
  const root = path.join(home, '.grok', 'agent-host-daemon');
  const sessionDir = path.join(root, 'sessions', SESSION);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'session.sqlite'), '');
  if (opts.wal) fs.writeFileSync(path.join(sessionDir, 'session.sqlite-wal'), 'wal');
  if (opts.meta) {
    fs.writeFileSync(
      path.join(sessionDir, 'meta.json'),
      JSON.stringify({
        sessionId: SESSION,
        workspacePaths: [project],
        updatedAtMs: Date.now(),
        isArchived: false,
      }),
    );
  }
  if (opts.transcript) {
    const dir = path.join(
      root,
      'projects',
      'c-Users-mczwornog-source-repos-ReportBuilder',
      'agent-transcripts',
      SESSION,
    );
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${SESSION}.jsonl`);
    fs.writeFileSync(file, opts.transcript);
    return file;
  }
  return sessionDir;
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
    const root = path.join(home, '.grok', 'agent-host-daemon');
    writeSession({ wal: true });
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(root, 'data.sqlite'));
    db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
    db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run(
      `agentHostDaemon:execConfig:${SESSION}`,
      JSON.stringify({ workspacePaths: [project] }),
    );
    db.close();
    const found = scanLocalTranscripts(localTranscriptRoots(home));
    expect(found).toEqual([
      expect.objectContaining({ sessionId: SESSION, cwd: project, inFlight: true }),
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
});
