import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { settingsSnapshot } from '../src/adapterSettings.js';
import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { PIXEL_AGENTS_DIR } from '../src/constants.js';
import { isInsideFolder } from '../src/pathKey.js';
import {
  CLOUD_AGENTS_API_BASE,
  type CloudAgentsFetch,
} from '../src/providers/cloudAgents/client.js';
import { eventsForRun } from '../src/providers/cloudAgents/events.js';
import { cloudAgentPageUrl, isCloudAgentId } from '../src/providers/cloudAgents/ids.js';
import {
  CLOUD_AGENTS_KEY_FILE,
  cloudAgentsKeyIsSet,
  readCloudAgentsApiKey,
  resetCloudAgentsKeyAccessForTests,
  writeCloudAgentsApiKey,
} from '../src/providers/cloudAgents/keyStore.js';
import { parseCloudRun } from '../src/providers/cloudAgents/parse.js';
import {
  clearCloudAgentPlacesForTests,
  cloudAgentPlace,
} from '../src/providers/cloudAgents/place.js';
import { cloudAgentsPoller } from '../src/providers/cloudAgents/poller.js';
import {
  CLOUD_AGENTS_MAX_SHOWN,
  selectShownCloudAgents,
  type ShownCloudAgent,
} from '../src/providers/cloudAgents/select.js';
import {
  cloudAgentsStatus,
  resetCloudAgentsStatusForTests,
} from '../src/providers/cloudAgents/status.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';

/** Made-up ids. Never a real Cursor agent or key. */
const COORD = 'bc-11111111-1111-4111-8111-111111111111';
const WORKER = 'bc-22222222-2222-4222-8222-222222222222';
const SOLO = 'bc-33333333-3333-4333-8333-333333333333';
const RUN_COORD = 'run-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RUN_WORKER = 'run-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RUN_SOLO = 'run-cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RUN_SOLO_NEXT = 'run-dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FAKE_KEY = 'test-cloud-key-not-real';
const NOW = '2026-12-29T12:00:00.000Z';

function json(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function page<T>(items: T[]) {
  return { items };
}

interface FakeWorld {
  projects?: unknown[];
  projectAgents?: Record<string, unknown[]>;
  agents?: unknown[];
  agentById?: Record<string, unknown>;
  runs?: Record<string, unknown>;
  status?: number;
  retryAfter?: string;
}

function fakeFetch(
  world: FakeWorld,
  calls: Array<{ url: string; init: RequestInit }>,
): CloudAgentsFetch {
  return async (url, init) => {
    calls.push({ url, init });
    expect(init.method).toBe('GET');
    expect(String(init.headers && (init.headers as Record<string, string>).Authorization)).toBe(
      `Bearer ${FAKE_KEY}`,
    );
    expect(url.startsWith(CLOUD_AGENTS_API_BASE)).toBe(true);
    expect(url).not.toContain(FAKE_KEY);
    if (world.status) {
      return json(
        { error: 'no' },
        world.status,
        world.retryAfter ? { 'retry-after': world.retryAfter } : undefined,
      );
    }
    const parsed = new URL(url);
    const pathName = parsed.pathname;
    if (pathName === '/v1/projects') return json(page(world.projects ?? []));
    const projectAgents = pathName.match(/^\/v1\/projects\/([^/]+)\/agents$/);
    if (projectAgents) {
      const id = decodeURIComponent(projectAgents[1]!);
      return json(page(world.projectAgents?.[id] ?? []));
    }
    if (pathName === '/v1/agents') return json(page(world.agents ?? []));
    const run = pathName.match(/^\/v1\/agents\/([^/]+)\/runs\/([^/]+)$/);
    if (run) {
      const runId = decodeURIComponent(run[2]!);
      const body = world.runs?.[runId];
      return body ? json(body) : json({ error: 'missing' }, 404);
    }
    const one = pathName.match(/^\/v1\/agents\/([^/]+)$/);
    if (one) {
      const id = decodeURIComponent(one[1]!);
      const body = world.agentById?.[id];
      return body ? json(body) : json({ error: 'missing' }, 404);
    }
    return json({ error: 'unexpected' }, 500);
  };
}

function shown(partial: Partial<ShownCloudAgent> & Pick<ShownCloudAgent, 'id'>): ShownCloudAgent {
  return {
    name: partial.id,
    status: 'ACTIVE',
    repos: [],
    projectName: 'Cloud agents',
    coordinator: false,
    working: false,
    updatedAt: NOW,
    ...partial,
  };
}

describe('cloud agents parse, select, events, links', () => {
  it('keeps a run status and drops reply text', () => {
    const parsed = parseCloudRun({
      id: RUN_SOLO,
      agentId: SOLO,
      status: 'FINISHED',
      result: 'secret reply that must never be kept',
      updatedAt: NOW,
    });
    expect(parsed).toEqual({
      id: RUN_SOLO,
      agentId: SOLO,
      status: 'FINISHED',
      updatedAt: NOW,
    });
    expect(JSON.stringify(parsed)).not.toContain('secret reply');
  });

  it('maps run statuses without guessing that the user is needed', () => {
    expect(eventsForRun(SOLO, RUN_SOLO, 'RUNNING')).toEqual([
      { kind: 'toolActivity', toolId: `cloud-${RUN_SOLO}`, toolName: 'Working' },
    ]);
    expect(eventsForRun(SOLO, RUN_SOLO, 'WAITING_FOR_BACKGROUND_WORK')).toEqual([
      { kind: 'toolActivity', toolId: `cloud-${RUN_SOLO}`, toolName: 'Working' },
    ]);
    expect(eventsForRun(SOLO, RUN_SOLO, 'FINISHED')).toEqual([{ kind: 'turnEnd' }]);
    expect(eventsForRun(SOLO, RUN_SOLO, 'ERROR')).toEqual([{ kind: 'turnEnd', outcome: 'failed' }]);
    expect(eventsForRun(SOLO, RUN_SOLO, 'EXPIRED')).toEqual([
      { kind: 'turnEnd', outcome: 'failed' },
    ]);
    expect(eventsForRun(SOLO, RUN_SOLO, 'CANCELLED')).toEqual([
      { kind: 'turnEnd', outcome: 'cancelled' },
    ]);
    for (const status of [
      'RUNNING',
      'FINISHED',
      'ERROR',
      'CANCELLED',
      'WAITING_FOR_BACKGROUND_WORK',
    ]) {
      for (const event of eventsForRun(SOLO, RUN_SOLO, status)) {
        expect(event).not.toMatchObject({ awaitingInput: true });
        expect(event.kind).not.toBe('permissionRequest');
      }
    }
  });

  it('shows working agents first, then coordinators, then the most recent, capped', () => {
    const old = '2026-12-27T12:00:00.000Z';
    const agents: ShownCloudAgent[] = [
      shown({ id: SOLO, working: false, coordinator: false, updatedAt: NOW }),
      shown({ id: WORKER, working: true, coordinator: false, updatedAt: old }),
      shown({ id: COORD, working: false, coordinator: true, updatedAt: NOW }),
    ];
    expect(selectShownCloudAgents(agents, Date.parse(NOW)).map((a) => a.id)).toEqual([
      WORKER,
      COORD,
      SOLO,
    ]);
    const many = Array.from({ length: CLOUD_AGENTS_MAX_SHOWN + 3 }, (_, i) =>
      shown({
        id: `bc-${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`,
        updatedAt: NOW,
      }),
    );
    expect(selectShownCloudAgents(many, Date.parse(NOW))).toHaveLength(CLOUD_AGENTS_MAX_SHOWN);
  });

  it('opens only a cursor.com cloud-agent page', () => {
    expect(isCloudAgentId(SOLO)).toBe(true);
    expect(cloudAgentPageUrl(SOLO)).toBe(`https://cursor.com/agents/${SOLO}`);
    expect(cloudAgentPageUrl(SOLO, `https://cursor.com/agents/${SOLO}`)).toBe(
      `https://cursor.com/agents/${SOLO}`,
    );
    expect(cloudAgentPageUrl(SOLO, 'https://evil.example/agents/' + SOLO)).toBeNull();
    expect(cloudAgentPageUrl('not-a-cloud-id')).toBeNull();
  });
});

describe('cloud agents key store', () => {
  afterEach(() => {
    resetCloudAgentsKeyAccessForTests();
    const file = path.join(os.homedir(), PIXEL_AGENTS_DIR, CLOUD_AGENTS_KEY_FILE);
    try {
      fs.unlinkSync(file);
    } catch {
      /* none */
    }
  });

  it('writes the standalone key to a 0600 file and never to config or layout', async () => {
    await writeCloudAgentsApiKey(`  ${FAKE_KEY}  `);
    expect(readCloudAgentsApiKey()).toBe(FAKE_KEY);
    expect(cloudAgentsKeyIsSet()).toBe(true);
    const file = path.join(os.homedir(), PIXEL_AGENTS_DIR, CLOUD_AGENTS_KEY_FILE);
    expect(fs.readFileSync(file, 'utf8').trim()).toBe(FAKE_KEY);
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    const config = path.join(os.homedir(), PIXEL_AGENTS_DIR, 'config.json');
    const layout = path.join(os.homedir(), PIXEL_AGENTS_DIR, 'layout.json');
    if (fs.existsSync(config)) expect(fs.readFileSync(config, 'utf8')).not.toContain(FAKE_KEY);
    if (fs.existsSync(layout)) expect(fs.readFileSync(layout, 'utf8')).not.toContain(FAKE_KEY);
    resetCloudAgentsStatusForTests();
    const snap = settingsSnapshot(undefined, { extensionVersion: 'test' });
    expect(snap.cloudAgentsKeySet).toBe(true);
    expect(snap.cloudAgentsStatus).toBe('loading');
    expect(JSON.stringify(snap)).not.toContain(FAKE_KEY);
    await writeCloudAgentsApiKey('');
    expect(cloudAgentsKeyIsSet()).toBe(false);
  });
});

describe('cloudAgentsPoller', () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  beforeEach(() => {
    calls.length = 0;
    resetCloudAgentsStatusForTests();
    clearCloudAgentPlacesForTests();
  });

  afterEach(() => {
    resetCloudAgentsStatusForTests();
    clearCloudAgentPlacesForTests();
  });

  function world(): FakeWorld {
    return {
      projects: [
        {
          id: COORD,
          name: 'Website Rebuild',
          status: 'ACTIVE',
          coordinatorAgentId: COORD,
          url: `https://cursor.com/agents/${COORD}`,
          updatedAt: NOW,
        },
      ],
      projectAgents: {
        [COORD]: [
          {
            id: WORKER,
            name: 'Fix the nav',
            status: 'ACTIVE',
            url: `https://cursor.com/agents/${WORKER}`,
            latestRunId: RUN_WORKER,
            updatedAt: NOW,
            repos: [{ url: 'https://github.com/mcczw/pixel-agents.git' }],
          },
        ],
      },
      agents: [
        {
          id: COORD,
          name: 'Maia coordinator',
          status: 'ACTIVE',
          latestRunId: RUN_COORD,
          updatedAt: NOW,
        },
        {
          id: SOLO,
          name: 'Docs pass',
          status: 'ACTIVE',
          latestRunId: RUN_SOLO,
          updatedAt: NOW,
        },
      ],
      agentById: {
        [SOLO]: {
          id: SOLO,
          name: 'Docs pass',
          status: 'ACTIVE',
          latestRunId: RUN_SOLO,
          updatedAt: NOW,
          repos: [{ url: 'https://github.com/mcczw/other.git' }],
        },
        [COORD]: {
          id: COORD,
          name: 'Maia coordinator',
          status: 'ACTIVE',
          latestRunId: RUN_COORD,
          updatedAt: NOW,
        },
      },
      runs: {
        [RUN_COORD]: {
          id: RUN_COORD,
          agentId: COORD,
          status: 'RUNNING',
          result: 'coordinator reply must be dropped',
        },
        [RUN_WORKER]: { id: RUN_WORKER, agentId: WORKER, status: 'FINISHED' },
        [RUN_SOLO]: { id: RUN_SOLO, agentId: SOLO, status: 'ERROR', result: 'solo reply' },
      },
    };
  }

  it('lists coordinators and their workers, grouped by Project, with GET only', async () => {
    const poller = cloudAgentsPoller({
      getApiKey: () => FAKE_KEY,
      fetchImpl: fakeFetch(world(), calls),
    });
    const events = await poller.poll();
    expect(cloudAgentsStatus()).toBe('connected');
    const starts = events.filter((e) => e.event.kind === 'sessionStart');
    expect(starts.map((e) => e.sessionId).sort()).toEqual([COORD, SOLO, WORKER].sort());
    expect(starts.find((e) => e.sessionId === COORD)?.where).toEqual({
      label: 'Website Rebuild',
      nickname: 'Maia coordinator',
    });
    expect(starts.find((e) => e.sessionId === WORKER)?.where).toEqual({
      label: 'Website Rebuild',
      nickname: 'Fix the nav',
    });
    expect(starts.find((e) => e.sessionId === SOLO)?.where).toEqual({
      label: 'other',
      nickname: 'Docs pass',
    });
    expect(events.some((e) => e.sessionId === COORD && e.event.kind === 'toolActivity')).toBe(true);
    expect(events.find((e) => e.sessionId === WORKER && e.event.kind === 'turnEnd')?.event).toEqual(
      {
        kind: 'turnEnd',
      },
    );
    expect(events.find((e) => e.sessionId === SOLO && e.event.kind === 'turnEnd')?.event).toEqual({
      kind: 'turnEnd',
      outcome: 'failed',
    });
    expect(JSON.stringify(events)).not.toContain('reply');
    expect(JSON.stringify(events)).not.toContain(FAKE_KEY);
    expect(calls.every((c) => c.init.method === 'GET')).toBe(true);
    expect(cloudAgentPlace(WORKER)).toEqual({
      kind: 'link',
      url: `https://cursor.com/agents/${WORKER}`,
    });
  });

  it('ends shown agents when the key is cleared, and reports a refused key', async () => {
    let key = FAKE_KEY;
    const poller = cloudAgentsPoller({
      getApiKey: () => key,
      fetchImpl: fakeFetch(world(), calls),
    });
    await poller.poll();
    key = '';
    const ended = await poller.poll();
    expect(ended.every((e) => e.event.kind === 'sessionEnd')).toBe(true);
    expect(ended).toHaveLength(3);
    expect(cloudAgentsStatus()).toBe('noKey');

    const refused = cloudAgentsPoller({
      getApiKey: () => FAKE_KEY,
      fetchImpl: fakeFetch({ status: 401 }, calls),
    });
    expect(await refused.poll()).toEqual([]);
    expect(cloudAgentsStatus()).toBe('badKey');
  });

  it('keeps a dismissed agent away until its latest run changes', async () => {
    const dismissed = new Set<string>([WORKER]);
    const data = world();
    const poller = cloudAgentsPoller({
      getApiKey: () => FAKE_KEY,
      fetchImpl: fakeFetch(data, calls),
      isDismissed: (id) => dismissed.has(id),
      clearDismissal: (id) => dismissed.delete(id),
    });
    const first = await poller.poll();
    expect(first.some((e) => e.sessionId === WORKER)).toBe(false);
    data.projectAgents![COORD] = [
      {
        id: WORKER,
        name: 'Fix the nav',
        status: 'ACTIVE',
        latestRunId: RUN_SOLO_NEXT,
        updatedAt: NOW,
        repos: [{ url: 'https://github.com/mcczw/pixel-agents.git' }],
      },
    ];
    data.runs![RUN_SOLO_NEXT] = { id: RUN_SOLO_NEXT, agentId: WORKER, status: 'RUNNING' };
    const second = await poller.poll();
    expect(dismissed.has(WORKER)).toBe(false);
    expect(second.some((e) => e.sessionId === WORKER && e.event.kind === 'sessionStart')).toBe(
      true,
    );
  });

  it('adopts cloud agents into the office without Watch All Sessions', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-cloud-')));
    const store = new AgentStateStore();
    const runtime = new AgentRuntime(store, claudeProvider, [cursorProvider]);
    runtime.setHooksOnlySessionHost({ isOwnFolder: (cwd) => isInsideFolder(dir, cwd) });
    const handle = runtime.addPollingProvider(
      cloudAgentsPoller({
        getApiKey: () => FAKE_KEY,
        fetchImpl: fakeFetch(world(), calls),
      }),
    );
    try {
      await handle.pollNow();
      const agents = [...store.values()];
      expect(agents).toHaveLength(3);
      expect(agents.find((a) => a.sessionId === COORD)).toEqual(
        expect.objectContaining({
          nickname: 'Maia coordinator',
          directoryName: 'Website Rebuild',
          providerId: 'cursor-cloud',
        }),
      );
      expect(agents.find((a) => a.sessionId === WORKER)?.directoryName).toBe('Website Rebuild');
      expect(
        store.get([...store.keys()].find((id) => store.get(id)?.sessionId === SOLO)!)?.turnOutcome,
      ).toBe('failed');
    } finally {
      runtime.dispose();
      const { removeTempDir } = await import('./helpers/removeTempDir.js');
      removeTempDir(dir);
    }
  });
});

describe('cloud agents own bc- ids when a key is set', () => {
  afterEach(() => {
    resetCloudAgentsKeyAccessForTests();
    const file = path.join(os.homedir(), PIXEL_AGENTS_DIR, CLOUD_AGENTS_KEY_FILE);
    try {
      fs.unlinkSync(file);
    } catch {
      /* none */
    }
  });

  it('drops a Cursor hook for a cloud id once the key is stored', async () => {
    await writeCloudAgentsApiKey(FAKE_KEY);
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-cloud-hook-')));
    const store = new AgentStateStore();
    const runtime = new AgentRuntime(store, claudeProvider, [cursorProvider]);
    runtime.watchAllSessions.current = true;
    runtime.setHooksOnlySessionHost({ isOwnFolder: (cwd) => isInsideFolder(dir, cwd) });
    try {
      runtime.handleHookEvent('cursor', {
        session_id: SOLO,
        hook_event_name: 'sessionStart',
        cwd: dir,
      });
      expect(store.size).toBe(0);
    } finally {
      runtime.dispose();
      const { removeTempDir } = await import('./helpers/removeTempDir.js');
      removeTempDir(dir);
    }
  });
});
