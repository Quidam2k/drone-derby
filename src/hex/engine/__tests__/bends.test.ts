// Belt bends on hexes (replaces classic curved conveyors). A belt has only an
// exit facing. A racer the BELT (or a water current) carries onto a belt whose
// exit differs from the travel direction turns by the difference: +/-1 sixth
// is a soft bend, +/-2 a hard bend. Head-on (3) and straight (0) do nothing.
// Walking, pushing, respawning onto a belt never turn the racer.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import type { Facing } from '../types';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

const belt = (dir: Facing, express = false) => ({ kind: 'conveyor' as const, dir, express });

describe('belt bends (hex)', () => {
  it('soft bend clockwise: moved, then rotated +1 sixth; the next ride does not rotate again', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(3)); // 2 -> 3 = +1
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    const moved = eventsOf(r.events, 'conveyor-moved');
    const rotated = eventsOf(r.events, 'conveyor-rotated');
    expect(moved[0]).toMatchObject({ from: { q: 3, r: 3 }, to: { q: 4, r: 3 } });
    expect(rotated).toEqual([{ type: 'conveyor-rotated', player: 'a', cw: true, from: 2, to: 3 }]);
    expect(r.events.indexOf(rotated[0])).toBeGreaterThan(r.events.indexOf(moved[0]));
    // Register 2 carries it out along facing 3 onto floor: no second rotation.
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 4 });
    expect(racerOf(r, 'a').facing).toBe(3);
  });

  it('soft bend counter-clockwise: -1 sixth', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(1)); // 2 -> 1 = -1
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: false, from: 2, to: 1 },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 2 }); // out along facing 1
    expect(racerOf(r, 'a').facing).toBe(1);
  });

  it('hard bend clockwise: +2 sixths', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(4)); // 2 -> 4 = +2
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: true, from: 2, to: 4 },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 4 }); // out along facing 4
    expect(racerOf(r, 'a').facing).toBe(4);
  });

  it('hard bend counter-clockwise: -2 sixths', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(0)); // 2 -> 0 = -2
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: false, from: 2, to: 0 },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 2 });
    expect(racerOf(r, 'a').facing).toBe(0);
  });

  it('the bend turns the racer by the difference, whatever way the racer was facing', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(3)); // +1
    // Racer faces 5 (opposite the travel direction): ends at 5 + 1 = 0 (wrap).
    const r = run(makeState(b, [racer('a', 3, 3, 5)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: true, from: 5, to: 0 },
    ]);
    expect(racerOf(r, 'a').facing).toBe(0);
  });

  it('a ccw bend wraps below 0 to facing 5', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(0));
    setTile(b, { q: 3, r: 2 }, belt(5)); // 0 -> 5 = -1
    const r = run(makeState(b, [racer('a', 3, 3, 0)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: false, from: 0, to: 5 },
    ]);
  });

  it('a head-on belt (180 degrees) does not rotate; the racer is carried back and forth', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(5)); // travel 2, belt exits 5: difference 3
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    // regs 1..5 alternate (4,3), (3,3), (4,3), (3,3), (4,3)
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(5);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'a').facing).toBe(2);
  });

  it('a straight belt (difference 0) does not rotate', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(2));
    const r = run(makeState(b, [racer('a', 3, 3, 0)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'a').facing).toBe(0);
  });

  it('starting a pulse ON a bend belt exits without rotating', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(3));
    const r = run(makeState(b, [racer('a', 4, 3, 5)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 4 });
    expect(racerOf(r, 'a').facing).toBe(5);
  });

  it('consecutive bends compound: two soft cw bends turn 2 sixths in total', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(3)); // +1
    setTile(b, { q: 4, r: 4 }, belt(4)); // +1
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toMatchObject([
      { cw: true, from: 2, to: 3 },
      { cw: true, from: 3, to: 4 },
    ]);
    // reg 1 -> (4,3), reg 2 -> (4,4), reg 3 -> (3,5) floor
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'a').facing).toBe(4);
  });

  it('opposite bends cancel: soft cw then soft ccw returns to the original facing', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(3)); // +1
    setTile(b, { q: 4, r: 4 }, belt(2)); // 3 -> 2 = -1
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toMatchObject([
      { cw: true, from: 2, to: 3 },
      { cw: false, from: 3, to: 2 },
    ]);
    expect(racerOf(r, 'a').facing).toBe(2);
  });

  it('express double bend: the express pulse bends it, and the all-belt pulse bends it again', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2, true));
    setTile(b, { q: 4, r: 3 }, belt(3, true)); // +1 on the express pulse
    setTile(b, { q: 4, r: 4 }, belt(4, true)); // +1 on the all-belt pulse
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    const events = r.events;
    const firstRegister = events.slice(
      events.findIndex((e) => e.type === 'register-started'),
      events.findIndex((e) => e.type === 'register-started' && e.register === 2),
    );
    const moves = firstRegister.filter((e) => e.type === 'conveyor-moved');
    const rots = firstRegister.filter((e) => e.type === 'conveyor-rotated');
    expect(moves).toHaveLength(2);
    expect(rots).toMatchObject([
      { cw: true, from: 2, to: 3 },
      { cw: true, from: 3, to: 4 },
    ]);
    // Register 1 order: move, rotate, move, rotate.
    expect(firstRegister.map((e) => e.type).filter((t) => t.startsWith('conveyor'))).toEqual([
      'conveyor-moved',
      'conveyor-rotated',
      'conveyor-moved',
      'conveyor-rotated',
    ]);
    // Register 2: express pulse carries it off (4,4) along facing 4 onto floor (3,5).
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'a').facing).toBe(4);
  });

  it('express hard bend: a single express pulse can turn 2 sixths', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2, true));
    setTile(b, { q: 4, r: 3 }, belt(4, true)); // +2
    const r = run(makeState(b, [racer('a', 3, 3, 0)]));
    expect(eventsOf(r.events, 'conveyor-rotated')[0]).toEqual({
      type: 'conveyor-rotated',
      player: 'a',
      cw: true,
      from: 0,
      to: 2,
    });
  });

  it('a water current carrying a racer onto a bent belt rotates it', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, { kind: 'water', current: 2 });
    setTile(b, { q: 4, r: 3 }, belt(1)); // 2 -> 1 = -1
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([
      { type: 'conveyor-rotated', player: 'a', cw: false, from: 2, to: 1 },
    ]);
    expect(racerOf(r, 'a').facing).toBe(1);
  });

  it('a belt carrying a racer onto a water current does not rotate (only belts bend)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, { kind: 'water', current: 3 });
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'a').facing).toBe(2);
  });

  it('walking onto a bend belt with a card move does not rotate', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(3));
    const r = run(makeState(b, [racer('a', 3, 3, 2)]), { a: [card('move1', 500)] });
    // Register 1: walks onto (4,3), then the belt pulse carries it out along 3.
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 4 });
    expect(racerOf(r, 'a').facing).toBe(2);
  });

  it('being pushed onto a bend belt does not rotate the pushed racer', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(3));
    const r = run(makeState(b, [racer('a', 2, 3, 2), racer('b', 3, 3, 0)]), {
      a: [card('move1', 500)],
    });
    // b is pushed onto the belt; the pulse then carries it along 3, unrotated.
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 4 });
    expect(racerOf(r, 'b').facing).toBe(0);
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 3 });
    expect(racerOf(r, 'a').facing).toBe(2);
  });

  it('a pusher shoving a racer onto a bend belt does not rotate it', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 3 }, belt(3));
    b.pushers = [{ pos: { q: 3, r: 3 }, facing: 2, registers: [1] }];
    const r = run(makeState(b, [racer('a', 3, 3, 0)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(racerOf(r, 'a').facing).toBe(0);
  });

  it('a wall on the bend belt exit pins the racer there, already rotated', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, belt(3));
    b.walls = [{ q: 4, r: 3, side: 3 }];
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(1);
    expect(eventsOf(r.events, 'conveyor-moved')).toHaveLength(1);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 3 });
    expect(racerOf(r, 'a').facing).toBe(3);
  });

  it('a belt carrying a racer into a pit applies no bend, just the fall', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 3, r: 3 }, belt(2));
    setTile(b, { q: 4, r: 3 }, { kind: 'pit' });
    const r = run(makeState(b, [racer('a', 3, 3, 2)]));
    // Pits are not belts: no bend to apply, the racer simply falls.
    expect(eventsOf(r.events, 'conveyor-rotated')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([{ cause: 'pit', at: { q: 4, r: 3 } }]);
  });
});
