import { describe, expect, it } from 'vitest';
import { axialBoard, eventsOf, makeState, racer, racerOf, run } from './helpers';
import { setTile } from '../board';
import { FACING_VECTORS } from '../hex';
import type { Facing } from '../types';

const belt = (dir: Facing, express = false) => ({ kind: 'conveyor' as const, dir, express });

describe('conveyors (hex)', () => {
  it('a normal belt moves a racer one hex per register', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 2, r: 3 }, belt(2));
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(2));
    const r = run(makeState(b, [racer('a', 2, 3, 2)])); // idles, rides the belt
    // reg 1 -> (3,3), reg 2 -> (4,3), reg 3 -> (5,3) = floor, then stays
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(racerOf(r, 'a').facing).toBe(2);
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(3);
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
  });

  it.each([0, 1, 2, 3, 4, 5] as Facing[])(
    'a belt exiting on facing %i carries the racer to that neighbour without turning it',
    (dir) => {
      const b = axialBoard(9, 9);
      setTile(b, { q: 4, r: 4 }, belt(dir));
      const r = run(makeState(b, [racer('a', 4, 4, 0)]));
      const v = FACING_VECTORS[dir];
      expect(racerOf(r, 'a').pos).toEqual({ q: 4 + v.q, r: 4 + v.r });
      expect(racerOf(r, 'a').facing).toBe(0);
      expect(eventsOf(r.events, 'conveyor-moved')).toMatchObject([
        { from: { q: 4, r: 4 }, to: { q: 4 + v.q, r: 4 + v.r }, express: false },
      ]);
    },
  );

  it('an express belt moves two hexes per register (two pulses)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, belt(0, true));
    setTile(b, { q: 5, r: 4 }, belt(0, true));
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toMatchObject([
      { from: { q: 5, r: 5 }, to: { q: 5, r: 4 }, express: true },
      { from: { q: 5, r: 4 }, to: { q: 5, r: 3 }, express: true },
    ]);
  });

  it('express pulse runs first: express rider hops twice, normal rider once, in pulse order', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 2, r: 2 }, belt(2, true));
    setTile(b, { q: 3, r: 2 }, belt(2, true));
    setTile(b, { q: 2, r: 5 }, belt(2, false));
    const r = run(makeState(b, [racer('a', 2, 2, 2), racer('b', 2, 5, 2)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 2 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
    expect(eventsOf(r.events, 'conveyor-moved')).toMatchObject([
      { player: 'a', express: true, from: { q: 2, r: 2 }, to: { q: 3, r: 2 } }, // express pulse
      { player: 'a', express: true, from: { q: 3, r: 2 }, to: { q: 4, r: 2 } }, // all-belt pulse
      { player: 'b', express: false, from: { q: 2, r: 5 }, to: { q: 3, r: 5 } },
    ]);
  });

  it('two racers converging on one hex: neither moves', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    setTile(b, { q: 6, r: 3 }, belt(5));
    const r = run(makeState(b, [racer('a', 4, 3, 2), racer('b', 6, 3, 5)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 6, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('three racers converging on one hex from three sides: nobody moves', () => {
    const b = axialBoard(10, 10);
    // All three belts point at (4,2): facing 1 from (3,3), facing 3 from (4,1), facing 4 from (5,1).
    setTile(b, { q: 3, r: 3 }, belt(1));
    setTile(b, { q: 4, r: 1 }, belt(3));
    setTile(b, { q: 5, r: 1 }, belt(4));
    const r = run(
      makeState(b, [racer('a', 3, 3, 1), racer('b', 4, 1, 3), racer('c', 5, 1, 4)]),
    );
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 1 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 5, r: 1 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('converging racers cancel only each other: a racer elsewhere still rides', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(1)); // -> (4,2)
    setTile(b, { q: 4, r: 1 }, belt(3)); // -> (4,2)
    setTile(b, { q: 8, r: 8 }, belt(2)); // elsewhere, unaffected
    const r = run(
      makeState(b, [racer('a', 3, 3, 1), racer('b', 4, 1, 3), racer('c', 8, 8, 2)]),
    );
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 1 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 9, r: 8 });
  });

  it('head-on adjacent belts do not swap racers', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    setTile(b, { q: 5, r: 3 }, belt(5));
    const r = run(makeState(b, [racer('a', 4, 3, 2), racer('b', 5, 3, 5)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('head-on diagonal belts do not swap racers either', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 4 }, belt(1)); // -> (5,3)
    setTile(b, { q: 5, r: 3 }, belt(4)); // -> (4,4)
    const r = run(makeState(b, [racer('a', 4, 4, 1), racer('b', 5, 3, 4)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 4 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
  });

  it('a belt does not push a stationary racer', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    const r = run(makeState(b, [racer('a', 4, 3, 2), racer('b', 5, 3, 0)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('a belt train moves together', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    setTile(b, { q: 5, r: 3 }, belt(2));
    const r = run(makeState(b, [racer('a', 4, 3, 2), racer('b', 5, 3, 2)]));
    // register 1: both advance together; afterwards a sits on the (5,3) belt
    // but b (now on floor at (6,3)) blocks it for the rest of the turn
    expect(racerOf(r, 'b').pos).toEqual({ q: 6, r: 3 });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(2);
  });

  it('a wall in front of the lead racer pins the whole train, silently', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    setTile(b, { q: 5, r: 3 }, belt(2));
    b.walls = [{ q: 5, r: 3, side: 2 }];
    const r = run(makeState(b, [racer('a', 4, 3, 2), racer('b', 5, 3, 2)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(0);
  });

  it('a wall on the exit edge stops belt movement silently', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    b.walls = [{ q: 4, r: 3, side: 2 }];
    const r = run(makeState(b, [racer('a', 4, 3, 2)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(0);
  });

  it('a wall owned by the far hex blocks the belt too', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    b.walls = [{ q: 5, r: 3, side: 5 }]; // the same edge, drawn from the other side
    const r = run(makeState(b, [racer('a', 4, 3, 2)]));
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('a belt can carry a racer into a pit', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(2));
    setTile(b, { q: 5, r: 3 }, { kind: 'pit' });
    const r = run(makeState(b, [racer('a', 4, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-moved')).toMatchObject([
      { from: { q: 4, r: 3 }, to: { q: 5, r: 3 } },
    ]);
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'pit', at: { q: 5, r: 3 } },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toMatchObject([{ player: 'a', remaining: 2 }]);
  });

  it('a belt can carry a racer off the board edge', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 9, r: 3 }, belt(2));
    const r = run(makeState(b, [racer('a', 9, 3, 2)]));
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'edge', at: { q: 9, r: 3 } },
    ]);
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
  });

  it('a diagonal belt carries a racer off the board corner', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 9, r: 0 }, belt(1)); // (10,-1): off
    const r = run(makeState(b, [racer('a', 9, 0, 1)]));
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'edge', at: { q: 9, r: 0 } },
    ]);
  });

  describe('water currents', () => {
    it('a current pulses like a normal belt (one hex, express: false)', () => {
      const b = axialBoard(8, 3);
      setTile(b, { q: 1, r: 1 }, { kind: 'water', current: 2 });
      setTile(b, { q: 2, r: 1 }, { kind: 'water', current: 2 });
      const r = run(makeState(b, [racer('a', 1, 1, 0)]));
      // one pulse per register: (1,1) -> (2,1) -> (3,1), then still water-free floor
      expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 1 });
      expect(eventsOf(r.events, 'conveyor-moved')).toMatchObject([
        { from: { q: 1, r: 1 }, to: { q: 2, r: 1 }, express: false },
        { from: { q: 2, r: 1 }, to: { q: 3, r: 1 }, express: false },
      ]);
    });

    it('a diagonal current carries along its facing', () => {
      const b = axialBoard(8, 8);
      setTile(b, { q: 3, r: 4 }, { kind: 'water', current: 1 });
      const r = run(makeState(b, [racer('a', 3, 4, 0)]));
      expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    });

    it('a wall on the current exit holds the racer', () => {
      const b = axialBoard(8, 3);
      setTile(b, { q: 1, r: 1 }, { kind: 'water', current: 2 });
      b.walls = [{ q: 1, r: 1, side: 2 }];
      const r = run(makeState(b, [racer('a', 1, 1, 0)]));
      expect(racerOf(r, 'a').pos).toEqual({ q: 1, r: 1 });
      expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
    });

    it('a current can carry a racer into a pit', () => {
      const b = axialBoard(8, 3);
      setTile(b, { q: 1, r: 1 }, { kind: 'water', current: 2 });
      setTile(b, { q: 2, r: 1 }, { kind: 'pit' });
      const r = run(makeState(b, [racer('a', 1, 1, 0)]));
      expect(eventsOf(r.events, 'racer-fell')).toMatchObject([
        { cause: 'pit', at: { q: 2, r: 1 } },
      ]);
    });

    it('a still water hex (no current) does not move its racer', () => {
      const b = axialBoard(4, 3);
      setTile(b, { q: 1, r: 1 }, { kind: 'water' });
      const r = run(makeState(b, [racer('a', 1, 1, 0)]));
      expect(racerOf(r, 'a').pos).toEqual({ q: 1, r: 1 });
      expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(0);
    });
  });
});
