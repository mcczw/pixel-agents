/**
 * `vscode:uninstall` hook (see package.json scripts) — VS Code executes this
 * with plain Node after the extension has been fully uninstalled. The `vscode`
 * module does not exist here; only Node APIs are available.
 *
 * Removes every provider's Pixel Agents hooks (Claude Code's entries in
 * ~/.claude/settings.json, Cursor's in ~/.cursor/hooks.json, Grok's
 * ~/.grok/hooks/pixel-agents.json) so an uninstalled extension leaves no hooks
 * running behind the user's back. The copied hook scripts under
 * ~/.pixel-agents/hooks/ are left in place: the standalone CLI shares them and
 * re-adds its own entries on next run.
 *
 * Also puts the user's own status line back if the usage bridge wraps it
 * (Settings → Usage Bars), for the same reason.
 */
import { resetHooksConfig } from '../../server/src/configPersistence.js';
import { hookProviders } from '../../server/src/providers/index.js';

const logError = (err: unknown): void => {
  console.error(`[Pixel Agents] ${err instanceof Error ? err.message : String(err)}`);
};

// There is no UI to surface errors to after uninstall — log and exit cleanly
// (an unhandledRejection here would just be noise in VS Code's uninstall flow).
// One provider's failure must not keep the others' hooks in place.
Promise.all(hookProviders.map((p) => p.uninstallHooks().catch(logError)))
  .then(() => Promise.all(hookProviders.map((p) => p.usageBridge?.uninstall())))
  .catch(logError)
  .finally(() => {
    resetHooksConfig();
  });
