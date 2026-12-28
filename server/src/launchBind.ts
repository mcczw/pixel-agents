/**
 * A + launch of a hooks-only CLI (cursor-agent, grok) starts a terminal before
 * the CLI's own session id is known. The first session that appears in that
 * folder is bound to the waiting agent instead of opening a second character.
 */

import { HOOKS_ONLY_LAUNCH_BIND_MS } from './constants.js';

interface PendingLaunch {
  agentId: number;
  cwd: string;
  at: number;
}

const pending: PendingLaunch[] = [];

function sameFolder(a: string, b: string): boolean {
  return a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
}

/** Remember a hooks-only launch until its session shows up. */
export function noteHooksOnlyLaunch(agentId: number, cwd: string, now: number = Date.now()): void {
  pending.push({ agentId, cwd, at: now });
}

/** The waiting launch for `cwd`, if one is still fresh. */
export function claimHooksOnlyLaunch(cwd: string, now: number = Date.now()): number | undefined {
  const index = pending.findIndex(
    (entry) => now - entry.at <= HOOKS_ONLY_LAUNCH_BIND_MS && sameFolder(entry.cwd, cwd),
  );
  if (index < 0) return undefined;
  const [entry] = pending.splice(index, 1);
  return entry?.agentId;
}

/** Drop a launch that never started a session. */
export function forgetHooksOnlyLaunch(agentId: number): void {
  const index = pending.findIndex((entry) => entry.agentId === agentId);
  if (index >= 0) pending.splice(index, 1);
}
