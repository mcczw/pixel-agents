/**
 * Polling providers that show local Cursor and Grok Build sessions from the
 * files those apps write. Hooks stay in charge when they fire: the server
 * gives each session to the first provider that reports it.
 *
 * An Agents Window turn grows a non-empty WAL while it runs and writes the
 * JSONL afterwards, so a session with a live WAL is shown as working even
 * before its transcript exists. A finished transcript is Done, not Thinking.
 *
 * Neither file says that a session waits on the user. The daemon's log does (daemonLog.ts),
 * so an Agents Window session is also shown waiting for an approval or an answer.
 */

import * as fs from 'fs';

import type { PolledSessionEvent, PollingProvider } from '../../../../core/src/provider.js';
import { getHooksEnabled } from '../../configPersistence.js';
import {
  LOCAL_TRANSCRIPT_IDLE_END_MS,
  LOCAL_TRANSCRIPT_POLL_INTERVAL_MS,
} from '../../constants.js';
import { formatToolStatus, readingToolNames, THINKING_TOOL } from '../hook/shared/toolStatus.js';
import { DaemonLogFollower } from './daemonLog.js';
import { readTranscriptActivity } from './parse.js';
import { agentsWindowRoot, localTranscriptRoots, type TranscriptSurface } from './roots.js';
import { scanLocalTranscripts } from './scan.js';
import { agentsWindowPlace, cursorPlace } from './sessionPlace.js';
import { type SessionWait, SessionWaits } from './sessionWaits.js';

interface SeenSession {
  toolId?: string;
  turnEnded: boolean;
  mtimeMs: number;
  inFlight: boolean;
  walPath?: string;
  /** What the office was last told the session waits for. */
  wait?: SessionWait;
  /** Waits it has come out of, so each return to work is a new activity. */
  waitsOver: number;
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

function whereOf(session: { cwd: string; label: string }): { cwd?: string; label: string } {
  return session.cwd ? { cwd: session.cwd, label: session.label } : { label: session.label };
}

/** Follows the Agents Window's log for sessions waiting on the user. */
class WaitSignal {
  readonly waits = new SessionWaits();
  private follower: DaemonLogFollower | null = null;
  private root: string | undefined;

  /** Read what the log says since last time, for the sessions running now. */
  update(root: string | undefined, seen: ReadonlyMap<string, SeenSession>): void {
    if (root !== this.root) this.stop();
    this.root = root;
    if (!root) return;
    this.follower ??= new DaemonLogFollower(root);
    const running = [...seen]
      .filter(([, session]) => session.inFlight)
      .map(([sessionId, { walPath }]) => ({ sessionId, walPath }));
    this.waits.update(this.follower.read(), running, Date.now());
  }

  /** Stop following: a later start begins at the log's end again. */
  stop(): void {
    this.waits.clear();
    this.follower = null;
  }
}

/** What a change in a session's wait is told as. Out of one, the call shown is over and the
 *  agent is at work again. */
function waitEvents(
  sessionId: string,
  session: SeenSession,
  wait: SessionWait | undefined,
): PolledSessionEvent[] {
  const events: PolledSessionEvent[] = [];
  if (session.wait && !wait && session.turnEnded)
    return [{ sessionId, event: { kind: 'turnEnd' } }];
  if (session.wait) {
    session.waitsOver++;
    events.push(
      { sessionId, event: { kind: 'toolEnd', toolId: 'current' } },
      {
        sessionId,
        event: {
          kind: 'toolActivity',
          toolId: `transcript-live-${sessionId}-${session.waitsOver}`,
          toolName: THINKING_TOOL,
        },
      },
    );
  }
  if (wait) {
    events.push({
      sessionId,
      event: { kind: 'permissionRequest', ...(wait === 'question' ? { question: true } : {}) },
    });
  }
  return events;
}

/** One poller for a local transcript surface. */
export function localTranscriptPoller(surface: TranscriptSurface): PollingProvider {
  const seen = new Map<string, SeenSession>();
  const signal = new WaitSignal();
  const displayName = surface === 'cursor' ? 'Cursor' : 'Grok Build';
  return {
    kind: 'polling',
    id: surface === 'cursor' ? 'cursor-local' : 'grok-build',
    displayName,
    protocolVersion: 1,
    intervalMs: LOCAL_TRANSCRIPT_POLL_INTERVAL_MS,
    readingTools: readingToolNames(['Read', 'Grep', 'Glob', 'read', 'grep', THINKING_TOOL]),
    formatToolStatus,
    sessionPlace: surface === 'cursor' ? (id) => cursorPlace(id) : (id) => agentsWindowPlace(id),
    async poll(): Promise<PolledSessionEvent[]> {
      if (!surfaceEnabled(surface)) {
        signal.stop();
        return [];
      }
      const roots = localTranscriptRoots().filter((root) => root.surface === surface);
      const sessions = scanLocalTranscripts(roots);
      const live = new Set(sessions.map((session) => session.sessionId));
      const events: PolledSessionEvent[] = [];

      for (const session of sessions) {
        const previous = seen.get(session.sessionId);
        const activity = session.transcriptPath.endsWith('.jsonl')
          ? readTranscriptActivity(readFile(session.transcriptPath))
          : { sawTurn: session.inFlight, turnEnded: false };
        const where = whereOf(session);
        const turnEnded = !session.inFlight && activity.turnEnded;
        if (previous?.wait && !turnEnded) {
          previous.mtimeMs = session.mtimeMs;
          previous.inFlight = session.inFlight;
          previous.turnEnded = false;
          continue;
        }
        if (!previous) {
          events.push({ sessionId: session.sessionId, event: { kind: 'sessionStart' }, where });
        }
        if (session.inFlight) {
          const toolId = `transcript-live-${session.sessionId}`;
          if (previous?.toolId !== toolId || previous.turnEnded) {
            events.push({
              sessionId: session.sessionId,
              event: { kind: 'toolActivity', toolId, toolName: THINKING_TOOL },
              where,
            });
          }
        } else if (activity.tool && !activity.turnEnded && activity.tool.id !== previous?.toolId) {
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
        } else if (!activity.turnEnded && activity.sawTurn && !activity.tool) {
          const toolId = `transcript-live-${session.sessionId}`;
          if (previous?.toolId !== toolId || previous.turnEnded) {
            events.push({
              sessionId: session.sessionId,
              event: { kind: 'toolActivity', toolId, toolName: THINKING_TOOL },
              where,
            });
          }
        }
        const justEnded = turnEnded && previous?.turnEnded !== true;
        if (justEnded) {
          signal.waits.turnOver(session.sessionId);
          events.push({ sessionId: session.sessionId, event: { kind: 'turnEnd' }, where });
        }
        seen.set(session.sessionId, {
          toolId: session.inFlight
            ? `transcript-live-${session.sessionId}`
            : activity.turnEnded
              ? undefined
              : activity.tool?.id,
          turnEnded,
          mtimeMs: session.mtimeMs,
          inFlight: session.inFlight,
          walPath: session.walPath,
          wait: justEnded ? undefined : previous?.wait,
          waitsOver: previous?.waitsOver ?? 0,
        });
      }

      if (surface === 'grok-build') {
        signal.update(agentsWindowRoot(roots), seen);
        for (const [sessionId, session] of seen) {
          const wait = signal.waits.of(sessionId);
          if (wait === session.wait) continue;
          events.push(...waitEvents(sessionId, session, wait));
          session.wait = wait;
          session.mtimeMs = Math.max(session.mtimeMs, Date.now());
        }
      }

      for (const [sessionId, previous] of seen) {
        if (live.has(sessionId) || previous.wait) continue;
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
