import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentRuntime, type HooksOnlySessionHost } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { isInsideFolder } from '../src/pathKey.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { HOOK_PROCESS_KEY } from '../src/providers/hook/shared/hookPayload.js';
import { hookProviders } from '../src/providers/index.js';
import { sessionProjectOf } from '../src/sessionProject.js';
import type { AgentState } from '../src/types.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    },
  });
}

/** Hooks-only sessions end to end through the real runtime: the adoption
 *  policy, labels, project grouping and terminal linking. */
describe('AgentRuntime: hooks-only sessions (Cursor, Grok)', () => {
  let base: string;
  let repo: string;
  let worktree: string;
  let other: string;
  let store: AgentStateStore;
  let runtime: AgentRuntime;
  const terminal = { name: 'zsh', exitStatus: undefined } as unknown as AgentState['terminalRef'];
  let terminalShellPid: number | undefined;

  beforeEach(() => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-hooks-only-')));
    repo = path.join(base, 'site-rebuild');
    worktree = path.join(base, 'site-rebuild-checkout');
    other = path.join(base, 'other-client');
    fs.mkdirSync(repo);
    fs.mkdirSync(other);
    if (hasGit) {
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
      git(repo, 'worktree', 'add', '-q', '-b', 'checkout-flow', worktree);
    }
    terminalShellPid = undefined;
    store = new AgentStateStore();
    runtime = new AgentRuntime(store, claudeProvider, hookProviders);
    const host: HooksOnlySessionHost = {
      terminalFor: (process) =>
        terminalShellPid !== undefined && process?.ancestorPids.includes(terminalShellPid)
          ? terminal
          : undefined,
      isOwnFolder: (cwd) => isInsideFolder(repo, cwd),
    };
    runtime.setHooksOnlySessionHost(host);
  });

  afterEach(() => {
    runtime.dispose();
    removeTempDir(base);
  });

  const agentsList = () => [...store.values()];

  function cursorTool(sessionId: string, cwd: string, extra: Record<string, unknown> = {}): void {
    runtime.handleHookEvent('cursor', {
      session_id: sessionId,
      conversation_id: sessionId,
      hook_event_name: 'postToolUse',
      workspace_roots: [cwd],
      tool_name: 'Read',
      tool_use_id: `${sessionId}-t1`,
      tool_input: { path: path.join(cwd, 'index.html') },
      ...extra,
    });
  }

  it('shows a Cursor desktop chat in a workspace folder, with no terminal', () => {
    cursorTool('chat-1', repo);
    expect(agentsList()).toHaveLength(1);
    const agent = agentsList()[0];
    expect(agent).toMatchObject({
      providerId: 'cursor',
      nickname: 'Cursor',
      hooksOnly: true,
      directoryName: 'site-rebuild',
    });
    expect(agent.terminalRef).toBeUndefined();
  });

  it('labels a session started from a terminal Cursor CLI', () => {
    cursorTool('cli-1', repo, {
      [HOOK_PROCESS_KEY]: { ancestor_pids: [4000, 3000], term_program: 'iTerm.app' },
    });
    expect(agentsList()[0].nickname).toBe('Cursor CLI');
  });

  it("links a session to the editor's terminal by the hook's ancestry, wherever it runs", () => {
    terminalShellPid = 3000;
    cursorTool('cli-2', other, { [HOOK_PROCESS_KEY]: { ancestor_pids: [4000, 3000, 2000] } });
    const agent = agentsList()[0];
    expect(agent.terminalRef).toBe(terminal);
    expect(agent.nickname).toBe('Cursor CLI');
    expect(agent.directoryName).toBe('other-client');
  });

  it('links a terminal reported by a later hook', () => {
    cursorTool('cli-3', repo);
    expect(agentsList()[0].terminalRef).toBeUndefined();
    terminalShellPid = 3000;
    runtime.handleHookEvent('cursor', {
      session_id: 'cli-3',
      hook_event_name: 'stop',
      workspace_roots: [repo],
      [HOOK_PROCESS_KEY]: { ancestor_pids: [4000, 3000] },
    });
    expect(agentsList()[0].terminalRef).toBe(terminal);
  });

  it.skipIf(!hasGit)("groups a git worktree's session under its repo, with the worktree", () => {
    runtime.handleHookEvent('grok', {
      session_id: 'grok-1',
      hook_event_name: 'Stop',
      sessionId: 'grok-1',
      hookEventName: 'Stop',
      cwd: worktree,
    });
    expect(agentsList()).toHaveLength(1);
    expect(agentsList()[0]).toMatchObject({
      providerId: 'grok',
      nickname: 'Grok',
      directoryName: 'site-rebuild',
      worktree: { name: 'site-rebuild-checkout', path: worktree, branch: 'checkout-flow' },
    });
  });

  it("declines another project's session unless Watch All Sessions is on", () => {
    cursorTool('foreign-1', other);
    expect(store.size).toBe(0);
    runtime.watchAllSessions.current = true;
    cursorTool('foreign-2', other);
    expect(agentsList().map((a) => a.directoryName)).toEqual(['other-client']);
  });

  it('removes the agent at its SessionEnd', () => {
    cursorTool('chat-9', repo);
    runtime.handleHookEvent('cursor', {
      session_id: 'chat-9',
      hook_event_name: 'sessionEnd',
      reason: 'user_close',
      workspace_roots: [repo],
    });
    expect(store.size).toBe(0);
  });
});

describe('sessionProjectOf', () => {
  it('is the folder itself outside git', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-nogit-')));
    try {
      expect(sessionProjectOf(dir)).toEqual({ projectRoot: dir });
    } finally {
      removeTempDir(dir);
    }
  });

  it.skipIf(!hasGit)("is the checkout's root from a subfolder", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-git-')));
    try {
      git(dir, 'init', '-q');
      fs.mkdirSync(path.join(dir, 'src'));
      expect(sessionProjectOf(path.join(dir, 'src'))).toEqual({ projectRoot: dir });
    } finally {
      removeTempDir(dir);
    }
  });
});
