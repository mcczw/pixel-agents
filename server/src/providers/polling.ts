/**
 * Polling providers ride the hook path: each polled event is handed to the
 * hook handler as a payload that already holds its normalized form, and a
 * shim HookProvider passes that form through. So adoption, the session
 * ownership guard and every office message are the hooks-only providers'
 * own, with nothing polling-specific downstream.
 */

import type {
  HookProvider,
  PolledSessionEvent,
  PollingProvider,
} from '../../../core/src/provider.js';

/** The payload key a polled event's normalized form travels under. */
export const POLLED_EVENT_KEY = 'pixel_agents_polled';

/** The payload the hook handler receives for one polled event. */
export function polledPayload(polled: PolledSessionEvent): Record<string, unknown> {
  return {
    session_id: polled.sessionId,
    hook_event_name: polled.event.kind,
    [POLLED_EVENT_KEY]: polled,
  };
}

/** The HookProvider face of a polling provider: hooks-only, installs nothing. */
export function pollingHookShim(provider: PollingProvider): HookProvider {
  return {
    kind: 'hook',
    id: provider.id,
    displayName: provider.displayName,
    protocolVersion: provider.protocolVersion,
    hooksOnly: true,
    normalizeHookEvent: (raw) => {
      const polled = raw[POLLED_EVENT_KEY] as PolledSessionEvent | undefined;
      return polled
        ? { sessionId: polled.sessionId, event: polled.event, where: polled.where }
        : null;
    },
    installHooks: async () => {},
    uninstallHooks: async () => {},
    areHooksInstalled: async () => true,
    consentDisclosure: () => ({ headline: provider.displayName, disclosure: '' }),
    formatToolStatus: (toolName, input) => provider.formatToolStatus(toolName, input),
    permissionExemptTools: new Set(),
    subagentToolNames: new Set(),
    readingTools: provider.readingTools,
    sessionPlace: (sessionId) => provider.sessionPlace?.(sessionId) ?? null,
  };
}

/** A running poll loop. */
export interface PollingHandle {
  /** Poll now (a round already under way is waited for, not doubled). */
  pollNow(): Promise<void>;
  stop(): void;
}

/** Run `provider.poll` every `intervalMs`, one round at a time, handing each
 *  event to `dispatch`. A failed round is logged and skipped. */
export function startPolling(
  provider: PollingProvider,
  dispatch: (payload: Record<string, unknown>) => void,
): PollingHandle {
  let inFlight: Promise<void> | null = null;
  let stopped = false;
  const round = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    inFlight ??= provider
      .poll()
      .then((events) => {
        if (stopped) return;
        for (const polled of events) dispatch(polledPayload(polled));
      })
      .catch((err: unknown) => {
        console.error(`[Pixel Agents] ${provider.displayName}: poll failed:`, err);
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  const timer = setInterval(() => void round(), provider.intervalMs);
  return {
    pollNow: round,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
