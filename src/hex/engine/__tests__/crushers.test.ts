// Overhead crushers on hexes. A crusher slams after gears on the registers
// printed on it, destroying any racer in its hex outright. crusher-crushed is
// the slam visual; the kill itself is the standard racer-destroyed path.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { RESPAWN_DAMAGE, executeTurn } from '../execute';
import type { HexEvent, HexEventLog } from '../events';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

function registersOf(events: HexEventLog, type: HexEvent['type']): number[] {
  const out: number[] = [];
  let register = 0;
  for (const e of events) {
    if (e.type === 'register-started') register = e.register;
    else if (e.type === type) out.push(register);
  }
  return out;
}

describe('crushers (hex)', () => {
  it('destroys the racer in its hex on a scheduled register', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [2, 4] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(registersOf(result.events, 'crusher-crushed')).toEqual([2]);
    expect(eventsOf(result.events, 'crusher-crushed')[0]).toEqual({
      type: 'crusher-crushed',
      player: 'a',
      at: { q: 2, r: 2 },
    });
    expect(eventsOf(result.events, 'racer-destroyed')[0]).toMatchObject({
      player: 'a',
      at: { q: 2, r: 2 },
    });
    expect(eventsOf(result.events, 'life-lost')[0]).toMatchObject({ player: 'a', remaining: 2 });
    // Standard respawn at end of turn.
    expect(racerOf(result, 'a').destroyed).toBe(false);
    expect(racerOf(result, 'a').damage).toBe(RESPAWN_DAMAGE);
  });

  it('crushes only once: a destroyed racer is gone for the later scheduled registers', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [1, 2, 3, 4, 5] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));
    expect(registersOf(result.events, 'crusher-crushed')).toEqual([1]);
    expect(eventsOf(result.events, 'life-lost')).toHaveLength(1);
  });

  it('stays quiet on non-scheduled registers and over an empty hex', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 4, r: 4 }, registers: [1, 2, 3, 4, 5] }];
    const result = run(makeState(board, [racer('a', 0, 0)]));

    expect(eventsOf(result.events, 'crusher-crushed')).toHaveLength(0);
  });

  it('slams after the belts: a belt delivers a racer under it the same register', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    board.crushers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(registersOf(result.events, 'crusher-crushed')).toEqual([1]);
  });

  it('slams after gears: the doomed racer still gets its gear turn first', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'gear', cw: true });
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    const types = result.events.map((e) => e.type);
    const gear = types.indexOf('gear-rotated');
    const slam = types.indexOf('crusher-crushed');
    expect(gear).toBeGreaterThan(-1);
    expect(slam).toBeGreaterThan(gear);
  });

  it('a racer that walks out from under it before the slam survives', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'crusher-crushed')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a racer pushed under it is crushed', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 1, 2, 2), racer('b', 2, 2, 0)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'crusher-crushed')).toMatchObject([{ player: 'b', at: { q: 3, r: 2 } }]);
  });

  it('crushes a powered-down racer like anything else', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 0, { poweredDown: true })]));

    expect(registersOf(result.events, 'crusher-crushed')).toEqual([1]);
  });

  it('is deterministic and never mutates the input state', () => {
    const board = axialBoard(6, 6);
    board.crushers = [{ pos: { q: 2, r: 2 }, registers: [3] }];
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

  it('a board without crushers behaves as before (the field is optional)', () => {
    const board = axialBoard(6, 6);
    delete board.crushers;
    const result = run(makeState(board, [racer('a', 2, 2)]));
    expect(eventsOf(result.events, 'crusher-crushed')).toHaveLength(0);
  });
});
