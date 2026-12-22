import { describe, expect, it } from 'vitest';
import { FACINGS, HEDGE_GARDEN, HEX_BOARDS, MILLPOND, hexKey, opposite, parseKey, step } from '../engine';
import type { HexBoardDef, HexTileDef } from '../engine';
import { edgeMidpoint, facingVector, hexCorners, hexToWorld } from './hexLayout';
import { STILL_DRIFT, WHIRL_RADIUS, bankStones, blendFlow, flowAt, hexKeyAt, shoreline, waterGroups, waterMap } from './waterLayout';

/** A small lawn, seven hexes each way, with some tiles swapped. */
function lawn(tiles: Record<string, HexTileDef>): HexBoardDef {
  const cells: Record<string, HexTileDef> = {};
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) cells[`${q},${r}`] = { kind: 'floor' };
  return { ...MILLPOND, name: 'Lawn', cells: { ...cells, ...tiles } };
}

describe('water groups', () => {
  it('joins hexes that touch and keeps the others apart', () => {
    const w: HexTileDef = { kind: 'water' };
    const groups = waterGroups(lawn({ '0,0': w, '1,0': { kind: 'whirlpool', cw: true }, '-3,3': w }));
    expect(groups.map((g) => [...g].sort())).toEqual(expect.arrayContaining([['0,0', '1,0'], ['-3,3']]));
    expect(groups).toHaveLength(2);
  });

  it('finds one body of water on each course that has any', () => {
    expect(waterGroups(MILLPOND)).toHaveLength(1);
    expect(waterGroups(MILLPOND)[0]).toHaveLength(14);
    expect(waterGroups(HEDGE_GARDEN)[0]).toHaveLength(6);
  });
});

describe('flow', () => {
  it('runs exactly along the current in the middle of every current hex, faster than any still water', () => {
    for (const board of HEX_BOARDS) {
      const map = waterMap(board);
      for (const h of map.hexes.values()) {
        const v = flowAt(map, h.centre.x, h.centre.z);
        if (h.current !== null) {
          const want = facingVector(h.current);
          expect(v.x).toBeCloseTo(want.x, 5);
          expect(v.z).toBeCloseTo(want.z, 5);
        } else if (!h.spin) expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(STILL_DRIFT + 1e-9);
      }
    }
  });

  it('gives land no say, so a stream runs true along its bank', () => {
    const v = blendFlow([0.4, 0.35, 0.25], [{ x: 0, z: 1 }, null, null]);
    expect(v).toEqual({ x: 0, z: 1 });
    expect(blendFlow([0, 0.5, 0.5], [{ x: 0, z: 1 }, null, null])).toEqual({ x: 0, z: 0 });
  });

  it('never jumps where one hex meets the next, even round a bend', () => {
    const map = waterMap(lawn({ '0,-1': { kind: 'water', current: 3 }, '0,0': { kind: 'water', current: 2 }, '1,0': { kind: 'water', current: 1 }, '1,-1': { kind: 'water' } }));
    for (const h of map.hexes.values()) {
      for (const side of FACINGS) {
        const n = map.hexes.get(hexKey(step(h.pos, side)));
        if (!n) continue;
        const mid = edgeMidpoint(h.pos, side);
        const v = facingVector(side);
        for (const t of [-0.2, 0, 0.2]) {
          const at = (e: number) => flowAt(map, mid.x - v.z * t + v.x * e, mid.z + v.x * t + v.z * e);
          const a = at(-1e-4);
          const b = at(1e-4);
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
        }
      }
    }
  });

  it('turns a whirlpool the way the tile says, seen from above', () => {
    for (const cw of [true, false]) {
      const map = waterMap(lawn({ '0,0': { kind: 'whirlpool', cw }, '0,-1': { kind: 'water' } }));
      // North of the middle, clockwise is east.
      expect(Math.sign(flowAt(map, 0, -0.2).x)).toBe(cw ? 1 : -1);
      expect(Math.sign(map.hexes.get('0,-1')!.flow.x)).toBe(cw ? 1 : -1);
      // And in, not out.
      expect(flowAt(map, 0, -0.2).z).toBeGreaterThan(0);
    }
  });
});

describe('the shoreline', () => {
  const boards = [...HEX_BOARDS, lawn({ '0,0': { kind: 'water' }, '2,0': { kind: 'water', current: 0 }, '2,-1': { kind: 'whirlpool', cw: false } })];

  it('keeps the water inside the water hexes', () => {
    for (const board of boards) {
      const map = waterMap(board);
      const shore = shoreline(map);
      for (const e of map.banks) {
        for (let t = 0; t <= 1; t += 0.1) {
          const x = e.a.x + (e.b.x - e.a.x) * t;
          const z = e.a.z + (e.b.z - e.a.z) * t;
          expect(shore.line(x, z)).toBeLessThan(0);
        }
      }
      for (const key of Object.keys(board.cells)) {
        if (map.hexes.has(key)) continue;
        for (const c of hexCorners(parseKey(key), 0.5)) expect(shore.line(c.x, c.z)).toBeLessThan(0);
      }
    }
  });

  it('fills the middle of every water hex and joins it to the next', () => {
    for (const board of boards) {
      const map = waterMap(board);
      const shore = shoreline(map);
      for (const h of map.hexes.values()) {
        expect(shore.line(h.centre.x, h.centre.z)).toBeGreaterThan(0.25);
        for (const side of FACINGS) {
          if (!map.hexes.has(hexKey(step(h.pos, side)))) continue;
          const mid = edgeMidpoint(h.pos, side);
          expect(shore.line(mid.x, mid.z)).toBeGreaterThan(0.1);
        }
      }
    }
  });

  it('sets its stones by the water, never where a racer stands', () => {
    const map = waterMap(MILLPOND);
    const stones = bankStones(map, shoreline(map));
    expect(stones.length).toBeGreaterThan(30);
    for (const s of stones) {
      for (const key of Object.keys(MILLPOND.cells)) {
        const c = hexToWorld(parseKey(key));
        expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeGreaterThan(0.3);
      }
    }
  });
});

describe('where water leaves the course', () => {
  it('spills only where the current itself points off the board or into a pit', () => {
    const map = waterMap(lawn({ '0,3': { kind: 'water', current: 3 }, '-3,0': { kind: 'water', current: 2 }, '1,0': { kind: 'water', current: 2 }, '2,0': { kind: 'pit' } }));
    expect(map.mouths).toHaveLength(2);
    expect(map.mouths.map((m) => m.pit).sort()).toEqual([false, true]);
    expect(waterMap(MILLPOND).mouths).toHaveLength(0);
    expect(waterMap(HEDGE_GARDEN).mouths).toHaveLength(0);
  });
});

it('knows which hex a point is in', () => {
  for (const key of Object.keys(MILLPOND.cells)) {
    const pos = parseKey(key);
    const c = hexToWorld(pos);
    expect(hexKeyAt(c.x, c.z)).toBe(key);
    for (const f of FACINGS) {
      const v = facingVector(opposite(f));
      expect(hexKeyAt(c.x + v.x * WHIRL_RADIUS, c.z + v.z * WHIRL_RADIUS)).toBe(key);
    }
  }
});
