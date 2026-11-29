// Portals on hexes, paired by color. A racer entering a portal during
// movement-card execution — walked or chain-pushed — relocates to the
// same-color twin and continues its movement from there. Twin occupied (or no
// twin) -> the portal is inert floor. Belt and pusher movement never triggers a
// portal.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

describe('portals (hex)', () => {
  it('walking in relocates to the twin and continues the movement there', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'red' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toEqual([
      {
        type: 'racer-teleported',
        player: 'a',
        from: { q: 3, r: 2 },
        to: { q: 5, r: 4 },
        via: 'portal',
      },
    ]);
    // Step 2 of the Move 2 continues from the twin, still heading along facing 2.
    expect(racerOf(result, 'a').pos).toEqual({ q: 6, r: 4 });
    expect(racerOf(result, 'a').facing).toBe(2);
  });

  it('the twin works both ways: entering the second portal lands on the first', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'red' });
    const result = run(makeState(board, [racer('a', 6, 4, 5)]), { a: [card('move1', 500)] });

    expect(eventsOf(result.events, 'racer-teleported')[0]).toMatchObject({
      from: { q: 5, r: 4 },
      to: { q: 3, r: 2 },
    });
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('works along a diagonal facing', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 4 }, { kind: 'portal', color: 'blue' });
    setTile(board, { q: 6, r: 1 }, { kind: 'portal', color: 'blue' });
    const result = run(makeState(board, [racer('a', 2, 5, 1)]), {
      a: [card('move2', 700)], // (3,4) portal -> (6,1), then one more along facing 1 -> (7,0)
    });

    expect(eventsOf(result.events, 'racer-teleported')[0]).toMatchObject({
      from: { q: 3, r: 4 },
      to: { q: 6, r: 1 },
    });
    expect(racerOf(result, 'a').pos).toEqual({ q: 7, r: 0 });
  });

  it('Back-Up into a portal relocates too', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'green' });
    setTile(board, { q: 6, r: 4 }, { kind: 'portal', color: 'green' });
    const result = run(makeState(board, [racer('a', 4, 2, 2)]), {
      a: [card('backUp', 450)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toMatchObject([
      { from: { q: 3, r: 2 }, to: { q: 6, r: 4 }, via: 'portal' },
    ]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 6, r: 4 });
  });

  it('an occupied twin makes the portal inert floor', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'red' });
    const result = run(makeState(board, [racer('a', 2, 2, 2), racer('b', 5, 4, 0)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('an unpaired portal is inert floor', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'blue' }); // different colour: not a twin
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a chain-pushed racer goes through; the pusher then finds the twin occupied', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'blue' });
    setTile(board, { q: 6, r: 2 }, { kind: 'portal', color: 'blue' });
    const result = run(makeState(board, [racer('a', 1, 2, 2), racer('b', 2, 2, 0)]), {
      a: [card('move2', 700)],
    });

    // Step 1: b is pushed into the portal and pops out at the twin.
    // Step 2: a walks into the now-vacant portal hex — twin occupied by b,
    // so a stands on inert floor.
    const jumps = eventsOf(result.events, 'racer-teleported');
    expect(jumps).toHaveLength(1);
    expect(jumps[0]).toMatchObject({ player: 'b', to: { q: 6, r: 2 } });
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 6, r: 2 });
  });

  it('a belt carrying a racer onto a portal does not trigger it', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'red' });
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a pusher shoving a racer onto a portal does not trigger it', () => {
    const board = axialBoard(8, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'portal', color: 'red' });
    setTile(board, { q: 5, r: 4 }, { kind: 'portal', color: 'red' });
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });
});
