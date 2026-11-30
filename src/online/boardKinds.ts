// Which game a saved board (a `boards` row) belongs to, and the gate every
// save, publish and createGame runs it through. Classic Drone Derby boards
// and Hedgerow Hustle courses share the Convex `boards` table; a row with no
// `gameKind` is classic. Pure, so it is unit-tested without a backend.

import { validateBoard } from '../engine';
import type { BoardDef } from '../engine';
import { validateBoard as validateHexBoard } from '../hex/engine';
import type { HexBoardDef } from '../hex/engine';

export type BoardKind = 'classic' | 'hex';

export const BOARD_NAME_MAX_LENGTH = 40;
/** The editor's biggest slab is 16×16 = 256; this leaves room and bounds the row. */
export const MAX_HEX_CELLS = 400;

export function boardKindOf(doc: { gameKind?: 'hex' }): BoardKind {
  return doc.gameKind === 'hex' ? 'hex' : 'classic';
}

/**
 * Why `board` may not be saved, published or played as a `kind` board, or
 * null when it may. Validation warnings never refuse; only errors do.
 */
export function checkSavedBoard(kind: BoardKind, board: unknown): string | null {
  if (typeof board !== 'object' || board === null) return 'That is not a board';
  const b = board as { name?: unknown };
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length === 0 || name.length > BOARD_NAME_MAX_LENGTH) {
    return `Board name must be 1–${BOARD_NAME_MAX_LENGTH} characters`;
  }

  if (kind === 'classic') {
    const def = board as BoardDef;
    // Custom flag overlays only exist on a game's own board snapshot; saved
    // classic boards print their flags as checkpoint tiles.
    if (def.flags !== undefined) return 'Saved boards cannot carry custom flags';
    const { errors } = validateBoard(def);
    return errors.length > 0 ? `Board is not playable: ${errors[0]}` : null;
  }

  // Hex: flag overlays are fine, the hex editor places them.
  const def = board as HexBoardDef;
  if (typeof def.cells !== 'object' || def.cells === null || !Array.isArray(def.walls)) {
    return 'That is not a Hedgerow Hustle course';
  }
  const cellCount = Object.keys(def.cells).length;
  if (cellCount > MAX_HEX_CELLS) {
    return `Course is too big (at most ${MAX_HEX_CELLS} hexes)`;
  }
  // Every wall and device list is scanned on each step of every turn, so a
  // padded course would slow down everyone who plays it. A real course has at
  // most six walls a hex and one of each device a hex.
  const len = (a: unknown) => (Array.isArray(a) ? a.length : 0);
  if (
    len(def.walls) > 6 * cellCount ||
    [def.lasers, def.pushers, def.crushers, def.flamers, def.flags].some((a) => len(a) > cellCount)
  ) {
    return 'Course has more walls or fixtures than hexes can hold';
  }
  const { errors } = validateHexBoard(def);
  return errors.length > 0 ? `Course is not playable: ${errors[0]}` : null;
}
