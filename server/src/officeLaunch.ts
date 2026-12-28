/**
 * Which tool the office's + button launches.
 *
 * The Intro records the tools the person uses. + launches one of those:
 * Cursor when it is selected, otherwise Grok, otherwise Claude Code. An
 * office whose Intro never asked keeps launching Claude Code.
 */

import type { HookProvider } from '../../core/src/provider.js';
import { getIntroTools } from './configPersistence.js';
import { cursorGlassCommand } from './cursorAgentsWindow.js';
import { executableOnPath } from './executableOnPath.js';
import { claudeProvider, cursorProvider, grokProvider } from './providers/index.js';

export type OfficeLaunchTool = 'cursor' | 'grok' | 'claude';

export interface OfficeLaunchChoice {
  tool: OfficeLaunchTool;
  provider: HookProvider;
  /** Why this tool was chosen, for logs and refusals. */
  reason: string;
}

/** The tool + launches for the Intro's picks. */
export function officeLaunchChoice(
  tools: Record<string, boolean> | undefined = getIntroTools(),
): OfficeLaunchChoice {
  if (!tools) {
    return {
      tool: 'claude',
      provider: claudeProvider,
      reason: 'The Intro has not recorded a tool choice, so + launches Claude Code.',
    };
  }
  if (tools.cursor === true) {
    return {
      tool: 'cursor',
      provider: cursorLaunchProvider(),
      reason:
        tools.claude === true || tools.grok === true
          ? 'Cursor is selected, so + launches Cursor.'
          : 'Cursor is the selected tool, so + launches Cursor.',
    };
  }
  if (tools.grok === true) {
    return {
      tool: 'grok',
      provider: grokLaunchProvider(),
      reason: 'Grok is selected and Cursor is not, so + launches Grok.',
    };
  }
  return {
    tool: 'claude',
    provider: claudeProvider,
    reason: 'Claude Code is the selected tool, so + launches Claude Code.',
  };
}

/** Cursor's launch face: the Agents Window for the folder, else `cursor-agent`. */
export function cursorLaunchProvider(): HookProvider {
  return {
    ...cursorProvider,
    isCliInstalled: () => cursorGlassCommand() !== undefined || executableOnPath('cursor-agent'),
    buildLaunchCommand: (_sessionId, cwd) => {
      const glass = cursorGlassCommand();
      if (glass) return { command: glass, args: ['--glass', cwd] };
      return { command: 'cursor-agent', args: [] };
    },
  };
}

/** Grok's launch face: `grok` in the chosen folder. */
export function grokLaunchProvider(): HookProvider {
  return {
    ...grokProvider,
    isCliInstalled: () => executableOnPath('grok'),
    buildLaunchCommand: () => ({ command: 'grok', args: [] }),
  };
}

/** Whether this launch can start without a Claude transcript. */
export function isHooksOnlyLaunch(provider: Pick<HookProvider, 'hooksOnly'>): boolean {
  return provider.hooksOnly === true;
}

/** A Cursor launch that opens the Agents Window instead of a terminal CLI. */
export function isCursorGlassLaunch(provider: Pick<HookProvider, 'id'>): boolean {
  return provider.id === 'cursor' && cursorGlassCommand() !== undefined;
}
