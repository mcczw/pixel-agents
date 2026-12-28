import { useEffect, useState } from 'react';

import { transport } from '../../transport/index.js';
import { useUsageBridge } from '../../usage/useUsageBridge.js';
import { hooksReported, useHooksStatus } from '../hooksStatusStore.js';
import { SwitchRow } from '../rows.js';

/**
 * Ask the server to install (true) or remove (false) the provider's hooks.
 * Sets the DISPLAYED state (actual install), not the preference: when the two
 * disagree — preference on, nothing installed while consent is pending —
 * toggling the preference would turn hooks OFF for a user asking for ON. No
 * optimistic update either; both backends answer with the truthful
 * hooksStatus the switch renders, so it lands correct instead of flickering
 * when an install fails. Nothing sends until the provider's status has
 * arrived: false then.
 */
function requestHooksEnabled(providerId: string, enabled: boolean): boolean {
  if (!hooksReported(providerId)) return false;
  transport.send({ type: 'setHooksEnabled', providerId, enabled });
  return true;
}

/**
 * One provider's Instant Detection (Hooks) switch. It asks the server at
 * once, on or off; what turning it on grants is the server's disclosure,
 * behind the row's Read more. It moves only when the server reports the new
 * state, and says under it when a change did not take.
 */
function HooksSwitch({
  providerId,
  description,
  hooksFile,
}: {
  providerId: string;
  description: string;
  /** Where the hooks live, for the failure notes ("Claude Code’s settings file"). */
  hooksFile: string;
}) {
  // The hooks' ACTUAL install state, its arrivals and the provider's own
  // consent copy (hooksStatusStore.ts). While the copy has not arrived the
  // switch does not turn them on (nor offers Read more).
  const hooks = useHooksStatus();
  const hooksInstalled = hooks.installed[providerId] === true;
  const hooksStatusSeq = hooks.seq[providerId] ?? 0;
  const hooksDisclosure = hooks.terms[providerId] ?? null;
  // The hooks' request in flight: the switch waits for the next status, and
  // a status that disagrees with the request is the request's failure.
  const [hooksAsked, setHooksAsked] = useState<{ enabled: boolean; seq: number } | null>(null);
  const [hooksError, setHooksError] = useState<string | null>(null);
  useEffect(() => {
    if (!hooksAsked || hooksStatusSeq === hooksAsked.seq) return;
    setHooksAsked(null);
    setHooksError(
      hooksInstalled === hooksAsked.enabled
        ? null
        : hooksAsked.enabled
          ? `Could not install the hooks: ${hooksFile} was left as it was.`
          : `Could not remove the hooks: they are still in ${hooksFile}.`,
    );
  }, [hooksAsked, hooksStatusSeq, hooksInstalled, hooksFile]);

  return (
    <SwitchRow
      name="Instant Detection (Hooks)"
      description={description}
      checked={hooksInstalled}
      pending={hooksAsked !== null}
      error={hooksError}
      terms={
        hooksDisclosure
          ? { title: hooksDisclosure.headline, disclosure: hooksDisclosure.disclosure }
          : undefined
      }
      onChange={(next) => {
        // On is the consent grant: never without the terms it was given on.
        if (next && !hooksDisclosure) return;
        setHooksError(null);
        if (requestHooksEnabled(providerId, next))
          setHooksAsked({ enabled: next, seq: hooksStatusSeq });
      }}
    />
  );
}

/**
 * The provider's page (titled with its display name, "Claude Code"): what
 * touches the CLI's own configuration — its hooks (live updates) and its
 * status line (usage bars).
 */
export function ProviderPage() {
  // Usage Bars: installing rewrites the user's status line; the server's own
  // disclosure says so behind Read more. The status undefined hides the row:
  // this host was not told, or has no usage bridge.
  const { status: usage, pending: usagePending, setEnabled: setUsageBars } = useUsageBridge();

  return (
    <>
      <HooksSwitch
        providerId="claude"
        description="Claude Code tells the office what its agents do as they do it, instead of the office reading their transcripts. Adds entries to ~/.claude/settings.json."
        hooksFile="Claude Code’s settings file"
      />
      {usage && (
        <SwitchRow
          name="Usage Bars"
          description={`Your ${usage.providerName} plan's usage left, top-left of the office. Read through your status line.`}
          checked={usage.installed}
          pending={usagePending}
          error={usage.error}
          terms={{ title: 'Usage Bars', disclosure: usage.disclosure }}
          onChange={setUsageBars}
        />
      )}
    </>
  );
}

/** Cursor's page: its chats and cursor-agent sessions come from hooks alone. */
export function CursorPage() {
  return (
    <HooksSwitch
      providerId="cursor"
      description="Your Cursor chats and cursor-agent sessions appear in the office as they work. Adds report-only entries to ~/.cursor/hooks.json."
      hooksFile="~/.cursor/hooks.json"
    />
  );
}

/** Grok's page: its sessions come from hooks alone. */
export function GrokPage() {
  return (
    <HooksSwitch
      providerId="grok"
      description="Your grok sessions appear in the office as they work. Adds its own report-only file, ~/.grok/hooks/pixel-agents.json. Grok runs it in a folder once you trust that folder's hooks."
      hooksFile="~/.grok/hooks"
    />
  );
}
