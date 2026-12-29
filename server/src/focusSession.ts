/**
 * A click on an agent (`focusAgent`): bring its session up, whichever surface the office
 * runs on. Its terminal here, else its Lead's, else wherever its provider says the session
 * can be shown (HookProvider.sessionPlace). It only ever shows a session — nothing is typed,
 * answered or approved — and one that can't be shown is answered with why.
 */

import { spawn } from 'child_process';

import type { SessionNotOpened } from '../../core/src/messages.js';
import type { HookProvider } from '../../core/src/provider.js';
import type { AgentStateStore } from './agentStateStore.js';
import { LINK_OPENER_VERDICT_MS } from './constants.js';
import type { AgentState } from './types.js';

export interface SessionSurface {
  /** The provider an agent's session belongs to. */
  providerOf(agent: AgentState): HookProvider | undefined;
  /** Show the terminal the agent runs in here; false when it has none here. */
  showTerminal(agent: AgentState): boolean;
  /** Open an app's link on the computer the sessions run on; false when it couldn't be. */
  openLink(url: string): Promise<boolean>;
  /** Show a chat of the editor window this office is in; false when it is none of its chats.
   *  Absent = this office is in no editor window. */
  showEditorChat?(sessionId: string): Promise<boolean>;
  /** False for an office open on another device: nothing it opens would be seen there. */
  onHost: boolean;
}

export const NOT_OPENED = {
  noPlace: "It runs in a terminal or app this office can't bring up.",
  otherDevice: 'It runs on the computer the office runs on. Open the office there to bring it up.',
  linkFailed: "The app it runs in didn't open. Is it installed on this computer?",
  editorChat: "It's a chat in a Cursor editor window, and this office can't bring that one up.",
} as const;

/** Bring agent `id`'s session up. Null when it was (or there is no such agent), else the
 *  answer for the office that asked. */
export async function focusSession(
  store: Pick<AgentStateStore, 'get'>,
  id: number,
  surface: SessionSurface,
): Promise<SessionNotOpened | null> {
  const agent = store.get(id);
  if (!agent) return null;
  const lead = agent.leadAgentId === undefined ? undefined : store.get(agent.leadAgentId);
  const runs = lead ? [agent, lead] : [agent];
  if (runs.some((a) => surface.showTerminal(a))) return null;

  const notOpened = (reason: string): SessionNotOpened => ({
    type: 'sessionNotOpened',
    id,
    reason,
  });
  for (const a of runs) {
    const place = surface.providerOf(a)?.sessionPlace?.(a.sessionId);
    if (!place) continue;
    if (place.kind === 'link') {
      if (!surface.onHost) return notOpened(NOT_OPENED.otherDevice);
      return (await surface.openLink(place.url)) ? null : notOpened(NOT_OPENED.linkFailed);
    }
    const shown = await surface.showEditorChat?.(place.sessionId);
    return shown ? null : notOpened(NOT_OPENED.editorChat);
  }
  return notOpened(NOT_OPENED.noPlace);
}

/** The command that opens a link in the app registered for it. */
export function openLinkCommand(
  url: string,
  platform: NodeJS.Platform,
): { file: string; args: string[] } {
  if (platform === 'darwin') return { file: 'open', args: [url] };
  if (platform === 'win32') {
    return { file: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] };
  }
  return { file: 'xdg-open', args: [url] };
}

/**
 * Open a link on this computer (the standalone office's; VS Code has its own way). False
 * when the opener can't run or soon says it failed: with no app for the link it does so at
 * once, and one still running after LINK_OPENER_VERDICT_MS is taken to have found one.
 */
export function openLinkOnHost(
  url: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  const { file, args } = openLinkCommand(url, platform);
  return new Promise((resolve) => {
    const child = spawn(file, args, { stdio: 'ignore', windowsHide: true, detached: true });
    const verdict = setTimeout(() => resolve(true), LINK_OPENER_VERDICT_MS);
    const settle = (ok: boolean): void => {
      clearTimeout(verdict);
      resolve(ok);
    };
    child.once('error', (err) => {
      console.warn(`[Pixel Agents] Could not open a session's link (${file}):`, err.message);
      settle(false);
    });
    child.once('exit', (code) => settle(code === 0));
    child.unref();
  });
}
