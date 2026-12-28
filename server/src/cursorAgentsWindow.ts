/**
 * Open a folder in the Grok Build / Cursor Agents Window.
 *
 * On a machine where the app was renamed, `grok-build` and `cursor` are the
 * same launcher. `--glass` opens the Agent Window for that folder. This does
 * not start a chat: the character appears when the session's files show up.
 */

import { spawn } from 'child_process';

import { executableOnPath } from './executableOnPath.js';
import { spawnTarget } from './terminal/spawnTarget.js';

function processEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  return env;
}

/** The launcher that opens the Agents Window, if one is on PATH. */
export function cursorGlassCommand(): string | undefined {
  if (executableOnPath('grok-build')) return 'grok-build';
  if (executableOnPath('cursor')) return 'cursor';
  return undefined;
}

/** Open `cwd` in the Agents Window. Throws if no launcher is on PATH. */
export function openCursorAgentsWindow(cwd: string): void {
  const command = cursorGlassCommand();
  if (!command) {
    throw new Error('Neither grok-build nor cursor is on PATH, so the Agents Window cannot open.');
  }
  const target = spawnTarget(command, ['--glass', cwd], processEnv());
  const child =
    typeof target.args === 'string'
      ? spawn(target.file, [target.args], {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        })
      : spawn(target.file, target.args, { detached: true, stdio: 'ignore' });
  child.unref();
}
