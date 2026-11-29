/**
 * Hex engine core types. Pure data; no orientation (flat-top vs pointy-top is
 * a renderer concern — the engine only knows axial coordinates and six
 * clockwise facings).
 */

/** Axial hex coordinate. */
export interface Hex {
  q: number;
  r: number;
}

/** One of the six hex sides / headings, numbered clockwise. */
export type Facing = 0 | 1 | 2 | 3 | 4 | 5;

/** H0 knows only floor and pit; H1 adds the rest of the elements. */
export type HexTileDef = { kind: 'floor' } | { kind: 'pit' };

/**
 * A wall sits on one edge of a cell and blocks crossing in both directions.
 * The edge is shared with the neighbour on that side, so either cell may own
 * the wall; lookups check both.
 */
export interface HexWallDef {
  q: number;
  r: number;
  side: Facing;
  /**
   * One-way wall: 'out' blocks only LEAVING this cell through the edge; 'in'
   * blocks only ENTERING it. Absent = two-way. Movement and line of fire
   * share the check.
   */
  oneWay?: 'in' | 'out';
}

/** Sparse board: a hex is on the board iff it has an entry in `cells`. */
export interface HexBoardDef {
  name: string;
  /** Keyed by `hexKey(pos)` = `"q,r"`. */
  cells: Record<string, HexTileDef>;
  walls: HexWallDef[];
}
