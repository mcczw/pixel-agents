import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { removeTempDir } from './helpers/removeTempDir.js';

let tmpBase: string;

vi.mock('os', async () => {
  const actual = await vi.importActual<typeof import('os')>('os');
  return { ...actual, homedir: () => tmpBase };
});

const cursor = await import('../src/providers/hook/cursor/cursorHookInstaller.js');
const grok = await import('../src/providers/hook/grok/grokHookInstaller.js');
const { CURSOR_HOOK_EVENTS, CURSOR_HOOKS_BACKUP_SUFFIX } =
  await import('../src/providers/hook/cursor/constants.js');
const { GROK_HOOK_EVENTS } = await import('../src/providers/hook/grok/constants.js');

function cursorHooksFile(): string {
  return path.join(tmpBase, '.cursor', 'hooks.json');
}
function readCursorHooks(): {
  version?: number;
  hooks: Record<string, Array<{ command: string }>>;
} {
  return JSON.parse(fs.readFileSync(cursorHooksFile(), 'utf-8'));
}
function writeCursorHooks(content: unknown): void {
  fs.mkdirSync(path.dirname(cursorHooksFile()), { recursive: true });
  fs.writeFileSync(
    cursorHooksFile(),
    typeof content === 'string' ? content : JSON.stringify(content, null, 2),
  );
}
function ourCursorCommand(): string {
  return `node "${path.join(tmpBase, '.pixel-agents', 'hooks', 'cursor-hook.js')}"`;
}

beforeEach(() => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-cursor-grok-'));
});

afterEach(() => {
  removeTempDir(tmpBase);
});

describe('cursorHookInstaller', () => {
  it('creates hooks.json with one entry per subscribed event', async () => {
    await cursor.installHooks();
    const file = readCursorHooks();
    expect(file.version).toBe(1);
    expect(Object.keys(file.hooks).sort()).toEqual([...CURSOR_HOOK_EVENTS].sort());
    for (const event of CURSOR_HOOK_EVENTS) {
      expect(file.hooks[event]).toEqual([{ command: ourCursorCommand(), timeout: 5 }]);
    }
    expect(cursor.areHooksInstalled()).toBe(true);
  });

  it("keeps the user's hooks and backs the file up once", async () => {
    const original = {
      version: 1,
      hooks: {
        stop: [{ command: './hooks/notify.sh' }],
        preToolUse: [{ command: './hooks/audit.sh' }],
      },
    };
    writeCursorHooks(original);
    await cursor.installHooks();
    const file = readCursorHooks();
    expect(file.hooks.stop).toEqual([
      { command: './hooks/notify.sh' },
      { command: ourCursorCommand(), timeout: 5 },
    ]);
    expect(file.hooks.preToolUse).toEqual([{ command: './hooks/audit.sh' }]);
    const backup = JSON.parse(
      fs.readFileSync(cursorHooksFile() + CURSOR_HOOKS_BACKUP_SUFFIX, 'utf-8'),
    );
    expect(backup).toEqual(original);
  });

  it('is idempotent', async () => {
    await cursor.installHooks();
    const first = fs.readFileSync(cursorHooksFile(), 'utf-8');
    await cursor.installHooks();
    expect(fs.readFileSync(cursorHooksFile(), 'utf-8')).toBe(first);
  });

  it('drops our entries from events no longer subscribed (an old permission hook)', async () => {
    writeCursorHooks({
      version: 1,
      hooks: {
        preToolUse: [{ command: ourCursorCommand() }, { command: './audit.sh' }],
        subagentStart: [{ command: ourCursorCommand() }],
      },
    });
    await cursor.installHooks();
    const file = readCursorHooks();
    expect(file.hooks.preToolUse).toEqual([{ command: './audit.sh' }]);
    expect(file.hooks.subagentStart).toBeUndefined();
  });

  it('refuses an unparseable file and leaves it untouched', async () => {
    writeCursorHooks('{ not json');
    await expect(cursor.installHooks()).rejects.toThrow(/Couldn't parse/);
    expect(fs.readFileSync(cursorHooksFile(), 'utf-8')).toBe('{ not json');
  });

  it('refuses a non-array event value', async () => {
    writeCursorHooks({ version: 1, hooks: { stop: { command: 'x' } } });
    await expect(cursor.installHooks()).rejects.toThrow(/hooks\.stop/);
  });

  it("uninstall removes only our entries and leaves the user's", async () => {
    writeCursorHooks({ version: 1, hooks: { stop: [{ command: './notify.sh' }] } });
    await cursor.installHooks();
    await cursor.uninstallHooks();
    const file = readCursorHooks();
    expect(file.hooks).toEqual({ stop: [{ command: './notify.sh' }] });
    expect(cursor.areHooksInstalled()).toBe(false);
  });

  it('does not take a lookalike command for ours', async () => {
    writeCursorHooks({
      version: 1,
      hooks: { stop: [{ command: 'node /elsewhere/not-pixel-agents/hooks/cursor-hook.js' }] },
    });
    expect(cursor.areHooksInstalled()).toBe(false);
  });
});

describe('grokHookInstaller', () => {
  it('writes its own file with every subscribed event', async () => {
    await grok.installHooks();
    const file = JSON.parse(fs.readFileSync(grok.grokHooksPath(), 'utf-8'));
    expect(path.basename(grok.grokHooksPath())).toBe('pixel-agents.json');
    expect(Object.keys(file.hooks).sort()).toEqual([...GROK_HOOK_EVENTS].sort());
    const def = file.hooks.Stop[0].hooks[0];
    expect(def).toEqual({
      type: 'command',
      command: `node "${path.join(tmpBase, '.pixel-agents', 'hooks', 'grok-hook.js')}"`,
      timeout: 5,
    });
    expect(grok.areHooksInstalled()).toBe(true);
  });

  it("never touches the user's other hook files", async () => {
    const theirs = path.join(grok.grokHooksDir(), 'mine.json');
    fs.mkdirSync(grok.grokHooksDir(), { recursive: true });
    fs.writeFileSync(theirs, '{"hooks":{}}');
    await grok.installHooks();
    await grok.uninstallHooks();
    expect(fs.readFileSync(theirs, 'utf-8')).toBe('{"hooks":{}}');
    expect(fs.existsSync(grok.grokHooksPath())).toBe(false);
  });

  it('refuses to overwrite a same-named file that is not ours', async () => {
    fs.mkdirSync(grok.grokHooksDir(), { recursive: true });
    fs.writeFileSync(grok.grokHooksPath(), '{"hooks":{"Stop":[]}}');
    await expect(grok.installHooks()).rejects.toThrow(/isn't Pixel Agents'/);
    await grok.uninstallHooks();
    expect(fs.readFileSync(grok.grokHooksPath(), 'utf-8')).toBe('{"hooks":{"Stop":[]}}');
    expect(grok.areHooksInstalled()).toBe(false);
  });

  it("runs the server's own runtime with no shell when there is no node", async () => {
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    try {
      await grok.installHooks();
    } finally {
      process.env.PATH = savedPath;
    }
    const def = JSON.parse(fs.readFileSync(grok.grokHooksPath(), 'utf-8')).hooks.Stop[0].hooks[0];
    expect(def).toEqual({
      type: 'command',
      command: process.execPath,
      args: [path.join(tmpBase, '.pixel-agents', 'hooks', 'grok-hook.js')],
      timeout: 5,
    });
    expect(grok.areHooksInstalled()).toBe(true);
    // With node back on PATH the next start rewrites the file to `node "<script>"`.
    await grok.installHooks();
    expect(
      JSON.parse(fs.readFileSync(grok.grokHooksPath(), 'utf-8')).hooks.Stop[0].hooks[0].command,
    ).toMatch(/^node "/);
  });

  it("removes a file written on Windows with the editor's runtime", async () => {
    fs.mkdirSync(grok.grokHooksDir(), { recursive: true });
    fs.writeFileSync(
      grok.grokHooksPath(),
      JSON.stringify({
        hooks: {
          Stop: [
            {
              hooks: [
                {
                  type: 'command',
                  command: 'C:\\Program Files\\cursor\\Cursor.exe',
                  args: ['C:\\Users\\Me\\.pixel-agents\\hooks\\grok-hook.js'],
                  env: { ELECTRON_RUN_AS_NODE: '1' },
                },
              ],
            },
          ],
        },
      }),
    );
    expect(grok.areHooksInstalled()).toBe(true);
    await grok.uninstallHooks();
    expect(fs.existsSync(grok.grokHooksPath())).toBe(false);
  });
});

describe('Cursor hooks without node', () => {
  it("installs the server's own runtime, and replaces it once node is on PATH", async () => {
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    try {
      await cursor.installHooks();
    } finally {
      process.env.PATH = savedPath;
    }
    const script = path.join(tmpBase, '.pixel-agents', 'hooks', 'cursor-hook.js');
    expect(readCursorHooks().hooks.stop).toEqual([
      { command: `"${process.execPath}" "${script}"`, timeout: 5 },
    ]);
    expect(cursor.areHooksInstalled()).toBe(true);
    await cursor.installHooks();
    expect(readCursorHooks().hooks.stop).toEqual([{ command: ourCursorCommand(), timeout: 5 }]);
  });

  it('takes the Windows PowerShell entries for ours, and keeps the user hooks beside them', async () => {
    const windows =
      "$env:ELECTRON_RUN_AS_NODE='1'; & 'C:\\Users\\Me\\AppData\\Local\\Programs\\cursor\\Cursor.exe' " +
      "'C:\\Users\\Me\\.pixel-agents\\hooks\\cursor-hook.js'";
    writeCursorHooks({
      version: 1,
      hooks: { stop: [{ command: './notify.ps1' }, { command: windows, timeout: 5 }] },
    });
    expect(cursor.areHooksInstalled()).toBe(true);
    await cursor.uninstallHooks();
    expect(readCursorHooks().hooks).toEqual({ stop: [{ command: './notify.ps1' }] });
  });
});
