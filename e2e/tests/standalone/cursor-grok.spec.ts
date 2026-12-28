import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { expect, test } from '../../fixtures/standalone';
import { git, initGitRepo } from '../../helpers/git';
import { type HookEventPayload, sendHookEvent, sessionStartStartup } from '../../helpers/hooks';
import { advanceIntroToChoices, readIntroClosing } from '../../helpers/intro';
import {
  expectOverlayCount,
  expectOverlayVisibleWithTexts,
  getOverlayByTexts,
} from '../../helpers/office';
import { removeTempDir } from '../../helpers/removeTempDir';
import type { RecordedServerMessage } from '../../helpers/standalone';
import { isSwitchOn, openSettings, setSettings, settingsSwitch } from '../../helpers/webview';

/** What the cursor-hook script posts for one Cursor event (snake_case, as
 *  Cursor sends it, plus the hook process's ancestry when it ran in a terminal). */
function cursorEvent(
  sessionId: string,
  event: string,
  workspace: string,
  extra: Record<string, unknown> = {},
): HookEventPayload {
  return {
    session_id: sessionId,
    conversation_id: sessionId,
    hook_event_name: event,
    cursor_version: '2.3.0',
    workspace_roots: [workspace],
    ...extra,
  };
}

/** What the grok-hook script posts for one Grok event (camelCase, as grok sends it). */
function grokEvent(
  sessionId: string,
  event: string,
  cwd: string,
  extra: Record<string, unknown> = {},
): HookEventPayload {
  return {
    session_id: sessionId,
    hook_event_name: event,
    sessionId,
    hookEventName: event,
    cwd,
    ...extra,
  };
}

async function hooksSwitchOf(page: Page, category: 'cursor' | 'grok') {
  return settingsSwitch(await openSettings(page, category), 'Instant Detection (Hooks)');
}

const fromTerminal = { pixel_agents_process: { ancestor_pids: [99999], term_program: 'xterm' } };

test.describe('Standalone / Cursor and Grok', () => {
  // A user who allowed all three: the CLI installs each provider's hooks.
  test.use({
    standaloneOptions: {
      seedConfig: { hooksConsent: { claude: 'granted', cursor: 'granted', grok: 'granted' } },
    },
  });

  test('installs report-only Cursor and Grok hooks, each with its own Settings switch @area:standalone', async ({
    page,
    standalone,
  }) => {
    const cursorHooks = path.join(standalone.tmpHome, '.cursor', 'hooks.json');
    const grokHooks = path.join(standalone.tmpHome, '.grok', 'hooks', 'pixel-agents.json');
    await expect.poll(() => fs.existsSync(cursorHooks) && fs.existsSync(grokHooks)).toBe(true);
    const cursorEvents = Object.keys(
      (JSON.parse(fs.readFileSync(cursorHooks, 'utf8')) as { hooks: object }).hooks,
    ).sort();
    expect(cursorEvents).toEqual(
      [
        'afterAgentThought',
        'postToolUse',
        'postToolUseFailure',
        'sessionEnd',
        'sessionStart',
        'stop',
      ].sort(),
    );
    const grokEvents = Object.keys(
      (JSON.parse(fs.readFileSync(grokHooks, 'utf8')) as { hooks: object }).hooks,
    );
    expect(grokEvents).not.toContain('PreToolUse');
    expect(grokEvents).not.toContain('UserPromptSubmit');

    for (const category of ['cursor', 'grok'] as const) {
      const settingsPage = await openSettings(page, category);
      const hooksSwitch = settingsSwitch(settingsPage, 'Instant Detection (Hooks)');
      await expect.poll(() => isSwitchOn(hooksSwitch)).toBe(true);
    }
    // Off removes Grok's file, and only that.
    await (await hooksSwitchOf(page, 'grok')).click();
    await expect.poll(() => fs.existsSync(grokHooks), { timeout: 15_000 }).toBe(false);
    expect(fs.existsSync(cursorHooks)).toBe(true);
  });

  test('Cursor chats, cursor-agent and Grok share the office with Claude, grouped by project @area:standalone', async ({
    page,
    standalone,
  }) => {
    await setSettings(page, {
      labelsAtRest: ['Active', 'Permission Request', 'Waiting for Input', 'Done'],
    });
    await standalone.drainMessages();
    const hooks = standalone.hookServerConfig;
    const site = path.join(standalone.workspaceDir, 'site');
    initGitRepo(site);
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-e2e-elsewhere-'));
    const worktree = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-e2e-wt-')), 'checkout');
    git(site, 'worktree', 'add', '--quiet', '-b', 'checkout-flow', worktree);

    try {
      // A Cursor desktop chat in the office's folder: shown, labelled Cursor,
      // with nothing to focus.
      await sendHookEvent(
        hooks,
        cursorEvent('cursor-chat', 'postToolUse', site, {
          tool_name: 'Read',
          tool_use_id: 'c1',
          tool_input: { path: path.join(site, 'index.html') },
        }),
        'cursor',
      );
      await expectOverlayVisibleWithTexts(page, ['Cursor', 'Reading index.html']);

      // cursor-agent in a terminal: Cursor CLI.
      await sendHookEvent(
        hooks,
        cursorEvent('cursor-cli', 'postToolUse', site, {
          ...fromTerminal,
          tool_name: 'Shell',
          tool_use_id: 'c2',
          tool_input: { command: 'npm run build' },
        }),
        'cursor',
      );
      await expectOverlayVisibleWithTexts(page, ['Cursor CLI', 'Running: npm run build']);

      // Grok in a worktree of the same repo: grouped under it, with the mark.
      await sendHookEvent(
        hooks,
        grokEvent('grok-wt', 'PostToolUse', worktree, {
          toolName: 'edit_file',
          toolCallId: 'g1',
          toolInput: { path: path.join(worktree, 'checkout.tsx') },
        }),
        'grok',
      );
      await expectOverlayVisibleWithTexts(page, ['Grok', 'Editing checkout.tsx']);
      await expect(page.locator('[data-testid="agent-overlay-worktree"]')).toHaveCount(1);

      // Grok in an unrelated folder is another office's, until Watch All Sessions.
      await sendHookEvent(hooks, grokEvent('grok-away', 'Stop', elsewhere), 'grok');
      await page.waitForTimeout(500);
      await expectOverlayCount(page, 3);
      await setSettings(page, { watchAllSessions: true });
      await sendHookEvent(hooks, grokEvent('grok-away', 'Stop', elsewhere), 'grok');
      await expectOverlayCount(page, 4);

      const created = (await standalone.drainMessages()).filter(
        (m): m is RecordedServerMessage & { nickname?: string; directoryName?: string } =>
          m.type === 'agentCreated',
      );
      expect(created.map((m) => [m.nickname, m.directoryName])).toEqual([
        ['Cursor', 'site'],
        ['Cursor CLI', 'site'],
        ['Grok', 'site'],
        ['Grok', path.basename(elsewhere)],
      ]);

      // Claude Code, as before.
      await sendHookEvent(hooks, sessionStartStartup('claude-1', standalone.workspaceDir));
      await sendHookEvent(hooks, {
        session_id: 'claude-1',
        hook_event_name: 'PreToolUse',
        tool_name: 'Grep',
        tool_input: { pattern: 'TODO' },
      });
      await expectOverlayCount(page, 5);

      // Turn ends read Done (no "waiting for input" signal from Cursor's stop);
      // a Grok question reads Waiting for input.
      await sendHookEvent(hooks, cursorEvent('cursor-cli', 'stop', site, fromTerminal), 'cursor');
      await expect(getOverlayByTexts(page, ['Cursor CLI', 'Running'])).toHaveCount(0);
      await sendHookEvent(
        hooks,
        grokEvent('grok-wt', 'Notification', worktree, {
          notificationType: 'question',
          message: 'Which checkout layout?',
        }),
        'grok',
      );
      await expectOverlayVisibleWithTexts(page, ['Grok', 'Waiting for input']);

      // The chat closes: its character leaves.
      await sendHookEvent(
        hooks,
        cursorEvent('cursor-chat', 'sessionEnd', site, { reason: 'user_close' }),
        'cursor',
      );
      await expectOverlayCount(page, 4);
    } finally {
      removeTempDir(elsewhere);
      removeTempDir(path.dirname(worktree));
    }
  });
});

test.describe('Standalone / Cursor and Grok in the first-run Intro', () => {
  // Nothing answered for any provider; the mock CLI answers the sign-in check.
  test.use({
    seedHooksConsent: false,
    standaloneOptions: { mockClaude: true, seedConfig: { hooksConsent: {} } },
  });

  test('one tour asks about all three providers, and each answer lands @area:standalone', async ({
    page,
    standalone,
  }) => {
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await advanceIntroToChoices(dialog);
    const box = (name: string) => dialog.getByRole('button', { name, exact: true });
    const claude = box('Live updates for Claude Code');
    const cursor = box('Live updates for Cursor');
    const grok = box('Live updates for Grok');
    // Each starts ticked, as Claude's box does on a first run.
    for (const b of [claude, cursor, grok]) await expect(b).toHaveAttribute('aria-pressed', 'true');
    await grok.click();
    await expect(grok).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: test.info().outputPath('intro-three-providers.png') });

    await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(dialog).toContainText("You're all set!", { timeout: 15_000 });
    await readIntroClosing(dialog);
    await dialog.getByRole('button', { name: /^(Let's Go|No, thanks)$/ }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const home = standalone.tmpHome;
    const config = () =>
      (
        JSON.parse(fs.readFileSync(path.join(home, '.pixel-agents', 'config.json'), 'utf8')) as {
          hooksConsent?: Record<string, string>;
        }
      ).hooksConsent;
    await expect
      .poll(config)
      .toMatchObject({ claude: 'granted', cursor: 'granted', grok: 'declined' });
    await expect.poll(() => fs.existsSync(path.join(home, '.cursor', 'hooks.json'))).toBe(true);
    expect(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).toContain(
      'claude-hook.js',
    );
    expect(fs.existsSync(path.join(home, '.grok', 'hooks', 'pixel-agents.json'))).toBe(false);

    // No second tour for Cursor or Grok, then or on the next open.
    await page.waitForTimeout(1_500);
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await page.waitForTimeout(1_500);
    await expect(dialog).toBeHidden();
  });
});
