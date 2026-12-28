import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentStateStore } from '../src/agentStateStore.js';
import { recordIntroTools } from '../src/introTools.js';
import { officeLaunchChoice } from '../src/officeLaunch.js';
import { launchIntoDirectory } from '../src/terminal/standaloneLaunches.js';
import { removeTempDir } from './helpers/removeTempDir.js';

let home: string;
let bin: string;
const savedPath = process.env.PATH;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-office-launch-'));
  bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  process.env.PATH = bin;
});

afterEach(() => {
  process.env.PATH = savedPath;
  removeTempDir(home);
});

describe('officeLaunchChoice', () => {
  it('keeps launching Claude Code until the Intro records a choice', () => {
    expect(officeLaunchChoice(undefined).tool).toBe('claude');
  });

  it('launches Cursor when the Intro selected Cursor, even beside Claude', () => {
    expect(officeLaunchChoice({ cursor: true, claude: true, grok: false })).toMatchObject({
      tool: 'cursor',
      reason: 'Cursor is selected, so + launches Cursor.',
    });
  });

  it('launches Grok when Cursor is off and Grok is on', () => {
    expect(officeLaunchChoice({ cursor: false, grok: true, claude: false }).tool).toBe('grok');
  });

  it('launches Claude Code when that is the only selected tool', () => {
    expect(officeLaunchChoice({ claude: true, cursor: false, grok: false }).tool).toBe('claude');
  });
});

describe('a standalone + launch with Cursor selected and no Claude', () => {
  it('refuses in plain words when neither the Agents Window launcher nor cursor-agent is on PATH', async () => {
    expect(recordIntroTools({ cursor: true, claude: false, grok: false })).toBe(true);
    const choice = officeLaunchChoice();
    expect(choice.tool).toBe('cursor');
    const outcome = await launchIntoDirectory(
      {
        store: new AgentStateStore(),
        provider: choice.provider,
        hostDirectories: [],
        ptyManager: { isAvailable: () => true, spawn: () => undefined },
        runtime: {},
      } as never,
      {},
    );
    expect(outcome).toEqual({
      ok: false,
      reason: "Cursor isn't installed on this machine (its command isn't on PATH).",
    });
  });
});
