// Wall-mounted pushers on hexes. They fire during board-element resolution on
// the registers printed on them — after the belt pulses, before gears — and
// shove the racer in their cell one hex with normal chain-push / wall-block /
// pit-fall rules.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { executeTurn } from '../execute';
import type { HexEvent, HexEventLog } from '../events';
import { FACING_VECTORS } from '../hex';
import type { Facing } from '../types';
import { axialBoard, eventsOf, makeState, racer, racerOf, run } from './helpers';

/** The register each event of `type` fired in, in order. */
function registersOf(events: HexEventLog, type: HexEvent['type']): number[] {
  const out: number[] = [];
  let register = 0;
  for (const e of events) {
    if (e.type === 'register-started') register = e.register;
    else if (e.type === type) out.push(register);
  }
  return out;
}

describe('pushers (hex)', () => {
  it('fires only on its listed registers', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers: [1, 3, 5] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    // The racer is shoved out on register 1 and never returns, so the
    // pusher's later registers fire into an empty hex — silently.
    expect(registersOf(result.events, 'pusher-fired')).toEqual([1]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a 2/4 pusher stays quiet on register 1 and fires on 2', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers: [2, 4] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(registersOf(result.events, 'pusher-fired')).toEqual([2]);
  });

  it.each([0, 1, 2, 3, 4, 5] as Facing[])(
    'a pusher facing %i shoves the racer one hex that way, not turning it',
    (facing) => {
      const board = axialBoard(9, 9);
      board.pushers = [{ pos: { q: 4, r: 4 }, facing, registers: [1] }];
      const result = run(makeState(board, [racer('a', 4, 4, 0)]));
      const v = FACING_VECTORS[facing];
      expect(racerOf(result, 'a').pos).toEqual({ q: 4 + v.q, r: 4 + v.r });
      expect(racerOf(result, 'a').facing).toBe(0);
    },
  );

  it('fires after the belt pulses: a belt delivers a racer into the pusher hex and it is shoved the same register', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    board.pushers = [{ pos: { q: 3, r: 2 }, facing: 0, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(eventsOf(result.events, 'conveyor-moved')[0]).toMatchObject({
      from: { q: 2, r: 2 },
      to: { q: 3, r: 2 },
    });
    expect(registersOf(result.events, 'pusher-fired')).toEqual([1]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 1 });
  });

  it('fires before gears: a racer shoved onto a gear turns the same register', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 1 }, { kind: 'gear', cw: true });
    board.pushers = [{ pos: { q: 3, r: 2 }, facing: 0, registers: [1] }];
    const result = run(makeState(board, [racer('a', 3, 2, 0)]));

    expect(registersOf(result.events, 'gear-rotated')).toContain(1);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 1 });
    // The shove lands it on the gear in register 1; it turns every register after.
    expect(eventsOf(result.events, 'gear-rotated')).toHaveLength(5);
    // Event order within register 1: piston, then the move, then the spin.
    const types = result.events.map((e) => e.type);
    const fired = types.indexOf('pusher-fired');
    expect(types.indexOf('racer-moved')).toBeGreaterThan(fired);
    expect(types.indexOf('gear-rotated')).toBeGreaterThan(types.indexOf('racer-moved'));
  });

  it('chain-pushes a second racer', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 1, r: 1 }, facing: 2, registers: [1] }];
    const result = run(makeState(board, [racer('a', 1, 1), racer('b', 2, 1)]));

    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 1 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 3, r: 1 });
    const moves = eventsOf(result.events, 'racer-moved');
    expect(moves).toHaveLength(2);
    expect(moves.every((m) => m.pushed)).toBe(true);
  });

  it('chain-pushes along a diagonal line', () => {
    const board = axialBoard(8, 8);
    board.pushers = [{ pos: { q: 2, r: 5 }, facing: 1, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 5), racer('b', 3, 4)]));

    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 4 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 4, r: 3 });
  });

  it('a wall blocks the shove: racer-blocked, nobody moves', () => {
    const board = axialBoard(6, 6);
    board.walls = [{ q: 1, r: 1, side: 2 }];
    board.pushers = [{ pos: { q: 1, r: 1 }, facing: 2, registers: [1, 3, 5] }];
    const result = run(makeState(board, [racer('a', 1, 1)]));

    // Still there every firing register, so the piston slams (and is
    // blocked) three times.
    expect(registersOf(result.events, 'pusher-fired')).toEqual([1, 3, 5]);
    expect(eventsOf(result.events, 'racer-blocked')).toHaveLength(3);
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 1, r: 1 });
  });

  it('shoves a racer into a pit and it falls', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 1 }, { kind: 'pit' });
    board.pushers = [{ pos: { q: 1, r: 1 }, facing: 2, registers: [1] }];
    const result = run(makeState(board, [racer('a', 1, 1)]));

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      player: 'a',
      cause: 'pit',
      at: { q: 2, r: 1 },
    });
  });

  it('shoves a racer off the board edge and it falls', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 0, r: 2 }, facing: 5, registers: [1] }];
    const result = run(makeState(board, [racer('a', 0, 2)]));

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      player: 'a',
      cause: 'edge',
      at: { q: 0, r: 2 },
    });
  });

  it('shoves a powered-down racer like anything else', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 3, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 0, { poweredDown: true })]));

    expect(registersOf(result.events, 'pusher-fired')).toEqual([1]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 3 });
  });

  it('an empty pusher fires silently — no event without a subject', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 4, r: 4 }, facing: 2, registers: [1, 2, 3, 4, 5] }];
    const result = run(makeState(board, [racer('a', 0, 0)]));

    expect(eventsOf(result.events, 'pusher-fired')).toHaveLength(0);
  });

  it('pusher-fired carries the hex, the shove direction and the victim; the move is pushed', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 5, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(eventsOf(result.events, 'pusher-fired')[0]).toEqual({
      type: 'pusher-fired',
      at: { q: 2, r: 2 },
      dir: 5,
      player: 'a',
    });
    expect(eventsOf(result.events, 'racer-moved')[0]).toEqual({
      type: 'racer-moved',
      player: 'a',
      from: { q: 2, r: 2 },
      to: { q: 1, r: 2 },
      pushed: true,
    });
  });

  it('is deterministic and never mutates the input state', () => {
    const board = axialBoard(6, 6);
    board.pushers = [
      { pos: { q: 2, r: 2 }, facing: 2, registers: [1, 3, 5] },
      { pos: { q: 3, r: 2 }, facing: 2, registers: [2, 4] },
    ];
    const state = makeState(board, [racer('a', 2, 2), racer('b', 4, 4)]);
    for (const r of state.racers) state.hands[r.player] = [];
    const programs = { a: [null, null, null, null, null], b: [null, null, null, null, null] };
    const snapshot = structuredClone(state);

    const r1 = executeTurn(state, programs, 7);
    const r2 = executeTurn(state, programs, 7);

    expect(state).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('a board without pushers behaves as before (the field is optional)', () => {
    const board = axialBoard(6, 6);
    delete board.pushers;
    const result = run(makeState(board, [racer('a', 2, 2)]));
    expect(eventsOf(result.events, 'pusher-fired')).toHaveLength(0);
  });
});
