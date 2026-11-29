// Flamer jets on hexes. Active on their printed registers. Burns: 1 per
// active-flamer hex a racer moves onto or through during card movement (walked
// or chain-pushed), 1 for executing a turn card on one, and 1 more in the laser
// segment for ending the register phase on one. Belt and pusher movement is
// board-element movement: no move-through burn.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import type { CardType } from '../types';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

function flamerBurns(result: ReturnType<typeof run>, player: string): number {
  return eventsOf(result.events, 'damage').filter(
    (e) => e.source === 'flamer' && e.player === player,
  ).length;
}

describe('flamers (hex)', () => {
  it('moving through an active flamer burns 1; ending the phase elsewhere adds nothing', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(flamerBurns(result, 'a')).toBe(1);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('the burn event is exact: 1 damage, source flamer, running total', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });
    expect(eventsOf(result.events, 'damage')[0]).toEqual({
      type: 'damage',
      player: 'a',
      amount: 1,
      total: 1,
      source: 'flamer',
    });
  });

  it('ending the register phase on an active flamer burns again: move-on + end-phase = 2', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(flamerBurns(result, 'a')).toBe(2);
  });

  it('moving through a diagonal flamer burns too', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 3, 1)]), {
      a: [card('move2', 700)], // (3,2) then (4,1)
    });

    expect(flamerBurns(result, 'a')).toBe(1);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 1 });
  });

  it('an inactive flamer burns nothing', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [3] }];
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(flamerBurns(result, 'a')).toBe(0);
  });

  it.each(['softLeft', 'softRight', 'hardLeft', 'hardRight', 'aboutFace'] as CardType[])(
    'executing %s on an active flamer burns 1 (plus the end-of-phase burn)',
    (type) => {
      const board = axialBoard(6, 6);
      board.flamers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
      const result = run(makeState(board, [racer('a', 2, 2, 0)]), {
        a: [card(type, 100)],
      });

      expect(flamerBurns(result, 'a')).toBe(2);
      expect(racerOf(result, 'a').facing).not.toBe(0);
    },
  );

  it('idling on an active flamer burns only the end-of-phase point', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(flamerBurns(result, 'a')).toBe(1); // active register 1 only
  });

  it('a flamer active on several registers burns once per register ended on it', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 2, r: 2 }, registers: [1, 2, 5] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(flamerBurns(result, 'a')).toBe(3);
    expect(racerOf(result, 'a').damage).toBe(3);
  });

  it('a chain-pushed racer crossing an active flamer burns too', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 1, 2, 2), racer('b', 2, 2, 0)]), {
      a: [card('move2', 700)],
    });

    // Step 1 shoves b onto the flamer (1 burn); step 2 shoves b off while a
    // walks onto it (1 burn), and a then ends the phase there (1 more).
    expect(flamerBurns(result, 'b')).toBe(1);
    expect(flamerBurns(result, 'a')).toBe(2);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
  });

  it('a belt delivering a racer onto an active flamer causes no move-through burn — only end-of-phase', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(flamerBurns(result, 'a')).toBe(1);
  });

  it('a pusher shoving a racer onto an active flamer causes no move-through burn — only end-of-phase', () => {
    const board = axialBoard(6, 6);
    board.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers: [1] }];
    board.flamers = [{ pos: { q: 3, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2)]));

    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 });
    expect(flamerBurns(result, 'a')).toBe(1);
  });

  it('a racer at 9 damage idling on an active flamer is destroyed by the burn', () => {
    const board = axialBoard(6, 6);
    board.flamers = [{ pos: { q: 2, r: 2 }, registers: [1] }];
    const result = run(makeState(board, [racer('a', 2, 2, 0, { damage: 9 })]));

    expect(eventsOf(result.events, 'racer-destroyed')).toMatchObject([
      { player: 'a', at: { q: 2, r: 2 } },
    ]);
  });
});
