/**
 * The ancestors of a process, nearest first: how a hook script tells the
 * office which terminal its CLI runs in (the terminal's shell is an ancestor,
 * and the editor knows each terminal's shell PID). Bundled into the hook
 * scripts; best-effort and silent, because a hook must never fail on it.
 */

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Deeper than any terminal → shell → CLI → hook chain; stops a cycle in a
 *  table read mid-change. */
const MAX_DEPTH = 32;

/** Walk `parentOf` up from `pid` (excluded) to the first PID it has no parent
 *  for, or to init. */
export function ancestorPids(pid: number, parentOf: (pid: number) => number | undefined): number[] {
  const out: number[] = [];
  const seen = new Set<number>([pid]);
  let current = pid;
  for (let i = 0; i < MAX_DEPTH; i++) {
    const parent = parentOf(current);
    if (parent === undefined || parent <= 1 || seen.has(parent)) break;
    out.push(parent);
    seen.add(parent);
    current = parent;
  }
  return out;
}

/** The parent PID from a Linux `/proc/<pid>/stat` line. The command name is
 *  parenthesized and may itself hold spaces and parentheses, so the fields
 *  are read after its LAST `)`. */
export function parentFromProcStat(stat: string): number | undefined {
  const close = stat.lastIndexOf(')');
  if (close < 0) return undefined;
  const fields = stat
    .slice(close + 1)
    .trim()
    .split(/\s+/);
  const ppid = Number(fields[1]);
  return Number.isInteger(ppid) ? ppid : undefined;
}

/** `ps -A -o pid=,ppid=` output as a pid → parent map. */
export function parseProcessTable(ps: string): Map<number, number> {
  const table = new Map<number, number>();
  for (const line of ps.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (Number.isInteger(pid) && Number.isInteger(ppid)) table.set(pid, ppid);
  }
  return table;
}

/** Every process's parent on Windows, as `<pid> <ppid>` lines (parseProcessTable). */
const WINDOWS_PROCESS_TABLE_COMMAND =
  'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ' +
  'ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }';
const WINDOWS_SYSTEM_PID = 4;
/** PowerShell's start plus one CIM query, inside the 5 s hook timeout. */
const WINDOWS_QUERY_TIMEOUT_MS = 2500;

export interface WindowsAncestryDeps {
  ppid: number;
  /** The session the hook reports for, the cache key; none = no lookup. */
  sessionId: string | undefined;
  /** Only an editor terminal's process (TERM_PROGRAM set) can be focused, so
   *  only then is the lookup worth its cost. */
  inTerminal: boolean;
  readCache(sessionId: string): number[] | undefined;
  writeCache(sessionId: string, chain: number[]): void;
  isAlive(pid: number): boolean;
  /** `<pid> <ppid>` lines for every process, or throws. */
  queryProcessTable(): string;
  ownPid: number;
}

/**
 * The hook's ancestors on Windows, nearest first. Windows gives a process
 * only its own parent, and the CLI often runs each hook through a fresh
 * PowerShell, so the chain above that shell is read once per session from
 * the process table, while the shell is alive, and cached: later events
 * keep their own parent and reuse the rest while the cached CLI process
 * (the second link) still runs.
 */
export function windowsAncestorPids(deps: WindowsAncestryDeps): number[] {
  const { ppid, sessionId } = deps;
  if (!sessionId || !deps.inTerminal) return [ppid];
  const cached = deps.readCache(sessionId);
  if (cached && cached.length > 0) {
    if (cached[0] === ppid) return cached;
    if (cached.length > 1 && deps.isAlive(cached[1])) return [ppid, ...cached.slice(1)];
  }
  let table: Map<number, number>;
  try {
    table = parseProcessTable(deps.queryProcessTable());
  } catch {
    return [ppid];
  }
  // A process whose parent is unknown here still has the one Windows gave it.
  if (!table.has(deps.ownPid)) table.set(deps.ownPid, ppid);
  // 0 and 4 are Windows' idle and System processes: never a terminal.
  const chain = ancestorPids(deps.ownPid, (pid) => {
    const parent = table.get(pid);
    return parent !== undefined && parent > WINDOWS_SYSTEM_PID ? parent : undefined;
  });
  if (chain.length > 1) deps.writeCache(sessionId, chain);
  return chain.length > 0 ? chain : [ppid];
}

function ancestryCachePath(sessionId: string): string {
  const name = sessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
  return path.join(os.tmpdir(), 'pixel-agents-ancestry', `${name}.json`);
}

function windowsOwnAncestorPids(sessionId: string | undefined): number[] {
  return windowsAncestorPids({
    ppid: process.ppid,
    sessionId,
    inTerminal: Boolean(process.env.TERM_PROGRAM),
    ownPid: process.pid,
    readCache: (id) => {
      try {
        const chain: unknown = JSON.parse(fs.readFileSync(ancestryCachePath(id), 'utf-8'));
        return Array.isArray(chain) && chain.every((p) => Number.isInteger(p))
          ? (chain as number[])
          : undefined;
      } catch {
        return undefined;
      }
    },
    writeCache: (id, chain) => {
      try {
        const file = ancestryCachePath(id);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(chain));
      } catch {
        // Unwritable temp folder: the next event queries again.
      }
    },
    isAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'EPERM';
      }
    },
    queryProcessTable: () =>
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESS_TABLE_COMMAND],
        { encoding: 'utf-8', timeout: WINDOWS_QUERY_TIMEOUT_MS, windowsHide: true },
      ),
  });
}

/** This machine's parent lookup: /proc on Linux, one `ps` call elsewhere
 *  (macOS). Windows is windowsOwnAncestorPids. */
function platformParentOf(): (pid: number) => number | undefined {
  if (process.platform === 'linux') {
    return (pid) => {
      try {
        return parentFromProcStat(fs.readFileSync(`/proc/${pid}/stat`, 'utf-8'));
      } catch {
        return undefined;
      }
    };
  }
  let table: Map<number, number>;
  try {
    table = parseProcessTable(
      execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf-8', timeout: 1000 }),
    );
  } catch {
    table = new Map();
  }
  return (pid) => table.get(pid);
}

/** This process's ancestors, nearest first. `sessionId` keys the Windows cache. */
export function ownAncestorPids(sessionId?: string): number[] {
  if (process.platform === 'win32') return windowsOwnAncestorPids(sessionId);
  return ancestorPids(process.pid, platformParentOf());
}
