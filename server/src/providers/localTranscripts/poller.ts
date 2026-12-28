/**
 * Polling providers that show local Cursor and Grok Build sessions from the
 * files those apps write. Hooks stay in charge when they fire: the server
 * gives each session to the first provider that reports it.
 *
 * An Agents Window turn updates the session WAL while it runs and writes the
 * JSONL afterwards, so a session with a newer WAL is shown as working even
 * before its transcript exists.
 */

import * as fs from 'fs';

import type { PolledSessionEvent, PollingProvider } from '../../../../core/src/provider.js';
import { getHooksEnabled } from '../../configPersistence.js';
import {
  LOCAL_TRANSCRIPT_IDLE_END_MS,
  LOCAL_TRANSCRIPT_POLL_INTERVAL_MS,
} from '../../constants.js';
import { formatToolStatus, readingToolNames, THINKING_TOOL } from '../hook/shared/toolStatus.js';
import { readTranscriptActivity } from './parse.js';
import { localTranscriptRoots, type TranscriptSurface } from './roots.js';
import { scanLocalTranscripts } from './scan.js';

interface SeenSession {
  toolId?: string;
  turnEnded: boolean;
  mtimeMs: number;
}

function surfaceEnabled(surface: TranscriptSurface): boolean {
  if (surface === 'cursor') return getHooksEnabled('cursor');
  return getHooksEnabled('cursor') || getHooksEnabled('grok');
}

function readFile(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/** One poller for a local transcript surface. */
export function localTranscriptPoller(surface: TranscriptSurface): PollingProvider {
  const seen = new Map<string, SeenSession>();
  const displayName = surface === 'cursor' ? 'Cursor' : 'Grok Build';
  return {
    kind: 'polling',
    id: surface === 'cursor' ? 'cursor-local' : 'grok-build',
    displayName,
    protocolVersion: 1,
    intervalMs: LOCAL_TRANSCRIPT_POLL_INTERVAL_MS,
    readingTools: readingToolNames(['Read', 'Grep', 'Glob', 'read', 'grep', THINKING_TOOL]),
    formatToolStatus,
    async poll(): Promise<PolledSessionEvent[]> {
      if (!surfaceEnabled(surface)) return [];
      const roots = localTranscriptRoots().filter((root) => root.surface === surface);
      const sessions = scanLocalTranscripts(roots);
      const live = new Set(sessions.map((session) => session.sessionId));
      const events: PolledSessionEvent[] = [];

      for (const session of sessions) {
        const previous = seen.get(session.sessionId);
        const activity = session.transcriptPath.endsWith('.jsonl')
          ? readTranscriptActivity(readFile(session.transcriptPath))
          : { sawTurn: true, turnEnded: false };
        const where = { cwd: session.cwd };
        if (!previous) {
          events.push({ sessionId: session.sessionId, event: { kind: 'sessionStart' }, where });
        }
        if (session.inFlight || (!activity.turnEnded && !activity.tool && activity.sawTurn)) {
          const toolId = `transcript-live-${session.sessionId}`;
          if (previous?.toolId !== toolId || previous.turnEnded) {
            events.push({
              sessionId: session.sessionId,
              event: { kind: 'toolActivity', toolId, toolName: THINKING_TOOL },
              where,
            });
          }
        } else if (activity.tool && activity.tool.id !== previous?.toolId) {
          events.push({
            sessionId: session.sessionId,
            event: {
              kind: 'toolActivity',
              toolId: `transcript-${activity.tool.id}`,
              toolName: activity.tool.name,
              input: activity.tool.input,
            },
            where,
          });
        } else if (!previous && activity.sawTurn && !activity.tool) {
          events.push({
            sessionId: session.sessionId,
            event: {
              kind: 'toolActivity',
              toolId: `transcript-start-${session.sessionId}`,
              toolName: THINKING_TOOL,
            },
            where,
          });
        }
        const turnEnded = !session.inFlight && activity.turnEnded;
        if (turnEnded && previous?.turnEnded !== true) {
          events.push({ sessionId: session.sessionId, event: { kind: 'turnEnd' }, where });
        }
        seen.set(session.sessionId, {
          toolId: session.inFlight ? `transcript-live-${session.sessionId}` : activity.tool?.id,
          turnEnded,
          mtimeMs: session.mtimeMs,
        });
      }

      for (const [sessionId, previous] of seen) {
        if (live.has(sessionId)) continue;
        if (Date.now() - previous.mtimeMs < LOCAL_TRANSCRIPT_IDLE_END_MS) continue;
        events.push({ sessionId, event: { kind: 'sessionEnd', reason: 'transcript_idle' } });
        seen.delete(sessionId);
      }
      return events;
    },
  };
}

export function localTranscriptPollers(): PollingProvider[] {
  return [localTranscriptPoller('grok-build'), localTranscriptPoller('cursor')];
}
