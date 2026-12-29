# Cloud agents

How the office shows Cursor cloud agents. The first version lists them; it never starts, messages, stops or archives one.

## Key

The source is off until a key is stored.

- VS Code: the application setting `pixel-agents.cloudAgentsApiKey`. VS Code cannot mark a `contributes.configuration` string as a password, so the value is visible in the Settings editor. Pixel Agents Settings → Cloud agents masks the field (`type=password`).
- Standalone: `~/.pixel-agents/cloud-agents-key` (0600).
- The office sends `setCloudAgentsApiKey { key }`. Empty clears it. `settingsLoaded` carries only `cloudAgentsKeySet` and `cloudAgentsStatus` (`loading` | `noKey` | `connected` | `offline` | `badKey` | `noAccess`). The key is never logged, never put in `layout.json`, `config.json`, state files, or a ServerMessage.
- Until the first poll has read the saved key, Settings says `Still loading the cloud agents key.` It does not say the key is missing. The saved key is left as it is. A status change is sent again as `settingsLoaded`.

The key is a Cursor personal key. The narrowest documented permission is Run agents, which can also start billed work. Pixel Agents only reads.

## Source

`server/src/providers/cloudAgents/` is a `PollingProvider` (`cursor-cloud`), GET only, every 30 seconds:

- `GET /v1/projects`
- `GET /v1/projects/{id}/agents` (the coordinator's workers)
- `GET /v1/agents?includeArchived=false`
- `GET /v1/agents/{id}` when a list row has no repo or no `latestRunId`
- `GET /v1/agents/{id}/runs/{runId}`

Parsers keep id, name, status, url, times, `latestRunId`, env type and repo urls. A run's `result` (reply text) is dropped.

Coordinators and their workers are seated agents. The Directory label is the Project name, else the first repo's name. At most 12 agents active in the last 24 hours; a working agent is kept even when `updatedAt` is old. Order: working, coordinators, most recent.

When a key is stored, this source owns `bc-` ids: hook reports for those ids are dropped. Adoption does not need Watch All Sessions. A dismissed character stays away until that agent's `latestRunId` changes.

## Status

Taken from the latest run, never from a guess that the agent needs the user:

| Run                                                  | Office                     |
| ---------------------------------------------------- | -------------------------- |
| `CREATING`, `RUNNING`, `WAITING_FOR_BACKGROUND_WORK` | Working                    |
| `FINISHED`                                           | Done                       |
| `ERROR`, `EXPIRED`                                   | Failed (`turnEnd.outcome`) |
| `CANCELLED`                                          | Done, marked Cancelled     |

A click opens `https://cursor.com/agents/bc-…` only. Nothing is typed, answered or approved.

If the API is unreachable, refuses the key, or the key cannot read cloud agents, Settings says so and the characters leave rather than keeping old statuses.
