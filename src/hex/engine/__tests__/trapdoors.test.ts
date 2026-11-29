// Trap-door pits on hexes. A trap-door is a covered pit with a register
// schedule: on a scheduled register it is a pit for the ENTIRE phase — a racer
// starting the phase on it falls immediately, and one entering it by card
// move, push, or belt falls too. Closed, it is plain floor.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { executeTurn } from '../execute';
import type { HexEvent, HexEventLog } from '../events';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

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

describe('trap-door pits (hex)', () => {
  it('a racer walking onto an open trap-door falls', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [1] });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toEqual({
      type: 'racer-fell',
      player: 'a',
      cause: 'pit',
      at: { q: 3, r: 2 },
    });
    expect(eventsOf(result.events, 'life-lost')[0]).toMatchObject({ player: 'a', remaining: 2 });
  });

  it('a closed trap-door is plain floor', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [5] });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'racer-fell')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('a racer starting the phase on a door that is open falls before its card acts', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'trapdoor', registers: [1] });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(registersOf(result.events, 'racer-fell')).toEqual([1]);
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(0);
    expect(eventsOf(result.events, 'card-revealed')).toHaveLength(0);
  });

  it('opens under a racer standing on it: destroyed at phase start, before its card acts', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 1 }, { kind: 'trapdoor', registers: [2] });
    // Register 1 walks onto the closed door; register 2 opens it underfoot.
    const result = run(makeState(board, [racer('a', 2, 2, 0)]), {
      a: [card('move1', 500), card('move1', 490)],
    });

    expect(registersOf(result.events, 'racer-fell')).toEqual([2]);
    // The register-2 card never executes — the racer died at phase start.
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(1);
  });

  it('kills mid-move: a Move 3 stops the moment it enters the open door', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [1] });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move3', 800)],
    });

    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(1);
    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({ at: { q: 3, r: 2 } });
  });

  it('a belt delivers a racer into an open trap-door and it falls', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [1] });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(eventsOf(result.events, 'conveyor-moved')).toHaveLength(1);
    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      cause: 'pit',
      at: { q: 3, r: 2 },
    });
  });

  it('a belt delivers a racer onto a CLOSED trap-door: it survives', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [2] });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    // Delivered in register 1 (closed). Register 2 opens it underfoot.
    expect(registersOf(result.events, 'racer-fell')).toEqual([2]);
  });

  it('a push into an open trap-door kills the pushed racer', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'trapdoor', registers: [1] });
    const result = run(makeState(board, [racer('a', 1, 2, 2), racer('b', 2, 2, 0)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      player: 'b',
      at: { q: 3, r: 2 },
    });
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
  });

  it('standing on it on a non-scheduled register is safe', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'trapdoor', registers: [3] });
    // Walk off before register 3.
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-fell')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a multi-register schedule drops an idling racer on the first open register only', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 3 }, { kind: 'trapdoor', registers: [2, 4] });
    const result = run(makeState(board, [racer('a', 2, 3, 0)]));

    expect(registersOf(result.events, 'racer-fell')).toEqual([2]);
  });

  it('is deterministic and never mutates the input state', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 3 }, { kind: 'trapdoor', registers: [2, 4] });
    const state = makeState(board, [racer('a', 2, 2, 3)]);
    for (const r of state.racers) state.hands[r.player] = [];
    const programs = { a: [null, null, null, null, null] };
    const snapshot = structuredClone(state);

    const r1 = executeTurn(state, programs, 7);
    const r2 = executeTurn(state, programs, 7);

    expect(state).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });
});

describe('plain pits (hex)', () => {
  it('a racer walking onto a pit falls at that hex', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'pit' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      player: 'a',
      cause: 'pit',
      at: { q: 3, r: 2 },
    });
  });
});
