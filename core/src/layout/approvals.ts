/**
 * The rooms an office gives a job by naming an Area for it (CONTEXT.md): the
 * approvals desk, where agents waiting on the user line up in front of the user's own
 * character, and the Lounge, where finished agents go. Read off the layout alone — an
 * Area's label and the furniture in it — so an exported, imported, undone or older
 * layout needs no field of its own, and the server and every office agree. Pure.
 */

import { catalogEntry, type FurnitureCatalog } from './catalog.js';
import {
  APPROVALS_AREA_LABEL,
  APPROVALS_LINE_MAX,
  APPROVALS_LINE_ROOMY_MIN,
  APPROVALS_LINE_SPACING,
  LOUNGE_AREA_LABEL,
} from './constants.js';
import { layoutToSeats, walkGrid } from './layoutSerializer.js';
import { isWalkable } from './tileMap.js';
import type { OfficeLayout, PlacedFurniture, TilePos } from './types.js';
import { Direction } from './types.js';

/** A tile and the way a character stands (or sits) on it. */
export interface StandingSpot extends TilePos {
  dir: Direction;
}

/** Where the user's own character sits, and the line in front of it. */
export interface ApprovalsDesk {
  /** Behind the desk, facing the line. `seatId`: the chair there (its seat is the user's,
   *  never an agent's); null when it stands. */
  user: StandingSpot & { seatId: string | null };
  /** The line's places, the first one right in front of the desk: each beside the one
   *  before it and facing it, the first facing the user. Never empty. */
  line: StandingSpot[];
}

const key = (col: number, row: number): string => `${col},${row}`;

const isArea = (label: string | null | undefined, wanted: string): boolean =>
  label?.trim().toLowerCase() === wanted.toLowerCase();

/** The tiles (`col,row`) of the Areas called `label`, ignoring case. */
export function areaTilesNamed(layout: OfficeLayout, label: string): Set<string> {
  const tiles = new Set<string>();
  layout.areaTiles?.forEach((at, i) => {
    if (isArea(at, label)) tiles.add(key(i % layout.cols, Math.floor(i / layout.cols)));
  });
  return tiles;
}

export const approvalsTiles = (layout: OfficeLayout): Set<string> =>
  areaTilesNamed(layout, APPROVALS_AREA_LABEL);

export const loungeTiles = (layout: OfficeLayout): Set<string> =>
  areaTilesNamed(layout, LOUNGE_AREA_LABEL);

interface Step {
  dc: number;
  dr: number;
}

const STEP: Record<Direction, Step> = {
  [Direction.DOWN]: { dc: 0, dr: 1 },
  [Direction.LEFT]: { dc: -1, dr: 0 },
  [Direction.RIGHT]: { dc: 1, dr: 0 },
  [Direction.UP]: { dc: 0, dr: -1 },
};

/** Best first: a character facing down shows its face (and its crown). */
const USER_FACINGS: readonly Direction[] = [
  Direction.DOWN,
  Direction.RIGHT,
  Direction.LEFT,
  Direction.UP,
];

/** The way from one tile to the tile beside it. */
function wayTo(from: TilePos, to: TilePos): Direction {
  if (to.row < from.row) return Direction.UP;
  if (to.row > from.row) return Direction.DOWN;
  return to.col < from.col ? Direction.LEFT : Direction.RIGHT;
}

/**
 * The line from `first`, away from the desk along `away`, folding back beside itself at the
 * end of the room: at most APPROVALS_LINE_MAX places on `open` tiles, `apart` tiles from
 * one to the next.
 */
function lineFrom(
  first: TilePos,
  away: Direction,
  apart: number,
  open: (tile: TilePos) => boolean,
): TilePos[] {
  const line = [first];
  const used = new Set([key(first.col, first.row)]);
  const sides =
    STEP[away].dc === 0
      ? [STEP[Direction.RIGHT], STEP[Direction.LEFT]]
      : [STEP[Direction.DOWN], STEP[Direction.UP]];
  const reach = (from: TilePos, by: Step, tiles: number): TilePos | null => {
    let tile = from;
    for (let i = 0; i < tiles; i++) {
      tile = { col: tile.col + by.dc, row: tile.row + by.dr };
      if (!open(tile) || used.has(key(tile.col, tile.row))) return null;
    }
    return tile;
  };
  let step = STEP[away];
  let turn: Step | undefined;
  while (line.length < APPROVALS_LINE_MAX) {
    const at = line[line.length - 1];
    let next = reach(at, step, apart);
    if (!next) {
      turn ??= sides.find((side) => reach(at, side, 1));
      next = turn ? (reach(at, turn, APPROVALS_LINE_SPACING) ?? reach(at, turn, 1)) : null;
      step = { dc: -step.dc, dr: -step.dr };
    }
    if (!next) break;
    line.push(next);
    used.add(key(next.col, next.row));
  }
  return line;
}

/** The line's places. Characters are two tiles tall, so one that runs up or down leaves a
 *  tile between them (each face and bubble in view) unless the room is too short for it. */
function placesFrom(first: TilePos, away: Direction, open: (tile: TilePos) => boolean): TilePos[] {
  const close = lineFrom(first, away, 1, open);
  if (STEP[away].dr === 0) return close;
  const roomy = lineFrom(first, away, APPROVALS_LINE_SPACING, open);
  return roomy.length >= Math.min(close.length, APPROVALS_LINE_ROOMY_MIN) ? roomy : close;
}

/**
 * The office's approvals desk: a desk (furniture with `isDesk`) in the Approvals Area
 * with room behind it for the user and in front of it for the line. A desk with a chair
 * facing it wins over one the user would stand at; then the way it faces (down first),
 * the longer line, and the top-left desk. Null when the layout has none — approvals then
 * look as they do without the room.
 */
export function findApprovalsDesk(
  catalog: FurnitureCatalog,
  layout: OfficeLayout,
): ApprovalsDesk | null {
  const area = approvalsTiles(layout);
  if (area.size === 0) return null;
  const { tileMap, blockedTiles } = walkGrid(catalog, layout);
  const seats = [...layoutToSeats(catalog, layout.furniture).values()];
  const open = (tile: TilePos): boolean =>
    area.has(key(tile.col, tile.row)) && isWalkable(tile.col, tile.row, tileMap, blockedTiles);

  let best: { desk: ApprovalsDesk; score: number[] } | null = null;
  for (const item of layout.furniture) {
    const tiles = deskTiles(catalog, item);
    if (!tiles.some((t) => area.has(key(t.col, t.row)))) continue;
    USER_FACINGS.forEach((dir, facingRank) => {
      const { dc, dr } = STEP[dir];
      const onDesk = new Set(tiles.map((t) => key(t.col, t.row)));
      const edge = (by: 1 | -1): TilePos[] =>
        tiles
          .map((t) => ({ col: t.col + dc * by, row: t.row + dr * by }))
          .filter((t) => !onDesk.has(key(t.col, t.row)));
      // Behind the whole piece, back rows that can be walked behind (a desk's `backgroundTiles`)
      // and all; else on those rows, close up against it.
      const back = catalogEntry(catalog, item.type)?.backgroundTiles ?? 0;
      const near = middleFirst(edge(-1));
      const far = dir === Direction.DOWN ? near.map((t) => ({ ...t, row: t.row - back })) : near;
      const behind = [...far, ...near];
      const seat = seats.find(
        (s) =>
          s.facingDir === dir &&
          area.has(key(s.seatCol, s.seatRow)) &&
          behind.some((t) => t.col === s.seatCol && t.row === s.seatRow),
      );
      const place = seat ? { col: seat.seatCol, row: seat.seatRow } : behind.find(open);
      if (!place) return;
      const first = edge(1)
        .filter(open)
        .sort((a, b) => across(a, place, dc) - across(b, place, dc))[0];
      if (!first) return;
      const inFront = (t: TilePos): boolean =>
        (t.col - first.col) * dc + (t.row - first.row) * dr >= 0 && open(t);
      const places = placesFrom(first, dir, inFront);
      const line = places.map((tile, i) => ({
        ...tile,
        dir: i === 0 ? OPPOSITE[dir] : wayTo(tile, places[i - 1]),
      }));
      const score = [seat ? 0 : 1, facingRank, -line.length, item.row, item.col];
      if (!best || lessThan(score, best.score)) {
        best = { desk: { user: { ...place, dir, seatId: seat?.uid ?? null }, line }, score };
      }
    });
  }
  return (best as { desk: ApprovalsDesk } | null)?.desk ?? null;
}

const OPPOSITE: Record<Direction, Direction> = {
  [Direction.DOWN]: Direction.UP,
  [Direction.UP]: Direction.DOWN,
  [Direction.LEFT]: Direction.RIGHT,
  [Direction.RIGHT]: Direction.LEFT,
};

/** How far `tile` is from `place` along the desk's edge. */
const across = (tile: TilePos, place: TilePos, dc: number): number =>
  dc === 0 ? Math.abs(tile.col - place.col) : Math.abs(tile.row - place.row);

/** The tiles a desk fills, or none for a piece that is no desk. */
function deskTiles(catalog: FurnitureCatalog, item: PlacedFurniture): TilePos[] {
  const entry = catalogEntry(catalog, item.type);
  if (!entry?.isDesk) return [];
  const tiles: TilePos[] = [];
  for (let dr = entry.backgroundTiles ?? 0; dr < entry.footprintH; dr++) {
    for (let dc = 0; dc < entry.footprintW; dc++) {
      tiles.push({ col: item.col + dc, row: item.row + dr });
    }
  }
  return tiles;
}

/** An edge's tiles, the middle one first. */
function middleFirst(edge: TilePos[]): TilePos[] {
  const middle = (edge.length - 1) / 2;
  return edge
    .map((tile, i) => ({ tile, off: Math.abs(i - middle) }))
    .sort((a, b) => a.off - b.off)
    .map(({ tile }) => tile);
}

function lessThan(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}
