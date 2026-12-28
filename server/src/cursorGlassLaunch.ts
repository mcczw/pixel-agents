/**
 * A + launch of Cursor that opens the Agents Window for a folder.
 *
 * The window is not a terminal of this office, so the character is created
 * at once and rebound when that folder's session files appear.
 */

import type { Directory } from '../../core/src/messages.js';
import type { AgentRuntime } from './agentRuntime.js';
import { createAgentState } from './agentState.js';
import type { AgentStateStore } from './agentStateStore.js';
import { openCursorAgentsWindow } from './cursorAgentsWindow.js';
import { noteHooksOnlyLaunch } from './launchBind.js';
import { assignPaletteIfNeeded } from './paletteAssigner.js';

/** Open the Agents Window on `cwd` and seat a waiting Cursor character. */
export function launchCursorGlass(opts: {
  cwd: string;
  directory?: Directory;
  palette?: number;
  store: AgentStateStore;
  runtime: AgentRuntime;
}): number {
  const { cwd, directory, palette, store, runtime } = opts;
  openCursorAgentsWindow(cwd);
  const id = store.nextAgentId.current++;
  const sessionId = `launch:${id}`;
  const agent = createAgentState({
    id,
    sessionId,
    isExternal: false,
    projectDir: cwd,
    jsonlFile: '',
    hooksOnly: true,
    hookDelivered: true,
    providerId: 'cursor',
    nickname: 'Cursor',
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
