import type { Page } from '@playwright/test';

import { expect, test } from '../../fixtures/standalone';
import {
  permissionRequest,
  preToolUseBash,
  sendHookEvent,
  sessionStartStartup,
  stop,
} from '../../helpers/hooks';
import { getOverlayByAgentId } from '../../helpers/office';
import { setSettings } from '../../helpers/webview';

/**
 * The approvals desk in the bundled office: agents waiting on the user line up in front of
 * the user's own character, close up when one is answered, and rest in the Lounge once
 * done; and a click on one in line asks the host for its session.
 */

type Seen = { id: number; col: number; row: number };

const characters = (page: Page): Promise<Seen[]> =>
  page.evaluate(() => window.__pixelAgentsTestHooks!.getCharacters!());

const areaOf = (page: Page, id: number): Promise<string | null> =>
  page.evaluate((agent) => {
    const hooks = window.__pixelAgentsTestHooks!;
    const ch = hooks.getCharacters!().find((c) => c.id === agent);
    const tile = hooks.getAreaTiles!().find((t) => t.col === ch?.col && t.row === ch?.row);
    return tile?.label ?? null;
  }, id);

/** The agents in the Approvals room, nearest the desk first. */
async function line(page: Page, ids: number[]): Promise<number[]> {
  const there: Seen[] = [];
  for (const ch of await characters(page)) {
    if (ids.includes(ch.id) && (await areaOf(page, ch.id)) === 'Approvals') there.push(ch);
  }
  return there.sort((a, b) => a.row - b.row).map((c) => c.id);
}

test.describe('Standalone / Approvals desk', () => {
  test('agents line up for the user, close up, rest in the Lounge, and a click asks for the session @area:standalone', async ({
    page,
    standalone,
  }) => {
    test.setTimeout(120_000);
    await setSettings(page, { labelsAtRest: true, watchAllSessions: true });
    const hooks = standalone.hookServerConfig;
    const ids = [1, 2, 3];
    const session = (n: number) => `0000000${n}-1111-4222-8333-444444444444`;
    for (const n of ids) {
      await sendHookEvent(hooks, sessionStartStartup(session(n), standalone.workspaceDir));
      await sendHookEvent(hooks, preToolUseBash(session(n), `echo ${n}`));
      await expect
        .poll(async () => (await characters(page)).some((c) => c.id === n), { timeout: 15_000 })
        .toBe(true);
    }

    for (const n of [2, 3, 1]) {
      await sendHookEvent(hooks, permissionRequest(session(n)));
      await page.waitForTimeout(300);
    }
    await expect.poll(() => line(page, ids), { timeout: 30_000 }).toEqual([2, 3, 1]);
    // Each says what it waits for beside it, clear of the ones ahead.
    await expect
      .poll(
        async () => {
          const boxes = [];
          for (const id of [2, 3, 1]) {
            const label = getOverlayByAgentId(page, id).locator(':scope > div');
            await expect(label).toContainText('Needs approval');
            boxes.push((await label.boundingBox())!);
          }
          return boxes.slice(1).every((box, i) => box.y >= boxes[i].y + boxes[i].height);
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    // The one in the middle is answered and carries on; the one behind it closes up.
    await sendHookEvent(hooks, preToolUseBash(session(3), 'echo again'));
    await expect.poll(() => line(page, ids), { timeout: 30_000 }).toEqual([2, 1]);

    // A session in a terminal this office does not run: the click says so, and names it.
    const spot = (await characters(page)).find((c) => c.id === 2)!;
    const at = await page.evaluate(
      ({ col, row }) => window.__pixelAgentsTestHooks!.getTileCenter!(col, row),
      spot,
    );
    const canvas = (await page.locator('canvas').first().boundingBox())!;
    await page.mouse.click(canvas.x + at!.x, canvas.y + at!.y);
    await expect(getOverlayByAgentId(page, 2)).toBeVisible();
    await expect(page.locator('[data-testid="message-dialog"][data-from="2"]')).toContainText(
      "can't be opened from here",
    );

    // Its turn over, an agent leaves for the Lounge.
    await sendHookEvent(hooks, stop(session(3)));
    await expect.poll(() => areaOf(page, 3), { timeout: 30_000 }).toBe('Lounge');
    await sendHookEvent(hooks, preToolUseBash(session(3), 'echo next turn'));
    await expect.poll(() => areaOf(page, 3), { timeout: 30_000 }).not.toBe('Lounge');
  });
});
