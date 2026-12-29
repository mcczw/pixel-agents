/** The approvals desk and the Lounge as the bundled furniture and layout make them. */

import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';

import { approvalsTiles, findApprovalsDesk, loungeTiles } from '../../core/src/layout/approvals.js';
import {
  createFurnitureCatalog,
  Direction,
  findPath,
  type FurnitureCatalog,
  isWalkable,
  layoutToSeats,
  migrateLayoutColors,
  type OfficeLayout,
  TileType,
  walkGrid,
} from '../../core/src/layout/index.js';
import { loadFurnitureAssets } from '../src/assetLoader.js';

const ASSETS_ROOT = path.resolve(__dirname, '../../webview-ui/public');

let catalog: FurnitureCatalog;
let bundled: OfficeLayout;

beforeAll(async () => {
  const loaded = await loadFurnitureAssets(ASSETS_ROOT);
  catalog = createFurnitureCatalog(loaded!.catalog)!;
  bundled = migrateLayoutColors(
    JSON.parse(
      fs.readFileSync(path.join(ASSETS_ROOT, 'assets', 'default-layout-1.json'), 'utf-8'),
    ) as OfficeLayout,
  );
});

/** An open floor, all of it the Approvals Area, with this furniture. */
function room(
  furniture: Array<[string, number, number]>,
  { cols = 9, rows = 9, label = 'Approvals' } = {},
): OfficeLayout {
  return {
    version: 1,
    cols,
    rows,
    tiles: new Array<TileType>(cols * rows).fill(TileType.FLOOR_1),
    furniture: furniture.map(([type, col, row], i) => ({ uid: `f${i}`, type, col, row })),
    areas: [{ label, color: 'teal' }],
    areaTiles: new Array<string>(cols * rows).fill(label),
  };
}

describe('the bundled layout', () => {
  it('has the desk, a chair for the user facing the line, and room for several agents', () => {
    const desk = findApprovalsDesk(catalog, bundled)!;
    expect(desk.user).toMatchObject({ dir: Direction.DOWN });
    expect(desk.user.seatId).not.toBeNull();
    expect(desk.line.length).toBeGreaterThanOrEqual(4);
    expect(desk.line[0].dir).toBe(Direction.UP);
  });

  it('every place in line and the Lounge can be walked to from every desk', () => {
    const { tileMap, blockedTiles } = walkGrid(catalog, bundled);
    const { line } = findApprovalsDesk(catalog, bundled)!;
    const approvals = approvalsTiles(bundled);
    const lounge = [...loungeTiles(bundled)]
      .map((k) => k.split(',').map(Number))
      .find(([col, row]) => isWalkable(col, row, tileMap, blockedTiles))!;
    const seats = [...layoutToSeats(catalog, bundled.furniture).values()].filter(
      (s) => !approvals.has(`${s.seatCol},${s.seatRow}`),
    );
    expect(seats.length).toBeGreaterThan(5);
    for (const { seatCol, seatRow } of seats) {
      const own = `${seatCol},${seatRow}`;
      const free = new Set([...blockedTiles].filter((t) => t !== own));
      for (const [col, row] of [...line.map((p) => [p.col, p.row]), lounge]) {
        if (`${col},${row}` === own) continue;
        expect(findPath(seatCol, seatRow, col, row, tileMap, free).length).toBeGreaterThan(0);
      }
    }
  });
});

describe('a room the user builds', () => {
  it('is known by its Area, whatever the case', () => {
    const at: Array<[string, number, number]> = [['DESK_FRONT', 3, 3]];
    expect(findApprovalsDesk(catalog, room(at, { label: ' approvals ' }))).not.toBeNull();
    expect(findApprovalsDesk(catalog, room(at, { label: 'Meeting' }))).toBeNull();
    expect(findApprovalsDesk(catalog, room([]))).toBeNull();
  });

  it('prefers the desk with a chair behind it, its line all in front', () => {
    const layout = room(
      [
        ['DESK_FRONT', 0, 1],
        ['DESK_FRONT', 5, 4],
        ['WOODEN_CHAIR_FRONT', 6, 2],
      ],
      { rows: 10 },
    );
    const desk = findApprovalsDesk(catalog, layout)!;
    expect(desk.user.seatId).not.toBeNull();
    expect(desk.line.every((p) => p.row > 5)).toBe(true);
  });

  it('uses no tile twice, and none under furniture', () => {
    const layout = room([
      ['DESK_FRONT', 3, 2],
      ['PLANT', 4, 7],
    ]);
    const { tileMap, blockedTiles } = walkGrid(catalog, layout);
    const { line } = findApprovalsDesk(catalog, layout)!;
    expect(new Set(line.map((p) => `${p.col},${p.row}`)).size).toBe(line.length);
    expect(line.every((p) => isWalkable(p.col, p.row, tileMap, blockedTiles))).toBe(true);
  });
});
