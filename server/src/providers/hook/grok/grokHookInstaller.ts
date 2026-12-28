/**
 * Install / uninstall the Grok provider's hooks: one file,
 * ~/.grok/hooks/pixel-agents.json, that holds only ours. Grok reads every
 * *.json in that folder, so no file of the user's is ever opened for writing.
 * A file of that name we didn't write (no entry running our script) is left
 * alone and reported, rather than overwritten.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { HOOK_SCRIPTS_DIR } from '../../../constants.js';
import { bundledScriptPath } from '../claude/bundledScripts.js';
import { commandRunsScript } from '../claude/commandIdentity.js';
import {
  GROK_HOOK_EVENTS,
  GROK_HOOK_SCRIPT_NAME,
  GROK_HOOK_TIMEOUT_S,
  GROK_HOOKS_FILE_NAME,
} from './constants.js';

export const GROK_HOOKS_FOREIGN_FILE_MESSAGE = `~/.grok/hooks/${GROK_HOOKS_FILE_NAME} exists and isn't Pixel Agents' — rename or remove it`;

export function grokHooksDir(): string {
  return path.join(os.homedir(), '.grok', 'hooks');
}

export function grokHooksPath(): string {
  return path.join(grokHooksDir(), GROK_HOOKS_FILE_NAME);
}

const HOOK_PATH_SUFFIX = `/${HOOK_SCRIPTS_DIR}/${GROK_HOOK_SCRIPT_NAME}`;

/** The file's content: every event runs our script, unmatched (all tools). */
export function grokHooksFileContent(): Record<string, unknown> {
  const command = `node "${bundledScriptPath(GROK_HOOK_SCRIPT_NAME)}"`;
  const hooks: Record<string, unknown> = {};
  for (const event of GROK_HOOK_EVENTS) {
    hooks[event] = [{ hooks: [{ type: 'command', command, timeout: GROK_HOOK_TIMEOUT_S }] }];
  }
  return { hooks };
}

/** True when the file's entries run our script (so it is ours to rewrite). */
function isOurFile(raw: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  const hooks = (parsed as { hooks?: unknown } | null)?.hooks;
  if (typeof hooks !== 'object' || hooks === null) return false;
  return Object.values(hooks).some(
    (groups) =>
      Array.isArray(groups) &&
      groups.some((group) => {
        const defs = (group as { hooks?: unknown } | null)?.hooks;
        return (
          Array.isArray(defs) &&
          defs.some((def) => {
            const command = (def as { command?: unknown } | null)?.command;
            return typeof command === 'string' && commandRunsScript(command, [HOOK_PATH_SUFFIX]);
          })
        );
      }),
  );
}

function readRaw(): string | null {
  try {
    return fs.readFileSync(grokHooksPath(), 'utf-8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export function areHooksInstalled(): boolean {
  try {
    const raw = readRaw();
    return raw !== null && isOurFile(raw);
  } catch {
    return false;
  }
}

export async function installHooks(): Promise<void> {
  const raw = readRaw();
  if (raw !== null && !isOurFile(raw)) {
    throw new Error(`${GROK_HOOKS_FOREIGN_FILE_MESSAGE} — hooks not installed.`);
  }
  const next = JSON.stringify(grokHooksFileContent(), null, 2) + '\n';
  if (raw === next) return;
  const hooksPath = grokHooksPath();
  const tmpPath = `${hooksPath}.tmp`;
  fs.mkdirSync(path.dirname(hooksPath), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(tmpPath, next, { mode: 0o600 });
    fs.renameSync(tmpPath, hooksPath);
  } catch (e) {
    fs.rmSync(tmpPath, { force: true });
    throw e;
  }
  console.log(`[Pixel Agents] Hooks installed in ${hooksPath}`);
}

export async function uninstallHooks(): Promise<void> {
  const raw = readRaw();
  if (raw === null || !isOurFile(raw)) return;
  fs.rmSync(grokHooksPath(), { force: true });
  console.log(`[Pixel Agents] Hooks removed: ${grokHooksPath()}`);
}
