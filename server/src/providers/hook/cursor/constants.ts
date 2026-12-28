/** Cursor provider constants: the hooks Cursor chats and `cursor-agent` both run. */

/** The hook script, as esbuild names it in dist/hooks/ and as it is installed. */
export const CURSOR_HOOK_SCRIPT_NAME = 'cursor-hook.js';

/**
 * The events installed in ~/.cursor/hooks.json, and the whole of what the
 * office asks Cursor for. None of them is a permission hook: Cursor lets a
 * permission hook (`preToolUse`, `subagentStart`, `beforeShellExecution`,
 * `beforeReadFile`, `beforeMCPExecution`, `beforeSubmitPrompt`) block or allow
 * an action by what it prints, so those are never subscribed and the office
 * can neither hold up nor approve anything. Tools are therefore seen after
 * they ran (`postToolUse`), and `afterAgentThought` says a turn is under way
 * before its first tool ends.
 */
export const CURSOR_HOOK_EVENTS = [
  'sessionStart',
  'sessionEnd',
  'postToolUse',
  'postToolUseFailure',
  'afterAgentThought',
  'stop',
] as const;

/** Per-hook timeout written into hooks.json, in seconds. */
export const CURSOR_HOOK_TIMEOUT_S = 5;

/** Suffix of the one-time pre-modification backup of hooks.json. */
export const CURSOR_HOOKS_BACKUP_SUFFIX = '.pixel-agents.backup';
/** Suffix of the temp file used for the atomic tmp-write + rename. */
export const CURSOR_HOOKS_TMP_SUFFIX = '.pixel-agents-tmp';
/** Mode for a hooks.json we create ourselves. */
export const CURSOR_HOOKS_FRESH_FILE_MODE = 0o600;
/** Attempts for the hooks.json read-modify-write cycle. */
export const CURSOR_HOOKS_MUTATE_ATTEMPTS = 3;
/** Delay between hooks.json mutation attempts. */
export const CURSOR_HOOKS_MUTATE_RETRY_DELAY_MS = 100;
