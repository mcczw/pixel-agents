import { describe, expect, it } from 'vitest';

import { isInsideFolder } from '../src/pathKey.js';
import {
  HOOK_PROCESS_KEY,
  hookProcessOf,
  prepareHookPayload,
} from '../src/providers/hook/shared/hookPayload.js';
import { ranForAnotherCli, ranForGrok } from '../src/providers/hook/shared/otherCli.js';
import {
  ancestorPids,
  parentFromProcStat,
  parseProcessTable,
} from '../src/providers/hook/shared/processAncestry.js';
import { formatToolStatus, readingToolNames } from '../src/providers/hook/shared/toolStatus.js';

describe('prepareHookPayload', () => {
  it("adds canonical ids from Grok's camelCase fields", () => {
    const out = prepareHookPayload({ hookEventName: 'Stop', sessionId: 's1' }, undefined);
    expect(out).toMatchObject({ session_id: 's1', hook_event_name: 'Stop' });
  });

  it("takes Cursor's conversation_id as the session", () => {
    const out = prepareHookPayload({ hook_event_name: 'stop', conversation_id: 'c1' }, undefined);
    expect(out?.session_id).toBe('c1');
  });

  it('returns null without a session or event', () => {
    expect(prepareHookPayload({ hook_event_name: 'stop' }, undefined)).toBeNull();
    expect(prepareHookPayload({ sessionId: 's' }, undefined)).toBeNull();
  });

  it('never forwards outputs, contents, prompts, replies or the email', () => {
    const out = prepareHookPayload(
      {
        hook_event_name: 'postToolUse',
        conversation_id: 'c1',
        tool_output: 'SECRET OUTPUT',
        prompt: 'SECRET PROMPT',
        text: 'SECRET THOUGHT',
        user_email: 'me@example.com',
        tool_input: {
          file_path: '/w/a.ts',
          new_string: 'SECRET NEW',
          old_string: 'SECRET OLD',
          content: 'SECRET CONTENT',
        },
      },
      undefined,
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain('SECRET');
    expect(json).not.toContain('me@example.com');
    expect(out?.tool_input).toEqual({ file_path: '/w/a.ts' });
  });

  it('truncates long input strings', () => {
    const out = prepareHookPayload(
      { hookEventName: 'PostToolUse', sessionId: 's', toolInput: { command: 'x'.repeat(1000) } },
      undefined,
    );
    expect((out?.toolInput as { command: string }).command).toHaveLength(300);
  });

  it('reports the process and reads it back', () => {
    const out = prepareHookPayload(
      { hook_event_name: 'stop', conversation_id: 'c1' },
      { ancestorPids: [300, 200, 100], termProgram: 'vscode' },
    );
    expect(out?.[HOOK_PROCESS_KEY]).toEqual({
      ancestor_pids: [300, 200, 100],
      term_program: 'vscode',
    });
    expect(hookProcessOf(out!)).toEqual({ ancestorPids: [300, 200, 100], termProgram: 'vscode' });
  });

  it('reads no process from a payload without one, or a malformed one', () => {
    expect(hookProcessOf({})).toBeUndefined();
    expect(hookProcessOf({ [HOOK_PROCESS_KEY]: { ancestor_pids: 'no' } })).toBeUndefined();
    expect(hookProcessOf({ [HOOK_PROCESS_KEY]: { ancestor_pids: [5, 'x', 1, 0] } })).toEqual({
      ancestorPids: [5],
    });
  });
});

describe('processAncestry', () => {
  it('walks parents up to init', () => {
    const parents = new Map([
      [50, 40],
      [40, 30],
      [30, 1],
    ]);
    expect(ancestorPids(50, (p) => parents.get(p))).toEqual([40, 30]);
  });

  it('stops at a cycle or an unreadable parent', () => {
    const parents = new Map([
      [50, 40],
      [40, 50],
    ]);
    expect(ancestorPids(50, (p) => parents.get(p))).toEqual([40]);
    expect(ancestorPids(50, () => undefined)).toEqual([]);
  });

  it('reads the parent from /proc/<pid>/stat, whatever the command name holds', () => {
    expect(parentFromProcStat('3134 (MainThread) S 2893 2893 2893 34816')).toBe(2893);
    expect(parentFromProcStat('77 (weird) name) (x) R 12 77 77')).toBe(12);
    expect(parentFromProcStat('garbage')).toBeUndefined();
  });

  it('parses a ps pid/ppid table', () => {
    const table = parseProcessTable('  1     0\n 200     1\n 300   200\nbad line\n');
    expect(table.get(300)).toBe(200);
    expect(table.get(200)).toBe(1);
    expect(table.size).toBe(3);
  });
});

describe('ranForAnotherCli', () => {
  it('stands down for Cursor payloads and Grok runs', () => {
    expect(ranForAnotherCli({ cursor_version: '1.2.3' }, {})).toBe(true);
    expect(ranForAnotherCli({}, { GROK_HOOK_EVENT: 'Stop' })).toBe(true);
    expect(ranForAnotherCli({ session_id: 's' }, {})).toBe(false);
  });

  it('the Cursor hook stands down only for Grok', () => {
    expect(ranForGrok({ GROK_HOOK_EVENT: 'PostToolUse' })).toBe(true);
    expect(ranForGrok({})).toBe(false);
  });
});

describe('formatToolStatus', () => {
  it.each([
    ['Read', { path: '/w/src/nav.ts' }, 'Reading nav.ts'],
    ['read_file', { target_file: '/w/README.md' }, 'Reading README.md'],
    ['Write', { file_path: '/w/a.css' }, 'Writing a.css'],
    ['StrReplace', { path: '/w/b.ts' }, 'Editing b.ts'],
    ['Shell', { command: 'npm test' }, 'Running: npm test'],
    ['run_terminal_cmd', {}, 'Running a command'],
    ['Grep', {}, 'Searching code'],
    ['Glob', {}, 'Searching files'],
    ['web_search', {}, 'Searching the web'],
    ['Task', { description: 'audit' }, 'Subtask: audit'],
    ['TodoWrite', {}, 'Planning'],
    ['Thinking', {}, 'Thinking'],
    ['MCP:browser_click', {}, 'Using browser_click'],
    ['SomethingNew', {}, 'Using SomethingNew'],
  ])('%s', (tool, input, expected) => {
    expect(formatToolStatus(tool, input)).toBe(expected);
  });

  it('picks the read-like names for the reading animation', () => {
    expect([...readingToolNames(['Read', 'Shell', 'grep', 'Edit', 'web_fetch'])]).toEqual([
      'Read',
      'grep',
      'web_fetch',
    ]);
  });
});

describe('isInsideFolder', () => {
  it('matches the folder and its subfolders only', () => {
    expect(isInsideFolder('/w/site', '/w/site')).toBe(true);
    expect(isInsideFolder('/w/site', '/w/site/app')).toBe(true);
    expect(isInsideFolder('/w/site', '/w/site-checkout')).toBe(false);
    expect(isInsideFolder('/w/site', '/w')).toBe(false);
    expect(isInsideFolder('', '/w')).toBe(false);
  });
});
