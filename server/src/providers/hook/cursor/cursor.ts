/**
 * The Cursor provider: the desktop app's chats and the CLI (`cursor-agent`),
 * which both run the user hooks in ~/.cursor/hooks.json. Hooks-only. A
 * session from a terminal is labelled `Cursor CLI`, the rest `Cursor`.
 * Cursor's payloads are snake_case and name the
 * conversation (`conversation_id`), its workspace roots and the hook event;
 * the hook script adds the canonical `session_id` / `hook_event_name` and the
 * process it ran under (shared/hookPayload.ts).
 *
 * Only non-permission events are installed (constants.ts), so a tool is seen
 * once it ran: `postToolUse` is a `toolActivity`, not a start/end pair. There
 * is no "waiting for input" event: a turn ends as Done.
 */

import type { AgentEvent, HookProvider } from '../../../../../core/src/provider.js';
import { cursorPlace } from '../../localTranscripts/sessionPlace.js';
import { nativeHookPath } from '../shared/hookPaths.js';
import { hookProcessOf } from '../shared/hookPayload.js';
import {
  activityToolName,
  formatToolStatus,
  readingToolNames,
  THINKING_TOOL,
} from '../shared/toolStatus.js';
import {
  CURSOR_CONSENT_DISCLOSURE,
  CURSOR_CONSENT_HEADLINE,
  CURSOR_CONSENT_SUMMARY,
} from './consentCopy.js';
import { CURSOR_HOOK_SCRIPT_NAME } from './constants.js';
import {
  areHooksInstalled as installerAreHooksInstalled,
  installHooks as installerInstallHooks,
  uninstallHooks as installerUninstallHooks,
} from './cursorHookInstaller.js';

function str(raw: Record<string, unknown>, key: string): string | undefined {
  const v = raw[key];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** The folder the session runs in: the tool's own cwd, else the first workspace root. */
function cwdOf(raw: Record<string, unknown>): string | undefined {
  const cwd = str(raw, 'cwd');
  if (cwd) return nativeHookPath(cwd);
  const roots = raw.workspace_roots;
  if (!Array.isArray(roots)) return undefined;
  const first = roots.find((r): r is string => typeof r === 'string' && r.length > 0);
  return first === undefined ? undefined : nativeHookPath(first);
}

function sessionIdOf(raw: Record<string, unknown>): string | undefined {
  return str(raw, 'session_id') ?? str(raw, 'conversation_id');
}

function eventOf(raw: Record<string, unknown>, eventName: string): AgentEvent | null {
  switch (eventName) {
    case 'sessionStart':
      return { kind: 'sessionStart', source: str(raw, 'composer_mode'), cwd: cwdOf(raw) };
    case 'sessionEnd':
      return { kind: 'sessionEnd', reason: str(raw, 'reason') };
    case 'postToolUse':
    case 'postToolUseFailure': {
      const toolName = str(raw, 'tool_name') ?? 'tool';
      const id = str(raw, 'tool_use_id');
      return {
        kind: 'toolActivity',
        toolId: id ? `hook-${id}` : `hook-${Date.now()}`,
        toolName: activityToolName(toolName),
        input: typeof raw.tool_input === 'object' && raw.tool_input !== null ? raw.tool_input : {},
      };
    }
    case 'afterAgentThought':
      return { kind: 'toolActivity', toolId: `hook-think-${Date.now()}`, toolName: THINKING_TOOL };
    case 'stop':
      return { kind: 'turnEnd' };
    default:
      return null;
  }
}

function normalizeHookEvent(
  raw: Record<string, unknown>,
): ReturnType<HookProvider['normalizeHookEvent']> {
  const eventName = str(raw, 'hook_event_name');
  const sessionId = sessionIdOf(raw);
  if (!eventName || !sessionId) return null;
  // A cloud or background agent's events: the Cloud agents source owns them
  // when a key is set. Without a key they still run off this machine's office
  // unless a later live test shows otherwise.
  if (raw.is_background_agent === true) return null;
  const event = eventOf(raw, eventName);
  if (!event) return null;
  const cwd = cwdOf(raw);
  const processInfo = hookProcessOf(raw);
  return {
    sessionId,
    event,
    ...(cwd ? { where: { cwd } } : {}),
    ...(processInfo ? { process: processInfo } : {}),
  };
}

/** Cursor's tool names, as its hooks docs and matchers spell them. */
const CURSOR_TOOL_NAMES = [
  'Read',
  'Write',
  'Edit',
  'Delete',
  'Shell',
  'Grep',
  'Glob',
  'LS',
  'WebFetch',
  'WebSearch',
  'Task',
  THINKING_TOOL,
];

export const cursorProvider: HookProvider = {
  kind: 'hook',
  id: 'cursor',
  displayName: 'Cursor',
  protocolVersion: 1,

  normalizeHookEvent,
  hookScriptName: CURSOR_HOOK_SCRIPT_NAME,
  hooksOnly: true,
  sessionPlace: (sessionId) => cursorPlace(sessionId),
  terminalDisplayName: 'Cursor CLI',

  installHooks: async () => installerInstallHooks(),
  uninstallHooks: async () => installerUninstallHooks(),
  areHooksInstalled: () => Promise.resolve(installerAreHooksInstalled()),
  consentDisclosure: () => ({
    headline: CURSOR_CONSENT_HEADLINE,
    summary: CURSOR_CONSENT_SUMMARY,
    disclosure: CURSOR_CONSENT_DISCLOSURE,
  }),

  formatToolStatus,
  permissionExemptTools: new Set(),
  subagentToolNames: new Set(),
  readingTools: readingToolNames(CURSOR_TOOL_NAMES),
};
