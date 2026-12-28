/**
 * Provider registry: re-exports all bundled providers.
 *
 * Adding a new CLI provider:
 *   1. Create `server/src/providers/hook/<cli>/<cli>.ts` implementing HookProvider.
 *      (File-based and stream-based provider types will land when the first such
 *       provider ships.)
 *   2. Add an export line below.
 *
 * The adapter (VS Code extension, standalone CLI, etc.) imports from here rather
 * than reaching into each provider directory directly.
 */

import type { HookProvider } from '../../../core/src/provider.js';
import { copyBundledScript } from './hook/claude/bundledScripts.js';
import { claudeProvider } from './hook/claude/claude.js';
import { cursorProvider } from './hook/cursor/cursor.js';
import { grokProvider } from './hook/grok/grok.js';

export { claudeProvider, cursorProvider, grokProvider };
export { copyHookScript } from './hook/claude/claudeHookInstaller.js';

/** Every bundled hook provider, in registration order. The consent gate loops
 *  over this at the webviewReady handshake (one ask per provider that needs
 *  one) and `hooksConsentResponse` resolves its provider id against it.
 *  Claude stays first: where one provider is picked for a capability (the
 *  conversation list, the worktrees convention), it is the first declaring it. */
export const hookProviders: readonly HookProvider[] = [
  claudeProvider,
  cursorProvider,
  grokProvider,
];

/** Resolve a wire-supplied provider id, or undefined for an unknown one —
 *  the caller writes nothing on undefined (fail-closed, like a junk choice). */
export function hookProviderById(id: unknown): HookProvider | undefined {
  return typeof id === 'string' ? hookProviders.find((p) => p.id === id) : undefined;
}

/** Copy `provider`'s hook script into ~/.pixel-agents/hooks/ before its
 *  entries are installed (an entry naming a missing script would run a dead
 *  `node` on every event). True when copied, or when it installs no script. */
export function copyProviderHookScript(provider: HookProvider, packageRoot: string): boolean {
  return (
    provider.hookScriptName === undefined || copyBundledScript(packageRoot, provider.hookScriptName)
  );
}
