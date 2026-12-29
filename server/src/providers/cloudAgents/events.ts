/**
 * Run status → office events. Waiting for the user is never inferred: a
 * finished run is Done, a failed one is Failed, a cancelled one is Done
 * marked Cancelled.
 */

import type { AgentEvent } from '../../../../core/src/provider.js';
import { isWorkingRun } from './select.js';

export const CLOUD_WORKING_TOOL = 'Working';

export function eventsForRun(
  _sessionId: string,
  runId: string,
  runStatus: string,
  previous?: { working: boolean; runId?: string; runStatus: string },
): AgentEvent[] {
  const events: AgentEvent[] = [];
  const working = isWorkingRun(runStatus);
  if (working) {
    const toolId = `cloud-${runId}`;
    if (!previous?.working || previous.runId !== runId) {
      events.push({
        kind: 'toolActivity',
        toolId,
        toolName: CLOUD_WORKING_TOOL,
      });
    }
    return events;
  }
  if (previous?.runStatus === runStatus && previous.runId === runId) return events;
  if (runStatus === 'ERROR' || runStatus === 'EXPIRED') {
    events.push({ kind: 'turnEnd', outcome: 'failed' });
  } else if (runStatus === 'CANCELLED') {
    events.push({ kind: 'turnEnd', outcome: 'cancelled' });
  } else {
    // FINISHED and any unknown terminal status: Done, never Waiting for input.
    events.push({ kind: 'turnEnd' });
  }
  return events;
}
