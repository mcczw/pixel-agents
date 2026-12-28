/**
 * Install / uninstall Pixel Agents' entries in ~/.cursor/hooks.json, the
 * user-level hooks file the Cursor CLI (and the Cursor app) reads.
 *
 * The file is shared with the user's own hooks and other tools', so every
 * write is a guarded read-modify-write: an unparseable file or a malformed
 * `hooks` value is refused rather than rewritten, a one-time backup is taken
 * before the first change to a file holding anything not ours, entries that
 * aren't ours are never touched, and the write is atomic (temp file +
 * rename, re-checked against concurrent edits). Adapted from the provider of
 * pixel-agents-hq/pixel-agents#400.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { HOOK_SCRIPTS_DIR } from '../../../constants.js';
import { bundledScriptPath } from '../claude/bundledScripts.js';
import { commandRunsScript } from '../claude/commandIdentity.js';
import {
  CURSOR_HOOK_EVENTS,
  CURSOR_HOOK_SCRIPT_NAME,
  CURSOR_HOOK_TIMEOUT_S,
  CURSOR_HOOKS_BACKUP_SUFFIX,
  CURSOR_HOOKS_FRESH_FILE_MODE,
  CURSOR_HOOKS_MUTATE_ATTEMPTS,
  CURSOR_HOOKS_MUTATE_RETRY_DELAY_MS,
  CURSOR_HOOKS_TMP_SUFFIX,
} from './constants.js';

/** One hook definition in hooks.json. */
interface CursorHookDef {
  command?: string;
  timeout?: number;
  [key: string]: unknown;
}

/** The parts of hooks.json we read; everything else is kept as it is. */
interface CursorHooksFile {
  version?: number;
  hooks?: Record<string, unknown>;
  [key: string]: unknown;
}

export const CURSOR_HOOKS_UNPARSEABLE_MESSAGE = "Couldn't parse ~/.cursor/hooks.json";
export const CURSOR_HOOKS_CONCURRENT_WRITE_MESSAGE =
  '~/.cursor/hooks.json is being modified by another process';
export const CURSOR_HOOKS_NOT_OBJECT_MESSAGE =
  'hooks in ~/.cursor/hooks.json is not an object — fix or remove it';

export function cursorNonArrayEventMessage(event: string): string {
  return `hooks.${event} in ~/.cursor/hooks.json is not an array — fix or remove it`;
}

class ConcurrentWriteError extends Error {
  constructor() {
    super(CURSOR_HOOKS_CONCURRENT_WRITE_MESSAGE);
    this.name = 'ConcurrentWriteError';
  }
}

export function cursorHooksPath(): string {
  return path.join(os.homedir(), '.cursor', 'hooks.json');
}

/** Our script's path suffix, anchored at a separator (see isOurHookCommand
 *  in ../claude/claudeHookEntries.ts for why both ends are anchored). */
const HOOK_PATH_SUFFIX = `/${HOOK_SCRIPTS_DIR}/${CURSOR_HOOK_SCRIPT_NAME}`;

function isOurHook(hook: unknown): boolean {
  return (
    typeof hook === 'object' &&
    hook !== null &&
    typeof (hook as CursorHookDef).command === 'string' &&
    commandRunsScript((hook as CursorHookDef).command as string, [HOOK_PATH_SUFFIX])
  );
}

function makeHookDef(): CursorHookDef {
  return {
    command: `node "${bundledScriptPath(CURSOR_HOOK_SCRIPT_NAME)}"`,
    timeout: CURSOR_HOOK_TIMEOUT_S,
  };
}

function readRaw(): string | null {
  const p = cursorHooksPath();
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null;
}

function parse(raw: string | null): CursorHooksFile {
  if (raw === null || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(CURSOR_HOOKS_UNPARSEABLE_MESSAGE, { cause: e });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(CURSOR_HOOKS_UNPARSEABLE_MESSAGE);
  }
  return parsed as CursorHooksFile;
}

/** True when the file holds nothing but what we wrote (no backup needed). */
function holdsOnlyOurs(file: CursorHooksFile): boolean {
  if (Object.keys(file).some((k) => k !== 'hooks' && k !== 'version')) return false;
  const hooks = file.hooks;
  if (hooks === undefined) return true;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) return false;
  return Object.values(hooks).every(
    (entries) => Array.isArray(entries) && entries.length > 0 && entries.every(isOurHook),
  );
}

function backupOnce(hooksPath: string): void {
  if (!fs.existsSync(hooksPath)) return;
  try {
    fs.copyFileSync(hooksPath, hooksPath + CURSOR_HOOKS_BACKUP_SUFFIX, fs.constants.COPYFILE_EXCL);
    console.log(
      `[Pixel Agents] Backed up Cursor hooks to ${hooksPath}${CURSOR_HOOKS_BACKUP_SUFFIX}`,
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
}

function write(file: CursorHooksFile, expectedRaw: string | null): void {
  const hooksPath = cursorHooksPath();
  const tmpPath = hooksPath + CURSOR_HOOKS_TMP_SUFFIX;
  fs.rmSync(tmpPath, { force: true });
  fs.mkdirSync(path.dirname(hooksPath), { recursive: true, mode: 0o700 });
  if (expectedRaw !== null && !holdsOnlyOurs(parse(expectedRaw))) backupOnce(hooksPath);
  const mode = fs.existsSync(hooksPath)
    ? fs.statSync(hooksPath).mode & 0o777
    : CURSOR_HOOKS_FRESH_FILE_MODE;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(file, null, 2) + '\n', { mode });
    fs.chmodSync(tmpPath, mode);
    if (readRaw() !== expectedRaw) throw new ConcurrentWriteError();
    fs.renameSync(tmpPath, hooksPath);
  } catch (e) {
    fs.rmSync(tmpPath, { force: true });
    throw e;
  }
}

/** Read, change and write hooks.json; `mutate` returns whether it changed
 *  anything (nothing is written otherwise). Retries a concurrent edit. */
async function mutate(change: (file: CursorHooksFile) => boolean): Promise<boolean> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < CURSOR_HOOKS_MUTATE_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, CURSOR_HOOKS_MUTATE_RETRY_DELAY_MS));
    }
    const raw = readRaw();
    const file = parse(raw);
    if (!change(file)) return false;
    try {
      write(file, raw);
      return true;
    } catch (e) {
      if (!(e instanceof ConcurrentWriteError)) throw e;
      lastError = e;
    }
  }
  throw lastError ?? new Error(CURSOR_HOOKS_CONCURRENT_WRITE_MESSAGE);
}

/** Strip our entries from one event's array; null when none were ours. */
function withoutOurs(entries: unknown[]): unknown[] | null {
  const kept = entries.filter((e) => !isOurHook(e));
  return kept.length === entries.length ? null : kept;
}

export function areHooksInstalled(): boolean {
  let file: CursorHooksFile;
  try {
    file = parse(readRaw());
  } catch {
    return false;
  }
  const hooks = file.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return false;
  return Object.values(hooks).some((entries) => Array.isArray(entries) && entries.some(isOurHook));
}

export async function installHooks(): Promise<void> {
  let wrote: boolean;
  try {
    wrote = await mutate((file) => {
      let changed = false;
      if (file.version === undefined) {
        file.version = 1;
        changed = true;
      }
      if (file.hooks === undefined || file.hooks === null) {
        file.hooks = {};
      } else if (typeof file.hooks !== 'object' || Array.isArray(file.hooks)) {
        throw new Error(CURSOR_HOOKS_NOT_OBJECT_MESSAGE);
      }
      const hooks = file.hooks;
      const listed = new Set<string>(CURSOR_HOOK_EVENTS);
      // Events we no longer install (an older version's permission hooks
      // among them): our entries go, the user's stay.
      for (const event of Object.keys(hooks)) {
        if (listed.has(event)) continue;
        const entries = hooks[event];
        if (!Array.isArray(entries)) continue;
        const kept = withoutOurs(entries);
        if (kept === null) continue;
        changed = true;
        if (kept.length === 0) delete hooks[event];
        else hooks[event] = kept;
      }
      for (const event of CURSOR_HOOK_EVENTS) {
        const existing = hooks[event] ?? [];
        if (!Array.isArray(existing)) throw new Error(cursorNonArrayEventMessage(event));
        const next = (withoutOurs(existing) ?? existing).concat(makeHookDef());
        if (JSON.stringify(next) !== JSON.stringify(hooks[event])) {
          hooks[event] = next;
          changed = true;
        }
      }
      return changed;
    });
  } catch (e) {
    throw new Error(`${e instanceof Error ? e.message : String(e)} — hooks not installed.`, {
      cause: e,
    });
  }
  if (wrote) console.log('[Pixel Agents] Hooks installed in ~/.cursor/hooks.json');
}

export async function uninstallHooks(): Promise<void> {
  let wrote: boolean;
  try {
    wrote = await mutate((file) => {
      const hooks = file.hooks;
      if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return false;
      let changed = false;
      for (const event of Object.keys(hooks)) {
        const entries = hooks[event];
        if (!Array.isArray(entries)) continue;
        const kept = withoutOurs(entries);
        if (kept === null) continue;
        changed = true;
        if (kept.length === 0) delete hooks[event];
        else hooks[event] = kept;
      }
      return changed;
    });
  } catch (e) {
    throw new Error(`${e instanceof Error ? e.message : String(e)} — hook entries left in place.`, {
      cause: e,
    });
  }
  if (wrote) console.log('[Pixel Agents] Hooks removed from ~/.cursor/hooks.json');
}
