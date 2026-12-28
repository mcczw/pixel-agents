/**
 * Which tools the office's person uses (Claude Code, Cursor, Grok), as the
 * Intro's "which tools do you use?" step asks it (`introToolsResponse`,
 * recorded as `introTools` in the config), and which of them this machine
 * has, as that step pre-ticks them.
 *
 * The tutorial reads both: a Claude Code Guide is launched only where Claude
 * Code is chosen (or nothing was answered yet: an office from before the
 * step) AND its CLI is on this machine. Otherwise the tutorial runs
 * self-guided, and nothing ever tries to start `claude`.
 */

import type { HookProvider } from '../../core/src/provider.js';
import { getIntroTools, setIntroTools } from './configPersistence.js';
import { executableOnPath } from './executableOnPath.js';

/** The editor this server runs in, for detection: the Cursor app counts as
 *  Cursor even where `cursor-agent` isn't on PATH. Set by the VS Code adapter
 *  at activation; standalone leaves it unset. */
let hostAppName = '';

export function setIntroHostApp(appName: string): void {
  hostAppName = appName;
}

/** The CLI names a provider's tool is found under (its `isCliInstalled`
 *  covers Claude Code; Cursor and Grok name none of their own). */
const TOOL_COMMANDS: Readonly<Record<string, readonly string[]>> = {
  claude: ['claude'],
  cursor: ['cursor-agent'],
  grok: ['grok'],
};

/** Whether `provider`'s tool is on this machine. */
export function toolDetected(provider: Pick<HookProvider, 'id' | 'isCliInstalled'>): boolean {
  if (provider.isCliInstalled) return provider.isCliInstalled();
  if (provider.id === 'cursor' && /cursor|grok build/i.test(hostAppName)) return true;
  return (TOOL_COMMANDS[provider.id] ?? []).some((name) => executableOnPath(name));
}

/** Record the Intro's picks; false when the message's `tools` isn't a map of booleans. */
export function recordIntroTools(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const tools: Record<string, boolean> = {};
  for (const [id, picked] of Object.entries(raw)) {
    if (typeof picked !== 'boolean') return false;
    tools[id] = picked;
  }
  setIntroTools(tools);
  return true;
}

/** Whether Claude Code can run the tutorial's Guide now: chosen (or the
 *  Intro never asked) and on this machine. */
export function claudeGuideAvailable(
  claude: Pick<HookProvider, 'isCliInstalled'> = {
    isCliInstalled: () => executableOnPath('claude'),
  },
): boolean {
  const tools = getIntroTools();
  if (tools && tools.claude === false) return false;
  return claude.isCliInstalled?.() ?? true;
}
