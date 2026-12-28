import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return { ...actual, homedir: () => tmpHome };
});

import { AgentStateStore } from '../src/agentStateStore.js';
import { getIntroTools } from '../src/configPersistence.js';
import {
  claudeGuideAvailable,
  recordIntroTools,
  setIntroHostApp,
  toolDetected,
} from '../src/introTools.js';
import { replayedConsentRequest } from '../src/providers/hook/consentGate.js';
import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';
import { launchIntoDirectory } from '../src/terminal/standaloneLaunches.js';
import { SELF_GUIDED, Tutorial } from '../src/tutorial/tutorial.js';
import { removeTempDir } from './helpers/removeTempDir.js';

let tmpHome: string;
let bin: string;
const savedPath = process.env.PATH;

/** Put an executable `name` on a PATH of its own. */
function installFake(name: string): void {
  const file = path.join(bin, process.platform === 'win32' ? `${name}.CMD` : name);
  fs.writeFileSync(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-intro-tools-'));
  bin = path.join(tmpHome, 'bin');
  fs.mkdirSync(bin);
  process.env.PATH = bin;
  setIntroHostApp('');
});

afterEach(() => {
  process.env.PATH = savedPath;
  removeTempDir(tmpHome);
});

describe('toolDetected', () => {
  it('finds each tool by its CLI, and Cursor by the app this window runs in', () => {
    expect(toolDetected({ id: 'claude', isCliInstalled: () => false })).toBe(false);
    expect(toolDetected({ id: 'claude', isCliInstalled: () => true })).toBe(true);
    expect(toolDetected(cursorProvider)).toBe(false);
    expect(toolDetected({ id: 'grok' })).toBe(false);
    installFake('cursor-agent');
    installFake('grok');
    expect(toolDetected(cursorProvider)).toBe(true);
    expect(toolDetected({ id: 'grok' })).toBe(true);
    fs.rmSync(path.join(bin, process.platform === 'win32' ? 'cursor-agent.CMD' : 'cursor-agent'));
    setIntroHostApp('Cursor');
    expect(toolDetected(cursorProvider)).toBe(true);
    setIntroHostApp('Grok Build');
    expect(toolDetected(cursorProvider)).toBe(true);
    setIntroHostApp('Visual Studio Code');
    expect(toolDetected(cursorProvider)).toBe(false);
  });

  it("rides on each provider's Intro ask", () => {
    const ask = replayedConsentRequest({
      id: 'claude',
      consentDisclosure: () => ({ headline: 'h', disclosure: 'd' }),
      isCliInstalled: () => false,
    });
    expect(ask.detected).toBe(false);
  });
});

describe('claudeGuideAvailable', () => {
  it('needs Claude Code installed, and chosen where the Intro asked', () => {
    const installed = { isCliInstalled: () => true };
    expect(claudeGuideAvailable(installed)).toBe(true);
    expect(claudeGuideAvailable({ isCliInstalled: () => false })).toBe(false);
    expect(recordIntroTools({ claude: false, cursor: true, grok: false })).toBe(true);
    expect(getIntroTools()).toEqual({ claude: false, cursor: true, grok: false });
    expect(claudeGuideAvailable(installed)).toBe(false);
    recordIntroTools({ claude: true, cursor: true });
    expect(claudeGuideAvailable(installed)).toBe(true);
  });

  it('records nothing for a malformed answer', () => {
    expect(recordIntroTools({ claude: 'yes' })).toBe(false);
    expect(recordIntroTools(['claude'])).toBe(false);
    expect(recordIntroTools(null)).toBe(false);
    expect(getIntroTools()).toBeUndefined();
  });
});

function tutorial(guideAvailable: boolean) {
  const store = new AgentStateStore();
  const launch = vi.fn(async () => ({ ok: true as const, id: 7 }));
  const t = new Tutorial({
    store,
    surface: {
      where: () => ({ ok: true, directoryName: 'proj' }),
      launch,
      close: () => {},
    },
    mcpUnavailable: () => null,
    mcpGranted: () => false,
    mcp: { configFor: () => undefined, revoke: () => {} },
    preapprovedTools: () => [],
    readFacts: () => ({ characterIds: [], directoryPaths: [], agentIds: [], layout: '' }),
    guideName: () => 'Byte',
    guideAvailable: () => guideAvailable,
  });
  return { t, launch, store };
}

describe('the tutorial without a Claude Code Guide', () => {
  it('is offered without the Pixel Office MCP, and runs as the checklist alone', async () => {
    const { t, launch } = tutorial(false);
    const status = t.statusMessage();
    expect(status).toMatchObject({ available: true, selfGuided: true });
    expect(status.disclosure).not.toMatch(/Claude/);

    expect(await t.start(0)).toEqual({ ok: true });
    expect(launch).not.toHaveBeenCalled();
    const run = t.statusMessage().run;
    expect(run?.agentId).toBe(SELF_GUIDED);
    expect(run?.quests.every((q) => q.state === 'open')).toBe(true);

    // A quest the office sees done still ticks, and quitting ends the run.
    t.handleMessage({ type: 'skipTutorialQuest', questId: run!.quests[0].id }, () => {});
    expect(t.statusMessage().run?.quests[0].state).toBe('skipped');
    t.quit();
    expect(t.statusMessage().run).toBeUndefined();
  });

  it('still asks for the Pixel Office MCP where a Guide would be launched', () => {
    const { t } = tutorial(true);
    expect(t.statusMessage()).toMatchObject({ available: false });
    expect(t.statusMessage().selfGuided).toBeUndefined();
  });
});

describe('a standalone launch without Claude Code', () => {
  it('is refused in plain words before any terminal starts', async () => {
    const spawn = vi.fn();
    const outcome = await launchIntoDirectory(
      {
        store: new AgentStateStore(),
        provider: {
          ...cursorProvider,
          id: 'claude',
          displayName: 'Claude Code',
          isCliInstalled: () => false,
        },
        hostDirectories: [],
        ptyManager: { isAvailable: () => true, spawn },
        runtime: {},
      } as never,
      {},
    );
    expect(outcome).toEqual({
      ok: false,
      reason: "Claude Code isn't installed on this machine (its command isn't on PATH).",
    });
    expect(spawn).not.toHaveBeenCalled();
  });
});
