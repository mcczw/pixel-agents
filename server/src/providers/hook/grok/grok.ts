/**
 * The Grok CLI (`grok`) provider: hooks-only, from
 * ~/.grok/hooks/pixel-agents.json. Grok's events are PascalCase like Claude
 * Code's, but its payload is camelCase (`hookEventName`, `sessionId`,
 * `toolName`, `toolInput`, `toolCallId`); snake_case spellings are read too.
 *
 * Only non-gating events are installed (constants.ts), so a tool is seen
 * once it ran (a `toolActivity`) and a turn ends as Done. A `Notification`
 * that asks for approval or an answer is the one "needs you" signal.
 */

import type { AgentEvent, HookProvider } from '../../../../../core/src/provider.js';
import { agentsWindowPlace } from '../../localTranscripts/sessionPlace.js';
import { nativeHookPath } from '../shared/hookPaths.js';
import { hookProcessOf } from '../shared/hookPayload.js';
import { activityToolName, formatToolStatus, readingToolNames } from '../shared/toolStatus.js';
import {
  GROK_CONSENT_DISCLOSURE,
  GROK_CONSENT_HEADLINE,
  GROK_CONSENT_SUMMARY,
} from './consentCopy.js';
import { GROK_HOOK_SCRIPT_NAME } from './constants.js';
import {
  areHooksInstalled as installerAreHooksInstalled,
  installHooks as installerInstallHooks,
  uninstallHooks as installerUninstallHooks,
} from './grokHookInstaller.js';

function str(raw: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const v = raw[key];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

function cwdOf(raw: Record<string, unknown>): string | undefined {
  const cwd = str(raw, 'cwd', 'workspaceRoot', 'workspace_root');
  return cwd === undefined ? undefined : nativeHookPath(cwd);
}

/** A Notification that wants the user: an approval or a question. Grok's
 *  notification kinds aren't documented, so both the type and the message
 *  are read. */
function notificationEvent(raw: Record<string, unknown>): AgentEvent | null {
  const kind = (str(raw, 'notificationType', 'notification_type', 'type') ?? '').toLowerCase();
  const message = (str(raw, 'message', 'title') ?? '').toLowerCase();
  const text = `${kind} ${message}`;
  if (/permission|approv/.test(text)) return { kind: 'permissionRequest' };
  if (/question|elicitation|input/.test(kind)) return { kind: 'permissionRequest', question: true };
  return null;
}

function eventOf(raw: Record<string, unknown>, eventName: string): AgentEvent | null {
  switch (eventName) {
    case 'SessionStart':
      return { kind: 'sessionStart', source: str(raw, 'source'), cwd: cwdOf(raw) };
    case 'SessionEnd':
      return { kind: 'sessionEnd', reason: str(raw, 'reason') };
    case 'PostToolUse':
    case 'PostToolUseFailure': {
      const toolName = str(raw, 'toolName', 'tool_name') ?? 'tool';
      const id = str(raw, 'toolCallId', 'tool_call_id', 'toolUseId', 'tool_use_id');
      const input = raw.toolInput ?? raw.tool_input;
      return {
        kind: 'toolActivity',
        toolId: id ? `hook-${id}` : `hook-${Date.now()}`,
        toolName: activityToolName(toolName),
        input: typeof input === 'object' && input !== null ? input : {},
      };
    }
    case 'Stop':
    case 'StopFailure':
      return { kind: 'turnEnd' };
    case 'Notification':
      return notificationEvent(raw);
    default:
      return null;
  }
}

function normalizeHookEvent(
  raw: Record<string, unknown>,
): ReturnType<HookProvider['normalizeHookEvent']> {
  const eventName = str(raw, 'hookEventName', 'hook_event_name');
  const sessionId = str(raw, 'sessionId', 'session_id');
  if (!eventName || !sessionId) return null;
  // A subagent's events carry its type: they belong to the parent's turn,
  // which reports its own Task call, so they are not a second character.
  if (str(raw, 'agentType', 'agent_type')) return null;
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

/** Likely spellings of Grok's read-like tools (the webview matches exact names). */
const GROK_TOOL_NAMES = [
  'read',
  'read_file',
  'view',
  'grep',
  'glob',
  'ls',
  'list_dir',
  'search',
  'web_fetch',
  'web_search',
];

export const grokProvider: HookProvider = {
  kind: 'hook',
  id: 'grok',
  displayName: 'Grok',
  protocolVersion: 1,

  normalizeHookEvent,
  hookScriptName: GROK_HOOK_SCRIPT_NAME,
  hooksOnly: true,
  sessionPlace: (sessionId) => agentsWindowPlace(sessionId),

  installHooks: async () => installerInstallHooks(),
  uninstallHooks: async () => installerUninstallHooks(),
  areHooksInstalled: () => Promise.resolve(installerAreHooksInstalled()),
  consentDisclosure: () => ({
    headline: GROK_CONSENT_HEADLINE,
    summary: GROK_CONSENT_SUMMARY,
    disclosure: GROK_CONSENT_DISCLOSURE,
  }),

  formatToolStatus,
  permissionExemptTools: new Set(),
  subagentToolNames: new Set(),
  readingTools: readingToolNames(GROK_TOOL_NAMES),
};
