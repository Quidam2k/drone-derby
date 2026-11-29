// House rules on hexes for the transcribed boards whose printed elements have
// no rule text on hand: oil slicks and water (+ currents). Whirlpools live in
// gears.test.ts. The oil slide is capped by the board's cell count.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

describe('oil slicks (hex)', () => {
  it('a racer ending its card on oil slides on until it leaves the oil', () => {
    const board = axialBoard(1, 8); // one column of hexes, facing 0 runs up it
    setTile(board, { q: 0, r: 5 }, { kind: 'oil' });
    setTile(board, { q: 0, r: 4 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 7, 0)]), { a: [card('move2', 500)] });
    // Card ends on (0,5) oil -> slides to (0,4) oil -> slides to (0,3) floor.
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 3 });
    expect(eventsOf(result.events, 'racer-moved').map((e) => e.to)).toEqual([
      { q: 0, r: 6 },
      { q: 0, r: 5 },
      { q: 0, r: 4 },
      { q: 0, r: 3 },
    ]);
  });

  it('a chain of three oil hexes carries the racer past all of them', () => {
    const board = axialBoard(1, 8);
    for (const r of [5, 4, 3]) setTile(board, { q: 0, r }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 6, 0)]), { a: [card('move1', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 2 });
  });

  it('slides along a diagonal facing', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 2, r: 4 }, { kind: 'oil' });
    setTile(board, { q: 3, r: 3 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 1, 5, 1)]), { a: [card('move1', 500)] });
    // (2,4) oil -> (3,3) oil -> (4,2) floor.
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
    expect(racerOf(result, 'a').facing).toBe(1);
  });

  it('sliding is stopped by a wall', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 5 }, { kind: 'oil' });
    board.walls = [{ q: 0, r: 5, side: 0 }];
    const result = run(makeState(board, [racer('a', 0, 6, 0)]), { a: [card('move1', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 5 });
    expect(eventsOf(result.events, 'racer-blocked')).toHaveLength(1);
  });

  it('a racer sliding off oil into a pit falls', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 5 }, { kind: 'oil' });
    setTile(board, { q: 0, r: 4 }, { kind: 'pit' });
    const result = run(makeState(board, [racer('a', 0, 6, 0)]), { a: [card('move1', 500)] });
    expect(eventsOf(result.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'pit', at: { q: 0, r: 4 } },
    ]);
  });

  it('a racer sliding off the board edge falls', () => {
    const board = axialBoard(1, 4);
    setTile(board, { q: 0, r: 1 }, { kind: 'oil' });
    setTile(board, { q: 0, r: 0 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 2, 0)]), { a: [card('move1', 500)] });
    expect(eventsOf(result.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'edge', at: { q: 0, r: 0 } },
    ]);
  });

  it('the slide pushes a racer in its way', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 5 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 6, 0), racer('b', 0, 4, 3)]), {
      a: [card('move1', 500)],
    });
    // a ends on oil (0,5), slides to (0,4) shoving b to (0,3); (0,4) is floor, so it stops.
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 4 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 0, r: 3 });
  });

  it('back-up slides backwards', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 4 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 3, 0)]), { a: [card('backUp', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 5 });
  });

  it('being pushed onto oil does not slide', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 4 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 0, 6, 0), racer('b', 0, 5, 3)]), {
      a: [card('move1', 500)],
    });
    expect(racerOf(result, 'b').pos).toEqual({ q: 0, r: 4 });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 5 });
  });

  it('a belt carrying a racer onto oil does not slide it', () => {
    const board = axialBoard(8, 3);
    setTile(board, { q: 1, r: 1 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 2, r: 1 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 1, 1, 2)]));
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 1 });
  });

  it('a turn card on oil does not slide', () => {
    const board = axialBoard(5, 5);
    setTile(board, { q: 2, r: 2 }, { kind: 'oil' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), { a: [card('hardRight', 100)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(racerOf(result, 'a').facing).toBe(4);
  });
});

describe('water and currents (hex)', () => {
  it('a card begun in water moves one hex less', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 7 }, { kind: 'water' });
    const result = run(makeState(board, [racer('a', 0, 7, 0)]), { a: [card('move3', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 5 });
  });

  it('move 1 begun in water goes nowhere; every card begun there is short', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 7 }, { kind: 'water' });
    const result = run(makeState(board, [racer('a', 0, 7, 0)]), {
      a: [card('move1', 500), card('move2', 490)],
    });
    // Register 1: Move 1 -> 0 hexes. Register 2: Move 2 -> 1 hex, to dry (0,6).
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 6 });
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(1);
  });

  it('Back-Up begun in water goes nowhere', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 3 }, { kind: 'water' });
    const result = run(makeState(board, [racer('a', 0, 3, 0)]), { a: [card('backUp', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 3 });
  });

  it('only the starting hex counts: a card that wades into water is not slowed', () => {
    const board = axialBoard(1, 8);
    setTile(board, { q: 0, r: 6 }, { kind: 'water' });
    setTile(board, { q: 0, r: 5 }, { kind: 'water' });
    const result = run(makeState(board, [racer('a', 0, 7, 0)]), { a: [card('move3', 500)] });
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 4 });
  });

  it('a turn card in water turns normally', () => {
    const board = axialBoard(4, 4);
    setTile(board, { q: 1, r: 1 }, { kind: 'water' });
    const result = run(makeState(board, [racer('a', 1, 1, 0)]), { a: [card('softRight', 500)] });
    expect(racerOf(result, 'a').facing).toBe(1);
  });

  it('a current pulses like a normal belt', () => {
    const board = axialBoard(6, 1);
    setTile(board, { q: 1, r: 0 }, { kind: 'water', current: 2 });
    const result = run(makeState(board, [racer('a', 1, 0, 0)]), {});
    // One pulse in register 1 carries it off the current onto floor.
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 0 });
    expect(eventsOf(result.events, 'conveyor-moved')).toMatchObject([
      { from: { q: 1, r: 0 }, to: { q: 2, r: 0 }, express: false },
    ]);
  });

  it('a card begun in a current is also one hex short, and the pulse then carries the racer on', () => {
    const board = axialBoard(8, 1);
    setTile(board, { q: 1, r: 0 }, { kind: 'water', current: 2 });
    const result = run(makeState(board, [racer('a', 1, 0, 2)]), { a: [card('move3', 500)] });
    // Move 3 from water = 2 hexes: (3,0). The current is behind it; nothing carries it further.
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 0 });
  });
});
