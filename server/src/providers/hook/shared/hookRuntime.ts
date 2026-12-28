/**
 * What runs the Cursor and Grok hook scripts, and the command that says so.
 *
 * `node` from PATH when there is one: the command it has always been. Without
 * it (a Windows machine with Cursor alone), the editor's own binary runs the
 * script as Node: Electron does that under ELECTRON_RUN_AS_NODE=1, as the
 * editor's own `code` / `cursor` command does. Hooks are rewritten on every
 * start with consent, so a moved editor heals on its next launch.
 *
 * Cursor runs a hook command through PowerShell on Windows and through
 * zsh / bash / sh elsewhere, so the command is written for that shell. Grok
 * can start a program with no shell at all (`command` + `args`), which needs
 * no quoting.
 */

import * as fs from 'fs';
import * as path from 'path';

import { commandRunsScript } from '../claude/commandIdentity.js';

export type HookRuntime =
  /** `node`, looked up on PATH when the hook runs. */
  | { kind: 'node' }
  /** An absolute runtime: the editor's Electron binary, or the Node the
   *  standalone server runs on. */
  | { kind: 'program'; path: string; electron: boolean };

export interface HookRuntimeFacts {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  execPath: string;
  /** process.versions.electron: set inside the editor's extension host. */
  electron: string | undefined;
  isExecutable(file: string): boolean;
}

function currentFacts(): HookRuntimeFacts {
  return {
    platform: process.platform,
    env: process.env,
    execPath: process.execPath,
    electron: process.versions.electron,
    isExecutable: (file) => {
      try {
        fs.accessSync(file, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    },
  };
}

/** Whether a `node` the shell would find is on PATH. */
export function nodeOnPath(facts: HookRuntimeFacts): boolean {
  const win = facts.platform === 'win32';
  const pathMod = win ? path.win32 : path.posix;
  const raw = facts.env.PATH ?? facts.env.Path ?? '';
  const names = win ? ['node.exe', 'node.cmd', 'node.bat'] : ['node'];
  return raw
    .split(win ? ';' : ':')
    .filter((dir) => dir.length > 0 && pathMod.isAbsolute(dir))
    .some((dir) => names.some((name) => facts.isExecutable(pathMod.join(dir, name))));
}

export function chooseHookRuntime(facts: HookRuntimeFacts = currentFacts()): HookRuntime {
  if (nodeOnPath(facts)) return { kind: 'node' };
  if (facts.electron) {
    // An AppImage runs from a mount that moves on every launch: nothing to point at.
    const appImage =
      facts.platform === 'linux' &&
      (Boolean(facts.env.APPIMAGE) || facts.execPath.includes('/.mount_'));
    if (appImage) return { kind: 'node' };
    return { kind: 'program', path: facts.execPath, electron: true };
  }
  return { kind: 'program', path: facts.execPath, electron: false };
}

/** A PowerShell literal string: nothing inside is expanded. */
function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

/** A POSIX shell double-quoted string, its specials escaped. */
function shQuote(s: string): string {
  return `"${s.replace(/(["\\$`])/g, '\\$1')}"`;
}

/** The shell command line that runs `script` under `runtime` (Cursor's hooks.json). */
export function hookShellCommand(
  script: string,
  runtime: HookRuntime,
  platform: NodeJS.Platform = process.platform,
): string {
  if (runtime.kind === 'node') return `node "${script}"`;
  if (platform === 'win32') {
    const call = `& ${psQuote(runtime.path)} ${psQuote(script)}`;
    return runtime.electron ? `$env:ELECTRON_RUN_AS_NODE='1'; ${call}` : call;
  }
  const call = `${shQuote(runtime.path)} ${shQuote(script)}`;
  return runtime.electron ? `ELECTRON_RUN_AS_NODE=1 ${call}` : call;
}

export interface HookProgramHandler {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** A handler that runs `script` under `runtime` (Grok's hook files). `node`
 *  keeps the command line it always had; a runtime path starts with no shell. */
export function hookProgramHandler(script: string, runtime: HookRuntime): HookProgramHandler {
  if (runtime.kind === 'node') return { command: `node "${script}"` };
  return {
    command: runtime.path,
    args: [script],
    ...(runtime.electron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
  };
}

/** One quoted or bare word from the front of `s`, and what follows it. */
function readWord(s: string): { word: string; rest: string } | null {
  const quote = s[0];
  if (quote === "'") {
    let word = '';
    for (let i = 1; i < s.length; i++) {
      if (s[i] !== "'") {
        word += s[i];
      } else if (s[i + 1] === "'") {
        word += "'";
        i++;
      } else {
        return { word, rest: s.slice(i + 1) };
      }
    }
    return null;
  }
  if (quote === '"') {
    let word = '';
    for (let i = 1; i < s.length; i++) {
      if (s[i] === '\\' && /["\\$`]/.test(s[i + 1] ?? '')) {
        word += s[i + 1];
        i++;
      } else if (s[i] === '"') {
        return { word, rest: s.slice(i + 1) };
      } else {
        word += s[i];
      }
    }
    return null;
  }
  const end = s.search(/\s/);
  const word = end < 0 ? s : s.slice(0, end);
  return word ? { word, rest: end < 0 ? '' : s.slice(end) } : null;
}

/**
 * The script a command written by hookShellCommand runs, with forward
 * slashes, or null for a command of any other shape. Only `<runtime>
 * <script>` with nothing after it counts, optionally behind the
 * ELECTRON_RUN_AS_NODE assignment and PowerShell's `&`.
 */
export function hookCommandScript(command: string): string | null {
  const trimmed = command.trim();
  const s = trimmed
    .replace(/^\$env:ELECTRON_RUN_AS_NODE\s*=\s*(['"]?)1\1\s*;\s*/i, '')
    .replace(/^ELECTRON_RUN_AS_NODE=1\s+/, '');
  const asElectron = s !== trimmed;
  const program = readWord(s.replace(/^&\s*/, ''));
  if (!program) return null;
  // Without the Electron switch only a Node binary runs our script.
  const programName = program.word.replace(/\\/g, '/').split('/').pop() ?? '';
  if (!asElectron && !/^node/i.test(programName)) return null;
  const script = readWord(program.rest.trimStart());
  if (!script || script.rest.trim() !== '') return null;
  const normalized = script.word.replace(/\\/g, '/');
  const absolute = normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized);
  return absolute ? normalized : null;
}

/** Whether a command or a Grok handler runs a script whose path ends in
 *  `suffix` (lower case, from a separator; matched case-insensitively). */
export function runsHookScript(handler: unknown, suffix: string): boolean {
  if (typeof handler !== 'object' || handler === null) return false;
  const { command, args, env } = handler as { command?: unknown; args?: unknown; env?: unknown };
  if (typeof command !== 'string') return false;
  if (Array.isArray(args)) {
    const asElectron =
      typeof env === 'object' &&
      env !== null &&
      (env as Record<string, unknown>).ELECTRON_RUN_AS_NODE === '1';
    return (
      (asElectron || /^node/i.test(command.replace(/\\/g, '/').split('/').pop() ?? '')) &&
      args.length === 1 &&
      typeof args[0] === 'string' &&
      args[0].replace(/\\/g, '/').toLowerCase().endsWith(suffix)
    );
  }
  return (
    hookCommandScript(command)?.toLowerCase().endsWith(suffix) === true ||
    commandRunsScript(command, [suffix])
  );
}
