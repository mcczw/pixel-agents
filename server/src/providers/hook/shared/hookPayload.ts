/**
 * What the Cursor and Grok hook scripts send the office, built from the raw
 * payload their CLI wrote: the two fields the hook route requires under
 * their canonical names, nothing the office doesn't read (tool output, file
 * contents, prompts and replies stay on the machine's CLI side), and the
 * process the hook ran under. Pure, so it is tested without a CLI.
 */

import type { HookProcessInfo } from '../../../../../core/src/provider.js';

/** The payload key the hook scripts report the process under. */
export const HOOK_PROCESS_KEY = 'pixel_agents_process';

/** Top-level fields never forwarded: outputs, contents, prompts, replies,
 *  and the user's email. */
const DROPPED_FIELDS = new Set([
  'tool_output',
  'tool_response',
  'toolResponse',
  'toolOutput',
  'output',
  'result_json',
  'text',
  'prompt',
  'attachments',
  'content',
  'edits',
  'summary',
  'lastAssistantMessage',
  'last_assistant_message',
  'error_message',
  'user_email',
  'modified_files',
]);

/** Tool input fields never forwarded: what a file write or edit carries. The
 *  status line reads only a path, a command, a pattern or a description. */
const DROPPED_INPUT_FIELDS = new Set([
  'content',
  'contents',
  'file_text',
  'new_string',
  'old_string',
  'newString',
  'oldString',
  'edits',
  'patch',
  'diff',
]);

/** Longest string kept in a forwarded tool input (a long shell command). */
const MAX_INPUT_STRING = 300;

function firstString(raw: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const v = raw[key];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

/**
 * The payload object a CLI wrote to the hook's stdin, or null when it isn't
 * one. Cursor on Windows pipes it through PowerShell, which prefixes a UTF-8
 * byte order mark that JSON.parse rejects.
 */
export function parseHookInput(text: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

/** The session a raw payload names, in whichever spelling its CLI uses. */
export function hookSessionIdOf(raw: Record<string, unknown>): string | undefined {
  return firstString(raw, ['session_id', 'sessionId', 'conversation_id']);
}

function slimInput(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (DROPPED_INPUT_FIELDS.has(key)) continue;
    if (typeof value === 'string') {
      out[key] = value.length > MAX_INPUT_STRING ? value.slice(0, MAX_INPUT_STRING) : value;
    } else if (typeof value !== 'object' || value === null) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * The body to POST, or null for a payload that names no session or event.
 * `session_id` and `hook_event_name` are set from whichever spelling the CLI
 * used (Grok: `sessionId` / `hookEventName`; Cursor: `conversation_id`).
 */
export function prepareHookPayload(
  raw: Record<string, unknown>,
  processInfo: HookProcessInfo | undefined,
): Record<string, unknown> | null {
  const sessionId = hookSessionIdOf(raw);
  const eventName = firstString(raw, ['hook_event_name', 'hookEventName']);
  if (!sessionId || !eventName) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (DROPPED_FIELDS.has(key)) continue;
    out[key] = key === 'tool_input' || key === 'toolInput' ? slimInput(value) : value;
  }
  out.session_id = sessionId;
  out.hook_event_name = eventName;
  if (processInfo) {
    out[HOOK_PROCESS_KEY] = {
      ancestor_pids: processInfo.ancestorPids,
      ...(processInfo.termProgram ? { term_program: processInfo.termProgram } : {}),
    };
  }
  return out;
}

/** The process info a prepared payload carries, or undefined (a payload from
 *  an older script, or one that could not read it). */
export function hookProcessOf(raw: Record<string, unknown>): HookProcessInfo | undefined {
  const info = raw[HOOK_PROCESS_KEY];
  if (typeof info !== 'object' || info === null) return undefined;
  const { ancestor_pids: pids, term_program: termProgram } = info as Record<string, unknown>;
  if (!Array.isArray(pids)) return undefined;
  return {
    ancestorPids: pids.filter((p): p is number => Number.isInteger(p) && (p as number) > 1),
    ...(typeof termProgram === 'string' && termProgram ? { termProgram } : {}),
  };
}
