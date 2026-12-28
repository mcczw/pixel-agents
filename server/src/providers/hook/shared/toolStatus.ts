/**
 * A tool call's status line for CLIs whose tool names differ from Claude
 * Code's in spelling only: Cursor (`Shell`, `Read`, `Write`, `MCP:<tool>`)
 * and Grok (`bash`, `read`, `edit`, `web_fetch`…). Names are matched without
 * case or separators, so `run_terminal_cmd`, `RunTerminalCmd` and
 * `run-terminal-cmd` read alike.
 */

import * as path from 'path';

import {
  BASH_COMMAND_DISPLAY_MAX_LENGTH,
  TASK_DESCRIPTION_DISPLAY_MAX_LENGTH,
} from '../../../constants.js';

/** The status a provider gives its `Thinking` activity (no tool ran). */
export const THINKING_TOOL = 'Thinking';

type ToolKind =
  | 'read'
  | 'write'
  | 'edit'
  | 'delete'
  | 'shell'
  | 'searchFiles'
  | 'searchCode'
  | 'webFetch'
  | 'webSearch'
  | 'task'
  | 'todo'
  | 'thinking';

const KINDS: Record<string, ToolKind> = {
  read: 'read',
  readfile: 'read',
  view: 'read',
  write: 'write',
  writefile: 'write',
  create: 'write',
  createfile: 'write',
  edit: 'edit',
  editfile: 'edit',
  multiedit: 'edit',
  strreplace: 'edit',
  searchreplace: 'edit',
  applypatch: 'edit',
  notebookedit: 'edit',
  delete: 'delete',
  deletefile: 'delete',
  shell: 'shell',
  bash: 'shell',
  terminal: 'shell',
  runterminalcmd: 'shell',
  runcommand: 'shell',
  exec: 'shell',
  glob: 'searchFiles',
  ls: 'searchFiles',
  listdir: 'searchFiles',
  listdirectory: 'searchFiles',
  filesearch: 'searchFiles',
  globfilesearch: 'searchFiles',
  grep: 'searchCode',
  search: 'searchCode',
  codebasesearch: 'searchCode',
  semanticsearch: 'searchCode',
  webfetch: 'webFetch',
  fetch: 'webFetch',
  websearch: 'webSearch',
  task: 'task',
  subtask: 'task',
  agent: 'task',
  subagent: 'task',
  todowrite: 'todo',
  todo: 'todo',
  thinking: 'thinking',
};

function kindOf(toolName: string): ToolKind | undefined {
  return KINDS[toolName.toLowerCase().replace(/[^a-z]/g, '')];
}

function firstString(inp: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const v = inp[key];
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '\u2026' : text;
}

const PATH_KEYS = ['file_path', 'filePath', 'path', 'target_file', 'targetFile', 'file'] as const;

export function formatToolStatus(toolName: string, input?: unknown): string {
  const inp = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const file = path.basename(firstString(inp, PATH_KEYS));
  if (toolName.startsWith('MCP:')) return `Using ${toolName.slice(4)}`;
  switch (kindOf(toolName)) {
    case 'read':
      return file ? `Reading ${file}` : 'Reading';
    case 'write':
      return file ? `Writing ${file}` : 'Writing';
    case 'edit':
      return file ? `Editing ${file}` : 'Editing';
    case 'delete':
      return file ? `Deleting ${file}` : 'Deleting';
    case 'shell': {
      const cmd = firstString(inp, ['command', 'cmd']);
      return cmd
        ? `Running: ${truncate(cmd, BASH_COMMAND_DISPLAY_MAX_LENGTH)}`
        : 'Running a command';
    }
    case 'searchFiles':
      return 'Searching files';
    case 'searchCode':
      return 'Searching code';
    case 'webFetch':
      return 'Fetching web content';
    case 'webSearch':
      return 'Searching the web';
    case 'task': {
      const desc = firstString(inp, ['description', 'task', 'prompt']);
      return desc
        ? `Subtask: ${truncate(desc, TASK_DESCRIPTION_DISPLAY_MAX_LENGTH)}`
        : 'Running subtask';
    }
    case 'todo':
      return 'Planning';
    case 'thinking':
      return 'Thinking';
    default:
      return `Using ${toolName}`;
  }
}

/** The name a provider reports a tool by in a `toolActivity`. A sub-agent
 *  tool is renamed: the office would read `Task` as a spawn starting, while
 *  an activity is a call that already ended. */
export function activityToolName(toolName: string): string {
  return kindOf(toolName) === 'task' ? 'Subtask' : toolName;
}

/** Every spelling of the read-like tools, for the provider's `readingTools`
 *  (the webview picks the reading animation by exact name). */
export function readingToolNames(names: readonly string[]): Set<string> {
  return new Set(
    names.filter((n) => {
      const kind = kindOf(n);
      return (
        kind === 'read' ||
        kind === 'searchFiles' ||
        kind === 'searchCode' ||
        kind === 'webFetch' ||
        kind === 'webSearch' ||
        kind === 'thinking'
      );
    }),
  );
}
