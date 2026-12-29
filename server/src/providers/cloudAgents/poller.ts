/**
 * Polling provider for Cursor Cloud Agents. Lists every Project, its
 * coordinator's agents, and the user's own agents; reads each shown agent's
 * latest run; groups by Project. The key comes from the Settings field.
 *
 * Never guesses that an agent is waiting for the user.
 */

import type { PolledSessionEvent, PollingProvider } from '../../../../core/src/provider.js';
import { CLOUD_AGENTS_POLL_INTERVAL_MS } from '../../constants.js';
import {
  type CloudAgentsFetch,
  CloudAgentsHttpError,
  getCloudAgent,
  getCloudRun,
  listCloudProjects,
  listProjectAgents,
  listUserAgents,
} from './client.js';
import { eventsForRun } from './events.js';
import { CLOUD_AGENTS_PROVIDER_ID, isCloudAgentId } from './ids.js';
import { readCloudAgentsApiKey } from './keyStore.js';
import type { CloudAgentRecord, CloudProjectRecord } from './parse.js';
import { cloudAgentPlace, forgetCloudAgentUrl, rememberCloudAgentUrl } from './place.js';
import {
  agentLooksWorking,
  groupNameOf,
  isWorkingRun,
  selectShownCloudAgents,
  type ShownCloudAgent,
} from './select.js';
import { setCloudAgentsStatus } from './status.js';

interface SeenCloudAgent {
  runId?: string;
  runStatus: string;
  working: boolean;
  dismissedRunId?: string;
}

export interface CloudAgentsPollerOptions {
  getApiKey?: () => string;
  fetchImpl?: CloudAgentsFetch;
  isDismissed?: (sessionId: string) => boolean;
  clearDismissal?: (sessionId: string) => void;
}

function statusForError(err: unknown): 'offline' | 'badKey' | 'noAccess' {
  if (err instanceof CloudAgentsHttpError) {
    if (err.status === 401) return 'badKey';
    if (err.status === 403) return 'noAccess';
  }
  return 'offline';
}

function mergeAgent(
  into: Map<string, ShownCloudAgent>,
  agent: CloudAgentRecord,
  projectName: string | undefined,
  coordinator: boolean,
): void {
  const previous = into.get(agent.id);
  into.set(agent.id, {
    ...previous,
    ...agent,
    repos: agent.repos.length > 0 ? agent.repos : (previous?.repos ?? []),
    projectName: projectName ?? previous?.projectName ?? groupNameOf(agent),
    coordinator: coordinator || previous?.coordinator === true,
    working: previous?.working ?? agentLooksWorking(agent),
  });
}

async function hydrateAgent(
  fetchImpl: CloudAgentsFetch,
  key: string,
  agent: ShownCloudAgent,
): Promise<ShownCloudAgent> {
  const needsRepos = agent.repos.length === 0 && !agent.coordinator;
  const needsRun = !agent.latestRunId;
  if (!needsRepos && !needsRun) return agent;
  try {
    const full = await getCloudAgent(fetchImpl, key, agent.id);
    if (!full) return agent;
    return {
      ...agent,
      ...full,
      repos: full.repos.length > 0 ? full.repos : agent.repos,
      latestRunId: full.latestRunId ?? agent.latestRunId,
      projectName: agent.coordinator
        ? agent.projectName
        : agent.projectName !== 'Cloud agents'
          ? agent.projectName
          : groupNameOf(full),
      coordinator: agent.coordinator,
      working: agent.working,
    };
  } catch {
    return agent;
  }
}

export function cloudAgentsPoller(options: CloudAgentsPollerOptions = {}): PollingProvider {
  const seen = new Map<string, SeenCloudAgent>();
  const getApiKey = options.getApiKey ?? readCloudAgentsApiKey;
  const fetchImpl = options.fetchImpl ?? fetch;
  const isDismissed = options.isDismissed ?? (() => false);
  const clearDismissal = options.clearDismissal ?? (() => {});
  let backoffUntil = 0;

  return {
    kind: 'polling',
    id: CLOUD_AGENTS_PROVIDER_ID,
    displayName: 'Cloud agent',
    protocolVersion: 1,
    intervalMs: CLOUD_AGENTS_POLL_INTERVAL_MS,
    readingTools: new Set(),
    formatToolStatus: () => 'Working',
    sessionPlace: (sessionId) => cloudAgentPlace(sessionId),
    async poll(): Promise<PolledSessionEvent[]> {
      const key = getApiKey();
      if (!key) {
        setCloudAgentsStatus('noKey');
        return endAll(seen);
      }
      if (Date.now() < backoffUntil) return [];

      let projects: CloudProjectRecord[] = [];
      let listed: CloudAgentRecord[] = [];
      try {
        projects = await listCloudProjects(fetchImpl, key);
      } catch (err) {
        if (err instanceof CloudAgentsHttpError && err.status === 403) {
          projects = [];
        } else {
          if (err instanceof CloudAgentsHttpError && err.retryAfterMs) {
            backoffUntil = Date.now() + err.retryAfterMs;
          }
          setCloudAgentsStatus(statusForError(err));
          return endAll(seen);
        }
      }
      try {
        listed = await listUserAgents(fetchImpl, key);
      } catch (err) {
        if (err instanceof CloudAgentsHttpError && err.retryAfterMs) {
          backoffUntil = Date.now() + err.retryAfterMs;
        }
        setCloudAgentsStatus(statusForError(err));
        return endAll(seen);
      }

      const byId = new Map<string, ShownCloudAgent>();
      const coordinators = new Set<string>();
      for (const project of projects) {
        if (project.status === 'ARCHIVED') continue;
        coordinators.add(project.coordinatorAgentId);
        const listedSelf = listed.find((agent) => agent.id === project.coordinatorAgentId);
        if (listedSelf) {
          mergeAgent(byId, listedSelf, project.name, true);
        } else {
          mergeAgent(
            byId,
            {
              id: project.coordinatorAgentId,
              name: project.name,
              status: 'ACTIVE',
              url: project.url,
              updatedAt: project.updatedAt,
              repos: [],
            },
            project.name,
            true,
          );
        }
        let workers: CloudAgentRecord[] = [];
        try {
          workers = await listProjectAgents(fetchImpl, key, project.id);
        } catch (err) {
          if (err instanceof CloudAgentsHttpError && (err.status === 401 || err.status === 403)) {
            setCloudAgentsStatus(statusForError(err));
            return endAll(seen);
          }
          continue;
        }
        for (const worker of workers) {
          mergeAgent(byId, worker, project.name, coordinators.has(worker.id));
        }
      }
      for (const agent of listed) {
        mergeAgent(byId, agent, undefined, coordinators.has(agent.id));
      }

      const runStatusById = new Map<string, string>();
      const hydrated: ShownCloudAgent[] = [];
      for (const agent of byId.values()) {
        const full = await hydrateAgent(fetchImpl, key, agent);
        let runStatus: string | undefined;
        if (full.latestRunId) {
          try {
            const run = await getCloudRun(fetchImpl, key, full.id, full.latestRunId);
            runStatus = run?.status;
            if (runStatus) runStatusById.set(full.id, runStatus);
          } catch (err) {
            if (err instanceof CloudAgentsHttpError && err.retryAfterMs) {
              backoffUntil = Date.now() + err.retryAfterMs;
              setCloudAgentsStatus('offline');
              return endAll(seen);
            }
          }
        }
        hydrated.push({
          ...full,
          working: agentLooksWorking(full, runStatus),
        });
      }

      setCloudAgentsStatus('connected');
      const shown = selectShownCloudAgents(hydrated);
      const live = new Set(shown.map((agent) => agent.id));
      const events: PolledSessionEvent[] = [];

      for (const agent of shown) {
        const previous = seen.get(agent.id);
        const resolvedStatus =
          runStatusById.get(agent.id) ?? (agent.working ? 'RUNNING' : 'FINISHED');
        const runId = agent.latestRunId ?? previous?.runId ?? agent.id;

        if (isDismissed(agent.id)) {
          const dismissedRunId = previous?.dismissedRunId ?? agent.latestRunId ?? '';
          if (previous?.dismissedRunId === undefined) {
            seen.set(agent.id, {
              runId: agent.latestRunId,
              runStatus: resolvedStatus,
              working: isWorkingRun(resolvedStatus),
              dismissedRunId,
            });
            continue;
          }
          if ((agent.latestRunId ?? '') === previous.dismissedRunId) continue;
          clearDismissal(agent.id);
        }

        rememberCloudAgentUrl(agent.id, agent.url);
        const where = { label: agent.projectName, nickname: agent.name };
        if (!previous || previous.dismissedRunId !== undefined) {
          events.push({ sessionId: agent.id, event: { kind: 'sessionStart' }, where });
        }
        for (const event of eventsForRun(agent.id, runId, resolvedStatus, previous)) {
          events.push({ sessionId: agent.id, event, where });
        }
        seen.set(agent.id, {
          runId: agent.latestRunId,
          runStatus: resolvedStatus,
          working: isWorkingRun(resolvedStatus),
        });
      }

      for (const [sessionId] of seen) {
        if (live.has(sessionId)) continue;
        events.push({ sessionId, event: { kind: 'sessionEnd', reason: 'left' } });
        seen.delete(sessionId);
        forgetCloudAgentUrl(sessionId);
      }
      return events;
    },
  };
}

function endAll(seen: Map<string, SeenCloudAgent>): PolledSessionEvent[] {
  const events: PolledSessionEvent[] = [];
  for (const sessionId of seen.keys()) {
    if (!isCloudAgentId(sessionId)) continue;
    events.push({ sessionId, event: { kind: 'sessionEnd', reason: 'disconnected' } });
    forgetCloudAgentUrl(sessionId);
  }
  seen.clear();
  return events;
}
