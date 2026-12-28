import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PolledSessionEvent, PollingProvider } from '../../core/src/provider.js';
import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { isInsideFolder } from '../src/pathKey.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { removeTempDir } from './helpers/removeTempDir.js';

/** A stand-in for a Cloud Agents provider: hands out queued rounds. */
function fakeCloudProvider(rounds: Array<PolledSessionEvent[] | Error>): PollingProvider {
  return {
    kind: 'polling',
    id: 'cursor-cloud',
    displayName: 'Cloud agent',
    protocolVersion: 1,
    intervalMs: 60_000,
    poll: vi.fn(async () => {
      const next = rounds.shift() ?? [];
      if (next instanceof Error) throw next;
      return next;
    }),
    formatToolStatus: (toolName) => `Using ${toolName}`,
    readingTools: new Set(),
  };
}

describe('AgentRuntime.addPollingProvider', () => {
  let dir: string;
  let store: AgentStateStore;
  let runtime: AgentRuntime;

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-polling-')));
    store = new AgentStateStore();
    runtime = new AgentRuntime(store, claudeProvider);
    runtime.setHooksOnlySessionHost({ isOwnFolder: (cwd) => isInsideFolder(dir, cwd) });
  });

  afterEach(() => {
    runtime.dispose();
    removeTempDir(dir);
  });

  it('shows a polled session like a hooks-only one, then removes it at its end', async () => {
    const provider = fakeCloudProvider([
      [
        {
          sessionId: 'bc-1',
          event: { kind: 'toolActivity', toolId: 'bc-1-t1', toolName: 'Shell' },
          where: { cwd: path.join(dir, 'web') },
        },
        { sessionId: 'bc-1', event: { kind: 'turnEnd' } },
      ],
      [{ sessionId: 'bc-1', event: { kind: 'sessionEnd', reason: 'finished' } }],
    ]);
    const handle = runtime.addPollingProvider(provider);

    await handle.pollNow();
    expect([...store.values()]).toEqual([
      expect.objectContaining({
        providerId: 'cursor-cloud',
        nickname: 'Cloud agent',
        hooksOnly: true,
        directoryName: 'web',
      }),
    ]);

    await handle.pollNow();
    expect(store.size).toBe(0);
  });

  it('skips a failed round and keeps polling', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const provider = fakeCloudProvider([
      new Error('401'),
      [{ sessionId: 'bc-2', event: { kind: 'turnEnd' }, where: { cwd: dir } }],
    ]);
    const handle = runtime.addPollingProvider(provider);
    await handle.pollNow();
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('Cloud agent: poll failed'),
      expect.any(Error),
    );
    await handle.pollNow();
    expect(store.size).toBe(1);
    error.mockRestore();
  });

  it('runs one round at a time and stops with the runtime', async () => {
    vi.useFakeTimers();
    try {
      const provider = fakeCloudProvider([]);
      const handle = runtime.addPollingProvider(provider);
      await Promise.all([handle.pollNow(), handle.pollNow()]);
      expect(provider.poll).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(provider.intervalMs);
      expect(provider.poll).toHaveBeenCalledTimes(2);
      runtime.stop();
      await vi.advanceTimersByTimeAsync(provider.intervalMs * 3);
      expect(provider.poll).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
