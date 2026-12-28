import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAgentState } from '../src/agentState.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { HookEventHandler, type SessionOrigin } from '../src/hookEventHandler.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';
import { grokProvider } from '../src/providers/hook/grok/grok.js';
import { HOOK_PROCESS_KEY } from '../src/providers/hook/shared/hookPayload.js';
import { SessionRouter } from '../src/sessionRouter.js';

/**
 * The handler with every bundled provider, and a host that adopts hooks-only
 * sessions the way AgentRuntime does (minus the folder policy, which the
 * `decline` switch stands in for).
 */
describe('HookEventHandler with Claude, Cursor and Grok', () => {
  let agents: AgentStateStore;
  let handler: HookEventHandler;
  let messages: Array<Record<string, unknown>>;
  let adopted: Array<{ sessionId: string; cwd: string; origin?: SessionOrigin }>;
  let ended: number[];
  let processes: Array<{ agentId: number; ancestorPids: number[] }>;
  let decline: boolean;

  beforeEach(() => {
    agents = new AgentStateStore();
    messages = [];
    adopted = [];
    ended = [];
    processes = [];
    decline = false;
    agents.on('broadcast', (msg) => messages.push(msg as Record<string, unknown>));
    handler = new HookEventHandler(
      agents,
      new Map(),
      new Map(),
      [claudeProvider, cursorProvider, grokProvider],
      new SessionRouter(),
    );
    handler.setLifecycleCallbacks({
      onExternalSessionDetected: (sessionId, transcriptPath, cwd, origin) => {
        adopted.push({ sessionId, cwd, origin });
        if (decline || transcriptPath) return;
        const id = agents.nextAgentId.current++;
        agents.set(
          id,
          createAgentState({
            id,
            sessionId,
            isExternal: true,
            projectDir: cwd,
            jsonlFile: '',
            hooksOnly: true,
            providerId: origin?.providerId,
            nickname: origin?.displayName,
          }),
        );
        handler.registerAgent(sessionId, id);
      },
      onSessionEnd: (agentId) => ended.push(agentId),
      onSessionProcess: (agentId, process) =>
        processes.push({ agentId, ancestorPids: process.ancestorPids }),
    });
  });

  afterEach(() => {
    handler.dispose();
  });

  const cursorEvent = (event: string, extra: Record<string, unknown> = {}) => ({
    session_id: 'conv-1',
    conversation_id: 'conv-1',
    hook_event_name: event,
    cursor_version: '2026.12.23',
    workspace_roots: ['/work/site'],
    ...extra,
  });
  const grokEvent = (event: string, extra: Record<string, unknown> = {}) => ({
    session_id: 'grok-1',
    sessionId: 'grok-1',
    hook_event_name: event,
    hookEventName: event,
    cwd: '/work/site',
    ...extra,
  });
  const ofType = (type: string) => messages.filter((m) => m.type === type);

  it('adopts a Cursor session from its first tool, owned by Cursor', () => {
    handler.handleEvent(
      'cursor',
      cursorEvent('postToolUse', {
        tool_name: 'Read',
        tool_use_id: 'tu-1',
        tool_input: { path: '/work/site/nav.js' },
      }),
    );
    expect(adopted).toHaveLength(1);
    expect(adopted[0]).toMatchObject({
      sessionId: 'conv-1',
      cwd: '/work/site',
      origin: {
        providerId: 'cursor',
        displayName: 'Cursor',
        terminalDisplayName: 'Cursor CLI',
        hooksOnly: true,
      },
    });
    const agent = [...agents.values()][0];
    expect(agent.providerId).toBe('cursor');
    expect(ofType('agentToolStart')).toEqual([
      {
        type: 'agentToolStart',
        id: agent.id,
        toolId: 'hook-tu-1',
        status: 'Reading nav.js',
        toolName: 'Read',
      },
    ]);
    expect(ofType('agentStatus').at(-1)).toEqual({
      type: 'agentStatus',
      id: agent.id,
      status: 'active',
    });
  });

  it('a SessionStart is pending until the next event confirms it', () => {
    handler.handleEvent('grok', grokEvent('SessionStart'));
    expect(adopted).toHaveLength(0);
    handler.handleEvent('grok', grokEvent('Stop'));
    expect(adopted).toHaveLength(1);
    expect(adopted[0].origin?.providerId).toBe('grok');
  });

  it('a SessionStart then SessionEnd with nothing between never shows', () => {
    handler.handleEvent('grok', grokEvent('SessionStart'));
    handler.handleEvent('grok', grokEvent('SessionEnd', { reason: 'exit' }));
    expect(adopted).toHaveLength(0);
    expect(agents.size).toBe(0);
  });

  it('each new activity closes the previous one; the turn ends as Done', () => {
    handler.handleEvent('cursor', cursorEvent('afterAgentThought'));
    handler.handleEvent(
      'cursor',
      cursorEvent('postToolUse', {
        tool_name: 'Shell',
        tool_use_id: 'tu-2',
        tool_input: { command: 'npm test' },
      }),
    );
    const id = [...agents.keys()][0];
    const thinking = ofType('agentToolStart')[0];
    expect(thinking).toMatchObject({ status: 'Thinking', toolName: 'Thinking' });
    expect(ofType('agentToolDone')).toEqual([
      { type: 'agentToolDone', id, toolId: thinking.toolId },
    ]);
    expect(ofType('agentToolStart')[1]).toMatchObject({ status: 'Running: npm test' });

    handler.handleEvent('cursor', cursorEvent('stop'));
    expect(ofType('agentToolsClear')).toEqual([{ type: 'agentToolsClear', id }]);
    expect(ofType('agentStatus').at(-1)).toEqual({
      type: 'agentStatus',
      id,
      status: 'waiting',
      awaitingInput: false,
    });
  });

  it('a Grok permission notification shows the approval bubble, and the next tool clears it', () => {
    handler.handleEvent('grok', grokEvent('Stop'));
    const id = [...agents.keys()][0];
    handler.handleEvent(
      'grok',
      grokEvent('Notification', { notificationType: 'permission_prompt' }),
    );
    expect(ofType('agentToolPermission')).toEqual([{ type: 'agentToolPermission', id }]);
    expect(agents.get(id)!.permissionSent).toBe(true);
    handler.handleEvent('grok', grokEvent('PostToolUse', { toolName: 'bash', toolCallId: 'c1' }));
    expect(agents.get(id)!.permissionSent).toBe(false);
  });

  it("drops another provider's events for a session it does not own (grok running the Cursor hooks)", () => {
    handler.handleEvent('grok', grokEvent('PostToolUse', { toolName: 'read', toolCallId: 'c1' }));
    const before = messages.length;
    handler.handleEvent('cursor', { ...cursorEvent('postToolUse'), session_id: 'grok-1' });
    handler.handleEvent('claude', { session_id: 'grok-1', hook_event_name: 'Stop' });
    expect(messages.length).toBe(before);
    expect(agents.size).toBe(1);
    expect([...agents.values()][0].providerId).toBe('grok');
  });

  it('a pending SessionStart claims the session for its provider', () => {
    handler.handleEvent('grok', grokEvent('SessionStart'));
    handler.handleEvent('cursor', { ...cursorEvent('postToolUse'), session_id: 'grok-1' });
    expect(adopted).toHaveLength(0);
  });

  it('a declined session (another project) is not retried in a loop', () => {
    decline = true;
    handler.handleEvent('cursor', cursorEvent('afterAgentThought'));
    handler.handleEvent('cursor', cursorEvent('stop'));
    expect(adopted).toHaveLength(2);
    expect(agents.size).toBe(0);
  });

  it('a SessionEnd for a session never shown adopts nothing', () => {
    handler.handleEvent('cursor', cursorEvent('sessionEnd', { reason: 'completed' }));
    expect(adopted).toHaveLength(0);
  });

  it("ends a shown session on its provider's SessionEnd", () => {
    handler.handleEvent('cursor', cursorEvent('stop'));
    handler.handleEvent('cursor', cursorEvent('sessionEnd', { reason: 'user_close' }));
    expect(ended).toEqual([[...agents.keys()][0]]);
  });

  it('hands the process every hook ran under to the host (terminal linking)', () => {
    handler.handleEvent(
      'grok',
      grokEvent('Stop', { [HOOK_PROCESS_KEY]: { ancestor_pids: [900, 800] } }),
    );
    expect(adopted[0].origin?.process).toEqual({ ancestorPids: [900, 800] });
    expect(processes).toEqual([{ agentId: [...agents.keys()][0], ancestorPids: [900, 800] }]);
  });

  it('keeps routing Claude events to Claude agents', () => {
    agents.set(
      7,
      createAgentState({
        id: 7,
        sessionId: 'claude-1',
        isExternal: false,
        projectDir: '/p',
        jsonlFile: '/p/claude-1.jsonl',
      }),
    );
    handler.registerAgent('claude-1', 7);
    handler.handleEvent('claude', {
      session_id: 'claude-1',
      hook_event_name: 'PreToolUse',
      tool_name: 'Read',
      tool_input: { file_path: '/p/a.ts' },
      tool_use_id: 'toolu_1',
    });
    expect(ofType('agentToolStart')).toHaveLength(1);
    // A Grok copy of a Claude hook for the same session is dropped.
    handler.handleEvent('grok', {
      ...grokEvent('Stop'),
      session_id: 'claude-1',
      sessionId: 'claude-1',
    });
    expect(ofType('agentToolsClear')).toHaveLength(0);
  });

  it('logs nothing unexpected', () => {
    const warn = vi.spyOn(console, 'warn');
    handler.handleEvent('cursor', cursorEvent('stop'));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
