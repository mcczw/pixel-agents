/**
 * One local agent transcript, read as office activity.
 *
 * Cursor and Grok Build write JSONL whose rows are either Claude-like
 * (`type` + `message`) or chat rows (`role` + `message.content`). Tool calls
 * sit in content blocks (`tool_use`, `tool_call`) or as a top-level tool
 * record. The reader keeps only the latest tool and whether the turn looks
 * finished, so a poll never replays a whole history as animations.
 */

export interface TranscriptActivity {
  /** Latest tool seen in the file, if any. */
  tool?: { id: string; name: string; input: unknown };
  /** The last row is an assistant reply with no open tool call. */
  turnEnded: boolean;
  /** At least one user or assistant row was read. */
  sawTurn: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function contentOf(row: Record<string, unknown>): unknown {
  const message = asRecord(row.message);
  if (message && 'content' in message) return message.content;
  return row.content;
}

function roleOf(row: Record<string, unknown>): string | undefined {
  return str(row.role) ?? str(row.type);
}

function toolFromBlock(
  block: Record<string, unknown>,
  fallbackId: string,
): TranscriptActivity['tool'] {
  const kind = str(block.type) ?? '';
  if (kind !== 'tool_use' && kind !== 'tool_call' && kind !== 'toolCall') return undefined;
  const name = str(block.name) ?? str(block.toolName) ?? str(block.tool_name) ?? 'tool';
  const id = str(block.id) ?? str(block.tool_use_id) ?? str(block.toolCallId) ?? fallbackId;
  const input = block.input ?? block.tool_input ?? block.arguments ?? {};
  return { id, name, input };
}

/** Walk one JSONL transcript and report its latest activity. */
export function readTranscriptActivity(text: string): TranscriptActivity {
  const activity: TranscriptActivity = { turnEnded: false, sawTurn: false };
  let openTool = false;
  let index = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const row = asRecord(parsed);
    if (!row) continue;
    index += 1;
    const role = roleOf(row);
    const topTool = toolFromBlock(row, `line-${index}`);
    if (topTool) {
      activity.tool = topTool;
      activity.sawTurn = true;
      activity.turnEnded = false;
      openTool = true;
      continue;
    }
    if (role === 'user' || role === 'human') {
      activity.sawTurn = true;
      activity.turnEnded = false;
      openTool = false;
      continue;
    }
    if (role !== 'assistant' && role !== 'model') continue;
    activity.sawTurn = true;
    const content = contentOf(row);
    let sawTool = false;
    if (Array.isArray(content)) {
      for (const item of content) {
        const block = asRecord(item);
        if (!block) continue;
        const tool = toolFromBlock(block, `line-${index}`);
        if (!tool) continue;
        activity.tool = tool;
        sawTool = true;
      }
    }
    openTool = sawTool;
    activity.turnEnded = !sawTool;
  }
  if (openTool) activity.turnEnded = false;
  return activity;
}
