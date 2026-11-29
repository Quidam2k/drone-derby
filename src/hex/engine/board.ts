import { distance, hexKey, opposite, step } from './hex';
import type { Facing, Hex, HexBoardDef, HexTileDef } from './types';

/** A hex is on the board iff it has a cell. */
export function inBounds(board: HexBoardDef, pos: Hex): boolean {
  return Object.prototype.hasOwnProperty.call(board.cells, hexKey(pos));
}

export function tileAt(board: HexBoardDef, pos: Hex): HexTileDef | undefined {
  return inBounds(board, pos) ? board.cells[hexKey(pos)] : undefined;
}

/**
 * Is the edge between `from` and the adjacent hex in `facing` blocked by a
 * wall? Checks both the near cell's wall and the far cell's facing wall.
 * One-way walls only count against their blocking direction: 'out' blocks
 * leaving its own cell through the edge, 'in' blocks entering it. Line of
 * fire shares this check, so a one-way wall passes shots the same way it
 * passes racers.
 */
export function wallBlocked(board: HexBoardDef, from: Hex, facing: Facing): boolean {
  const to = step(from, facing);
  const back = opposite(facing);
  return board.walls.some(
    (w) =>
      // Wall on the near cell: crossing means LEAVING that cell through it.
      (w.q === from.q && w.r === from.r && w.side === facing && w.oneWay !== 'in') ||
      // Wall on the far cell: crossing means ENTERING that cell through it.
      (w.q === to.q && w.r === to.r && w.side === back && w.oneWay !== 'out'),
  );
}

export type FireStop = 'wall' | 'occupant' | 'edge';

export interface FireResult {
  /** Hexes the shot enters, in order; excludes the shooter's own hex. */
  path: Hex[];
  /** The occupied hex that stopped the shot, or null. */
  hit: Hex | null;
  stoppedBy: FireStop;
}

/**
 * The laser / sling primitive: walk from `from` in `facing` until a wall, the
 * first occupied hex, or the board edge. The shooter's own hex is never
 * tested. Pits are cells, so shots fly over them.
 */
export function lineOfFire(
  board: HexBoardDef,
  from: Hex,
  facing: Facing,
  occupied: (pos: Hex) => boolean,
): FireResult {
  const path: Hex[] = [];
  let cur = from;
  for (;;) {
    if (wallBlocked(board, cur, facing)) return { path, hit: null, stoppedBy: 'wall' };
    const next = step(cur, facing);
    if (!inBounds(board, next)) return { path, hit: null, stoppedBy: 'edge' };
    path.push(next);
    if (occupied(next)) return { path, hit: next, stoppedBy: 'occupant' };
    cur = next;
  }
}

/**
 * All-floor rectangular slab in odd-q offset layout: column `col`, row `row`
 * is the hex `{ q: col, r: row - floor(col / 2) }`.
 */
export function emptySlab(name: string, cols: number, rows: number): HexBoardDef {
  const cells: Record<string, HexTileDef> = {};
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      cells[hexKey({ q: col, r: row - Math.floor(col / 2) })] = { kind: 'floor' };
    }
  }
  return { name, cells, walls: [] };
}

/** All-floor big hexagon: every hex within `radius` steps of the origin. */
export function emptyHexagon(name: string, radius: number): HexBoardDef {
  const cells: Record<string, HexTileDef> = {};
  const origin = { q: 0, r: 0 };
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (distance(origin, { q, r }) <= radius) cells[hexKey({ q, r })] = { kind: 'floor' };
    }
  }
  return { name, cells, walls: [] };
}

export function setTile(board: HexBoardDef, pos: Hex, tile: HexTileDef): void {
  board.cells[hexKey(pos)] = tile;
}
