import { describe, expect, it } from 'vitest';
import {
  emptyHexagon,
  emptySlab,
  inBounds,
  lineOfFire,
  setTile,
  tileAt,
  wallBlocked,
} from '../board';
import { FACINGS, distance, hexKey, opposite, sameHex, step } from '../hex';
import type { Hex, HexBoardDef } from '../types';

const ORIGIN: Hex = { q: 0, r: 0 };

describe('emptySlab', () => {
  const slab = emptySlab('s', 4, 3);

  it('has cols * rows floor cells and no walls', () => {
    expect(slab.name).toBe('s');
    expect(Object.keys(slab.cells)).toHaveLength(12);
    for (const tile of Object.values(slab.cells)) expect(tile).toEqual({ kind: 'floor' });
    expect(slab.walls).toEqual([]);
  });

  it('uses the odd-q offset layout', () => {
    expect(inBounds(slab, { q: 3, r: -1 })).toBe(true);
    expect(inBounds(slab, { q: 0, r: 0 })).toBe(true);
    expect(inBounds(slab, { q: 0, r: -1 })).toBe(false);
  });
});

describe('emptyHexagon', () => {
  it.each([
    [0, 1],
    [1, 7],
    [2, 19],
  ])('radius %i has %i cells', (radius, count) => {
    const board = emptyHexagon('h', radius);
    expect(Object.keys(board.cells)).toHaveLength(count);
    expect(board.walls).toEqual([]);
  });

  it.each([0, 1, 2])('inBounds agrees with distance for radius %i', (radius) => {
    const board = emptyHexagon('h', radius);
    for (let q = -5; q <= 5; q++) {
      for (let r = -5; r <= 5; r++) {
        expect(inBounds(board, { q, r }), `${q},${r}`).toBe(distance(ORIGIN, { q, r }) <= radius);
      }
    }
  });
});

describe('tileAt / setTile', () => {
  it('returns undefined off-board and the tile on-board', () => {
    const board = emptyHexagon('t', 1);
    expect(tileAt(board, { q: 5, r: 5 })).toBeUndefined();
    expect(tileAt(board, ORIGIN)).toEqual({ kind: 'floor' });
  });

  it('setTile makes a pit that tileAt sees', () => {
    const board = emptyHexagon('t', 1);
    setTile(board, { q: 1, r: 0 }, { kind: 'pit' });
    expect(tileAt(board, { q: 1, r: 0 })).toEqual({ kind: 'pit' });
    expect(tileAt(board, ORIGIN)).toEqual({ kind: 'floor' });
  });
});

describe('wallBlocked', () => {
  for (const f of FACINGS) {
    const back = opposite(f);
    const a: Hex = { q: 2, r: -1 };
    const b = step(a, f);

    describe(`edge between A and its neighbour at facing ${f}`, () => {
      it('two-way wall owned by the near cell blocks both sides', () => {
        const board = emptyHexagon('w', 4);
        board.walls.push({ ...a, side: f });
        expect(wallBlocked(board, a, f)).toBe(true);
        expect(wallBlocked(board, b, back)).toBe(true);
      });

      it('two-way wall owned by the far cell blocks both sides', () => {
        const board = emptyHexagon('w', 4);
        board.walls.push({ ...b, side: back });
        expect(wallBlocked(board, a, f)).toBe(true);
        expect(wallBlocked(board, b, back)).toBe(true);
      });

      it("oneWay 'out' blocks leaving its cell but not entering", () => {
        const board = emptyHexagon('w', 4);
        board.walls.push({ ...a, side: f, oneWay: 'out' });
        expect(wallBlocked(board, a, f)).toBe(true);
        expect(wallBlocked(board, b, back)).toBe(false);
      });

      it("oneWay 'in' blocks entering its cell but not leaving", () => {
        const board = emptyHexagon('w', 4);
        board.walls.push({ ...a, side: f, oneWay: 'in' });
        expect(wallBlocked(board, b, back)).toBe(true);
        expect(wallBlocked(board, a, f)).toBe(false);
      });

      it('one-way walls owned by the far cell work the same way', () => {
        const out = emptyHexagon('w', 4);
        out.walls.push({ ...b, side: back, oneWay: 'out' });
        expect(wallBlocked(out, b, back)).toBe(true);
        expect(wallBlocked(out, a, f)).toBe(false);

        const inn = emptyHexagon('w', 4);
        inn.walls.push({ ...b, side: back, oneWay: 'in' });
        expect(wallBlocked(inn, a, f)).toBe(true);
        expect(wallBlocked(inn, b, back)).toBe(false);
      });

      it('leaves the other five edges of the cell open', () => {
        for (const kind of [undefined, 'in', 'out'] as const) {
          const board = emptyHexagon('w', 4);
          board.walls.push(kind ? { ...a, side: f, oneWay: kind } : { ...a, side: f });
          for (const other of FACINGS) {
            if (other === f) continue;
            expect(wallBlocked(board, a, other), `${kind ?? 'two-way'} ${other}`).toBe(false);
            expect(wallBlocked(board, step(a, other), opposite(other))).toBe(false);
          }
        }
      });
    });
  }

  it('is false on a board with no walls', () => {
    const board = emptyHexagon('w', 2);
    for (const f of FACINGS) expect(wallBlocked(board, ORIGIN, f)).toBe(false);
  });
});

describe('lineOfFire', () => {
  const noOne = (): boolean => false;

  it.each(FACINGS.map((f) => [f]))('facing %i: open board runs to the edge', (f) => {
    const board = emptyHexagon('t', 3);
    const result = lineOfFire(board, ORIGIN, f, noOne);
    expect(result.path).toHaveLength(3);
    expect(result.hit).toBeNull();
    expect(result.stoppedBy).toBe('edge');
    let cur = ORIGIN;
    for (const hex of result.path) {
      cur = step(cur, f);
      expect(hex).toEqual(cur);
    }
  });

  it.each(FACINGS.map((f) => [f]))('facing %i: first occupant stops the shot', (f) => {
    const board = emptyHexagon('t', 3);
    const first = step(step(ORIGIN, f), f);
    const behind = step(first, f);
    const tested: Hex[] = [];
    const result = lineOfFire(board, ORIGIN, f, (p) => {
      tested.push(p);
      return sameHex(p, first) || sameHex(p, behind);
    });
    expect(result.path).toHaveLength(2);
    expect(result.hit).toEqual(first);
    expect(result.stoppedBy).toBe('occupant');
    expect(tested.some((p) => sameHex(p, behind))).toBe(false);
    expect(tested).toHaveLength(2);
  });

  it.each(FACINGS.map((f) => [f]))("facing %i: the shooter's own hex is never tested", (f) => {
    const board = emptyHexagon('t', 3);
    const tested: Hex[] = [];
    lineOfFire(board, ORIGIN, f, (p) => {
      tested.push(p);
      return false;
    });
    expect(tested).toHaveLength(3);
    expect(tested.some((p) => sameHex(p, ORIGIN))).toBe(false);
  });

  it.each(FACINGS.map((f) => [f]))('facing %i: a two-way wall beyond the first hex stops it', (f) => {
    const board = emptyHexagon('t', 3);
    const first = step(ORIGIN, f);
    board.walls.push({ ...first, side: f });
    const result = lineOfFire(board, ORIGIN, f, noOne);
    expect(result.path).toEqual([first]);
    expect(result.hit).toBeNull();
    expect(result.stoppedBy).toBe('wall');
  });

  it.each(FACINGS.map((f) => [f]))("facing %i: a wall on the shooter's edge gives an empty path", (f) => {
    const board = emptyHexagon('t', 3);
    board.walls.push({ ...ORIGIN, side: f });
    const result = lineOfFire(board, ORIGIN, f, noOne);
    expect(result.path).toEqual([]);
    expect(result.hit).toBeNull();
    expect(result.stoppedBy).toBe('wall');

    // Same wall owned by the neighbour.
    const other = emptyHexagon('t', 3);
    other.walls.push({ ...step(ORIGIN, f), side: opposite(f) });
    expect(lineOfFire(other, ORIGIN, f, noOne).stoppedBy).toBe('wall');
    expect(lineOfFire(other, ORIGIN, f, noOne).path).toEqual([]);
  });

  describe('one-way walls', () => {
    for (const f of FACINGS) {
      const first = step(ORIGIN, f);
      const back = opposite(f);

      it(`facing ${f}: 'out' on the shooter's cell stops the shot, 'in' on it passes`, () => {
        const out = emptyHexagon('t', 3);
        out.walls.push({ ...ORIGIN, side: f, oneWay: 'out' });
        expect(wallBlocked(out, ORIGIN, f)).toBe(true);
        const stopped = lineOfFire(out, ORIGIN, f, noOne);
        expect(stopped.path).toEqual([]);
        expect(stopped.stoppedBy).toBe('wall');

        const inn = emptyHexagon('t', 3);
        inn.walls.push({ ...ORIGIN, side: f, oneWay: 'in' });
        expect(wallBlocked(inn, ORIGIN, f)).toBe(false);
        const passed = lineOfFire(inn, ORIGIN, f, noOne);
        expect(passed.path).toHaveLength(3);
        expect(passed.stoppedBy).toBe('edge');
      });

      it(`facing ${f}: 'in' on the first hex's near edge stops the shot, 'out' passes`, () => {
        const inn = emptyHexagon('t', 3);
        inn.walls.push({ ...first, side: back, oneWay: 'in' });
        expect(wallBlocked(inn, ORIGIN, f)).toBe(true);
        const stopped = lineOfFire(inn, ORIGIN, f, noOne);
        expect(stopped.path).toEqual([]);
        expect(stopped.stoppedBy).toBe('wall');

        const out = emptyHexagon('t', 3);
        out.walls.push({ ...first, side: back, oneWay: 'out' });
        expect(wallBlocked(out, ORIGIN, f)).toBe(false);
        const passed = lineOfFire(out, ORIGIN, f, noOne);
        expect(passed.path).toHaveLength(3);
        expect(passed.stoppedBy).toBe('edge');
      });

      it(`facing ${f}: mid-path one-way walls match wallBlocked`, () => {
        const second = step(first, f);
        const board = emptyHexagon('t', 3);
        board.walls.push({ ...first, side: f, oneWay: 'out' });
        const stopped = lineOfFire(board, ORIGIN, f, noOne);
        expect(stopped.path).toEqual([first]);
        expect(stopped.stoppedBy).toBe('wall');

        const passing = emptyHexagon('t', 3);
        passing.walls.push({ ...first, side: f, oneWay: 'in' });
        expect(lineOfFire(passing, ORIGIN, f, noOne).path).toHaveLength(3);

        const enter = emptyHexagon('t', 3);
        enter.walls.push({ ...second, side: back, oneWay: 'in' });
        expect(lineOfFire(enter, ORIGIN, f, noOne).path).toEqual([first]);
      });
    }
  });

  it.each(FACINGS.map((f) => [f]))('facing %i: shots fly over pits', (f) => {
    const board = emptyHexagon('t', 3);
    setTile(board, step(ORIGIN, f), { kind: 'pit' });
    setTile(board, step(step(ORIGIN, f), f), { kind: 'pit' });
    const result = lineOfFire(board, ORIGIN, f, noOne);
    expect(result.path).toHaveLength(3);
    expect(result.stoppedBy).toBe('edge');
  });
});

describe('purity', () => {
  it('queries never mutate the board', () => {
    const board: HexBoardDef = emptyHexagon('p', 3);
    setTile(board, { q: 1, r: 0 }, { kind: 'pit' });
    board.walls.push(
      { q: 0, r: 0, side: 2 },
      { q: 1, r: -1, side: 3, oneWay: 'in' },
      { q: -1, r: 1, side: 0, oneWay: 'out' },
    );
    const snapshot = structuredClone(board);

    for (const f of FACINGS) {
      wallBlocked(board, ORIGIN, f);
      lineOfFire(board, ORIGIN, f, (p) => hexKey(p) === '2,0');
    }
    inBounds(board, ORIGIN);
    inBounds(board, { q: 9, r: 9 });
    tileAt(board, ORIGIN);
    tileAt(board, { q: 9, r: 9 });

    expect(board).toEqual(snapshot);
  });
});
