import { spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hookShellCommand } from '../src/providers/hook/shared/hookRuntime.js';
import { removeTempDir } from './helpers/removeTempDir.js';

const DIST = path.join(__dirname, '../../dist/hooks');
const CURSOR_HOOK = path.join(DIST, 'cursor-hook.js');
const GROK_HOOK = path.join(DIST, 'grok-hook.js');
const CLAUDE_HOOK = path.join(DIST, 'claude-hook.js');

let tmpBase: string;
let server: http.Server;
let received: Array<{ url: string; body: Record<string, unknown> }>;

function run(
  script: string,
  stdin: string,
  env: Record<string, string> = {},
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve) => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env, HOME: tmpBase, USERPROFILE: tmpBase };
    delete childEnv.GROK_HOOK_EVENT;
    const child = spawn('node', [script], {
      env: { ...childEnv, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 5000,
    });
    let stdout = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.on('close', (code) => resolve({ code, stdout }));
    child.stdin.end(stdin);
  });
}

/** Run a hook command line the way Cursor does on Linux and macOS, with no node on PATH. */
function runShell(
  command: string,
  stdin: string,
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: tmpBase, USERPROFILE: tmpBase };
    delete env.GROK_HOOK_EVENT;
    env.PATH = '/usr/bin:/bin';
    const child = spawn('/bin/sh', ['-c', command], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.on('close', (code) => resolve({ code, stdout }));
    child.stdin.end(stdin);
  });
}

/** An editor's Electron binary, when the e2e setup downloaded VS Code. */
const ELECTRON = (() => {
  const root = path.join(__dirname, '../../.vscode-test');
  try {
    const dir = fs.readdirSync(root).find((d) => d.startsWith('vscode-linux-'));
    const bin = dir && path.join(root, dir, 'code');
    return bin && fs.existsSync(bin) ? bin : undefined;
  } catch {
    return undefined;
  }
})();

beforeEach(async () => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-cg-hooks-'));
  received = [];
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      received.push({ url: req.url ?? '', body: JSON.parse(body) });
      res.writeHead(200);
      res.end('ok');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const dir = path.join(tmpBase, '.pixel-agents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'server.json'),
    JSON.stringify({ port, pid: process.pid, token: 'tok', startedAt: Date.now() }),
  );
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  removeTempDir(tmpBase);
});

/** The bundled scripts need `node esbuild.js` to have run: a loud skip otherwise. */
const itBuilt = it.skipIf(![CURSOR_HOOK, GROK_HOOK, CLAUDE_HOOK].every((f) => fs.existsSync(f)));

describe('cursor-hook.js', () => {
  itBuilt('forwards a slimmed payload with the process, and answers {}', async () => {
    const { code, stdout } = await run(
      CURSOR_HOOK,
      JSON.stringify({
        conversation_id: 'conv-1',
        hook_event_name: 'postToolUse',
        cursor_version: '2026.12.23',
        workspace_roots: ['/w'],
        tool_name: 'Write',
        tool_input: { file_path: '/w/a.html', content: 'SECRET' },
        tool_output: 'SECRET',
      }),
      { TERM_PROGRAM: 'vscode' },
    );
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('{}');
    expect(received).toHaveLength(1);
    expect(received[0].url).toBe('/api/hooks/cursor');
    const body = received[0].body;
    expect(body).toMatchObject({ session_id: 'conv-1', hook_event_name: 'postToolUse' });
    expect(JSON.stringify(body)).not.toContain('SECRET');
    const proc = body.pixel_agents_process as { ancestor_pids: number[]; term_program: string };
    expect(proc.term_program).toBe('vscode');
    expect(proc.ancestor_pids).toContain(process.pid);
  });

  itBuilt('sends nothing when grok runs it, and still answers {}', async () => {
    const { code, stdout } = await run(
      CURSOR_HOOK,
      JSON.stringify({ conversation_id: 'c', hook_event_name: 'stop' }),
      { GROK_HOOK_EVENT: 'Stop' },
    );
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('{}');
    expect(received).toHaveLength(0);
  });

  itBuilt('answers {} even on bad input', async () => {
    const { code, stdout } = await run(CURSOR_HOOK, 'not json');
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('{}');
    expect(received).toHaveLength(0);
  });

  itBuilt('forwards a payload behind a UTF-8 byte order mark (Cursor on Windows)', async () => {
    const { code } = await run(
      CURSOR_HOOK,
      '\uFEFF' + JSON.stringify({ conversation_id: 'bom-1', hook_event_name: 'stop' }),
    );
    expect(code).toBe(0);
    expect(received.map((r) => r.body.session_id)).toEqual(['bom-1']);
  });

  itBuilt('runs from the installed command with no node on PATH', async () => {
    const command = hookShellCommand(
      CURSOR_HOOK,
      { kind: 'program', path: process.execPath, electron: false },
      'linux',
    );
    const { code, stdout } = await runShell(
      command,
      JSON.stringify({ conversation_id: 'np-1', hook_event_name: 'stop' }),
    );
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('{}');
    expect(received.map((r) => r.body.session_id)).toEqual(['np-1']);
  });

  it.skipIf(!fs.existsSync(CURSOR_HOOK) || !ELECTRON)(
    "runs under an editor's Electron binary as Node (ELECTRON_RUN_AS_NODE)",
    async () => {
      const command = hookShellCommand(
        CURSOR_HOOK,
        { kind: 'program', path: ELECTRON as string, electron: true },
        'linux',
      );
      const { code, stdout } = await runShell(
        command,
        '\uFEFF' + JSON.stringify({ conversation_id: 'el-1', hook_event_name: 'stop' }),
      );
      expect(code).toBe(0);
      expect(stdout.trim()).toBe('{}');
      expect(received.map((r) => r.body.session_id)).toEqual(['el-1']);
    },
    20_000,
  );
});

describe('grok-hook.js', () => {
  itBuilt('forwards with canonical ids and prints nothing', async () => {
    const { code, stdout } = await run(
      GROK_HOOK,
      JSON.stringify({ hookEventName: 'Stop', sessionId: 'g-1', cwd: '/w' }),
      { GROK_HOOK_EVENT: 'Stop' },
    );
    expect(code).toBe(0);
    expect(stdout).toBe('');
    expect(received).toHaveLength(1);
    expect(received[0].url).toBe('/api/hooks/grok');
    expect(received[0].body).toMatchObject({ session_id: 'g-1', hook_event_name: 'Stop' });
  });
});

describe('claude-hook.js run on behalf of another CLI', () => {
  itBuilt('sends nothing for a Cursor payload', async () => {
    await run(
      CLAUDE_HOOK,
      JSON.stringify({ session_id: 'c', hook_event_name: 'Stop', cursor_version: '1.0.0' }),
    );
    expect(received).toHaveLength(0);
  });

  itBuilt('sends nothing when grok runs it', async () => {
    await run(CLAUDE_HOOK, JSON.stringify({ session_id: 'g', hook_event_name: 'Stop' }), {
      GROK_HOOK_EVENT: 'Stop',
    });
    expect(received).toHaveLength(0);
  });

  itBuilt('still forwards Claude Code itself', async () => {
    await run(CLAUDE_HOOK, JSON.stringify({ session_id: 'cc', hook_event_name: 'Stop' }));
    expect(received).toHaveLength(1);
    expect(received[0].url).toBe('/api/hooks/claude');
  });
});
