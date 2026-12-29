import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showEditorChat } from '../../adapters/vscode/editorChat.js';
import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { type ClientMessageContext, handleClientMessage } from '../src/clientMessageHandler.js';
import {
  focusSession,
  NOT_OPENED,
  openLinkCommand,
  type SessionSurface,
} from '../src/focusSession.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';
import { grokProvider } from '../src/providers/hook/grok/grok.js';
import type { TranscriptRoot } from '../src/providers/localTranscripts/roots.js';
import { agentsWindowPlace, cursorPlace } from '../src/providers/localTranscripts/sessionPlace.js';
import type { TerminalSessions } from '../src/terminal/terminalSessions.js';
import type { AgentState } from '../src/types.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const WINDOW_SESSION = '0b0e5a3e-1111-4222-8333-444455556666';
const EDITOR_CHAT = '0b0e5a3e-1111-4222-8333-444455557777';
const WINDOW_LINK = `cursor://anysphere.cursor-deeplink/agent?id=${WINDOW_SESSION}`;

let home: string;
let roots: TranscriptRoot[];

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-focus-'));
  const daemon = path.join(home, '.grok', 'agent-host-daemon');
  fs.mkdirSync(path.join(daemon, 'sessions', WINDOW_SESSION), { recursive: true });
  roots = [
    { surface: 'grok-build', path: daemon },
    { surface: 'grok-build', path: path.join(home, '.grok', 'sessions') },
    { surface: 'cursor', path: path.join(home, '.cursor', 'projects') },
  ];
  vi.stubEnv('PIXEL_AGENTS_TRANSCRIPT_ROOTS', daemon);
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTempDir(home);
});

function agent(id: number, fields: Partial<AgentState> = {}): AgentState {
  return { id, sessionId: `session-${id}`, ...fields } as AgentState;
}

function storeOf(...agents: AgentState[]) {
  return { get: (id: number) => agents.find((a) => a.id === id) };
}

function surfaceWith(over: Partial<SessionSurface> = {}, terminals: number[] = []) {
  const shown: number[] = [];
  const links: string[] = [];
  const surface: SessionSurface = {
    providerOf: (a) =>
      a.providerId === 'cursor'
        ? cursorProvider
        : a.providerId === 'grok'
          ? grokProvider
          : claudeProvider,
    showTerminal: (a) => {
      if (!terminals.includes(a.id)) return false;
      shown.push(a.id);
      return true;
    },
    openLink: async (url) => {
      links.push(url);
      return true;
    },
    onHost: true,
    ...over,
  };
  return { surface, shown, links };
}

describe('where a session can be shown', () => {
  it('an Agents Window session has its link, with the id and nothing else', () => {
    expect(agentsWindowPlace(WINDOW_SESSION, roots)).toEqual({ kind: 'link', url: WINDOW_LINK });
    expect(cursorPlace(WINDOW_SESSION, roots)).toEqual({ kind: 'link', url: WINDOW_LINK });
  });

  it('a session known by its transcript alone has it too', () => {
    const dir = path.join(roots[0].path, 'projects', 'web', 'agent-transcripts', EDITOR_CHAT);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${EDITOR_CHAT}.jsonl`), '{}\n');
    expect(agentsWindowPlace(EDITOR_CHAT, roots)?.kind).toBe('link');
  });

  it("a CLI's session has none, and a Cursor chat is an editor window's", () => {
    fs.mkdirSync(path.join(roots[1].path, 'sessions', EDITOR_CHAT), { recursive: true });
    expect(agentsWindowPlace(EDITOR_CHAT, roots)).toBeNull();
    expect(cursorPlace(EDITOR_CHAT, roots)).toEqual({ kind: 'editorChat', sessionId: EDITOR_CHAT });
  });

  it('never makes a link of anything but a UUID', () => {
    for (const id of ['launch:12', '../x', `${WINDOW_SESSION}&prompt=hi`, '']) {
      expect(agentsWindowPlace(id, roots)).toBeNull();
      expect(cursorPlace(id, roots)).toBeNull();
    }
  });
});

describe('focusSession', () => {
  it("shows the agent's own terminal and opens nothing else", async () => {
    const { surface, shown, links } = surfaceWith({}, [1]);
    const a = agent(1, { providerId: 'grok', sessionId: WINDOW_SESSION });
    expect(await focusSession(storeOf(a), 1, surface)).toBeNull();
    expect(shown).toEqual([1]);
    expect(links).toEqual([]);
  });

  it("shows the Lead's terminal for a Teammate without one", async () => {
    const { surface, shown } = surfaceWith({}, [1]);
    const store = storeOf(agent(1), agent(2, { leadAgentId: 1 }));
    expect(await focusSession(store, 2, surface)).toBeNull();
    expect(shown).toEqual([1]);
  });

  it('opens an Agents Window session by its link', async () => {
    const { surface, links } = surfaceWith();
    const a = agent(1, { providerId: 'grok', sessionId: WINDOW_SESSION });
    expect(await focusSession(storeOf(a), 1, surface)).toBeNull();
    expect(links).toEqual([WINDOW_LINK]);
  });

  it('says so when the link did not open', async () => {
    const { surface } = surfaceWith({ openLink: async () => false });
    const a = agent(1, { providerId: 'grok', sessionId: WINDOW_SESSION });
    expect(await focusSession(storeOf(a), 1, surface)).toEqual({
      type: 'sessionNotOpened',
      id: 1,
      reason: NOT_OPENED.linkFailed,
    });
  });

  it('opens nothing for an office on another device, and says where to', async () => {
    const { surface, links } = surfaceWith({ onHost: false });
    const a = agent(1, { providerId: 'grok', sessionId: WINDOW_SESSION });
    expect((await focusSession(storeOf(a), 1, surface))?.reason).toBe(NOT_OPENED.otherDevice);
    expect(links).toEqual([]);
  });

  it('shows an editor chat where the window can, and says so where it cannot', async () => {
    const a = agent(1, { providerId: 'cursor', sessionId: EDITOR_CHAT });
    const showChat = vi.fn(async () => true);
    const here = surfaceWith({ showEditorChat: showChat }).surface;
    expect(await focusSession(storeOf(a), 1, here)).toBeNull();
    expect(showChat).toHaveBeenCalledWith(EDITOR_CHAT);
    const reasons = [
      surfaceWith({ showEditorChat: async () => false }).surface,
      surfaceWith().surface,
    ].map(async (surface) => (await focusSession(storeOf(a), 1, surface))?.reason);
    expect(await Promise.all(reasons)).toEqual([NOT_OPENED.editorChat, NOT_OPENED.editorChat]);
  });

  it("answers for a session in another program's terminal, and ignores an unknown agent", async () => {
    const { surface } = surfaceWith();
    expect((await focusSession(storeOf(agent(1)), 1, surface))?.reason).toBe(NOT_OPENED.noPlace);
    expect(await focusSession(storeOf(), 9, surface)).toBeNull();
  });

  it('hands the link to the opener as one argument on every platform', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      expect(openLinkCommand(WINDOW_LINK, platform).args.at(-1)).toBe(WINDOW_LINK);
    }
  });
});

describe('showEditorChat', () => {
  function commands(known: string[], handle: unknown) {
    const ran: unknown[][] = [];
    return {
      ran,
      getCommands: async () => known,
      executeCommand: async <T>(command: string, ...args: unknown[]): Promise<T> => {
        ran.push([command, ...args]);
        return (command === 'composer.getComposerHandleById' ? handle : undefined) as T;
      },
    };
  }
  const BOTH = ['composer.getComposerHandleById', 'composer.openComposer'];

  it('opens a chat the window knows, with only its id', async () => {
    const c = commands(BOTH, {});
    expect(await showEditorChat(c, EDITOR_CHAT)).toBe(true);
    expect(c.ran.at(-1)).toEqual(['composer.openComposer', EDITOR_CHAT]);
  });

  it('never opens one it does not know, nor in an editor without the commands', async () => {
    const unknown = commands(BOTH, undefined);
    expect(await showEditorChat(unknown, EDITOR_CHAT)).toBe(false);
    expect(unknown.ran).toHaveLength(1);
    const plain = commands(['composer.openComposer'], {});
    expect(await showEditorChat(plain, EDITOR_CHAT)).toBe(false);
    expect(plain.ran).toEqual([]);
  });
});

describe('focusAgent in the standalone office', () => {
  let store: AgentStateStore;
  let runtime: AgentRuntime;
  let sent: Record<string, unknown>[];
  let links: string[];

  beforeEach(() => {
    store = new AgentStateStore();
    runtime = new AgentRuntime(store, claudeProvider);
    sent = [];
    links = [];
  });
  afterEach(() => runtime.dispose());

  async function click(id: number, over: Partial<ClientMessageContext> = {}): Promise<void> {
    handleClientMessage({ type: 'focusAgent', id }, (m) => sent.push(m as never), {
      store,
      runtime,
      cache: null,
      privileged: true,
      onHost: true,
      openLink: async (url) => links.push(url) > 0,
      ptyManager: { has: (agentId: number) => agentId === 1 } as unknown as TerminalSessions,
      ...over,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  it('leaves an agent with a pane to the office, and answers for one it cannot show', async () => {
    store.set(1, agent(1));
    store.set(2, agent(2));
    await click(1);
    expect(sent).toEqual([]);
    await click(2);
    expect(sent).toEqual([{ type: 'sessionNotOpened', id: 2, reason: NOT_OPENED.noPlace }]);
    expect(links).toEqual([]);
  });

  it('opens nothing for a view-only office', async () => {
    store.set(2, agent(2));
    await click(2, { privileged: false });
    expect(links).toEqual([]);
    expect(sent.filter((m) => m.type === 'sessionNotOpened')).toEqual([]);
  });
});
