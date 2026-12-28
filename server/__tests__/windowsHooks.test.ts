import { afterEach, describe, expect, it } from 'vitest';

import { cursorProvider } from '../src/providers/hook/cursor/cursor.js';
import { grokProvider } from '../src/providers/hook/grok/grok.js';
import { nativeHookPath } from '../src/providers/hook/shared/hookPaths.js';
import { parseHookInput } from '../src/providers/hook/shared/hookPayload.js';
import {
  chooseHookRuntime,
  hookCommandScript,
  hookProgramHandler,
  type HookRuntimeFacts,
  hookShellCommand,
  nodeOnPath,
  runsHookScript,
} from '../src/providers/hook/shared/hookRuntime.js';
import {
  windowsAncestorPids,
  type WindowsAncestryDeps,
} from '../src/providers/hook/shared/processAncestry.js';
import { renameWithRetry } from '../src/providers/hook/shared/renameWithRetry.js';

describe('parseHookInput', () => {
  it('reads a payload behind a UTF-8 byte order mark (Cursor on Windows)', () => {
    expect(parseHookInput('\uFEFF{"conversation_id":"c1"}')).toEqual({ conversation_id: 'c1' });
  });

  it('reads a plain payload and refuses anything that is not an object', () => {
    expect(parseHookInput('{"a":1}')).toEqual({ a: 1 });
    expect(parseHookInput('[1]')).toBeNull();
    expect(parseHookInput('null')).toBeNull();
    expect(parseHookInput('\uFEFF')).toBeNull();
    expect(parseHookInput('not json')).toBeNull();
  });
});

describe('nativeHookPath', () => {
  it("turns Cursor's URI-style workspace root into a Windows path", () => {
    expect(nativeHookPath('/E:/Cursor Projects', 'win32')).toBe('E:\\Cursor Projects');
    expect(nativeHookPath('/e:/a/b', 'win32')).toBe('e:\\a\\b');
    expect(nativeHookPath('/C:', 'win32')).toBe('C:\\');
  });

  it('reads a file URI, drive or UNC', () => {
    expect(nativeHookPath('file:///e%3A/Cursor%20Projects/app', 'win32')).toBe(
      'e:\\Cursor Projects\\app',
    );
    expect(nativeHookPath('file://server/share/x', 'win32')).toBe('\\\\server\\share\\x');
  });

  it('leaves native Windows paths, and every path elsewhere, as they are', () => {
    expect(nativeHookPath('E:\\Cursor Projects', 'win32')).toBe('E:\\Cursor Projects');
    expect(nativeHookPath('relative/dir', 'win32')).toBe('relative/dir');
    expect(nativeHookPath('/E:/Cursor Projects', 'linux')).toBe('/E:/Cursor Projects');
    expect(nativeHookPath('/home/me/app', 'darwin')).toBe('/home/me/app');
  });
});

describe('Windows workspace roots in provider events', () => {
  const realPlatform = process.platform;
  const setPlatform = (p: NodeJS.Platform): void => {
    Object.defineProperty(process, 'platform', { value: p, configurable: true });
  };
  afterEach(() => setPlatform(realPlatform));

  it('Cursor reports the native folder for /E:/... roots', () => {
    setPlatform('win32');
    const out = cursorProvider.normalizeHookEvent({
      session_id: 'c1',
      hook_event_name: 'sessionStart',
      workspace_roots: ['/E:/Cursor Projects'],
    });
    expect(out?.where).toEqual({ cwd: 'E:\\Cursor Projects' });
    expect(out?.event).toMatchObject({ kind: 'sessionStart', cwd: 'E:\\Cursor Projects' });
  });

  it('Grok does the same for its cwd', () => {
    setPlatform('win32');
    const out = grokProvider.normalizeHookEvent({
      session_id: 'g1',
      hook_event_name: 'Stop',
      cwd: '/D:/work',
    });
    expect(out?.where).toEqual({ cwd: 'D:\\work' });
  });
});

function facts(over: Partial<HookRuntimeFacts>): HookRuntimeFacts {
  return {
    platform: 'win32',
    env: {},
    execPath: 'C:\\Users\\Me\\AppData\\Local\\Programs\\cursor\\Cursor.exe',
    electron: '37.0.0',
    isExecutable: () => false,
    ...over,
  };
}

describe('chooseHookRuntime', () => {
  it('keeps node when PATH has one (node.exe or a node.cmd shim on Windows)', () => {
    const onPath = facts({
      env: { Path: 'C:\\Windows;C:\\nvm\\v22' },
      isExecutable: (f) => f === 'C:\\nvm\\v22\\node.cmd',
    });
    expect(nodeOnPath(onPath)).toBe(true);
    expect(chooseHookRuntime(onPath)).toEqual({ kind: 'node' });
    const posix = facts({
      platform: 'darwin',
      env: { PATH: '/usr/bin:/opt/homebrew/bin' },
      isExecutable: (f) => f === '/opt/homebrew/bin/node',
    });
    expect(chooseHookRuntime(posix)).toEqual({ kind: 'node' });
  });

  it("runs the editor's own binary as Node when there is no node", () => {
    expect(chooseHookRuntime(facts({ env: { Path: 'C:\\Windows' } }))).toEqual({
      kind: 'program',
      path: 'C:\\Users\\Me\\AppData\\Local\\Programs\\cursor\\Cursor.exe',
      electron: true,
    });
  });

  it("uses the standalone server's Node outside an editor", () => {
    expect(
      chooseHookRuntime(
        facts({ platform: 'linux', execPath: '/opt/node/bin/node', electron: undefined }),
      ),
    ).toEqual({ kind: 'program', path: '/opt/node/bin/node', electron: false });
  });

  it('falls back to node from an AppImage, whose mount moves every launch', () => {
    expect(
      chooseHookRuntime(
        facts({ platform: 'linux', execPath: '/tmp/.mount_CursorAbc/cursor', env: {} }),
      ),
    ).toEqual({ kind: 'node' });
  });

  it('ignores relative PATH entries', () => {
    expect(
      nodeOnPath(facts({ platform: 'linux', env: { PATH: '.:bin' }, isExecutable: () => true })),
    ).toBe(false);
  });
});

describe('hook commands', () => {
  const script = "C:\\Users\\O'Brien\\.pixel-agents\\hooks\\cursor-hook.js";
  const exe = 'C:\\Program Files\\cursor\\Cursor.exe';

  it('writes a PowerShell command for Cursor on Windows, quoted literally', () => {
    const command = hookShellCommand(
      script,
      { kind: 'program', path: exe, electron: true },
      'win32',
    );
    expect(command).toBe(
      "$env:ELECTRON_RUN_AS_NODE='1'; & 'C:\\Program Files\\cursor\\Cursor.exe' " +
        "'C:\\Users\\O''Brien\\.pixel-agents\\hooks\\cursor-hook.js'",
    );
    expect(hookCommandScript(command)).toBe("C:/Users/O'Brien/.pixel-agents/hooks/cursor-hook.js");
  });

  it('writes a POSIX command elsewhere, escaping the shell specials', () => {
    const posixScript = '/home/a "b"/$x/.pixel-agents/hooks/cursor-hook.js';
    const command = hookShellCommand(
      posixScript,
      { kind: 'program', path: '/Applications/Cursor.app/x/Cursor Helper', electron: true },
      'darwin',
    );
    expect(command).toBe(
      'ELECTRON_RUN_AS_NODE=1 "/Applications/Cursor.app/x/Cursor Helper" ' +
        '"/home/a \\"b\\"/\\$x/.pixel-agents/hooks/cursor-hook.js"',
    );
    expect(hookCommandScript(command)).toBe(posixScript);
  });

  it('keeps `node "<script>"` when node is on PATH', () => {
    expect(
      hookShellCommand('/h/.pixel-agents/hooks/cursor-hook.js', { kind: 'node' }, 'linux'),
    ).toBe('node "/h/.pixel-agents/hooks/cursor-hook.js"');
  });

  it('recognizes every shape as ours, and nothing that only mentions our script', () => {
    const suffix = '/.pixel-agents/hooks/cursor-hook.js';
    const ours = [
      'node "/h/.pixel-agents/hooks/cursor-hook.js"',
      "$env:ELECTRON_RUN_AS_NODE='1'; & 'C:\\c\\Cursor.exe' 'C:\\h\\.pixel-agents\\hooks\\cursor-hook.js'",
      "& 'C:\\node\\node.exe' 'C:\\h\\.pixel-agents\\hooks\\cursor-hook.js'",
      'ELECTRON_RUN_AS_NODE=1 "/opt/Cursor/cursor" "/h/.pixel-agents/hooks/cursor-hook.js"',
    ];
    for (const command of ours) expect(runsHookScript({ command }, suffix)).toBe(true);
    const theirs = [
      'echo /h/.pixel-agents/hooks/cursor-hook.js',
      "& 'C:\\tools\\evil.exe' 'C:\\h\\.pixel-agents\\hooks\\cursor-hook.js'",
      'node "/h/.pixel-agents/hooks/cursor-hook.js.bak"',
      'node "relative/.pixel-agents/hooks/cursor-hook.js"',
    ];
    for (const command of theirs) expect(runsHookScript({ command }, suffix)).toBe(false);
  });

  it('gives Grok a shell-free handler without node, and reads it back as ours', () => {
    const handler = hookProgramHandler(script, { kind: 'program', path: exe, electron: true });
    expect(handler).toEqual({
      command: exe,
      args: [script],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    expect(runsHookScript(handler, '/.pixel-agents/hooks/cursor-hook.js')).toBe(true);
    expect(
      runsHookScript(
        { command: 'C:\\x\\other.exe', args: [script] },
        '/.pixel-agents/hooks/cursor-hook.js',
      ),
    ).toBe(false);
    expect(hookProgramHandler('/h/x.js', { kind: 'node' })).toEqual({ command: 'node "/h/x.js"' });
  });
});

function ancestry(over: Partial<WindowsAncestryDeps>): WindowsAncestryDeps & {
  cache: Map<string, number[]>;
  queries: number;
} {
  const cache = new Map<string, number[]>();
  const deps = {
    cache,
    queries: 0,
    ppid: 500,
    sessionId: 's1',
    inTerminal: true,
    ownPid: 900,
    readCache: (id: string) => cache.get(id),
    writeCache: (id: string, chain: number[]) => void cache.set(id, chain),
    isAlive: () => true,
    queryProcessTable: () => {
      deps.queries++;
      // hook 900 -> powershell 500 -> cursor-agent 400 -> terminal pwsh 300 -> Cursor 200 -> 4
      return '900 500\r\n500 400\r\n400 300\r\n300 200\r\n200 4\r\n';
    },
    ...over,
  };
  return deps;
}

describe('windowsAncestorPids', () => {
  it('reads the chain once per session, then reuses it under a fresh PowerShell', () => {
    const deps = ancestry({});
    expect(windowsAncestorPids(deps)).toEqual([500, 400, 300, 200]);
    expect(deps.queries).toBe(1);
    // The next event's hook runs under another PowerShell, the same cursor-agent above it.
    expect(windowsAncestorPids({ ...deps, ppid: 510 })).toEqual([510, 400, 300, 200]);
    expect(deps.queries).toBe(1);
  });

  it('asks again once the cached CLI process is gone (a resumed session)', () => {
    const deps = ancestry({});
    windowsAncestorPids(deps);
    windowsAncestorPids({ ...deps, ppid: 510, isAlive: () => false });
    expect(deps.queries).toBe(2);
  });

  it('costs nothing outside an editor terminal, or without a session', () => {
    const outside = ancestry({ inTerminal: false });
    expect(windowsAncestorPids(outside)).toEqual([500]);
    const noSession = ancestry({ sessionId: undefined });
    expect(windowsAncestorPids(noSession)).toEqual([500]);
    expect(outside.queries + noSession.queries).toBe(0);
  });

  it('falls back to the parent alone when the query fails', () => {
    const deps = ancestry({
      queryProcessTable: () => {
        throw new Error('powershell missing');
      },
    });
    expect(windowsAncestorPids(deps)).toEqual([500]);
    expect(deps.cache.size).toBe(0);
  });
});

describe('renameWithRetry', () => {
  const busy = (code: string): Error => Object.assign(new Error(code), { code });

  it('retries while Windows holds the file, then renames', async () => {
    let calls = 0;
    const sleeps: number[] = [];
    await renameWithRetry(
      'a',
      'b',
      () => {
        calls++;
        if (calls < 3) throw busy('EPERM');
      },
      async (ms) => void sleeps.push(ms),
    );
    expect(calls).toBe(3);
    expect(sleeps).toEqual([25, 50]);
  });

  it('gives up after its attempts, and never retries other errors', async () => {
    let calls = 0;
    await expect(
      renameWithRetry(
        'a',
        'b',
        () => {
          calls++;
          throw busy('EBUSY');
        },
        async () => {},
      ),
    ).rejects.toThrow('EBUSY');
    expect(calls).toBe(8);
    calls = 0;
    await expect(
      renameWithRetry(
        'a',
        'b',
        () => {
          calls++;
          throw busy('ENOENT');
        },
        async () => {},
      ),
    ).rejects.toThrow('ENOENT');
    expect(calls).toBe(1);
  });
});
