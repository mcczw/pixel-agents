/**
 * The ancestors of a process, nearest first: how a hook script tells the
 * office which terminal its CLI runs in (the terminal's shell is an ancestor,
 * and the editor knows each terminal's shell PID). Bundled into the hook
 * scripts; best-effort and silent, because a hook must never fail on it.
 */

import { execFileSync } from 'child_process';
import * as fs from 'fs';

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

/** This machine's parent lookup: /proc on Linux, one `ps` call elsewhere
 *  (macOS). Windows has neither; it reports no ancestors. */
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
  if (process.platform === 'win32') return () => undefined;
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

/** This process's ancestors, nearest first. */
export function ownAncestorPids(): number[] {
  return ancestorPids(process.pid, platformParentOf());
}
