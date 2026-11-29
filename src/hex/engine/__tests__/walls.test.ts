import { describe, expect, it } from 'vitest';
import { wallBlocked } from '../board';
import type { Facing } from '../types';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

const FACINGS: Facing[] = [0, 1, 2, 3, 4, 5];

/** Neighbour of (5,5) across each side, spelled out. */
const ACROSS: Record<Facing, { q: number; r: number }> = {
  0: { q: 5, r: 4 },
  1: { q: 6, r: 4 },
  2: { q: 6, r: 5 },
  3: { q: 5, r: 6 },
  4: { q: 4, r: 6 },
  5: { q: 4, r: 5 },
};
const OPP: Record<Facing, Facing> = { 0: 3, 1: 4, 2: 5, 3: 0, 4: 1, 5: 2 };

describe('walls', () => {
  it.each(FACINGS)('a wall on side %i blocks crossing from both sides of the edge', (side) => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side }];
    const across = ACROSS[side];
    expect(wallBlocked(b, { q: 5, r: 5 }, side)).toBe(true);
    expect(wallBlocked(b, across, OPP[side])).toBe(true);
    for (const other of FACINGS) {
      if (other === side) continue;
      expect(wallBlocked(b, { q: 5, r: 5 }, other), `leaving side ${other}`).toBe(false);
    }
    // the neighbour's other five sides are open too
    for (const other of FACINGS) {
      if (other === OPP[side]) continue;
      expect(wallBlocked(b, across, other), `neighbour side ${other}`).toBe(false);
    }
  });

  it('an edge owned by the far cell blocks the same crossing', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 4, side: 3 }]; // south edge of (5,4) = north edge of (5,5)
    expect(wallBlocked(b, { q: 5, r: 5 }, 0)).toBe(true);
    expect(wallBlocked(b, { q: 5, r: 4 }, 3)).toBe(true);
    expect(wallBlocked(b, { q: 5, r: 5 }, 1)).toBe(false);
  });

  it('stops a moving racer and emits racer-blocked', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side: 0 }];
    const s = makeState(b, [racer('a', 5, 6, 0)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    // one step to (5,5), then blocked; remaining movement is forfeited
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(1);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: { q: 5, r: 5 }, dir: 0 },
    ]);
  });

  it.each(FACINGS)('a racer facing %i is stopped by a wall on that side of its own hex', (f) => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side: f }];
    const s = makeState(b, [racer('a', 5, 5, f)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: { q: 5, r: 5 }, dir: f },
    ]);
  });

  it.each(FACINGS)('the same wall, owned by the hex ahead, stops a racer facing %i', (f) => {
    const b = axialBoard(10, 10);
    b.walls = [{ ...ACROSS[f], side: OPP[f] }];
    const s = makeState(b, [racer('a', 5, 5, f)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(1);
  });

  it('a wall on one edge does not stop movement across the neighbouring edges', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side: 0 }];
    const s = makeState(b, [racer('a', 5, 5, 1)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 6, r: 4 });
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(0);
  });

  it('a wall behind the pushed racer blocks the whole chain', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 4, side: 0 }]; // between b at (5,4) and (5,3)
    const s = makeState(b, [racer('a', 5, 5, 0), racer('b', 5, 4, 3)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 4 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(0);
    // the event names the mover and where IT stood, not where the wall is
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: { q: 5, r: 5 }, dir: 0 },
    ]);
  });

  it('a wall between two pushed racers blocks a three-long chain', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 4, r: 5, side: 2 }]; // between (4,5) and (5,5)
    const s = makeState(b, [racer('a', 3, 5, 2), racer('b', 4, 5, 0), racer('c', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(1);
  });

  it('a wall between the mover and the first racer also blocks the push', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 3, r: 5, side: 2 }]; // between a at (3,5) and b at (4,5)
    const s = makeState(b, [racer('a', 3, 5, 2), racer('b', 4, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
  });

  it('blocks backUp as well', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side: 3 }]; // behind a racer facing 0
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('backUp', 450)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: { q: 5, r: 5 }, dir: 3 },
    ]);
  });

  it('a wall on the rim stops a racer that would otherwise walk off the board', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 0, side: 0 }];
    const s = makeState(b, [racer('a', 5, 0, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(1);
    expect(racerOf(r, 'a').lives).toBe(3);
  });

  it('walls never stop a racer from turning', () => {
    const b = axialBoard(10, 10);
    b.walls = FACINGS.map((side) => ({ q: 5, r: 5, side }));
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('softRight', 110), card('aboutFace', 30)) });
    expect(racerOf(r, 'a').facing).toBe(4); // 0 +1 +3
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(0);
  });

  it('a fully walled hex traps its racer in every direction', () => {
    const b = axialBoard(10, 10);
    b.walls = FACINGS.map((side) => ({ q: 5, r: 5, side }));
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, {
      a: prog(card('move1', 500), card('hardRight', 130), card('move1', 510), card('backUp', 450)),
    });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    // facing 0 forward, then facing 2 forward, then backUp from facing 2 heads 5
    expect(eventsOf(r.events, 'racer-blocked').map((e) => e.dir)).toEqual([0, 2, 5]);
  });
});
