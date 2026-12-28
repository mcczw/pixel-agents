/**
 * The script ~/.cursor/hooks.json runs for cursor-agent's events.
 *
 * Grok also reads ~/.cursor/hooks.json (behind its `cursor_hook_entries`
 * feature) and sets GROK_HOOK_EVENT for every hook it runs: that action
 * already reaches the office through the Grok provider's own hook, so this
 * run sends nothing. Prints `{}` either way — a valid, empty answer for every
 * event this script is installed on.
 */

import { runHookScript } from '../../shared/forwardHook.js';
import { ranForGrok } from '../../shared/otherCli.js';

runHookScript({
  providerId: 'cursor',
  skip: () => ranForGrok(),
  reply: '{}',
});
