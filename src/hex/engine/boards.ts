import type { Facing, HexBoardDef, HexTileDef } from './types';
import { emptySlab, setTile, slabHex } from './board';

/**
 * "First Meadow" — the plain starter slab for the first playable: 12 × 10,
 * six spawns along the south edge, three flags, a few pits and walls and two
 * wrenches. Nothing moves; the element-rich courses come later.
 */
function firstMeadow(): HexBoardDef {
  const board = emptySlab('First Meadow', 12, 10);
  const put = (col: number, row: number, tile: HexTileDef) => setTile(board, slabHex(col, row), tile);
  const wall = (col: number, row: number, side: Facing) =>
    board.walls.push({ ...slabHex(col, row), side });

  // Spawns fan out from the middle of the south edge.
  [5, 6, 3, 8, 1, 10].forEach((col, i) => put(col, 9, { kind: 'spawn', n: i + 1 }));

  put(9, 3, { kind: 'checkpoint', n: 1 });
  put(2, 1, { kind: 'checkpoint', n: 2 });
  put(6, 5, { kind: 'checkpoint', n: 3 });

  put(4, 4, { kind: 'pit' });
  put(7, 2, { kind: 'pit' });
  put(10, 6, { kind: 'pit' });
  put(1, 6, { kind: 'pit' });

  put(0, 4, { kind: 'wrench' });
  put(11, 1, { kind: 'wrench' });

  wall(5, 6, 0);
  wall(6, 6, 0);
  wall(8, 4, 2);
  wall(3, 2, 5);
  wall(9, 7, 0);
  wall(2, 7, 0);

  return board;
}

export const FIRST_MEADOW: HexBoardDef = firstMeadow();

export const HEX_BOARDS: readonly HexBoardDef[] = [FIRST_MEADOW];
