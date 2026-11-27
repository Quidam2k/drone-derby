import { describe, expect, it } from 'vitest';
import { BUILTIN_BOARDS, buildGridBoard, PART_BOARDS } from '../boards';
import { applyFlagPlacements } from '../placement';
import { createGame } from '../setup';
import { executeTurn } from '../execute';
import { validateBoard, MAX_COMPOSED_SIZE } from '../validate';
import { naiveProgram } from './helpers';

describe('buildGridBoard', () => {
  it('every part board key is usable alone and builds a valid course', () => {
    for (const key of Object.keys(PART_BOARDS)) {
      const b = buildGridBoard([[key]]);
      expect(validateBoard(b, MAX_COMPOSED_SIZE).errors, key).toEqual([]);
    }
  });

  it('lays two printed boards side by side over one set of docks', () => {
    const b = buildGridBoard([['hot-zone', 'rattle-oven']]);
    expect(b.width).toBe(24); // 12 + 12
    expect(b.height).toBe(19); // 12 + dockyard 7
    expect(b.tiles.flat().filter((t) => t.kind === 'spawn')).toHaveLength(6); // dockyard's 6 (#7127)
    expect(b.name).toBe('Hot Zone + Rattle Oven');
    expect(validateBoard(b, MAX_COMPOSED_SIZE).errors).toEqual([]);
  });

  it('allows courses wider than the single-board cap', () => {
    const b = buildGridBoard([['hot-zone', 'rattle-oven', 'hot-zone']]);
    expect(b.width).toBe(36);
    expect(validateBoard(b).errors.some((e) => e.includes('between'))).toBe(true); // 24 cap
    expect(validateBoard(b, MAX_COMPOSED_SIZE).errors).toEqual([]);
  });

  it('still caps a course at the composed size', () => {
    // 3 × 12 tall + docks = 43 > 36.
    expect(() => buildGridBoard([['hot-zone'], ['hot-zone'], ['hot-zone']])).toThrow(/between/);
  });

  it('rejects unknown keys and oversized layouts', () => {
    expect(() => buildGridBoard([['nope']])).toThrow(/Unknown board/);
    expect(() => buildGridBoard([['__proto__']])).toThrow(/Unknown board/);
    expect(() => buildGridBoard([])).toThrow(/rows/);
    expect(() => buildGridBoard([['hot-zone', 'hot-zone', 'hot-zone', 'hot-zone']])).toThrow(
      /1–3 boards/,
    );
  });

  it('is deterministic and independent of the single-board BUILTIN_BOARDS', () => {
    expect(buildGridBoard([['hot-zone', 'rattle-oven']])).toEqual(
      buildGridBoard([['hot-zone', 'rattle-oven']]),
    );
    expect(BUILTIN_BOARDS['hot-zone'].factory().width).toBe(12);
  });

  it('plays a turn on a composed course with flags on any square', () => {
    const course = buildGridBoard([['hot-zone', 'rattle-oven']]);
    // Flags on the first non-floor, non-hazardous squares we can find + a floor.
    const belts: { x: number; y: number }[] = [];
    let floor = { x: -1, y: -1 };
    course.tiles.forEach((row, y) =>
      row.forEach((t, x) => {
        if (t.kind === 'conveyor') belts.push({ x, y });
        if (t.kind === 'floor' && floor.x < 0) floor = { x, y };
      }),
    );
    expect(belts.length).toBeGreaterThan(1);
    const placed = applyFlagPlacements(course, [belts[0], belts[1], floor]);
    expect(placed.flags).toHaveLength(2);
    expect(validateBoard(placed, MAX_COMPOSED_SIZE).errors).toEqual([]);
    const game = createGame(placed, ['a', 'b'], 7);
    const out = executeTurn(game, { a: naiveProgram(game, 'a'), b: naiveProgram(game, 'b') }, 7);
    expect(out.state.board).toEqual(placed);
  });
});
