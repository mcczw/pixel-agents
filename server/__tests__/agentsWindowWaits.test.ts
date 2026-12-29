/**
 * Agents Window sessions waiting on the user, read from the daemon's log: the lines followed
 * from their end and across a rotation, each wait placed on one session or on none, and the
 * office told when it starts and when it is over.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { DAEMON_DELETE_WAIT_MS, EXTERNAL_ACTIVE_THRESHOLD_MS } from '../src/constants.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import {
  DaemonLogFollower,
  fileHolds,
  parseDaemonLogLine,
} from '../src/providers/localTranscripts/daemonLog.js';
import { localTranscriptPoller } from '../src/providers/localTranscripts/poller.js';
import { SessionWaits } from '../src/providers/localTranscripts/sessionWaits.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const A = '822217c0-2a41-42be-a9d3-cfc6f2386a66';
const B = '1e0da7bd-680a-432f-9c6a-55caec4ee65e';
const SECRET = 'rm -rf secret-folder';

let home: string;
let root: string;
let log: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-waits-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  root = path.join(home, '.grok', 'agent-host-daemon');
  fs.mkdirSync(root, { recursive: true });
  log = path.join(root, 'daemon.log');
});

afterEach(() => {
  vi.useRealTimers();
  process.env.HOME = saved.HOME;
  process.env.USERPROFILE = saved.USERPROFILE;
  removeTempDir(home);
});

const HARNESS = { module_version: '8ae3876a39cc', loop: 'local_loop' };
/** A stamped line, its fields in the log's own `meta={key: value}` form. */
function stamped(message: string, fields: Record<string, string | boolean>): string {
  const body = Object.entries({ ...HARNESS, ...fields }).map(
    ([key, value]) => `${key}: ${JSON.stringify(value)}`,
  );
  return `2026-12-28T21:04:02.147Z INFO  ${message} meta={${body.join(', ')}}\n`;
}
/** An unstamped line, its fields JSON. */
const scoped = (message: string, fields: Record<string, string | boolean> = {}): string =>
  `${message} ${JSON.stringify({ ...HARNESS, ...fields })}\n`;
/** A call's id as the log has it: two parts, a line break between. */
const full = (callId: string): string => `${callId}\nfc_9adf7ebe-56f4_0`;

const start = (callId: string, harnessToolName: string): string =>
  stamped('nal.tool_call.start', { harnessToolName, toolCallId: full(callId) });
const end = (callId: string, how = 'success'): string =>
  stamped(`nal.tool_call.${how}`, {
    harnessToolName: 'any',
    errorMessage: `Command: echo "x", toolCallId: "${SECRET}"`,
    toolCallId: full(callId),
  });
const asked = (callId: string, conversationId: string): string =>
  stamped('Smart Mode shell native approval requested', {
    toolId: full(callId),
    toolCallId: full(callId),
    conversationId,
  });
const gate = (callId: string, skipApproval: boolean): string =>
  scoped('local-exec:shell-stream: Shell stream: approval gate reached', {
    toolCallId: full(callId),
    skipApproval,
  });
const settled = (callId: string, how = 'allowed'): string =>
  scoped(`local-exec:shell-stream: Shell stream: approval gate ${how} command`, {
    toolCallId: full(callId),
  });
const HELD = scoped(
  'warn LocalWriteExecutor: [watchdog, LocalWriteExecutor] handleBlockReason still not completed after 3000ms',
);
const turn = (conversationId: string): string =>
  `@anysphere/agent-host:turn-routing: Selected Agent Host turn runtime {"runtime":"managed-local","conversationId":"${conversationId}"}\n`;
const STOPPED =
  'agent-host-daemon: the last client quit and nothing is running; exiting\n' +
  '[agent-harness] host descriptor removed: this host is going away\n';
const append = (...lines: string[]): void => fs.appendFileSync(log, lines.join(''));

const sessionDir = (id: string): string => path.join(root, 'sessions', id);
const walOf = (id: string): string => path.join(sessionDir(id), 'session.sqlite-wal');

/** A session whose turn runs, its WAL holding `text`. */
function running(id: string, text = 'wal'): void {
  fs.mkdirSync(sessionDir(id), { recursive: true });
  fs.writeFileSync(
    path.join(sessionDir(id), 'meta.json'),
    JSON.stringify({ workspacePaths: [path.join(home, 'work', id.slice(0, 4))] }),
  );
  fs.writeFileSync(walOf(id), text);
}

/** The session's turn is over: its transcript is written, later than its WAL. */
function finish(id: string): void {
  const dir = path.join(root, 'projects', 'work', 'agent-transcripts', id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  fs.writeFileSync(
    file,
    `${JSON.stringify({ role: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } })}\n`,
  );
  const later = Date.now() / 1000 + 5;
  fs.utimesSync(file, later, later);
}

describe('parseDaemonLogLine', () => {
  const parse = (...lines: string[]) =>
    lines
      .join('')
      .split('\n')
      .flatMap((line) => parseDaemonLogLine(line) ?? []);

  it('reads the events it knows in both forms, and nothing of a command', () => {
    const events = parse(
      start('call-1', 'AskQuestion'),
      end('call-1'),
      end('call-2', 'aborted'),
      asked('call-3', A),
      gate('call-3', false),
      gate('call-4', true),
      scoped('permissions-service: Shell permissions: requesting shell approval', {
        toolCallId: full('call-3'),
      }),
      scoped('permissions-service: Shell permissions: prompting after parser miss', {
        toolCallId: full('call-3'),
      }),
      settled('call-3'),
      settled('call-3', 'blocked'),
      HELD,
      turn(B),
    );
    expect(events).toEqual([
      { kind: 'callStart', callId: 'call-1', tool: 'AskQuestion' },
      { kind: 'callEnd', callId: 'call-1' },
      { kind: 'callEnd', callId: 'call-2' },
      { kind: 'approvalAsked', callId: 'call-3', sessionId: A },
      { kind: 'approvalAsked', callId: 'call-3' },
      { kind: 'approvalAsked', callId: 'call-3' },
      { kind: 'approvalAsked', callId: 'call-3' },
      { kind: 'approvalSettled', callId: 'call-3' },
      { kind: 'approvalSettled', callId: 'call-3' },
      { kind: 'editHeld' },
      { kind: 'turnSelected', sessionId: B },
    ]);
  });

  it('reads the daemon stopping, and starting anew', () => {
    expect(parse(STOPPED)).toEqual([{ kind: 'daemonGone' }]);
    expect(parse('agent-host-daemon entered at 801.6ms\n')).toEqual([{ kind: 'daemonGone' }]);
  });

  it('skips the lines around them, and one that only quotes a message it knows', () => {
    expect(
      parse(
        stamped('Smart Mode shell classifier blocked', { toolCallId: full('call-5') }),
        stamped('Smart Mode shell foreground handoff', { toolCallId: full('call-5') }),
        scoped('permissions-service: Shell permissions: evaluating shell command', {
          toolCallId: full('call-5'),
        }),
        stamped('Shell output', { text: 'nal.tool_call.start', toolCallId: full('call-5') }),
        'local-exec:shell-stream: Shell stream: approval gate reached {"toolCallId":\n',
        'nal.tool_call.start\n',
      ),
    ).toEqual([]);
  });
});

describe('DaemonLogFollower', () => {
  it('starts at the end, reads whole lines, and follows a rotation', () => {
    append(start('old', 'AskQuestion'));
    const follower = new DaemonLogFollower(root);
    expect(follower.read()).toEqual([]);

    const line = start('one', 'AskQuestion');
    append(line.slice(0, 40));
    expect(follower.read()).toEqual([]);
    append(line.slice(40));
    expect(follower.read()).toMatchObject([{ callId: 'one' }]);

    append(start('two', 'AskQuestion'));
    fs.renameSync(log, `${log}.1`);
    append(start('three', 'AskQuestion'));
    expect(follower.read()).toMatchObject([{ callId: 'two' }, { callId: 'three' }]);
    expect(follower.read()).toEqual([]);
  });

  it('takes a missing log quietly, and reads one that appears', () => {
    const follower = new DaemonLogFollower(root);
    expect(follower.read()).toEqual([]);
    expect(follower.read()).toEqual([]);
    append(start('first', 'AskQuestion'));
    expect(follower.read()).toMatchObject([{ callId: 'first' }]);
  });

  it('skips a log in a format it does not know', () => {
    const follower = new DaemonLogFollower(root);
    follower.read();
    fs.writeFileSync(log, Buffer.from([0xff, 0x00, 0x0a, 0x7b, 0x0a]));
    append('{"event":"tool","id":1}\n');
    expect(follower.read()).toEqual([]);
  });
});

describe('fileHolds', () => {
  it('finds an id that two reads share', () => {
    const file = path.join(home, 'wal');
    fs.writeFileSync(
      file,
      Buffer.concat([Buffer.alloc(1024 * 1024 - 3, 1), Buffer.from('call_9')]),
    );
    expect(fileHolds(file, 'call_9')).toBe(true);
    expect(fileHolds(file, 'call_8')).toBe(false);
    expect(fileHolds(path.join(home, 'none'), 'call_9')).toBe(false);
  });
});

describe('SessionWaits', () => {
  const question = (callId: string) =>
    ({ kind: 'callStart', callId, tool: 'AskQuestion' }) as const;
  const session = (sessionId: string) => ({ sessionId, walPath: walOf(sessionId) });
  const both = () => [session(A), session(B)];

  it('places a question by its id in one WAL, and remembers it past a checkpoint', () => {
    running(A);
    running(B, 'xx call_q xx');
    const waits = new SessionWaits();
    waits.update([question('call_q')], both(), 0);
    expect([waits.of(A), waits.of(B)]).toEqual([undefined, 'question']);
    fs.writeFileSync(walOf(B), 'checkpointed');
    waits.update([], both(), 1);
    expect(waits.of(B)).toBe('question');
    waits.update([{ kind: 'callEnd', callId: 'call_q' }], both(), 2);
    expect(waits.of(B)).toBeUndefined();
  });

  it('guesses at no session: the id in none of several, or in two', () => {
    running(A);
    running(B);
    const waits = new SessionWaits();
    waits.update([{ kind: 'turnSelected', sessionId: A }, question('call_q')], both(), 0);
    expect([waits.of(A), waits.of(B)]).toEqual([undefined, undefined]);
    // The id lands in a WAL a moment later.
    fs.writeFileSync(walOf(A), 'call_q');
    waits.update([], both(), 1);
    expect(waits.of(A)).toBe('question');

    fs.writeFileSync(walOf(A), 'call_z');
    fs.writeFileSync(walOf(B), 'call_z');
    const again = new SessionWaits();
    again.update([question('call_z')], both(), 0);
    fs.writeFileSync(walOf(B), 'gone');
    again.update([], both(), 1);
    expect([again.of(A), again.of(B)]).toEqual([undefined, undefined]);
  });

  it('takes the only running session, unless the daemon last set up another', () => {
    running(A);
    const waits = new SessionWaits();
    waits.update([question('call_q')], [session(A)], 0);
    expect(waits.of(A)).toBe('question');
    const other = new SessionWaits();
    other.update([{ kind: 'turnSelected', sessionId: B }, question('call_q')], [session(A)], 0);
    expect(other.of(A)).toBeUndefined();
  });

  it('holds an edit waiting only when one is open, and a delete once it has been open a while', () => {
    running(A);
    const only = [session(A)];
    const edit = (callId: string) => ({ kind: 'callStart', callId, tool: 'Write' }) as const;
    const waits = new SessionWaits();
    waits.update([edit('w1'), edit('w2'), { kind: 'editHeld' }], only, 0);
    expect(waits.of(A)).toBeUndefined();
    waits.update([{ kind: 'callEnd', callId: 'w2' }, { kind: 'editHeld' }], only, 1);
    expect(waits.of(A)).toBe('approval');
    waits.update([{ kind: 'callEnd', callId: 'w1' }], only, 2);
    expect(waits.of(A)).toBeUndefined();

    waits.update([{ kind: 'callStart', callId: 'd', tool: 'Delete' }], only, 10);
    expect(waits.of(A)).toBeUndefined();
    waits.update([], only, 10 + DAEMON_DELETE_WAIT_MS);
    expect(waits.of(A)).toBe('approval');
  });
});

describe('an Agents Window session in the office', () => {
  function office() {
    const store = new AgentStateStore();
    const runtime = new AgentRuntime(store, claudeProvider);
    runtime.watchAllSessions.current = true;
    const handle = runtime.addPollingProvider(localTranscriptPoller('grok-build'));
    const sent: string[] = [];
    store.on('broadcast', (msg: Record<string, unknown>) => sent.push(String(msg.type)));
    const agent = (id: string) => [...store.values()].find((a) => a.sessionId === id);
    return { runtime, handle, sent, agent };
  }

  it('waits for a command until it is allowed, one session of two', async () => {
    running(A);
    running(B);
    const { runtime, handle, sent, agent } = office();
    try {
      await handle.pollNow();
      append(asked('call_s', A), gate('call_s', false));
      await handle.pollNow();
      expect([agent(A)?.permissionSent, agent(B)?.permissionSent]).toEqual([true, false]);
      expect(sent.filter((type) => type === 'agentToolPermission')).toHaveLength(1);
      await handle.pollNow();
      expect(sent.filter((type) => type === 'agentToolPermission')).toHaveLength(1);

      append(settled('call_s'));
      await handle.pollNow();
      expect(agent(A)).toMatchObject({ permissionSent: false, turnStatus: 'active' });
      expect(sent).toContain('agentToolPermissionClear');
    } finally {
      runtime.dispose();
    }
  });

  it('waits for an answer, stays however long that takes, and works on after it', async () => {
    running(A, 'call_q');
    const { runtime, handle, agent } = office();
    try {
      await handle.pollNow();
      append(start('call_q', 'AskQuestion'));
      await handle.pollNow();
      expect(agent(A)?.turnStatus).toBe('waiting for input');

      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + EXTERNAL_ACTIVE_THRESHOLD_MS * 5 });
      await handle.pollNow();
      expect(agent(A)?.turnStatus).toBe('waiting for input');
      append(end('call_q'));
      await handle.pollNow();
      expect(agent(A)?.turnStatus).toBe('active');
    } finally {
      runtime.dispose();
    }
  });

  it('waits no more once the daemon is gone', async () => {
    running(A);
    const { runtime, handle, agent } = office();
    try {
      await handle.pollNow();
      append(asked('call_s', A));
      await handle.pollNow();
      expect(agent(A)?.permissionSent).toBe(true);
      append(STOPPED);
      await handle.pollNow();
      expect(agent(A)?.permissionSent).toBe(false);
    } finally {
      runtime.dispose();
    }
  });

  it('is Done when the turn ends with the wait still open', async () => {
    running(A);
    const { runtime, handle, agent } = office();
    try {
      await handle.pollNow();
      append(asked('call_s', A));
      await handle.pollNow();
      finish(A);
      await handle.pollNow();
      await handle.pollNow();
      expect(agent(A)).toMatchObject({ permissionSent: false, turnStatus: 'done' });
    } finally {
      runtime.dispose();
    }
  });

  it('keeps its last turn over: a wait of the next one shows before its WAL is written', async () => {
    running(A);
    finish(A);
    const { runtime, handle, sent, agent } = office();
    try {
      await handle.pollNow();
      expect(agent(A)?.turnStatus).toBe('done');
      append(asked('call_s', A));
      await handle.pollNow();
      await handle.pollNow();
      expect(agent(A)?.permissionSent).toBe(true);
      expect(sent.filter((type) => type === 'agentToolPermission')).toHaveLength(1);
      append(end('call_s', 'aborted'));
      await handle.pollNow();
      expect(agent(A)).toMatchObject({ permissionSent: false, turnStatus: 'done' });
    } finally {
      runtime.dispose();
    }
  });

  it('works as before with no log at all', async () => {
    running(A);
    const { runtime, handle, agent } = office();
    try {
      await handle.pollNow();
      await handle.pollNow();
      expect(agent(A)).toMatchObject({ permissionSent: false, turnStatus: 'active' });
    } finally {
      runtime.dispose();
    }
  });
});
