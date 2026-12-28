/**
 * The body of the Cursor and Grok hook scripts: read the CLI's payload from
 * stdin, drop it when another CLI is running this hook on its behalf, and
 * POST what the office reads to every live server. Bundled into each script
 * (dist/hooks/); never imported by the server.
 *
 * Every exit is clean and quick: the scripts are installed only on events
 * that cannot gate the agent, and a hook that fails or hangs must still never
 * hold it up.
 */

import * as fs from 'fs';

import { HOOK_API_PREFIX } from '../../../constants.js';
import { liveServers, postToServer } from '../claude/hooks/serverRegistry.js';
import { prepareHookPayload } from './hookPayload.js';
import { ownAncestorPids } from './processAncestry.js';

const HOOK_POST_TIMEOUT_MS = 2000;

export interface ForwardHookOptions {
  providerId: string;
  /** True when this run should send nothing (another CLI runs this hook too
   *  and reports the same action through its own script). */
  skip?: (payload: Record<string, unknown>) => boolean;
  /** Written to stdout before exiting (Cursor: `{}`, a valid empty answer). */
  reply?: string;
}

async function readStdin(): Promise<string> {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  return input;
}

async function forward(options: ForwardHookOptions): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readStdin());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return;
  const payload = raw as Record<string, unknown>;
  if (options.skip?.(payload)) return;
  const body = prepareHookPayload(payload, {
    ancestorPids: ownAncestorPids(),
    termProgram: process.env.TERM_PROGRAM,
  });
  if (!body) return;
  const debug = (): void => {};
  const servers = liveServers(debug, options.providerId);
  if (!servers) return;
  const json = JSON.stringify(body);
  await Promise.all(
    servers.map((server) =>
      postToServer(server, {
        path: `${HOOK_API_PREFIX}/${options.providerId}`,
        body: json,
        label: options.providerId,
        debug,
        timeoutMs: HOOK_POST_TIMEOUT_MS,
      }),
    ),
  );
}

export function runHookScript(options: ForwardHookOptions): void {
  forward(options)
    .catch(() => {})
    .finally(() => {
      // Synchronous: a pipe write is asynchronous on macOS, and exit would cut it off.
      if (options.reply !== undefined) {
        try {
          fs.writeSync(1, options.reply + '\n');
        } catch {
          // The CLI closed our stdout: nothing left to answer.
        }
      }
      process.exit(0);
    });
}
