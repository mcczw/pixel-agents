/** Grok CLI (`grok`, Grok Build's terminal UI) provider constants. */

/** The hook script, as esbuild names it in dist/hooks/ and as it is installed. */
export const GROK_HOOK_SCRIPT_NAME = 'grok-hook.js';

/** Our own file in ~/.grok/hooks/: Grok reads every *.json there, so nothing
 *  of the user's shares it and install / uninstall just write / remove it. */
export const GROK_HOOKS_FILE_NAME = 'pixel-agents.json';

/**
 * The events installed. Grok lets only `PreToolUse` and `UserPromptSubmit`
 * gate what happens next, so neither is subscribed: the office can never
 * deny, delay or approve a tool call or a prompt. Tools are seen after they
 * ran (`PostToolUse`), a turn's end is `Stop`, and a `Notification` is the
 * only sign the agent is asking for something.
 */
export const GROK_HOOK_EVENTS = [
  'SessionStart',
  'SessionEnd',
  'PostToolUse',
  'PostToolUseFailure',
  'Stop',
  'StopFailure',
  'Notification',
] as const;

/** Per-hook timeout in seconds (Grok's default for PostToolUse and Stop is 600). */
export const GROK_HOOK_TIMEOUT_S = 5;
