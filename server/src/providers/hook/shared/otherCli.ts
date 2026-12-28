/**
 * True when Cursor or Grok, not Claude Code, is running the Claude hook:
 * both also run the hooks in ~/.claude/settings.json. Cursor's payloads
 * carry `cursor_version`; Grok sets GROK_HOOK_EVENT for every hook it runs.
 * Each reports the action through its own provider's hook, so the Claude
 * hook's run would only add a second, Claude-labelled character for the
 * same session.
 */
export function ranForAnotherCli(
  data: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return typeof data.cursor_version === 'string' || Boolean(env.GROK_HOOK_EVENT);
}

/** True when Grok is running a Cursor hook (its `cursor_hook_entries` feature). */
export function ranForGrok(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GROK_HOOK_EVENT);
}
