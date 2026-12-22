import { describe, expect, it } from 'vitest';
import type { BoardDef, TileDef } from '../../engine';
import { laserReach } from './laserLines';
import { liquidMask, pitEdges, pitGeometry } from './surfaces';

/** One letter a square: P pit, D drain, W waste, anything else floor. */
function board(rows: string[], extra: Partial<BoardDef> = {}): BoardDef {
  const tile = (c: string): TileDef =>
    c === 'P' ? { kind: 'pit' } : c === 'D' ? { kind: 'pit', style: 'drain' } : c === 'W' ? { kind: 'waste' } : { kind: 'floor' };
  return {
    name: 't', width: rows[0].length, height: rows.length,
    tiles: rows.map((r) => [...r].map(tile)), walls: [], lasers: [], ...extra,
  };
}

describe('pits', () => {
  it('side by side are one hole: no edge between them', () => {
    const b = board(['....', '.PP.', '....']);
    expect(pitEdges(b, { x: 1, y: 1 })).toHaveLength(3);
    expect(pitEdges(b, { x: 1, y: 1 })).not.toContainEqual({ dx: 1, dy: 0 });
  });

  it('a drain keeps its own rim, even beside a pit', () => {
    const b = board(['PD']);
    expect(pitEdges(b, { x: 0, y: 0 })).toHaveLength(4);
    expect(pitEdges(b, { x: 1, y: 0 })).toHaveLength(4);
  });

  it('a board without pits builds nothing', () => {
    expect(pitGeometry(board(['..']))).toBeNull();
    expect(pitGeometry(board(['P.']))).not.toBeNull();
  });
});

describe('liquid pools', () => {
  const mask = (rows: string[], x: number, y: number) => liquidMask(board(rows), x, y, (t) => t.kind === 'waste');

  it('knows which neighbours to run into', () => {
    expect(mask(['...', '.W.', '...'], 1, 1)).toBe(0);
    expect(mask(['.W.', '.WW', '...'], 1, 1)).toBe(1 | 2);
    expect(mask(['WWW', 'WWW', 'WWW'], 1, 1)).toBe(255);
  });

  it('stops at the edge of the board', () => {
    expect(mask(['WW'], 0, 0)).toBe(2);
  });
});

describe('the always-on laser line', () => {
  const laser = { pos: { x: 0, y: 0 }, facing: 'E' as const, strength: 1 as const };
  const reach = (b: BoardDef, at?: number) => laserReach(b, laser, (c) => c.x === at).map((c) => c.x);

  it('runs to the edge of the board', () => {
    expect(reach(board(['....']))).toEqual([0, 1, 2, 3]);
  });

  it('stops at a wall, and at the first robot, even one on the emitter', () => {
    expect(reach(board(['....'], { walls: [{ x: 1, y: 0, side: 'E' }] }))).toEqual([0, 1]);
    expect(reach(board(['....']), 2)).toEqual([0, 1, 2]);
    expect(reach(board(['....']), 0)).toEqual([0]);
  });
});
