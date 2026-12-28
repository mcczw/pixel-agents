import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { Frame, Page } from '@playwright/test';

import { expect, test } from '../../fixtures/pixel-agents';
import { preToolUseBash, waitForHookServer } from '../../helpers/hooks';
import { spawnInternalAgentAndWait } from '../../helpers/internal-agent';
import { E2E_AGENT_LABEL } from '../../helpers/layout-seed';
import { arrangeNextClaudeInvocation, claudeScenario } from '../../helpers/mock-claude';
import {
  expectOverlayCount,
  expectOverlayVisibleWithTexts,
  getOverlayByTexts,
} from '../../helpers/office';
import { setSettings } from '../../helpers/webview';

/**
 * Cursor and Grok in the VS Code panel, through the REAL installed hook
 * scripts. Each agent here is a stand-in CLI: a bash script named
 * `cursor-agent` or `grok`, run in a VS Code terminal, that pipes the payloads
 * the test queues into `~/.pixel-agents/hooks/<provider>-hook.js` -- exactly
 * how the real CLI runs its hooks. So the terminal link goes through the
 * hook process's real ancestry, and the terminal tab names the agent.
 */

const NODE = process.execPath;

/** The stand-in CLI: runs each payload queued in `$HOME/queue/<name>` through
 *  the provider's hook script, in order, until the terminal closes. */
function writeStandInCli(tmpHome: string, name: 'cursor-agent' | 'grok', script: string): string {
  const bin = path.join(tmpHome, 'bin', name);
  const queue = path.join(tmpHome, 'queue', name);
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.mkdirSync(queue, { recursive: true });
  fs.writeFileSync(
    bin,
    [
      '#!/bin/bash',
      `echo "${name} (stand-in): running its hooks for the test"`,
      'while true; do',
      `  for f in $(ls "${queue}" 2>/dev/null | sort); do`,
      `    p="${queue}/$f"`,
      '    case "$f" in',
      // grok runs Claude Code's hooks too; that copy must stand down.
      `      *.claude.json) GROK_HOOK_EVENT=post_tool_use "${NODE}" "${path.join(tmpHome, '.pixel-agents', 'hooks', 'claude-hook.js')}" < "$p" ;;`,
      `      *) ${name === 'grok' ? 'GROK_HOOK_EVENT=post_tool_use ' : ''}"${NODE}" "${script}" < "$p" ;;`,
      '    esac',
      '    echo "  hook: $f"',
      '    rm -f "$p"',
      '  done',
      '  sleep 0.2',
      'done',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  return bin;
}

let queued = 0;
function queue(tmpHome: string, name: 'cursor-agent' | 'grok', payload: object, suffix = ''): void {
  queued += 1;
  const file = path.join(
    tmpHome,
    'queue',
    name,
    `${String(queued).padStart(4, '0')}${suffix}.json`,
  );
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(payload));
  fs.renameSync(`${file}.tmp`, file);
}

/** Open a new terminal (an editor tab in the fixture) and start `command` in it. */
async function runInNewTerminal(window: Page, command: string): Promise<void> {
  const statusBox = await window.locator('.part.statusbar').boundingBox();
  if (statusBox) {
    await window.mouse.click(statusBox.x + statusBox.width / 2, statusBox.y + statusBox.height / 2);
  }
  const tabs = window.locator('.tabs-container .tab');
  const before = await tabs.count();
  await window.keyboard.press('F8');
  await expect(tabs).toHaveCount(before + 1, { timeout: 10_000 });
  const rows = window.locator('.xterm:visible .xterm-rows').last();
  await rows.filter({ hasText: /\S/ }).waitFor({ state: 'visible', timeout: 10_000 });
  const input = window.locator('.xterm:visible textarea.xterm-helper-textarea').last();
  await input.focus();
  await window.keyboard.insertText(command);
  await window.keyboard.press('Enter');
}

async function clickCard(frame: Frame, nickname: string): Promise<void> {
  await frame.getByTitle(new RegExp(`^Agent \\d+ · ${nickname}$`)).click();
}

/** The terminal on screen, by what its stand-in CLI printed. */
function shownTerminal(window: Page) {
  return window.locator('.xterm:visible .xterm-rows');
}

function cursorPayload(id: string, event: string, ws: string, extra: object = {}): object {
  return {
    conversation_id: id,
    generation_id: `${id}-g1`,
    hook_event_name: event,
    cursor_version: '2.3.0',
    workspace_roots: [ws],
    ...extra,
  };
}

function grokPayload(id: string, event: string, cwd: string, extra: object = {}): object {
  return { sessionId: id, hookEventName: event, cwd, workspaceRoot: cwd, ...extra };
}

test.describe('Cursor and Grok in VS Code', () => {
  test.use({
    seedConfig: {
      vscode: { agentLabel: E2E_AGENT_LABEL, showHostDirectories: true },
      standalone: { agentLabel: E2E_AGENT_LABEL, showHostDirectories: true },
      hooksConsent: { claude: 'granted', cursor: 'granted', grok: 'granted' },
      officeMcpConsent: 'declined',
    },
  });

  test('cursor-agent and grok link to their terminals, a Cursor chat shows without one, and grok fires one character @area:spawn', async ({
    pixelAgents,
  }) => {
    // Four agents, two stand-in CLIs and their terminals, on top of VS Code's start.
    test.setTimeout(240_000);
    const { frame, window, tmpHome, workspaceDir, mockLogFile, narrator } = pixelAgents;
    const hooksDir = path.join(tmpHome, '.pixel-agents', 'hooks');
    const cursorHook = path.join(hooksDir, 'cursor-hook.js');
    const grokHook = path.join(hooksDir, 'grok-hook.js');

    narrator.step('waiting for the Cursor and Grok hooks to be installed');
    await waitForHookServer(tmpHome);
    await expect
      .poll(
        () =>
          fs.existsSync(cursorHook) &&
          fs.existsSync(grokHook) &&
          fs.existsSync(path.join(tmpHome, '.cursor', 'hooks.json')) &&
          fs.existsSync(path.join(tmpHome, '.grok', 'hooks', 'pixel-agents.json')),
        { timeout: 20_000 },
      )
      .toBe(true);
    await setSettings(frame, { ghostHeadlessAgents: true });

    narrator.step('a Cursor desktop chat (no terminal) reads a file');
    // The app's hook runs outside any terminal: the runner's own TERM_PROGRAM
    // (tmux, an IDE) would make it read as the CLI.
    const appEnv: NodeJS.ProcessEnv = { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome };
    delete appEnv.TERM_PROGRAM;
    execFileSync(NODE, [cursorHook], {
      input: JSON.stringify(
        cursorPayload('chat-1', 'postToolUse', workspaceDir, {
          tool_name: 'Read',
          tool_use_id: 'r1',
          tool_input: { path: path.join(workspaceDir, 'index.html') },
        }),
      ),
      env: appEnv,
    });
    await expectOverlayVisibleWithTexts(frame, ['Cursor', 'Reading index.html']);
    narrator.check('the chat is in the office, labelled Cursor');

    narrator.step('Claude Code, launched from + as before, runs the tests');
    await arrangeNextClaudeInvocation(
      tmpHome,
      claudeScenario('claude beside cursor and grok')
        .at(1_000)
        .emitHook(preToolUseBash('{{sessionId}}', 'npm test') as Record<string, unknown>)
        .holdOpenFor(120_000)
        .build(),
    );
    await spawnInternalAgentAndWait(frame, tmpHome, mockLogFile);
    await expectOverlayVisibleWithTexts(frame, ['Running: npm test']);
    narrator.check('Claude Code is in the office');

    narrator.step('cursor-agent starts in a terminal and runs the build');
    const cursorCli = writeStandInCli(tmpHome, 'cursor-agent', cursorHook);
    await runInNewTerminal(window, `"${cursorCli}"`);
    queue(tmpHome, 'cursor-agent', cursorPayload('cli-1', 'sessionStart', workspaceDir));
    queue(
      tmpHome,
      'cursor-agent',
      cursorPayload('cli-1', 'postToolUse', workspaceDir, {
        tool_name: 'Shell',
        tool_use_id: 's1',
        tool_input: { command: 'npm run build' },
      }),
    );
    await expectOverlayVisibleWithTexts(frame, ['Cursor CLI', 'Running: npm run build']);
    narrator.check('cursor-agent is in the office, labelled Cursor CLI');

    narrator.step('grok starts in another terminal and edits a file');
    const grok = writeStandInCli(tmpHome, 'grok', grokHook);
    await runInNewTerminal(window, `"${grok}"`);
    queue(tmpHome, 'grok', grokPayload('grok-1', 'SessionStart', workspaceDir, { source: 'new' }));
    const edit = {
      toolName: 'edit_file',
      toolCallId: 'e1',
      toolInput: { path: path.join(workspaceDir, 'header.tsx') },
    };
    queue(tmpHome, 'grok', grokPayload('grok-1', 'PostToolUse', workspaceDir, edit));
    // grok also runs Claude Code's hooks: the same event, Claude-shaped.
    queue(
      tmpHome,
      'grok',
      {
        session_id: 'grok-1',
        hook_event_name: 'PostToolUse',
        cwd: workspaceDir,
        tool_name: 'Edit',
        tool_input: { file_path: path.join(workspaceDir, 'header.tsx') },
      },
      '.claude',
    );
    await expectOverlayVisibleWithTexts(frame, ['Grok', 'Editing header.tsx']);
    await expect.poll(() => fs.readdirSync(path.join(tmpHome, 'queue', 'grok')).length).toBe(0);
    await window.waitForTimeout(1_000);
    await expectOverlayCount(frame, 4);
    narrator.check('grok is in the office once: its Claude-hook copy stood down');

    narrator.step('clicking each card focuses its own terminal');
    await clickCard(frame, 'Cursor CLI');
    await expect(shownTerminal(window).filter({ hasText: 'cursor-agent (stand-in)' })).toHaveCount(
      1,
      {
        timeout: 10_000,
      },
    );
    await expect(shownTerminal(window).filter({ hasText: 'grok (stand-in)' })).toHaveCount(0);
    await clickCard(frame, 'Grok');
    await expect(shownTerminal(window).filter({ hasText: 'grok (stand-in)' })).toHaveCount(1, {
      timeout: 10_000,
    });
    await expect(shownTerminal(window).filter({ hasText: 'cursor-agent (stand-in)' })).toHaveCount(
      0,
    );
    await frame.getByTitle(/^Agent \d+$/).click();
    await expect(window.locator('.tabs-container .tab.active')).toContainText(/Claude Code #\d+/, {
      timeout: 10_000,
    });
    narrator.check('each card raised its own terminal: cursor-agent, grok, Claude Code');

    narrator.step('turns end: Done for cursor-agent, a question for grok');
    queue(
      tmpHome,
      'cursor-agent',
      cursorPayload('cli-1', 'stop', workspaceDir, { status: 'completed' }),
    );
    queue(
      tmpHome,
      'grok',
      grokPayload('grok-1', 'Notification', workspaceDir, {
        notificationType: 'permission_prompt',
        message: 'Allow edit_file?',
      }),
    );
    await expectOverlayVisibleWithTexts(frame, ['Grok', 'Needs approval']);
    // Done: the checkmark over cursor-agent (the only turn that ended), and its
    // label reads Idle once the checkmark fades (a resting label waits for it).
    await expect(
      frame
        .locator('[data-testid="agent-speech-bubble"][data-bubble="waiting"]')
        .or(getOverlayByTexts(frame, ['Cursor CLI', 'Idle']))
        .first(),
    ).toBeVisible({ timeout: 15_000 });
    narrator.check('Cursor CLI shows Done, Grok reads Needs approval');
    await window.waitForTimeout(2_000);
  });
});
