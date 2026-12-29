/**
 * The Agents Window's own log, `~/.grok/agent-host-daemon/daemon.log`: the only place that
 * says an Agents Window session waits for an approval or an answer. Its lines are the app's
 * internals, not a contract: whatever isn't recognised is skipped, and a missing log or a new
 * format leaves the office as it is without this signal.
 *
 * Only event names, tool names and ids leave this file. The commands and chat text some lines
 * carry are never kept or logged.
 */

import * as fs from 'fs';
import * as path from 'path';

import { DAEMON_LOG_CHUNK_BYTES } from '../../constants.js';

export type DaemonLogEvent =
  | { kind: 'callStart'; callId: string; tool: string }
  | { kind: 'callEnd'; callId: string }
  | { kind: 'approvalAsked'; callId: string; sessionId?: string }
  | { kind: 'approvalSettled'; callId: string }
  /** An edit is held up where edits wait for their approval; the line doesn't say which. */
  | { kind: 'editHeld' }
  | { kind: 'turnSelected'; sessionId: string }
  /** The daemon stopped, or started anew: nothing of before waits any more. */
  | { kind: 'daemonGone' };

type LineKind = DaemonLogEvent['kind'] | 'gateReached';

/** How each line's message ends, right before its fields. */
const MESSAGES: ReadonlyArray<readonly [string, LineKind]> = [
  ['nal.tool_call.start', 'callStart'],
  ['nal.tool_call.success', 'callEnd'],
  ['nal.tool_call.aborted', 'callEnd'],
  ['Smart Mode shell native approval requested', 'approvalAsked'],
  ['Shell permissions: requesting shell approval', 'approvalAsked'],
  ['Shell permissions: prompting after parser miss', 'approvalAsked'],
  ['Shell stream: approval gate reached', 'gateReached'],
  ['Shell stream: approval gate allowed command', 'approvalSettled'],
  ['Shell stream: approval gate blocked command', 'approvalSettled'],
  ['handleBlockReason still not completed after 3000ms', 'editHeld'],
  ['Selected Agent Host turn runtime', 'turnSelected'],
];

/** Lines with no fields, by how they begin. */
const DAEMON_GONE = ['agent-host-daemon entered at ', '[agent-harness] host descriptor removed'];

/** A quoted value and the key before it, in the `meta={key: "value"}` form. Strings are read
 *  whole, so a command quoted in one is never searched for keys. */
const META_STRING = /(?:(\w+): )?"((?:[^"\\]|\\.)*)"/g;

/** A line's named fields: JSON after `scope: message`, or `meta={…}` after a stamped one. */
function fieldsOf(line: string, from: number): Record<string, unknown> {
  if (line.startsWith('{"', from)) {
    try {
      return JSON.parse(line.slice(from)) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const fields: Record<string, unknown> = {};
  for (const [, key, value] of line.slice(from).matchAll(META_STRING)) {
    if (key) fields[key] ??= value;
  }
  return fields;
}

/** An id's first part: a call's id goes on after a line break (written `\n` in one form). */
function idOf(value: unknown): string | undefined {
  return typeof value === 'string' ? /^[\w-]+/.exec(value)?.[0] : undefined;
}

/** What one line of the log says, or null for one that is no concern of the office. */
export function parseDaemonLogLine(line: string): DaemonLogEvent | null {
  if (DAEMON_GONE.some((text) => line.startsWith(text))) return { kind: 'daemonGone' };
  const from = line.indexOf('{');
  if (from === -1) return null;
  const message = line.slice(0, from).replace(/ (?:meta=)?$/, '');
  const kind = MESSAGES.find(([text]) => message.endsWith(text))?.[1];
  if (!kind) return null;
  if (kind === 'editHeld') return { kind };

  const fields = fieldsOf(line, from);
  const sessionId = idOf(fields.conversationId);
  if (kind === 'turnSelected') return sessionId ? { kind, sessionId } : null;
  const callId = idOf(fields.toolCallId);
  if (!callId) return null;
  if (kind === 'callStart') {
    const tool = idOf(fields.harnessToolName);
    return tool ? { kind, callId, tool } : null;
  }
  if (kind === 'gateReached') {
    return fields.skipApproval === false ? { kind: 'approvalAsked', callId } : null;
  }
  if (kind === 'approvalAsked') return { kind, callId, ...(sessionId ? { sessionId } : {}) };
  return kind === 'daemonGone' ? null : { kind, callId };
}

interface LogPosition {
  /** The file's identity, so a rotated log is known from one that only grew. */
  file: string;
  offset: number;
}

function identify(file: string): { id: string; size: number } | undefined {
  try {
    const stat = fs.statSync(file, { bigint: true });
    return { id: `${stat.dev}:${stat.ino}`, size: Number(stat.size) };
  } catch {
    return undefined;
  }
}

/** Follows the log from its end: what was written before the office looked is old news. */
export class DaemonLogFollower {
  private readonly file: string;
  private at: LogPosition | null = null;
  private started = false;
  private partial: Buffer = Buffer.alloc(0);

  constructor(root: string) {
    this.file = path.join(root, 'daemon.log');
  }

  /** The events written since the last read. */
  read(): DaemonLogEvent[] {
    const now = identify(this.file);
    if (!this.started) {
      this.started = true;
      this.at = now ? { file: now.id, offset: now.size } : null;
      return [];
    }
    if (!now) return [];
    const events: DaemonLogEvent[] = [];
    if (this.at && (this.at.file !== now.id || now.size < this.at.offset)) {
      const rotated = `${this.file}.1`;
      const old = identify(rotated);
      if (old?.id === this.at.file) this.readFrom(rotated, this.at.offset, events);
      this.partial = Buffer.alloc(0);
      this.at = null;
    }
    const offset = this.readFrom(this.file, this.at?.offset ?? 0, events);
    this.at = { file: now.id, offset };
    return events;
  }

  /** Read whole lines from `offset` to the end; answers where the read stopped. */
  private readFrom(file: string, offset: number, into: DaemonLogEvent[]): number {
    let fd: number | undefined;
    try {
      fd = fs.openSync(file, 'r');
      const chunk = Buffer.alloc(DAEMON_LOG_CHUNK_BYTES);
      for (;;) {
        const count = fs.readSync(fd, chunk, 0, chunk.length, offset);
        if (count === 0) return offset;
        offset += count;
        const text = Buffer.concat([this.partial, chunk.subarray(0, count)]);
        const end = text.lastIndexOf(0x0a) + 1;
        this.partial = Buffer.from(text.subarray(end));
        for (const line of text.toString('utf8', 0, end).split(/\r?\n/)) {
          const event = parseDaemonLogLine(line);
          if (event) into.push(event);
        }
      }
    } catch {
      return offset;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
}

/** Whether `file` holds `text`. Read as any other file, shared and never through SQLite: a
 *  session's WAL is looked into while the app writes it. */
export function fileHolds(file: string, text: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const needle = Buffer.from(text);
    const chunk = Buffer.alloc(DAEMON_LOG_CHUNK_BYTES);
    let kept = 0;
    for (;;) {
      const count = fs.readSync(fd, chunk, kept, chunk.length - kept, null);
      if (count === 0) return false;
      const filled = kept + count;
      if (chunk.subarray(0, filled).includes(needle)) return true;
      kept = Math.min(needle.length - 1, filled);
      chunk.copyWithin(0, filled - kept, filled);
    }
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
