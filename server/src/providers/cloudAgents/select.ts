/**
 * Which cloud agents the office shows: recent ones, working first, then
 * coordinators, then the most recently updated, capped so the office stays
 * readable. A working agent is kept even when `updatedAt` is old.
 */

import { SESSION_ACTIVITY_MAX_AGE_MS } from '../../constants.js';
import type { CloudAgentRecord } from './parse.js';
import { repoLabel } from './parse.js';

export const CLOUD_AGENTS_MAX_SHOWN = 12;

export interface ShownCloudAgent extends CloudAgentRecord {
  projectName: string;
  coordinator: boolean;
  working: boolean;
}

export function isWorkingRun(status: string): boolean {
  return status === 'CREATING' || status === 'RUNNING' || status === 'WAITING_FOR_BACKGROUND_WORK';
}

export function agentLooksWorking(agent: CloudAgentRecord, runStatus?: string): boolean {
  if (runStatus) return isWorkingRun(runStatus);
  return agent.status === 'ACTIVE';
}

function updatedMs(agent: CloudAgentRecord): number {
  const stamp = agent.updatedAt ?? agent.createdAt;
  if (!stamp) return 0;
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : 0;
}

export function selectShownCloudAgents(
  agents: readonly ShownCloudAgent[],
  now = Date.now(),
): ShownCloudAgent[] {
  const recent = agents.filter((agent) => {
    if (agent.status === 'ARCHIVED') return false;
    if (agent.working) return true;
    return now - updatedMs(agent) <= SESSION_ACTIVITY_MAX_AGE_MS;
  });
  recent.sort((a, b) => {
    if (a.working !== b.working) return a.working ? -1 : 1;
    if (a.coordinator !== b.coordinator) return a.coordinator ? -1 : 1;
    return updatedMs(b) - updatedMs(a);
  });
  return recent.slice(0, CLOUD_AGENTS_MAX_SHOWN);
}

export function groupNameOf(agent: CloudAgentRecord, projectName?: string): string {
  if (projectName) return projectName;
  const repo = agent.repos[0];
  return repo ? repoLabel(repo) : 'Cloud agents';
}
