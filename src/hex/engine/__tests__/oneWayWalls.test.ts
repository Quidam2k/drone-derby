// One-way walls (expansion rule) on hex edges. A one-way wall is a normal wall
// from its red side and nonexistent from the green side: 'out' blocks only
// leaving its cell through that edge, 'in' blocks only entering. Movement and
// laser fire share wallBlocked, so beams obey the same one-way rule.

import { describe, expect, it } from 'vitest';
import { wallBlocked } from '../board';
import { validateBoard } from '../validate';
import type { Facing } from '../types';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

const FACINGS: Facing[] = [0, 1, 2, 3, 4, 5];
const ACROSS: Record<Facing, { q: number; r: number }> = {
  0: { q: 5, r: 4 },
  1: { q: 6, r: 4 },
  2: { q: 6, r: 5 },
  3: { q: 5, r: 6 },
  4: { q: 4, r: 6 },
  5: { q: 4, r: 5 },
};
const OPP: Record<Facing, Facing> = { 0: 3, 1: 4, 2: 5, 3: 0, 4: 1, 5: 2 };

describe('one-way walls', () => {
  it("'out' blocks leaving the cell through the edge but not entering it", () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    expect(wallBlocked(board, { q: 2, r: 2 }, 2)).toBe(true); // leaving (2,2) east
    expect(wallBlocked(board, { q: 3, r: 2 }, 5)).toBe(false); // entering (2,2) from the east
  });

  it("'in' blocks entering the cell through the edge but not leaving it", () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 3, r: 2, side: 5, oneWay: 'in' }];
    expect(wallBlocked(board, { q: 2, r: 2 }, 2)).toBe(true); // entering (3,2) from the west
    expect(wallBlocked(board, { q: 3, r: 2 }, 5)).toBe(false); // leaving (3,2) west
  });

  it.each(FACINGS)("'out' and 'in' on side %i block exactly one direction each", (side) => {
    const out = axialBoard(10, 10);
    out.walls = [{ q: 5, r: 5, side, oneWay: 'out' }];
    expect(wallBlocked(out, { q: 5, r: 5 }, side)).toBe(true);
    expect(wallBlocked(out, ACROSS[side], OPP[side])).toBe(false);

    const inn = axialBoard(10, 10);
    inn.walls = [{ q: 5, r: 5, side, oneWay: 'in' }];
    expect(wallBlocked(inn, { q: 5, r: 5 }, side)).toBe(false);
    expect(wallBlocked(inn, ACROSS[side], OPP[side])).toBe(true);
  });

  it('a wall without oneWay still blocks both directions', () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 2, r: 2, side: 2 }];
    expect(wallBlocked(board, { q: 2, r: 2 }, 2)).toBe(true);
    expect(wallBlocked(board, { q: 3, r: 2 }, 5)).toBe(true);
  });

  it('a one-way wall never blocks other edges of its cell', () => {
    const board = axialBoard(10, 10);
    board.walls = [{ q: 5, r: 5, side: 2, oneWay: 'out' }];
    for (const f of FACINGS) {
      if (f === 2) continue;
      expect(wallBlocked(board, { q: 5, r: 5 }, f), `side ${f}`).toBe(false);
    }
  });

  it('movement: a racer bounces off the red side', () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), { a: [card('move1', 500)] });
    expect(eventsOf(result.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: { q: 2, r: 2 }, dir: 2 },
    ]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
  });

  it('movement: a racer crosses the green side freely', () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    const result = run(makeState(board, [racer('b', 3, 2, 5)]), { b: [card('move1', 490)] });
    expect(eventsOf(result.events, 'racer-blocked')).toHaveLength(0);
    expect(racerOf(result, 'b').pos).toEqual({ q: 2, r: 2 });
  });

  it("'in' walls: entering is blocked, leaving the same hex through the edge is free", () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 3, r: 2, side: 5, oneWay: 'in' }];
    const entering = run(makeState(board, [racer('a', 2, 2, 2)]), { a: [card('move1', 500)] });
    expect(racerOf(entering, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(eventsOf(entering.events, 'racer-blocked')).toHaveLength(1);

    const leaving = run(makeState(board, [racer('b', 3, 2, 5)]), { b: [card('move1', 500)] });
    expect(racerOf(leaving, 'b').pos).toEqual({ q: 2, r: 2 });
    expect(eventsOf(leaving.events, 'racer-blocked')).toHaveLength(0);
  });

  it('a chain push is blocked only in the blocked crossing direction', () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 3, r: 2, side: 2, oneWay: 'out' }];
    // a pushes b; b would have to LEAVE (3,2) eastward through the red side.
    const result = run(makeState(board, [racer('a', 2, 2, 2), racer('b', 3, 2, 0)]), {
      a: [card('move1', 500)],
    });
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 3, r: 2 });
  });

  it('a chain pushed the other way crosses the green side', () => {
    const board = axialBoard(8, 6);
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    // a (4,2) faces west and shoves b (3,2) into (2,2), then on to (1,2).
    const result = run(makeState(board, [racer('a', 4, 2, 5), racer('b', 3, 2, 0)]), {
      a: [card('move2', 700)],
    });
    expect(eventsOf(result.events, 'racer-blocked')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 1, r: 2 });
  });

  it('lasers pass the green side and stop at the red side', () => {
    const board = axialBoard(8, 6);
    // Beam travelling east out of (2,2) is blocked; travelling west into it is not.
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    board.lasers = [
      { pos: { q: 0, r: 2 }, facing: 2, strength: 1 }, // hits the wall at (2,2)
      { pos: { q: 7, r: 2 }, facing: 5, strength: 1 }, // sails through to q=0
    ];
    const result = run(makeState(board, [racer('a', 5, 5, 0)]));
    const beams = eventsOf(result.events, 'laser-fired').filter((e) => e.source === 'board');
    const east = beams.find((b) => b.path[0].q === 0)!;
    const west = beams.find((b) => b.path[0].q === 7)!;
    expect(east.path).toEqual([
      { q: 0, r: 2 },
      { q: 1, r: 2 },
      { q: 2, r: 2 },
    ]);
    expect(west.path[west.path.length - 1]).toEqual({ q: 0, r: 2 });
    expect(west.path).toHaveLength(8);
  });

  it('racer lasers obey the same one-way rule: one side is hit, the other is shielded', () => {
    const board = axialBoard(8, 6);
    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'out' }];
    // a (1,2) faces east: its beam leaves (2,2) through the red side. b (4,2)
    // faces west and its beam crosses the green side into a.
    const result = run(makeState(board, [racer('a', 1, 2, 2), racer('b', 4, 2, 5)]));
    const shots = eventsOf(result.events, 'laser-fired').filter((e) => e.source === 'racer');
    const first = (p: string) => shots.find((s) => s.shooter === p)!;
    expect(first('a').hit).toBeUndefined();
    expect(first('b').hit).toBe('a');
    expect(racerOf(result, 'b').damage).toBe(0);
    expect(racerOf(result, 'a').damage).toBe(5); // hit at the end of all five registers
  });

  it('validation rejects a bad oneWay value and accepts good ones', () => {
    const board = axialBoard(6, 6);
    board.cells['0,0'] = { kind: 'spawn', n: 1 };
    board.cells['1,0'] = { kind: 'spawn', n: 2 };
    board.cells['5,5'] = { kind: 'checkpoint', n: 1 };

    board.walls = [{ q: 2, r: 2, side: 2, oneWay: 'sideways' as never }];
    expect(validateBoard(board).errors.some((e) => e.includes('oneWay'))).toBe(true);

    board.walls = [
      { q: 2, r: 2, side: 2, oneWay: 'out' },
      { q: 4, r: 4, side: 0, oneWay: 'in' },
    ];
    expect(validateBoard(board).errors).toEqual([]);
  });
});
