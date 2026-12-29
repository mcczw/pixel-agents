/**
 * Which Agents Window sessions wait on the user, worked out from the daemon log's events: a
 * shell command or a file edit or delete waiting for approval, or a question.
 */

import { DAEMON_DELETE_WAIT_MS } from '../../constants.js';
import type { DaemonLogEvent } from './daemonLog.js';
import { fileHolds } from './daemonLog.js';

export type SessionWait = 'approval' | 'question';

/** A session a call may belong to: one whose turn is running. */
export interface RunningSession {
  sessionId: string;
  walPath?: string;
}

const QUESTION_TOOL = 'AskQuestion';
const DELETE_TOOL = 'Delete';
const EDIT_TOOLS: ReadonlySet<string> = new Set(['Write', 'StrReplace']);

interface OpenCall {
  tool?: string;
  since: number;
  /** What it waits for, once known. */
  wait?: SessionWait;
  sessionId?: string;
  /** Several sessions hold its id: whose it is stays unknown. */
  ambiguous?: boolean;
}

export class SessionWaits {
  private readonly calls = new Map<string, OpenCall>();
  /** The session whose turn the daemon last set up. */
  private lastTurn: string | undefined;

  /** Take in what the log said, then find whose the calls still waiting are. */
  update(events: readonly DaemonLogEvent[], running: readonly RunningSession[], now: number): void {
    for (const event of events) this.apply(event, now);
    for (const [callId, call] of this.calls) {
      if (call.tool === DELETE_TOOL && now - call.since >= DAEMON_DELETE_WAIT_MS) {
        call.wait ??= 'approval';
      }
      if (!call.sessionId && !call.ambiguous) this.place(callId, call, running);
    }
  }

  /** What a session waits for: an approval before a question. */
  of(sessionId: string): SessionWait | undefined {
    let wait: SessionWait | undefined;
    for (const call of this.calls.values()) {
      if (call.sessionId !== sessionId || !call.wait) continue;
      if (call.wait === 'approval') return 'approval';
      wait = call.wait;
    }
    return wait;
  }

  /** The session's turn is over, and every call of it with it. */
  turnOver(sessionId: string): void {
    for (const [callId, call] of this.calls) {
      if (call.sessionId === sessionId) this.calls.delete(callId);
    }
  }

  /** Nothing is waiting any more (the daemon stopped, or the signal was turned off). */
  clear(): void {
    this.calls.clear();
    this.lastTurn = undefined;
  }

  private apply(event: DaemonLogEvent, now: number): void {
    switch (event.kind) {
      case 'callStart':
        if (event.tool === QUESTION_TOOL) {
          this.calls.set(event.callId, { tool: event.tool, since: now, wait: 'question' });
        } else if (event.tool === DELETE_TOOL || EDIT_TOOLS.has(event.tool)) {
          this.calls.set(event.callId, { tool: event.tool, since: now });
        }
        return;
      case 'approvalAsked': {
        const call = this.calls.get(event.callId) ?? { since: now };
        call.wait = 'approval';
        call.sessionId ??= event.sessionId;
        this.calls.set(event.callId, call);
        return;
      }
      case 'approvalSettled':
      case 'callEnd':
        this.calls.delete(event.callId);
        return;
      case 'editHeld': {
        const edits = [...this.calls.values()].filter((c) => c.tool && EDIT_TOOLS.has(c.tool));
        if (edits.length === 1) edits[0].wait = 'approval';
        return;
      }
      case 'turnSelected':
        this.lastTurn = event.sessionId;
        return;
      case 'daemonGone':
        this.clear();
    }
  }

  /**
   * Find a call's session: the one whose WAL holds the call's id. A checkpoint can take the
   * id out of the WAL again, so the answer is kept. With the id in none yet, the only session
   * running is it, unless the daemon last set up another's turn. Otherwise it stays unknown,
   * and is looked for again while the call is open: no agent is shown waiting on a guess.
   */
  private place(callId: string, call: OpenCall, running: readonly RunningSession[]): void {
    const holders = running.filter((s) => s.walPath && fileHolds(s.walPath, callId));
    if (holders.length > 1) call.ambiguous = true;
    else if (holders.length === 1) call.sessionId = holders[0].sessionId;
    else if (running.length === 1) {
      const only = running[0].sessionId;
      if (this.lastTurn === undefined || this.lastTurn === only) call.sessionId = only;
    }
  }
}
