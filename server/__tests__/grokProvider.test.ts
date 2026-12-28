import { describe, expect, it } from 'vitest';

import { GROK_HOOK_EVENTS } from '../src/providers/hook/grok/constants.js';
import { grokProvider } from '../src/providers/hook/grok/grok.js';

/** A Grok payload as the hook script forwards it (canonical ids added). */
function payload(event: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    hookEventName: event,
    sessionId: 'grok-1',
    session_id: 'grok-1',
    hook_event_name: event,
    cwd: '/work/site',
    workspaceRoot: '/work/site',
    ...extra,
  };
}

describe('grokProvider.normalizeHookEvent', () => {
  it('SessionStart carries cwd and no transcript', () => {
    expect(grokProvider.normalizeHookEvent(payload('SessionStart', { source: 'startup' }))).toEqual(
      {
        sessionId: 'grok-1',
        event: { kind: 'sessionStart', source: 'startup', cwd: '/work/site' },
        where: { cwd: '/work/site' },
      },
    );
  });

  it('reads the camelCase payload without the canonical fields', () => {
    const out = grokProvider.normalizeHookEvent({
      hookEventName: 'Stop',
      sessionId: 'grok-2',
      workspaceRoot: '/work/other',
    });
    expect(out).toEqual({
      sessionId: 'grok-2',
      event: { kind: 'turnEnd' },
      where: { cwd: '/work/other' },
    });
  });

  it('PostToolUse is a toolActivity keyed by toolCallId', () => {
    const out = grokProvider.normalizeHookEvent(
      payload('PostToolUse', {
        toolName: 'edit_file',
        toolCallId: 'call-7',
        toolInput: { path: '/work/site/index.html' },
      }),
    );
    expect(out?.event).toEqual({
      kind: 'toolActivity',
      toolId: 'hook-call-7',
      toolName: 'edit_file',
      input: { path: '/work/site/index.html' },
    });
    expect(grokProvider.formatToolStatus('edit_file', { path: '/work/site/index.html' })).toBe(
      'Editing index.html',
    );
  });

  it('reads snake_case tool fields too', () => {
    const out = grokProvider.normalizeHookEvent(
      payload('PostToolUseFailure', {
        tool_name: 'bash',
        tool_use_id: 'tu-1',
        tool_input: { command: 'npm run build' },
      }),
    );
    expect(out?.event).toMatchObject({
      kind: 'toolActivity',
      toolId: 'hook-tu-1',
      toolName: 'bash',
    });
    expect(grokProvider.formatToolStatus('bash', { command: 'npm run build' })).toBe(
      'Running: npm run build',
    );
  });

  it('Stop and StopFailure end the turn as Done', () => {
    expect(grokProvider.normalizeHookEvent(payload('Stop'))?.event).toEqual({ kind: 'turnEnd' });
    expect(grokProvider.normalizeHookEvent(payload('StopFailure'))?.event).toEqual({
      kind: 'turnEnd',
    });
  });

  it('a permission Notification asks for approval', () => {
    expect(
      grokProvider.normalizeHookEvent(
        payload('Notification', { notificationType: 'permission_prompt' }),
      )?.event,
    ).toEqual({ kind: 'permissionRequest' });
    expect(
      grokProvider.normalizeHookEvent(
        payload('Notification', { message: 'Grok needs your approval to run bash' }),
      )?.event,
    ).toEqual({ kind: 'permissionRequest' });
  });

  it('a question Notification is Waiting for input', () => {
    expect(
      grokProvider.normalizeHookEvent(payload('Notification', { notificationType: 'question' }))
        ?.event,
    ).toEqual({ kind: 'permissionRequest', question: true });
  });

  it('ignores other notifications', () => {
    expect(
      grokProvider.normalizeHookEvent(payload('Notification', { notificationType: 'idle' })),
    ).toBeNull();
  });

  it("ignores a subagent's events (its parent reports the Task)", () => {
    expect(
      grokProvider.normalizeHookEvent(payload('PostToolUse', { agentType: 'explore' })),
    ).toBeNull();
  });

  it('ignores gating and unknown events', () => {
    for (const event of ['PreToolUse', 'UserPromptSubmit', 'SubagentStart', 'PreCompact']) {
      expect(grokProvider.normalizeHookEvent(payload(event))).toBeNull();
    }
  });
});

describe('grokProvider', () => {
  it('is hooks-only with its own script, one label for every session', () => {
    expect(grokProvider.hooksOnly).toBe(true);
    expect(grokProvider.terminalDisplayName).toBeUndefined();
    expect(grokProvider.hookScriptName).toBe('grok-hook.js');
  });

  it('installs neither of the events that can gate', () => {
    expect(GROK_HOOK_EVENTS).not.toContain('PreToolUse');
    expect(GROK_HOOK_EVENTS).not.toContain('UserPromptSubmit');
  });

  it('states its terms in the consent copy', () => {
    const { disclosure } = grokProvider.consentDisclosure();
    expect(disclosure).toContain('~/.grok/hooks/pixel-agents.json');
  });
});
