// Radioactive waste and radiation floors on hexes. Both burn during the
// laser segment: waste burns a racer ending ANY register phase on it (1
// damage per phase); a radiation floor burns a racer ending the TURN on it
// (register 5 only).

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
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

describe('radioactive waste floors (hex)', () => {
  it('burns 1 damage every register phase the racer ends on it', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'waste' });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    const burns = eventsOf(result.events, 'damage').filter((e) => e.source === 'waste');
    expect(burns).toHaveLength(5);
    expect(registersOf(result.events, 'damage')).toEqual([1, 2, 3, 4, 5]);
    expect(burns[0]).toEqual({ type: 'damage', player: 'a', amount: 1, total: 1, source: 'waste' });
    expect(racerOf(result, 'a').damage).toBe(5);
  });

  it('only phases ENDED on the waste count', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'waste' });
    // Ends register 1 on the waste, walks off in register 2.
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, card('move1', 500)],
    });

    const burns = eventsOf(result.events, 'damage').filter((e) => e.source === 'waste');
    expect(burns).toHaveLength(1);
    expect(racerOf(result, 'a').damage).toBe(1);
  });

  it('walking onto waste burns at the end of that same register', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'waste' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(registersOf(result.events, 'damage')).toEqual([1, 2, 3, 4, 5]);
    expect(racerOf(result, 'a').damage).toBe(5);
  });

  it('burns after the lasers within the segment', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'waste' });
    board.lasers = [{ pos: { q: 5, r: 5 }, facing: 0, strength: 1 }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    const types = result.events.map((e) => e.type);
    expect(types.indexOf('damage')).toBeGreaterThan(types.indexOf('laser-fired'));
  });

  it('a racer at 9 damage dies to the burn', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'waste' });
    const result = run(makeState(board, [racer('a', 2, 2, 0, { damage: 9 })]));

    expect(eventsOf(result.events, 'racer-destroyed')[0]).toMatchObject({ player: 'a' });
  });

  it('burns a powered-down racer too', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'waste' });
    const result = run(makeState(board, [racer('a', 2, 2, 0, { poweredDown: true })]));

    // Power-down repair cleared nothing (0 damage), then 5 phases of burn.
    expect(racerOf(result, 'a').damage).toBe(5);
  });
});

describe('radiation floors (hex)', () => {
  it('burns only the racer that ends the TURN on it — register 5, source radiation', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'radiation' });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    const burns = eventsOf(result.events, 'damage').filter((e) => e.source === 'radiation');
    expect(burns).toHaveLength(1);
    expect(burns[0]).toEqual({
      type: 'damage',
      player: 'a',
      amount: 1,
      total: 1,
      source: 'radiation',
    });
    expect(registersOf(result.events, 'damage')).toEqual([5]);
    expect(racerOf(result, 'a').damage).toBe(1);
  });

  it('leaving before register 5 avoids the burn', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'radiation' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, null, null, card('move1', 500)],
    });

    expect(eventsOf(result.events, 'damage')).toHaveLength(0);
    expect(racerOf(result, 'a').damage).toBe(0);
  });

  it('arriving during register 5 still burns', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'radiation' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, null, null, null, card('move1', 500)],
    });

    const burns = eventsOf(result.events, 'damage').filter((e) => e.source === 'radiation');
    expect(burns).toHaveLength(1);
  });

  it('passing over it in an early register does not burn', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'radiation' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'damage')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('a belt-delivered racer standing there at register 5 burns once', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'radiation' });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(registersOf(result.events, 'damage')).toEqual([5]);
    expect(racerOf(result, 'a').damage).toBe(1);
  });
});
