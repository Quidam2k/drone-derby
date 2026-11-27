import { describe, expect, it } from 'vitest';
import type { BoardDef } from '../types';
import { emptyBoard, setTile, spawnPos, tileAt } from '../board';
import { dockyard, provingGrounds, spinCycle } from '../boards';
import { reactorCore, shakeNBake } from '../authentic';
import { fromLayout, type LayoutSpec } from '../layout';
import * as layouts from '../layouts';
import { composeBoards, composeGrid } from '../compose';
import { MAX_COMPOSED_SIZE, validateBoard } from '../validate';
import { legacyComposeBoards } from './__fixtures__/composeLegacy';

/** A 12-wide docks-less "floor" part with two checkpoints and a hazard. */
function floorPart(): BoardDef {
  const b = emptyBoard('Floor Part', 12, 6);
  setTile(b, 3, 1, { kind: 'checkpoint', n: 1 });
  setTile(b, 8, 4, { kind: 'checkpoint', n: 2 });
  setTile(b, 6, 3, { kind: 'pit' });
  return b;
}

/** A 12-wide docks part: 2 spawns, no checkpoints. */
function docksPart(): BoardDef {
  const b = emptyBoard('Docks Part', 12, 6);
  setTile(b, 4, 5, { kind: 'spawn', n: 1 });
  setTile(b, 7, 5, { kind: 'spawn', n: 2 });
  return b;
}

describe('composeBoards', () => {
  it('offsets tiles, walls, and lasers of lower parts by the height above', () => {
    const board = composeBoards([spinCycle(), dockyard()], 'Test Stack');
    expect(board.width).toBe(12);
    expect(board.height).toBe(17);

    // Spin Cycle (top part, no offset): pit and a ring belt stay put.
    expect(tileAt(board, { x: 6, y: 4 })).toEqual({ kind: 'pit' });
    // (3,3) is the ring's NW corner — a curved section since Phase 31, and
    // compose must carry the curve through untouched.
    expect(tileAt(board, { x: 3, y: 3 })).toEqual({
      kind: 'conveyor',
      dir: 'E',
      express: false,
      curve: 'cw',
    });
    expect(board.lasers).toContainEqual({ pos: { x: 0, y: 4 }, facing: 'E', strength: 1 });

    // Dockyard (bottom part): everything shifts down by Spin Cycle's 10 rows.
    expect(spawnPos(board, 1)).toEqual({ x: 2, y: 16 });
    expect(spawnPos(board, 4)).toEqual({ x: 9, y: 16 });
    expect(board.walls).toContainEqual({ x: 3, y: 16, side: 'E' });
    expect(board.walls).toContainEqual({ x: 3, y: 12, side: 'N' });
    // Its baffle pushers ride down with their walls, facings preserved.
    expect(board.pushers).toContainEqual({
      pos: { x: 3, y: 12 },
      facing: 'S',
      registers: [1, 3, 5],
    });
    expect(board.pushers).toContainEqual({ pos: { x: 8, y: 12 }, facing: 'S', registers: [2, 4] });
  });

  it('offsets a narrower part\'s pushers east along with it', () => {
    const top = floorPart();
    const docks = docksPart();
    docks.width = 14; // widen the bottom so the 12-wide floor centres at xOff 1
    docks.tiles = docks.tiles.map((row) => [...row, { kind: 'floor' as const }, { kind: 'floor' as const }]);
    top.pushers = [{ pos: { x: 2, y: 2 }, facing: 'E', registers: [1, 3, 5] }];
    top.walls.push({ x: 2, y: 2, side: 'W' });
    const board = composeBoards([top, docks], 'Pusher Offset');
    expect(board.pushers).toContainEqual({
      pos: { x: 3, y: 2 },
      facing: 'E',
      registers: [1, 3, 5],
    });
  });

  it('centers narrower parts and pads them with floor', () => {
    // Proving Grounds is 10 wide over the 12-wide dockyard → x offset 1.
    const board = composeBoards([provingGrounds(), dockyard()], 'Padded');
    expect(board.width).toBe(12);

    // Proving Grounds' checkpoint 1 sits at (8,6) → (9,6) composed.
    expect(tileAt(board, { x: 9, y: 6 })).toEqual({ kind: 'checkpoint', n: 1 });
    // Its lasers shift east by 1 with it.
    expect(board.lasers).toContainEqual({ pos: { x: 1, y: 3 }, facing: 'E', strength: 1 });
    expect(board.walls).toContainEqual({ x: 2, y: 4, side: 'N' });
    // Pad columns are plain floor.
    expect(tileAt(board, { x: 0, y: 3 })).toEqual({ kind: 'floor' });
    expect(tileAt(board, { x: 11, y: 3 })).toEqual({ kind: 'floor' });
  });

  it('keeps spawns only from the bottommost part that has any', () => {
    const board = composeBoards([spinCycle(), dockyard()], 'Docks Win');
    // Spin Cycle's own spawn row (y=9) is stripped to floor.
    expect(tileAt(board, { x: 2, y: 9 })).toEqual({ kind: 'floor' });
    expect(tileAt(board, { x: 9, y: 9 })).toEqual({ kind: 'floor' });
    // Exactly the dockyard's 6 spawns remain (#7127).
    const spawns = board.tiles.flat().filter((t) => t.kind === 'spawn');
    expect(spawns).toHaveLength(6);

    // With no spawns below, an upper part's spawns survive instead.
    const cpBottom = emptyBoard('CP Only', 12, 6);
    setTile(cpBottom, 5, 3, { kind: 'checkpoint', n: 1 });
    const upper = composeBoards([spinCycle(), cpBottom], 'Upper Docks');
    expect(tileAt(upper, { x: 2, y: 9 })).toEqual({ kind: 'spawn', n: 1 });
  });

  it('renumbers checkpoints bottom part first, keeping internal order', () => {
    const top = floorPart(); // checkpoints 1 at (3,1), 2 at (8,4)
    const middle = floorPart(); // same layout, 6 rows lower
    const board = composeBoards([top, middle, docksPart()], 'Renumbered');

    // Middle part (bottom-most with checkpoints) claims 1..2.
    expect(tileAt(board, { x: 3, y: 7 })).toEqual({ kind: 'checkpoint', n: 1 });
    expect(tileAt(board, { x: 8, y: 10 })).toEqual({ kind: 'checkpoint', n: 2 });
    // Top part's follow as 3..4, preserving its internal 1→2 order.
    expect(tileAt(board, { x: 3, y: 1 })).toEqual({ kind: 'checkpoint', n: 3 });
    expect(tileAt(board, { x: 8, y: 4 })).toEqual({ kind: 'checkpoint', n: 4 });
  });

  it('throws on an empty part list and on results past the size cap', () => {
    expect(() => composeBoards([], 'Nothing')).toThrow(/at least one part/);
    // 10 + 10 + 7 = 27 tall > 24.
    expect(() => composeBoards([spinCycle(), spinCycle(), dockyard()], 'Too Tall')).toThrow(
      /between/,
    );
  });

  it('throws when the composed board has no checkpoints or no spawns', () => {
    expect(() => composeBoards([docksPart()], 'No CPs')).toThrow(/checkpoint/);
    expect(() => composeBoards([floorPart()], 'No Docks')).toThrow(/spawn/);
  });

  it('produces a board that validates clean', () => {
    const board = composeBoards([spinCycle(), dockyard()], 'Grand Circuit');
    expect(validateBoard(board)).toEqual({ errors: [], warnings: [] });
  });

  it('is deterministic and never mutates its input parts', () => {
    const parts = [spinCycle(), dockyard()];
    const snapshot = structuredClone(parts);
    const a = composeBoards(parts, 'Same');
    const b = composeBoards(parts, 'Same');
    expect(a).toEqual(b);
    expect(parts).toEqual(snapshot);
  });
});

describe('composeBoards equivalence (vertical stacks unchanged by composeGrid)', () => {
  it('matches the frozen pre-grid implementation on every built-in part stack', () => {
    const stacks: BoardDef[][] = [
      [spinCycle(), dockyard()],
      [provingGrounds(), dockyard()],
      [reactorCore(), dockyard()],
      [shakeNBake(), dockyard()],
      ...(Object.values(layouts) as LayoutSpec[]).map((spec) => [fromLayout(spec), dockyard()]),
    ];
    for (const parts of stacks) {
      expect(composeBoards(parts, 'X'), parts[0].name).toEqual(legacyComposeBoards(parts, 'X'));
    }
  });
});

describe('composeGrid', () => {
  const floorRow = (name: string, cps: [number, number, number][]): BoardDef => {
    const b = emptyBoard(name, 8, 8);
    for (const [x, y, n] of cps) setTile(b, x, y, { kind: 'checkpoint', n });
    return b;
  };

  it('lays boards side by side, offsetting walls, lasers and tiles by the width to the left', () => {
    const left = floorRow('L', [[2, 2, 1]]);
    const right = floorRow('R', [[3, 3, 1]]);
    right.walls.push({ x: 1, y: 1, side: 'N' });
    right.lasers.push({ pos: { x: 4, y: 4 }, facing: 'W', strength: 2 });
    const docks = docksPart();
    docks.width = 16;
    docks.height = 6;
    docks.tiles = Array.from({ length: 6 }, (_, y) =>
      Array.from({ length: 16 }, (_, x) =>
        y === 5 && x === 4 ? { kind: 'spawn' as const, n: 1 }
        : y === 5 && x === 11 ? { kind: 'spawn' as const, n: 2 }
        : { kind: 'floor' as const },
      ),
    );
    const board = composeGrid([[left, right], [docks]], 'Wide');
    expect(board.width).toBe(16);
    expect(board.height).toBe(14);
    // Right part sits at x offset 8; its checkpoint 1 renumbers AFTER left's.
    expect(tileAt(board, { x: 2, y: 2 })).toEqual({ kind: 'checkpoint', n: 1 });
    expect(tileAt(board, { x: 11, y: 3 })).toEqual({ kind: 'checkpoint', n: 2 });
    expect(board.walls).toContainEqual({ x: 9, y: 1, side: 'N' });
    expect(board.lasers).toContainEqual({ pos: { x: 12, y: 4 }, facing: 'W', strength: 2 });
    expect(validateBoard(board).errors).toEqual([]);
  });

  it('keeps spawns from the first spawn part in race order and strips the rest', () => {
    const a = docksPart();
    const b = docksPart();
    setTile(a, 0, 0, { kind: 'checkpoint', n: 1 });
    const board = composeGrid([[a, b]], 'Two Docks');
    const spawns = board.tiles.flat().filter((t) => t.kind === 'spawn');
    expect(spawns).toHaveLength(2); // only the left part's
    expect(spawnPos(board, 1)).toEqual({ x: 4, y: 5 });
  });

  it('centers a shorter part inside its row and pads with floor', () => {
    const tall = floorRow('T', [[1, 1, 1]]);
    const short = emptyBoard('S', 8, 6);
    setTile(short, 2, 2, { kind: 'checkpoint', n: 1 });
    setTile(short, 4, 5, { kind: 'spawn', n: 1 });
    setTile(short, 5, 5, { kind: 'spawn', n: 2 });
    const board = composeGrid([[tall, short]], 'Mixed Heights');
    expect(board.height).toBe(8);
    // short (6 tall in an 8-tall row) is centred: yOff 1, xOff 8.
    expect(tileAt(board, { x: 8 + 2, y: 1 + 2 })).toEqual({ kind: 'checkpoint', n: 2 });
    expect(validateBoard(board).errors).toEqual([]);
  });

  it('allows up to the composed cap but keeps 24 as the default', () => {
    const wide = (n: number) =>
      Array.from({ length: n }, (_, i) => floorRow(`W${i}`, i === 0 ? [[1, 1, 1]] : []));
    const docks = docksPart();
    expect(() => composeGrid([wide(4), [docks]], 'Too Wide')).toThrow(/between/);
    const ok = composeGrid([wide(4), [docks]], 'Wide OK', MAX_COMPOSED_SIZE);
    expect(ok.width).toBe(32);
  });

  it('refuses parts that already carry custom flags', () => {
    const p = floorRow('F', [[1, 1, 1]]);
    p.flags = [{ pos: { x: 3, y: 3 }, n: 2 }];
    expect(() => composeGrid([[p]], 'Flagged')).toThrow(/custom flags/);
  });

  it('is deterministic and never mutates its parts', () => {
    const parts = [[spinCycle(), spinCycle()], [dockyard()]];
    const snapshot = structuredClone(parts);
    expect(composeGrid(parts, 'S', MAX_COMPOSED_SIZE)).toEqual(
      composeGrid(parts, 'S', MAX_COMPOSED_SIZE),
    );
    expect(parts).toEqual(snapshot);
  });
});
