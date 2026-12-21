// #8413 — belt riders that can't go bump toward where they were headed and
// slide back. The engine says so with one `conveyor-bumped` per contest; the
// board state is exactly what it was without the event (nobody moves).
import { describe, expect, it } from 'vitest';
import { emptyBoard, setTile } from '../board';
import type { Direction } from '../types';
import { eventsOf, makeState, robot, robotOf, run } from './helpers';

const belt = (dir: Direction, express = false) => ({ kind: 'conveyor' as const, dir, express });
const P = (x: number, y: number) => ({ x, y });

describe('conveyor bumps (#8413)', () => {
  it('two belts carrying robots into one square: both bump together, once per register', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    setTile(b, 6, 5, belt('W'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 6, 5)]));
    expect(robotOf(r, 'a').pos).toEqual(P(4, 5));
    expect(robotOf(r, 'b').pos).toEqual(P(6, 5));
    const bumps = eventsOf(r.events, 'conveyor-bumped');
    expect(bumps).toHaveLength(5);
    expect(bumps[0]).toEqual({
      type: 'conveyor-bumped',
      reason: 'clash',
      riders: [
        { player: 'a', from: P(4, 5), to: P(5, 5) },
        { player: 'b', from: P(6, 5), to: P(5, 5) },
      ],
    });
  });

  it('a three-way merge: all three bump in one event', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    setTile(b, 6, 5, belt('W'));
    setTile(b, 5, 6, belt('N'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 6, 5), robot('c', 5, 6)]));
    for (const p of ['a', 'b', 'c']) expect(robotOf(r, p).pos).not.toEqual(P(5, 5));
    const [first] = eventsOf(r.events, 'conveyor-bumped');
    expect(first.reason).toBe('clash');
    expect(first.riders.map((x) => x.player)).toEqual(['a', 'b', 'c']);
    expect(first.riders.every((x) => x.to.x === 5 && x.to.y === 5)).toBe(true);
  });

  it('head-on riders swapping squares bump as a pair', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    setTile(b, 5, 5, belt('W'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 5, 5)]));
    expect(robotOf(r, 'a').pos).toEqual(P(4, 5));
    const [first] = eventsOf(r.events, 'conveyor-bumped');
    expect(first).toEqual({
      type: 'conveyor-bumped',
      reason: 'swap',
      riders: [
        { player: 'a', from: P(4, 5), to: P(5, 5) },
        { player: 'b', from: P(5, 5), to: P(4, 5) },
      ],
    });
  });

  it('a rider stopped by a robot that is not moving bumps into it', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 5, 5)]));
    expect(robotOf(r, 'a').pos).toEqual(P(4, 5));
    const bumps = eventsOf(r.events, 'conveyor-bumped');
    expect(bumps).toHaveLength(5);
    expect(bumps[0]).toEqual({
      type: 'conveyor-bumped',
      reason: 'robot',
      riders: [{ player: 'a', from: P(4, 5), to: P(5, 5) }],
    });
  });

  it('a queue behind a stopped robot bumps together in one event', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 3, 5, belt('E'));
    setTile(b, 4, 5, belt('E'));
    const r = run(makeState(b, [robot('a', 3, 5), robot('c', 4, 5), robot('b', 5, 5)]));
    expect(robotOf(r, 'a').pos).toEqual(P(3, 5));
    expect(robotOf(r, 'c').pos).toEqual(P(4, 5));
    const [first] = eventsOf(r.events, 'conveyor-bumped');
    expect(first.reason).toBe('robot');
    expect(first.riders.map((x) => x.player)).toEqual(['a', 'c']);
  });

  it('an express rider bumps once a register, not once per pulse', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E', true));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 5, 5)]));
    expect(eventsOf(r.events, 'conveyor-bumped')).toHaveLength(5);
  });

  it('an express rider meeting a normal one head-on: the swap shows both riders', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E', true));
    setTile(b, 5, 5, belt('W'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 5, 5)]));
    const bumps = eventsOf(r.events, 'conveyor-bumped');
    // Express pulse: b isn't moving yet, so a bumps into it. All-belts pulse:
    // they meet head-on, and the swap carries both of them.
    expect(bumps[0]).toMatchObject({ reason: 'robot', riders: [{ player: 'a' }] });
    expect(bumps[1].reason).toBe('swap');
    expect(bumps[1].riders.map((x) => x.player)).toEqual(['a', 'b']);
  });

  it('virtual riders never contend, so they never bump', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    setTile(b, 6, 5, belt('W'));
    // A second virtual robot on the square keeps 'a' virtual through the turn.
    const r = run(
      makeState(b, [
        robot('a', 4, 5, 'N', { virtual: true }),
        robot('v2', 4, 5, 'N', { virtual: true }),
        robot('b', 6, 5),
      ]),
    );
    expect(eventsOf(r.events, 'conveyor-bumped')).toHaveLength(0);
  });

  it('nothing bumps when nothing contends', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    const r = run(makeState(b, [robot('a', 4, 5)]));
    expect(eventsOf(r.events, 'conveyor-bumped')).toHaveLength(0);
  });

  it('the bump comes before the riders that did move in the same pulse', () => {
    const b = emptyBoard('bump', 10, 10);
    setTile(b, 4, 5, belt('E'));
    setTile(b, 6, 5, belt('W'));
    setTile(b, 1, 1, belt('S'));
    const r = run(makeState(b, [robot('a', 4, 5), robot('b', 6, 5), robot('d', 1, 1)]));
    const bump = r.events.findIndex((e) => e.type === 'conveyor-bumped');
    const ride = r.events.findIndex((e) => e.type === 'conveyor-moved' && e.player === 'd');
    expect(bump).toBeGreaterThan(-1);
    expect(bump).toBeLessThan(ride);
  });
});
