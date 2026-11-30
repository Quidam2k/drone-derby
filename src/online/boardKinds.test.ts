import { describe, expect, it } from 'vitest';
import { provingGrounds } from '../engine';
import type { HexBoardDef, HexTileDef } from '../hex/engine';
import { validateBoard as validateHexBoard } from '../hex/engine';
import { DEFAULT_HEX_COURSE, HEX_COURSES } from './gameKinds';
import { boardKindOf, checkSavedBoard, MAX_HEX_CELLS } from './boardKinds';

const starter = (): HexBoardDef => structuredClone(HEX_COURSES[DEFAULT_HEX_COURSE]);

/** A tiny playable hex course: two spawns and a row of floor, flag 1 as an overlay. */
function mini(): HexBoardDef {
  return {
    name: 'Mini',
    cells: {
      '0,0': { kind: 'spawn', n: 1 },
      '1,0': { kind: 'spawn', n: 2 },
      '2,0': { kind: 'floor' },
      '3,0': { kind: 'floor' },
    },
    walls: [],
    flags: [{ pos: { q: 2, r: 0 }, n: 1 }],
  };
}

/** `count` floor cells plus the two spawns and a flag, in one long row. */
function sized(count: number): HexBoardDef {
  const cells: Record<string, HexTileDef> = {
    '0,0': { kind: 'spawn', n: 1 },
    '1,0': { kind: 'spawn', n: 2 },
    '2,0': { kind: 'checkpoint', n: 1 },
  };
  for (let q = 3; Object.keys(cells).length < count; q++) cells[`${q},0`] = { kind: 'floor' };
  return { name: 'Long', cells, walls: [] };
}

describe('boardKindOf', () => {
  it('reads an absent gameKind as classic', () => {
    expect(boardKindOf({})).toBe('classic');
    expect(boardKindOf({ gameKind: 'hex' })).toBe('hex');
  });
});

describe('checkSavedBoard: classic', () => {
  it('passes a playable board', () => {
    expect(checkSavedBoard('classic', provingGrounds())).toBeNull();
  });

  it('refuses custom flag overlays', () => {
    expect(checkSavedBoard('classic', { ...provingGrounds(), flags: [] })).toMatch(/custom flags/);
  });

  it('refuses a blank or overlong name', () => {
    expect(checkSavedBoard('classic', { ...provingGrounds(), name: '   ' })).toMatch(/name/);
    expect(checkSavedBoard('classic', { ...provingGrounds(), name: 'x'.repeat(41) })).toMatch(/name/);
  });

  it('refuses an unplayable board', () => {
    const pg = provingGrounds();
    expect(checkSavedBoard('classic', { ...pg, tiles: pg.tiles.slice(1) })).toMatch(/not playable/);
  });

  it('refuses a hex course', () => {
    expect(checkSavedBoard('classic', starter())).not.toBeNull();
  });
});

describe('checkSavedBoard: hex', () => {
  it('passes the starter course and a course with flag overlays', () => {
    expect(checkSavedBoard('hex', starter())).toBeNull();
    expect(checkSavedBoard('hex', mini())).toBeNull();
  });

  it('refuses a blank name and things that are not courses', () => {
    expect(checkSavedBoard('hex', { ...starter(), name: '' })).toMatch(/name/);
    expect(checkSavedBoard('hex', null)).not.toBeNull();
    expect(checkSavedBoard('hex', 'x')).not.toBeNull();
    expect(checkSavedBoard('hex', { name: 'x', cells: {} })).toMatch(/not a Hedgerow Hustle course/);
    expect(checkSavedBoard('hex', provingGrounds())).not.toBeNull();
  });

  it('refuses validation errors', () => {
    expect(checkSavedBoard('hex', { name: 'x', cells: {}, walls: [] })).toMatch(/not playable/);
    const noFlag = mini();
    delete noFlag.flags;
    expect(checkSavedBoard('hex', noFlag)).toMatch(/not playable/);
  });

  it('passes a course that only has warnings', () => {
    const b = mini();
    b.cells['4,0'] = { kind: 'pit' };
    b.cells['5,0'] = { kind: 'floor' };
    b.flags!.push({ pos: { q: 5, r: 0 }, n: 2 }); // across the pit: unreachable on foot
    const v = validateHexBoard(b);
    expect(v.errors).toEqual([]);
    expect(v.warnings.length).toBeGreaterThan(0);
    expect(checkSavedBoard('hex', b)).toBeNull();
  });

  it(`caps a course at ${MAX_HEX_CELLS} hexes`, () => {
    expect(checkSavedBoard('hex', sized(MAX_HEX_CELLS))).toBeNull();
    expect(checkSavedBoard('hex', sized(MAX_HEX_CELLS + 1))).toMatch(/too big/);
  });

  it('refuses padded wall and fixture lists', () => {
    const walls = mini();
    walls.walls = Array.from({ length: 6 * 4 + 1 }, () => ({ q: 2, r: 0, side: 0 as const }));
    expect(checkSavedBoard('hex', walls)).toMatch(/walls or fixtures/);
    const flags = mini();
    flags.flags = Array.from({ length: 5 }, (_, i) => ({ pos: { q: 2, r: 0 }, n: i + 1 }));
    expect(checkSavedBoard('hex', flags)).toMatch(/walls or fixtures/);
  });
});
