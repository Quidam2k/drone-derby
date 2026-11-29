// Repulsor fields on hexes. A racer that runs into a repulsor hex during card
// movement is flung directly away for its card's value and loses the rest of
// the card; a racer chain-pushed into one is flung by the pushing racer's card
// value and the pusher loses its remaining movement. Flung racers chain-push
// normally. The field is inert to belts and pusher pistons, and field-driven
// flight never re-triggers another field.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

describe('repulsor fields (hex)', () => {
  it('flings the mover back by its card value and eats the rest of the card', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 2 });
    expect(eventsOf(result.events, 'repulsed')[0]).toEqual({
      type: 'repulsed',
      player: 'a',
      from: { q: 2, r: 2 },
      to: { q: 0, r: 2 },
    });
    const moves = eventsOf(result.events, 'racer-moved');
    expect(moves).toHaveLength(2);
    expect(moves.every((m) => m.pushed)).toBe(true);
    // The summary event trails its racer-moved steps.
    const types = result.events.map((e) => e.type);
    expect(types.indexOf('repulsed')).toBeGreaterThan(types.lastIndexOf('racer-moved'));
  });

  it('a Move 1 flings just one hex', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 1, r: 2 });
  });

  it('flings straight back along a diagonal facing', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 6, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 5, 3, 1)]), {
      a: [card('move2', 700)], // blocked by the field at (6,2); flung back along facing 4 twice
    });

    expect(eventsOf(result.events, 'repulsed')[0]).toMatchObject({
      from: { q: 5, r: 3 },
      to: { q: 3, r: 5 },
    });
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(result, 'a').facing).toBe(1); // flight never turns the racer
  });

  it("a racer pushed into a field is flung by the pusher's card value, shoving the pusher back", () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 6, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 4, 2, 2), racer('b', 5, 2, 0)]), {
      a: [card('move2', 700)],
    });

    // b is flung back twice, chain-pushing a each time; a's card ends.
    expect(eventsOf(result.events, 'repulsed')[0]).toMatchObject({
      player: 'b',
      from: { q: 5, r: 2 },
      to: { q: 3, r: 2 },
    });
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 3, r: 2 });
  });

  it('a wall stops the fling', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    board.walls = [{ q: 2, r: 2, side: 5 }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move3', 800)],
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
    expect(eventsOf(result.events, 'repulsed')[0]).toMatchObject({
      from: { q: 2, r: 2 },
      to: { q: 2, r: 2 },
    });
    expect(eventsOf(result.events, 'racer-blocked')).toHaveLength(1);
  });

  it('a flung racer can land in a pit', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    setTile(board, { q: 1, r: 2 }, { kind: 'pit' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      cause: 'pit',
      at: { q: 1, r: 2 },
    });
  });

  it('a flung racer can be thrown off the board', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 1, 2, 2)]), {
      a: [card('move3', 800)], // flung 3 back: (0,2) then off the board
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      cause: 'edge',
      at: { q: 0, r: 2 },
    });
  });

  it('field-driven flight passes over another repulsor without re-triggering', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    setTile(board, { q: 1, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'repulsed')).toHaveLength(1);
    expect(racerOf(result, 'a').pos).toEqual({ q: 0, r: 2 });
  });

  it('a flung racer crossing an active flamer still burns', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 4, r: 2 }, { kind: 'repulsor' });
    board.flamers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 3, 2, 2)]), {
      a: [card('move1', 500)],
    });

    // Flung onto the flamer (1 burn) and ends the phase there (1 more).
    const burns = eventsOf(result.events, 'damage').filter((e) => e.source === 'flamer');
    expect(burns).toHaveLength(2);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
  });

  it('a belt carries a racer ONTO a repulsor hex without a fling; it walks off freely', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, card('move1', 500)],
    });

    // Register 1: belt deposits a on the field (inert to belts).
    // Register 2: a walks off it, unbothered.
    expect(eventsOf(result.events, 'repulsed')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('a pusher shoving a racer onto a repulsor hex does not fling it', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'repulsor' });
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 0)]));

    expect(eventsOf(result.events, 'repulsed')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });
});
