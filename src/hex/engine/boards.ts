import type { Facing, Hex, HexBoardDef, HexTileDef } from './types';
import { FACINGS, FACING_VECTORS, rotate, step } from './hex';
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

/** Same six south-edge spawns on every starter slab, so seat counts match. */
const SPAWN_COLS = [5, 6, 3, 8, 1, 10];

/**
 * "Ant Trails" — belts and turning. Three army-ant columns cut across the
 * straight lines between the flags: a long diagonal trail between the spawns
 * and flag 1, an express column across the top between flags 1 and 2, and a
 * short column on the east side. A gear sits where each long trail lets go.
 */
function antTrails(): HexBoardDef {
  const board = emptySlab('Ant Trails', 12, 10);
  const put = (col: number, row: number, tile: HexTileDef) => setTile(board, slabHex(col, row), tile);
  const wall = (col: number, row: number, side: Facing) =>
    board.walls.push({ ...slabHex(col, row), side });

  SPAWN_COLS.forEach((col, i) => put(col, 9, { kind: 'spawn', n: i + 1 }));

  put(2, 2, { kind: 'checkpoint', n: 1 });
  put(10, 3, { kind: 'checkpoint', n: 2 });
  put(4, 7, { kind: 'checkpoint', n: 3 });

  // The long trail: one straight hex line running south-east (facing 2).
  for (const [col, row] of [[1, 3], [2, 4], [3, 4], [4, 5], [5, 5], [6, 6], [7, 6]]) {
    put(col, row, { kind: 'conveyor', dir: 2, express: false });
  }
  put(8, 7, { kind: 'gear', cw: false });

  // The express column: south down the middle of the top half.
  for (const row of [0, 1, 2, 3]) put(6, row, { kind: 'conveyor', dir: 3, express: true });
  put(6, 4, { kind: 'gear', cw: true });

  // The short column on the east side, north towards flag 2.
  for (const row of [7, 6, 5]) put(10, row, { kind: 'conveyor', dir: 0, express: false });

  put(4, 1, { kind: 'pit' });
  put(8, 4, { kind: 'pit' });

  put(0, 6, { kind: 'wrench' });
  put(11, 1, { kind: 'wrench' });

  wall(2, 2, 3);
  wall(9, 3, 0);
  wall(4, 7, 1);
  wall(7, 8, 0);

  return board;
}

/**
 * "Millpond" — everything that moves you or hurts you. A stream runs
 * south-east from the north-west corner into a pond with a whirlpool at its
 * heart; flag 1 is across the stream, flag 2 beyond a narrow bank worked by
 * two pushers, and flag 3 sits in the crossfire of two Magic Missile
 * emitters. A portal pair skips the first stream crossing.
 */
function millpond(): HexBoardDef {
  const board = emptySlab('Millpond', 12, 10);
  const put = (col: number, row: number, tile: HexTileDef) => setTile(board, slabHex(col, row), tile);
  const wall = (col: number, row: number, side: Facing) =>
    board.walls.push({ ...slabHex(col, row), side });

  SPAWN_COLS.forEach((col, i) => put(col, 9, { kind: 'spawn', n: i + 1 }));

  put(3, 1, { kind: 'checkpoint', n: 1 });
  put(10, 2, { kind: 'checkpoint', n: 2 });
  put(10, 7, { kind: 'checkpoint', n: 3 });

  // The stream: one straight hex line, current running south-east (facing 2).
  for (const [col, row] of [[0, 2], [1, 2], [2, 3], [3, 3], [4, 4], [5, 4], [6, 5]]) {
    put(col, row, { kind: 'water', current: 2 });
  }
  // The pond it empties into: still water around a whirlpool.
  for (const [col, row] of [[7, 5], [7, 4], [8, 4], [9, 4], [9, 5], [8, 6]]) {
    put(col, row, { kind: 'water' });
  }
  put(8, 5, { kind: 'whirlpool', cw: true });

  // The narrow bank north of the pond: pits behind it leave one hex of dry
  // land (and a gap along the north edge), and pushers shove into the water.
  put(8, 1, { kind: 'pit' });
  put(8, 2, { kind: 'pit' });
  board.pushers = [
    { pos: slabHex(7, 3), facing: 3, registers: [2, 4] },
    { pos: slabHex(8, 3), facing: 3, registers: [1, 3, 5] },
  ];

  // Magic Missiles crossing on flag 3. The wall behind the flag stops the
  // southbound beam short of spawn 6.
  board.lasers = [
    { pos: slabHex(10, 5), facing: 3, strength: 1 },
    { pos: slabHex(7, 8), facing: 1, strength: 1 },
  ];
  wall(10, 7, 3);

  put(1, 6, { kind: 'portal', color: 'purple' });
  put(6, 1, { kind: 'portal', color: 'purple' });

  put(2, 7, { kind: 'pit' });
  put(5, 2, { kind: 'pit' });

  put(5, 7, { kind: 'wrench' });
  put(11, 4, { kind: 'wrench' });

  wall(3, 1, 3);
  wall(4, 6, 0);

  return board;
}

/** Sides of the garden with an open gate: north, south-east, south-west. */
const GARDEN_GATES: readonly Facing[] = [0, 2, 4];

/**
 * "Hedge Garden" — the showcase. The last flag stands in a walled garden at
 * the middle of the course, and a ring of army ants marches round and round
 * its hedge: ride the ring to a gate, or get carried past it. Two straight
 * lanes lead in, a Trapdoor Spider sits on each, and the south gate is a
 * stile you can only leave by. Flag 1 has a hedge at its back in the west; flag 2
 * is across a stream in the east. Tall hedges split the start into lanes.
 */
function hedgeGarden(): HexBoardDef {
  const board = emptySlab('Hedge Garden', 12, 10);
  const put = (col: number, row: number, tile: HexTileDef) => setTile(board, slabHex(col, row), tile);
  const wall = (col: number, row: number, side: Facing) =>
    board.walls.push({ ...slabHex(col, row), side });

  SPAWN_COLS.forEach((col, i) => put(col, 9, { kind: 'spawn', n: i + 1 }));

  const centre = slabHex(6, 4);
  const out = (f: Facing, steps: number): Hex => ({
    q: centre.q + FACING_VECTORS[f].q * steps,
    r: centre.r + FACING_VECTORS[f].r * steps,
  });

  put(1, 2, { kind: 'checkpoint', n: 1 });
  put(11, 3, { kind: 'checkpoint', n: 2 });
  setTile(board, centre, { kind: 'checkpoint', n: 3 });

  // The ant ring, clockwise: from each corner two steps along, then turn.
  let at = out(0, 2);
  for (const dir of [2, 3, 4, 5, 0, 1] as const) {
    for (let i = 0; i < 2; i++) {
      setTile(board, at, { kind: 'conveyor', dir, express: false });
      at = step(at, dir);
    }
  }

  // The garden hedge: every outer edge of the six hexes round the flag, but
  // for a gate at the end of each lane and the stile in the south.
  for (const f of FACINGS) {
    const hex = out(f, 1);
    for (const side of [rotate(f, -1), f, rotate(f, 1)]) {
      if (side === f && GARDEN_GATES.includes(f)) continue;
      board.walls.push({ ...hex, side, ...(side === f && f === 3 ? { oneWay: 'in' as const } : {}) });
    }
  }
  setTile(board, out(4, 3), { kind: 'trapdoor', registers: [2, 4] });
  setTile(board, out(2, 3), { kind: 'trapdoor', registers: [1, 3, 5] });

  // The stream in front of flag 2, running south into still water.
  for (const row of [0, 1, 2, 3, 4]) put(10, row, { kind: 'water', current: 3 });
  put(10, 5, { kind: 'water' });

  // A hedge at flag 1's back, and the start lanes.
  wall(1, 2, 3);
  for (const row of [7, 8]) {
    for (const side of [1, 2] as const) {
      wall(3, row, side);
      wall(7, row, side);
    }
  }

  put(3, 0, { kind: 'pit' });
  put(9, 7, { kind: 'pit' });

  put(0, 6, { kind: 'wrench' });
  put(11, 7, { kind: 'wrench' });

  return board;
}

export const FIRST_MEADOW: HexBoardDef = firstMeadow();
export const ANT_TRAILS: HexBoardDef = antTrails();
export const MILLPOND: HexBoardDef = millpond();

export const HEDGE_GARDEN: HexBoardDef = hedgeGarden();

/** The first is the default course. */
export const HEX_BOARDS: readonly HexBoardDef[] = [FIRST_MEADOW, ANT_TRAILS, MILLPOND, HEDGE_GARDEN];

export type HexCourseLevel = 'easy' | 'medium' | 'hard';

/** What the course picker says about each starter course, by board name. */
export const HEX_COURSE_INFO: Readonly<Record<string, { level: HexCourseLevel; blurb: string }>> = {
  'First Meadow': { level: 'easy', blurb: 'Open grass, a few pits and walls.' },
  'Ant Trails': { level: 'medium', blurb: 'Ant columns carry you off; gears turn you.' },
  Millpond: { level: 'hard', blurb: 'A stream, a whirlpool, pushers and Magic Missiles.' },
  'Hedge Garden': { level: 'medium', blurb: 'A walled garden inside a ring of marching ants. Time the gates.' },
};
