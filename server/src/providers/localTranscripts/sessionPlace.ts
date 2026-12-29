/**
 * Where a Cursor or Grok Build session can be brought up. An Agents Window session has a
 * link of the app's own that shows it; its `agent` route takes an id and nothing else, so it
 * can't send, approve or type anything. Never the app's `prompt` or `createchat` links. A
 * chat of an editor window has none: only that window can show it.
 */

import type { SessionPlace } from '../../../../core/src/provider.js';
import { isSessionId } from '../../sessionId.js';
import { localTranscriptRoots, type TranscriptRoot } from './roots.js';
import { hasAgentsWindowSession } from './scan.js';

const AGENTS_WINDOW_LINK = 'cursor://anysphere.cursor-deeplink/agent?id=';

/** An Agents Window session's link, or null for a session that is none here. */
export function agentsWindowPlace(
  sessionId: string,
  roots: readonly TranscriptRoot[] = localTranscriptRoots(),
): SessionPlace | null {
  if (!isSessionId(sessionId) || !hasAgentsWindowSession(sessionId, roots)) return null;
  return { kind: 'link', url: `${AGENTS_WINDOW_LINK}${sessionId}` };
}

/** A Cursor session: the Agents Window's, else a chat of some editor window. */
export function cursorPlace(
  sessionId: string,
  roots?: readonly TranscriptRoot[],
): SessionPlace | null {
  if (!isSessionId(sessionId)) return null;
  return agentsWindowPlace(sessionId, roots) ?? { kind: 'editorChat', sessionId };
}
