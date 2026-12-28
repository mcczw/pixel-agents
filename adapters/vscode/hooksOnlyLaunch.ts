/**
 * + launch for a hooks-only tool (Cursor, Grok) in the editor.
 *
 * Cursor opens the Agents Window for the folder when `grok-build` or
 * `cursor` is on PATH. Otherwise the CLI runs in a terminal of this window.
 * The character is created at once and rebound to the session when its
 * files or hooks appear.
 */

import * as vscode from 'vscode';

import type { Directory } from '../../core/src/messages.js';
import type { HookProvider } from '../../core/src/provider.js';
import type { AgentRuntime } from '../../server/src/agentRuntime.js';
import { createAgentState } from '../../server/src/agentState.js';
import type { AgentStateStore } from '../../server/src/agentStateStore.js';
import { launchCursorGlass } from '../../server/src/cursorGlassLaunch.js';
import { noteHooksOnlyLaunch } from '../../server/src/launchBind.js';
import { isCursorGlassLaunch } from '../../server/src/officeLaunch.js';
import { assignPaletteIfNeeded } from '../../server/src/paletteAssigner.js';

const CURSOR_CHAT_COMMANDS = ['composer.newAgentChat', 'composer.createNew'] as const;

function shellWord(word: string): string {
  return /^[\w@%+=:,./\\-]+$/.test(word) ? word : `"${word}"`;
}

/** Start the selected hooks-only tool in `cwd`. Returns the agent id, or null
 *  when a chat was opened and the session will appear from its files. */
export async function launchHooksOnlyTool(opts: {
  provider: HookProvider;
  cwd: string;
  directory?: Directory;
  palette?: number;
  store: AgentStateStore;
  runtime: AgentRuntime;
  nextTerminalIndex: { current: number };
}): Promise<number | null> {
  const { provider, cwd, directory, palette, store, runtime } = opts;
  if (isCursorGlassLaunch(provider)) {
    return launchCursorGlass({ cwd, directory, palette, store, runtime });
  }
  if (provider.isCliInstalled?.() === false) {
    if (provider.id === 'cursor' && (await openCursorChat())) return null;
    throw new Error(
      `${provider.displayName} isn't installed on this machine (its command isn't on PATH).`,
    );
  }
  const launch = provider.buildLaunchCommand?.(crypto.randomUUID(), cwd);
  if (!launch) throw new Error(`${provider.displayName} has no launch command.`);

  const idx = opts.nextTerminalIndex.current++;
  const terminal = vscode.window.createTerminal({
    name: `${provider.displayName} #${idx}`,
    cwd,
  });
  terminal.show();
  terminal.sendText([launch.command, ...launch.args].map(shellWord).join(' '));

  const id = store.nextAgentId.current++;
  const sessionId = `launch:${id}`;
  const agent = createAgentState({
    id,
    sessionId,
    terminalRef: terminal,
    isExternal: false,
    projectDir: cwd,
    jsonlFile: '',
    hooksOnly: true,
    hookDelivered: true,
    providerId: provider.id,
    nickname: provider.displayName,
    directoryName: directory?.name,
    cwd,
  });
  assignPaletteIfNeeded(agent, store, { picked: palette, directory });
  store.set(id, agent);
  runtime.registerAgent(sessionId, id);
  noteHooksOnlyLaunch(id, cwd);
  store.persist();
  return id;
}

async function openCursorChat(): Promise<boolean> {
  const commands = new Set(await vscode.commands.getCommands(true));
  const command = CURSOR_CHAT_COMMANDS.find((id) => commands.has(id));
  if (!command) return false;
  await vscode.commands.executeCommand(command);
  void vscode.window.showInformationMessage(
    'Opened a Cursor chat. Send a prompt there; its character appears when the session starts.',
  );
  return true;
}
