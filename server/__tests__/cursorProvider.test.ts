import { describe, expect, it } from 'vitest';

import { CURSOR_HOOK_EVENTS } from '../src/providers/hook/cursor/constants.js';
import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';
import { HOOK_PROCESS_KEY } from '../src/providers/hook/shared/hookPayload.js';

/** A Cursor payload as the hook script forwards it (canonical ids added). */
function payload(event: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    conversation_id: 'conv-1',
    session_id: 'conv-1',
    hook_event_name: event,
    generation_id: 'gen-1',
    cursor_version: '2026.12.23-045d656',
    workspace_roots: ['/work/site'],
    ...extra,
  };
}

describe('cursorProvider.normalizeHookEvent', () => {
  it('sessionStart carries the workspace root as cwd and no transcript', () => {
    const out = cursorProvider.normalizeHookEvent(payload('sessionStart'));
    expect(out).toEqual({
      sessionId: 'conv-1',
      event: { kind: 'sessionStart', source: undefined, cwd: '/work/site' },
      where: { cwd: '/work/site' },
    });
  });

  it('prefers the payload cwd over the workspace root', () => {
    const out = cursorProvider.normalizeHookEvent(payload('stop', { cwd: '/work/site/app' }));
    expect(out?.where).toEqual({ cwd: '/work/site/app' });
  });

  it('falls back to conversation_id when the script did not add session_id', () => {
    const raw = payload('stop');
    delete raw.session_id;
    expect(cursorProvider.normalizeHookEvent(raw)?.sessionId).toBe('conv-1');
  });

  it('postToolUse is a toolActivity keyed by tool_use_id', () => {
    const out = cursorProvider.normalizeHookEvent(
      payload('postToolUse', {
        tool_name: 'Shell',
        tool_use_id: 'tu-9',
        tool_input: { command: 'npm test' },
      }),
    );
    expect(out?.event).toEqual({
      kind: 'toolActivity',
      toolId: 'hook-tu-9',
      toolName: 'Shell',
      input: { command: 'npm test' },
    });
  });

  it('postToolUseFailure is a toolActivity too', () => {
    const out = cursorProvider.normalizeHookEvent(
      payload('postToolUseFailure', { tool_name: 'Read', tool_use_id: 'tu-2' }),
    );
    expect(out?.event.kind).toBe('toolActivity');
  });

  it('renames a Task activity so the office does not read it as a spawn starting', () => {
    const out = cursorProvider.normalizeHookEvent(
      payload('postToolUse', {
        tool_name: 'Task',
        tool_use_id: 'tu-3',
        tool_input: { description: 'audit nav' },
      }),
    );
    expect(out?.event).toMatchObject({ kind: 'toolActivity', toolName: 'Subtask' });
    expect(cursorProvider.formatToolStatus('Subtask', { description: 'audit nav' })).toBe(
      'Subtask: audit nav',
    );
  });

  it('afterAgentThought is a Thinking activity', () => {
    const out = cursorProvider.normalizeHookEvent(payload('afterAgentThought'));
    expect(out?.event).toMatchObject({ kind: 'toolActivity', toolName: 'Thinking' });
  });

  it('stop ends the turn as Done (no awaiting-input signal)', () => {
    expect(
      cursorProvider.normalizeHookEvent(payload('stop', { status: 'completed' }))?.event,
    ).toEqual({ kind: 'turnEnd' });
  });

  it('sessionEnd carries its reason', () => {
    expect(
      cursorProvider.normalizeHookEvent(payload('sessionEnd', { reason: 'user_close' }))?.event,
    ).toEqual({ kind: 'sessionEnd', reason: 'user_close' });
  });

  it('ignores permission hooks and other events', () => {
    for (const event of ['preToolUse', 'beforeShellExecution', 'subagentStart', 'afterFileEdit']) {
      expect(cursorProvider.normalizeHookEvent(payload(event))).toBeNull();
    }
  });

  it("ignores a background (cloud) agent's events", () => {
    expect(
      cursorProvider.normalizeHookEvent(payload('stop', { is_background_agent: true })),
    ).toBeNull();
  });

  it('returns null without a session or event name', () => {
    expect(cursorProvider.normalizeHookEvent({ hook_event_name: 'stop' })).toBeNull();
    expect(cursorProvider.normalizeHookEvent({ conversation_id: 'c' })).toBeNull();
  });

  it('passes the process the hook ran under', () => {
    const out = cursorProvider.normalizeHookEvent(
      payload('stop', {
        [HOOK_PROCESS_KEY]: { ancestor_pids: [40, 30, 1], term_program: 'vscode' },
      }),
    );
    expect(out?.process).toEqual({ ancestorPids: [40, 30], termProgram: 'vscode' });
  });
});

describe('cursorProvider', () => {
  it('is hooks-only with its own script; terminal sessions are labelled Cursor CLI', () => {
    expect(cursorProvider.hooksOnly).toBe(true);
    expect(cursorProvider.displayName).toBe('Cursor');
    expect(cursorProvider.terminalDisplayName).toBe('Cursor CLI');
    expect(cursorProvider.hookScriptName).toBe('cursor-hook.js');
    expect(cursorProvider.subagentToolNames.size).toBe(0);
  });

  it('installs no permission hook', () => {
    const permissionHooks = [
      'preToolUse',
      'subagentStart',
      'beforeShellExecution',
      'beforeMCPExecution',
      'beforeReadFile',
      'beforeSubmitPrompt',
    ];
    for (const event of CURSOR_HOOK_EVENTS) expect(permissionHooks).not.toContain(event);
  });

  it('reads with the reading animation', () => {
    expect(cursorProvider.readingTools.has('Read')).toBe(true);
    expect(cursorProvider.readingTools.has('Grep')).toBe(true);
    expect(cursorProvider.readingTools.has('Shell')).toBe(false);
  });

  it('states its terms in the consent copy', () => {
    const { headline, disclosure } = cursorProvider.consentDisclosure();
    expect(headline).toMatch(/Cursor/);
    expect(disclosure).toContain('~/.cursor/hooks.json');
    expect(disclosure).toMatch(/block or approve/);
  });
});
