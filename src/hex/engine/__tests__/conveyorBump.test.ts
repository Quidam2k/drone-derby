// #8413 — Hedgerow Hustle twin of the classic belt-bump tests: riders that
// can't go emit one `conveyor-bumped` per contest and stay where they are.
import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import type { Facing } from '../types';
import { axialBoard, eventsOf, makeState, racer, racerOf, run } from './helpers';

const belt = (dir: Facing, express = false) => ({ kind: 'conveyor' as const, dir, express });
const H = (q: number, r: number) => ({ q, r });

describe('conveyor bumps (hex, #8413)', () => {
  it('two belts carrying racers into one hex: both bump together', () => {
    const b = axialBoard(10, 10);
    setTile(b, H(4, 4), belt(2));
    setTile(b, H(6, 4), belt(5));
    const r = run(makeState(b, [racer('a', 4, 4), racer('b', 6, 4)]));
    expect(racerOf(r, 'a').pos).toEqual(H(4, 4));
    expect(racerOf(r, 'b').pos).toEqual(H(6, 4));
    const bumps = eventsOf(r.events, 'conveyor-bumped');
    expect(bumps).toHaveLength(5);
    expect(bumps[0]).toEqual({
      type: 'conveyor-bumped',
      reason: 'clash',
      riders: [
        { player: 'a', from: H(4, 4), to: H(5, 4) },
        { player: 'b', from: H(6, 4), to: H(5, 4) },
      ],
    });
  });

  it('head-on racers swapping hexes bump as a pair', () => {
    const b = axialBoard(10, 10);
    setTile(b, H(4, 4), belt(2));
    setTile(b, H(5, 4), belt(5));
    const r = run(makeState(b, [racer('a', 4, 4), racer('b', 5, 4)]));
    const [first] = eventsOf(r.events, 'conveyor-bumped');
    expect(first.reason).toBe('swap');
    expect(first.riders.map((x) => x.player)).toEqual(['a', 'b']);
  });

  it('a rider stopped by a racer that is not moving bumps, once a register even on express', () => {
    const b = axialBoard(10, 10);
    setTile(b, H(4, 4), belt(2, true));
    const r = run(makeState(b, [racer('a', 4, 4), racer('b', 5, 4)]));
    expect(racerOf(r, 'a').pos).toEqual(H(4, 4));
    const bumps = eventsOf(r.events, 'conveyor-bumped');
    expect(bumps).toHaveLength(5);
    expect(bumps[0]).toMatchObject({ reason: 'robot', riders: [{ player: 'a', to: H(5, 4) }] });
  });

  it('two belts off the same edge drop both riders; an off-board hex is no contest (#8418)', () => {
    const b = axialBoard(10, 10);
    setTile(b, H(4, 0), belt(0));
    setTile(b, H(3, 0), belt(1));
    const r = run(makeState(b, [racer('a', 4, 0), racer('b', 3, 0)]));
    expect(eventsOf(r.events, 'conveyor-bumped')).toHaveLength(0);
    const falls = eventsOf(r.events, 'racer-fell');
    expect(falls.slice(0, 2).map((f) => [f.player, f.cause, f.at])).toEqual([
      ['a', 'edge', H(4, 0)],
      ['b', 'edge', H(3, 0)],
    ]);
  });

  it('nothing bumps when nothing contends', () => {
    const b = axialBoard(10, 10);
    setTile(b, H(4, 4), belt(2));
    const r = run(makeState(b, [racer('a', 4, 4)]));
    expect(eventsOf(r.events, 'conveyor-bumped')).toHaveLength(0);
  });
});
