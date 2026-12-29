/**
 * The approvals desk and the Lounge in the office: agents waiting on the user line up in
 * front of the user's own character, first come first; finished ones rest in the Lounge
 * and keep their own desks. And an office without either room, or with one nobody can
 * walk to, carries on as it always did.
 */

import { beforeAll, describe, expect, test } from 'vitest';

import {
  APPROVALS_LINE_LEAVE_SEC,
  USER_CHARACTER_OFFICE_ID,
  WAITING_BUBBLE_DURATION_SEC,
} from '../src/constants.js';
import { messageDialogs } from '../src/messages/messageDialogStore.js';
import { showSessionNotOpened } from '../src/messages/sessionNotOpened.js';
import { applyAgentVisit } from '../src/office/engine/agentVisit.js';
import { OfficeState } from '../src/office/engine/officeState.js';
import type { LoadedAssetData } from '../src/office/layout/furnitureCatalog.js';
import { buildDynamicCatalog } from '../src/office/layout/furnitureCatalog.js';
import type { OfficeLayout, PlacedFurniture } from '../src/office/types.js';
import { CharacterState, Direction, TileType } from '../src/office/types.js';

type CatalogItem = LoadedAssetData['catalog'][number];

beforeAll(() => {
  const chair = (id: string, orientation: string): CatalogItem => ({
    id,
    label: 'chair',
    category: 'chairs',
    width: 16,
    height: 16,
    footprintW: 1,
    footprintH: 1,
    isDesk: false,
    orientation,
  });
  const desk: CatalogItem = {
    ...chair('DESK', 'front'),
    label: 'desk',
    category: 'desks',
    width: 48,
    footprintW: 3,
    isDesk: true,
  };
  const built = buildDynamicCatalog({
    catalog: [desk, chair('CHAIR', 'front')],
    sprites: { DESK: [['d']], CHAIR: [['c']] },
  });
  expect(built).toBeTruthy();
});

const COLS = 18;
const ROWS = 9;

/**
 * Cols 0-5: the approvals room (desk at 1-3,2, the user's chair at 2,1, the line down
 * col 2 from row 3, a tile between places). Cols 6-11: agents' chairs along row 1. Cols 12-17: the Lounge, two
 * chairs in it.
 */
function layoutOf(
  options: {
    approvals?: boolean;
    lounge?: boolean;
    desk?: boolean;
    wallOffApprovals?: boolean;
    wallOffLounge?: boolean;
    loungeChairs?: number;
    chairs?: number;
  } = {},
): OfficeLayout {
  const {
    approvals = true,
    lounge = true,
    desk = true,
    loungeChairs = 2,
    chairs = 6,
    wallOffApprovals = false,
    wallOffLounge = false,
  } = options;
  const tiles = new Array<TileType>(COLS * ROWS).fill(TileType.FLOOR_1);
  for (let row = 0; row < ROWS; row++) {
    if (wallOffApprovals) tiles[row * COLS + 5] = TileType.WALL;
    if (wallOffLounge) tiles[row * COLS + 12] = TileType.WALL;
  }
  const furniture: PlacedFurniture[] = [];
  if (desk) {
    furniture.push({ uid: 'desk', type: 'DESK', col: 1, row: 2 });
    furniture.push({ uid: 'user-chair', type: 'CHAIR', col: 2, row: 1 });
  }
  for (let i = 0; i < chairs; i++) {
    furniture.push({ uid: `s${i + 1}`, type: 'CHAIR', col: 6 + i, row: 1 });
  }
  for (let i = 0; i < loungeChairs; i++) {
    furniture.push({ uid: `l${i + 1}`, type: 'CHAIR', col: 14 + i, row: 4 });
  }
  return {
    version: 1,
    cols: COLS,
    rows: ROWS,
    tiles,
    furniture,
    areas: [
      ...(approvals ? [{ label: 'Approvals', color: 'orange' }] : []),
      ...(lounge ? [{ label: 'Lounge', color: 'gray' }] : []),
    ],
    areaTiles: tiles.map((_, i) => {
      const col = i % COLS;
      if (approvals && col <= 5) return 'Approvals';
      return lounge && col >= 12 ? 'Lounge' : null;
    }),
  };
}

function office(options: Parameters<typeof layoutOf>[0] = {}, agents = 3): OfficeState {
  const os = new OfficeState(layoutOf(options));
  for (let id = 1; id <= agents; id++) {
    os.addAgent(id, undefined, undefined, `s${id}`, true);
    os.setAgentActive(id, true);
  }
  run(os, 1);
  return os;
}

function run(os: OfficeState, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += 1 / 30) {
    os.update(1 / 30);
    each?.();
  }
}

const at = (os: OfficeState, id: number): [number, number] => {
  const ch = os.characters.get(id)!;
  return [ch.tileCol, ch.tileRow];
};
const inLounge = (os: OfficeState, id: number): boolean => at(os, id)[0] >= 12;
const home = (id: number): [number, number] => [5 + id, 1];

function finish(os: OfficeState, id: number, awaitingInput = false): void {
  os.setAgentActive(id, false);
  os.showWaitingBubble(id, awaitingInput);
}

describe("the user's own character", () => {
  test('sits at the desk facing the line, never moves, and is no agent', () => {
    const os = office({}, 1);
    const user = os.userCharacter!;
    expect(user).toMatchObject({ id: USER_CHARACTER_OFFICE_ID, tileCol: 2, tileRow: 1 });
    expect(user.dir).toBe(Direction.DOWN);
    run(os, 300);
    expect(user).toMatchObject({ tileCol: 2, tileRow: 1, state: CharacterState.TYPE });
    expect(user.bubbleType).toBeNull();
    expect([...os.characters.keys()]).toEqual([1]);
    expect(os.getCharacters()).toContain(user);
    expect(os.seats.has('user-chair')).toBe(false);
    expect(os.getCharacterAt(user.x, user.y - 4)).toBeNull();
    expect(os.userAt(user.x, user.y - 4)).toBe(true);
  });

  test("an agent sitting where the user's chair turns out to be is given another", () => {
    const os = new OfficeState(layoutOf({ approvals: false }));
    os.addAgent(1, undefined, undefined, 'user-chair', true);
    expect(os.characters.get(1)!.seatId).toBe('user-chair');
    os.rebuildFromLayout(layoutOf());
    expect(os.characters.get(1)!.seatId).toMatch(/^s/);
  });

  test('is gone with the desk or the Area', () => {
    const os = office();
    os.rebuildFromLayout(layoutOf({ approvals: false }));
    expect(os.userCharacter).toBeNull();
    os.rebuildFromLayout(layoutOf({ desk: false }));
    expect(os.userCharacter).toBeNull();
  });
});

describe('the approvals line', () => {
  test('agents waiting on the user line up first come first served, each facing ahead, bubbles up', () => {
    const os = office();
    os.showPermissionBubble(2);
    run(os, 0.2);
    expect(os.visits.standsInLine(os.characters.get(2)!)).toBe(false);
    finish(os, 3, true);
    run(os, 0.2);
    os.showPermissionBubble(1);
    run(os, 10);
    expect([at(os, 2), at(os, 3), at(os, 1)]).toEqual([
      [2, 3],
      [2, 5],
      [2, 7],
    ]);
    for (const id of [1, 2, 3]) {
      expect(os.characters.get(id)).toMatchObject({
        dir: Direction.UP,
        state: CharacterState.IDLE,
      });
    }
    run(os, 60);
    expect(os.characters.get(2)!.bubbleType).toBe('permission');
    expect(os.characters.get(1)!.bubbleType).toBe('permission');
    expect(os.characters.get(3)!.waitingAwaitingInput).toBe(true);
    expect([1, 2, 3].every((id) => os.visits.standsInLine(os.characters.get(id)!))).toBe(true);
    // Their desks stay theirs.
    expect([1, 2, 3].map((id) => os.seats.get(`s${id}`)!.assigned)).toEqual([true, true, true]);
  });

  test('one resolved from the middle walks back to its desk and those behind close up', () => {
    const os = office();
    for (const id of [1, 2, 3]) {
      os.showPermissionBubble(id);
      run(os, 0.1);
    }
    run(os, 10);
    os.clearPermissionBubble(2);
    run(os, 8);
    expect(at(os, 2)).toEqual(home(2));
    expect(os.characters.get(2)!.state).toBe(CharacterState.TYPE);
    expect([at(os, 1), at(os, 3)]).toEqual([
      [2, 3],
      [2, 5],
    ]);
  });

  test('one resolved on its way over turns round without jumping', () => {
    const os = office();
    os.showPermissionBubble(3);
    run(os, 0.8);
    os.clearPermissionBubble(3);
    let last = { x: os.characters.get(3)!.x, y: os.characters.get(3)!.y };
    run(os, 8, () => {
      const { x, y } = os.characters.get(3)!;
      expect(Math.abs(x - last.x) + Math.abs(y - last.y)).toBeLessThan(4);
      last = { x, y };
    });
    expect(at(os, 3)).toEqual(home(3));
  });

  test('a wait repeated by a reconnect keeps its place in line', () => {
    const os = office();
    for (const id of [1, 2]) {
      os.showPermissionBubble(id);
      run(os, 0.1);
    }
    run(os, 10);
    for (const id of [1, 2]) os.clearWaits(id);
    run(os, APPROVALS_LINE_LEAVE_SEC / 2);
    os.showPermissionBubble(2);
    os.showPermissionBubble(1);
    run(os, 2);
    expect([at(os, 1), at(os, 2)]).toEqual([
      [2, 3],
      [2, 5],
    ]);
  });

  test('a click does not hide what an agent in line waits for', () => {
    const os = office();
    os.showPermissionBubble(1);
    run(os, 10);
    os.dismissBubble(1);
    expect(os.characters.get(1)!.bubbleType).toBe('permission');
  });

  test('more agents than places: the rest wait at their desks and come over as places free up', () => {
    const os = office({ chairs: 6 }, 6);
    const spots = os.approvalsDesk!.line;
    os.approvalsDesk = { ...os.approvalsDesk!, line: spots.slice(0, 4) };
    for (let id = 1; id <= 6; id++) {
      os.showPermissionBubble(id);
      run(os, 0.1);
    }
    run(os, 10);
    expect([at(os, 5), at(os, 6)]).toEqual([home(5), home(6)]);
    os.clearPermissionBubble(1);
    run(os, 10);
    expect(at(os, 5)).toEqual([spots[3].col, spots[3].row]);
    expect(at(os, 6)).toEqual(home(6));
  });

  test("the user's word wins: sent to its seat, it leaves the line until its next wait", () => {
    const os = office();
    os.showPermissionBubble(1);
    run(os, 10);
    os.sendToSeat(1);
    run(os, 10);
    expect(at(os, 1)).toEqual(home(1));
    os.clearPermissionBubble(1);
    run(os, 1);
    os.showPermissionBubble(1);
    run(os, 10);
    expect(at(os, 1)).toEqual([2, 3]);
  });

  test('a sub-agent waits beside its lead, not in line', () => {
    const os = office();
    const sub = os.addSubagent(1, 'tool');
    run(os, 3);
    os.showPermissionBubble(sub);
    run(os, 10);
    expect(at(os, sub)[0]).toBeGreaterThan(5);
    expect(os.approvals.order()).toEqual([]);
  });

  test('a Visit the server sends it on waits until its answer is given', () => {
    const os = office();
    os.showPermissionBubble(1);
    run(os, 10);
    applyAgentVisit(os, {
      type: 'agentVisit',
      id: 1,
      to: { col: 9, row: 6 },
      facing: 'down',
      stay: true,
    });
    run(os, 10);
    expect(at(os, 1)).toEqual([2, 3]);
    os.clearPermissionBubble(1);
    run(os, 10);
    expect(at(os, 1)).toEqual([9, 6]);
  });

  test('no approvals desk, or none they can walk to: they wait at their desks, as before', () => {
    for (const options of [{ approvals: false }, { desk: false }, { wallOffApprovals: true }]) {
      const os = office(options);
      os.showPermissionBubble(1);
      run(os, 15);
      expect(at(os, 1), JSON.stringify(options)).toEqual(home(1));
      expect(os.characters.get(1)).toMatchObject({
        bubbleType: 'permission',
        state: CharacterState.TYPE,
      });
      os.dismissBubble(1);
      expect(os.characters.get(1)!.bubbleType).toBeNull();
    }
  });

  test('the desk removed while they stand in line sends them back; put back, they return', () => {
    const os = office();
    os.showPermissionBubble(1);
    run(os, 10);
    os.rebuildFromLayout(layoutOf({ desk: false }));
    run(os, 10);
    expect(at(os, 1)).toEqual(home(1));
    os.rebuildFromLayout(layoutOf());
    run(os, 10);
    expect(at(os, 1)).toEqual([2, 3]);
  });

  test('an agent that leaves the office leaves the line', () => {
    const os = office();
    for (const id of [1, 2]) {
      os.showPermissionBubble(id);
      run(os, 0.1);
    }
    run(os, 10);
    os.removeAgent(1);
    run(os, 6);
    expect(os.approvals.order()).toEqual([2]);
    expect(at(os, 2)).toEqual([2, 3]);
  });
});

describe('the Lounge', () => {
  test('finished agents sit there, keep their desks and stay inside the Area; the next turn takes them home', () => {
    const os = office();
    for (const id of [1, 2, 3]) finish(os, id);
    run(os, 12);
    const seated = [1, 2, 3].filter((id) => os.characters.get(id)!.state === CharacterState.TYPE);
    expect(seated).toHaveLength(2); // two chairs there; the third stands
    expect([1, 2, 3].every((id) => inLounge(os, id))).toBe(true);
    run(os, 600, () => {
      expect([1, 2, 3].every((id) => inLounge(os, id))).toBe(true);
    });
    expect([1, 2, 3].map((id) => os.characters.get(id)!.seatId)).toEqual(['s1', 's2', 's3']);
    expect(['l1', 'l2'].some((id) => os.seats.get(id)!.assigned)).toBe(false);

    os.setAgentActive(2, true);
    run(os, 10);
    expect(at(os, 2)).toEqual(home(2));
    expect(os.characters.get(2)).toMatchObject({ state: CharacterState.TYPE, dir: Direction.DOWN });
  });

  test('from the line to the Lounge, and from the Lounge to the line', () => {
    const os = office();
    finish(os, 1, true);
    run(os, 10);
    expect(at(os, 1)).toEqual([2, 3]);
    finish(os, 1);
    run(os, 15);
    expect(inLounge(os, 1)).toBe(true);
    finish(os, 1, true);
    run(os, 15);
    expect(at(os, 1)).toEqual([2, 3]);
    expect(os.characters.get(1)!.lounge).toBeUndefined();
  });

  test("an agent waiting for an answer past the bubble's time still stands in line", () => {
    const os = office();
    finish(os, 1, true);
    run(os, WAITING_BUBBLE_DURATION_SEC + 30);
    expect(at(os, 1)).toEqual([2, 3]);
  });

  test('no Lounge, or none they can walk to: they rest and wander as before', () => {
    for (const options of [{ lounge: false }, { wallOffLounge: true }]) {
      const os = office(options);
      finish(os, 1);
      let approvalsRoom = false;
      run(os, 400, () => (approvalsRoom ||= at(os, 1)[0] <= 5));
      const ch = os.characters.get(1)!;
      expect(ch.lounge).toBeUndefined();
      expect(ch.wanderCount + (ch.state === CharacterState.TYPE ? 1 : 0)).toBeGreaterThan(0);
      expect(approvalsRoom, 'the approvals room is no place to stroll').toBe(false);
      os.setAgentActive(1, true);
      run(os, 15);
      expect(at(os, 1)).toEqual(home(1));
    }
  });

  test('a Lounge without seats is still where they stand', () => {
    const os = office({ loungeChairs: 0 });
    finish(os, 1);
    run(os, 15);
    expect(inLounge(os, 1)).toBe(true);
  });

  test("a new agent's desk is a Lounge seat only when no other is free", () => {
    const os = new OfficeState(layoutOf({ chairs: 2 }));
    for (const id of [1, 2, 3]) os.addAgent(id, undefined, undefined, undefined, true);
    const seats = [1, 2, 3].map((id) => os.characters.get(id)!.seatId);
    expect(seats.slice(0, 2).sort()).toEqual(['s1', 's2']);
    expect(seats[2]).toMatch(/^l/);
  });

  test('a Lounge seat given to an agent as its desk is given up by whoever rests in it', () => {
    const os = office({ loungeChairs: 1 }, 2);
    finish(os, 1);
    run(os, 12);
    expect(os.characters.get(1)!.lounge!.seatId).toBe('l1');
    os.reassignSeat(2, 'l1');
    run(os, 12);
    expect(at(os, 2)).toEqual([14, 4]);
    expect(os.characters.get(1)!.lounge!.seatId).toBeNull();
    expect(at(os, 1)).not.toEqual([14, 4]);
  });

  test('sent to its seat by the user, a finished agent rests there before it goes anywhere', () => {
    const os = office();
    finish(os, 1);
    run(os, 12);
    os.sendToSeat(1);
    run(os, 12);
    expect(at(os, 1)).toEqual(home(1));
    expect(os.characters.get(1)!.state).toBe(CharacterState.TYPE);
  });

  test('an edit of the layout leaves those resting there where they are', () => {
    const os = office();
    finish(os, 1);
    run(os, 12);
    const before = at(os, 1);
    os.rebuildFromLayout(layoutOf({ chairs: 5 }));
    expect(at(os, 1)).toEqual(before);
    run(os, 12);
    expect(inLounge(os, 1)).toBe(true);
    os.rebuildFromLayout(layoutOf({ lounge: false }));
    os.setAgentActive(1, true);
    run(os, 12);
    expect(at(os, 1)).toEqual(home(1));
  });
});

describe('a click on an agent the user is wanted by', () => {
  /** The agent a click on `id`'s chest lands on, and whose session that brings up. */
  function clicked(os: OfficeState, id: number): number | null {
    const ch = os.characters.get(id)!;
    const hit = os.getCharacterAt(ch.x, ch.y - 8);
    return hit === null ? null : os.terminalOwnerOf(hit);
  }

  test('finds it at its desk, on its way over and in line', () => {
    const os = office();
    expect(clicked(os, 3)).toBe(3);
    os.showPermissionBubble(3);
    run(os, 0.8);
    expect(os.characters.get(3)!.state).toBe(CharacterState.WALK);
    expect(clicked(os, 3)).toBe(3);
    run(os, 10);
    expect(at(os, 3)).toEqual([2, 3]);
    expect(clicked(os, 3)).toBe(3);
  });

  test("a sub-agent's is its lead's, the lead in line or not", () => {
    const os = office({}, 1);
    const sub = os.addSubagent(1, 'task-1');
    run(os, 2);
    expect(clicked(os, sub)).toBe(1);
    os.showPermissionBubble(1);
    run(os, 10);
    expect(clicked(os, sub)).toBe(1);
  });

  test('one that could not be brought up is said once, naming the agent and its Directory', () => {
    const os = office({}, 1);
    os.characters.get(1)!.directoryName = 'web-portal';
    showSessionNotOpened(os, 1, 'It runs elsewhere.');
    showSessionNotOpened(os, 1, 'It runs elsewhere.');
    showSessionNotOpened(os, 99, 'Nobody.');
    expect(messageDialogs()).toHaveLength(1);
    expect(messageDialogs()[0]).toMatchObject({
      from: { id: 1 },
      to: [],
      text: "This session (web-portal) can't be opened from here. It runs elsewhere.",
    });
  });
});
