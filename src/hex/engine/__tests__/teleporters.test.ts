// Teleporters on hexes. A racer executing a MOVEMENT card while standing on
// one appears (card hexes + 2) forward — Move 2 appears 4 forward, Back-Up
// appears 2 FORWARD — ignoring all intervening board elements, walls and
// racers. Destination occupied -> the teleporter doesn't operate and the card
// executes normally. Turn cards are unaffected.

import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

describe('teleporters (hex)', () => {
  it('Move 1 on a teleporter appears 3 hexes forward', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-teleported')[0]).toEqual({
      type: 'racer-teleported',
      player: 'a',
      from: { q: 2, r: 2 },
      to: { q: 5, r: 2 },
      via: 'teleporter',
    });
    expect(eventsOf(result.events, 'racer-moved')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 5, r: 2 });
  });

  it('Move 3 on a teleporter appears 5 hexes forward', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move3', 800)],
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 7, r: 2 });
  });

  it('Back-Up on a teleporter appears 2 hexes FORWARD, not backward', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('backUp', 450)],
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('jumps along a diagonal facing', () => {
    const board = axialBoard(10, 8);
    setTile(board, { q: 2, r: 5 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 5, 1)]), {
      a: [card('move1', 500)], // 3 forward along (1,-1)
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 5, r: 2 });
  });

  it('the jump ignores walls, racers and pits in between', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    setTile(board, { q: 4, r: 2 }, { kind: 'pit' });
    board.walls = [{ q: 2, r: 2, side: 2 }];
    const result = run(makeState(board, [racer('a', 2, 2, 2), racer('b', 3, 2, 0)]), {
      a: [card('move2', 700)], // appears 4 forward at (6,2)
    });

    expect(racerOf(result, 'a').pos).toEqual({ q: 6, r: 2 });
    expect(racerOf(result, 'b').pos).toEqual({ q: 3, r: 2 }); // untouched
    expect(eventsOf(result.events, 'racer-fell')).toHaveLength(0);
  });

  it('an occupied destination stops the teleporter: the card executes normally', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2), racer('b', 5, 2, 0)]), {
      a: [card('move1', 500)], // would appear at (5,2) — b is there
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 3, r: 2 }); // normal Move 1
  });

  it('a turn card on a teleporter is unaffected', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('aboutFace', 60)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').facing).toBe(5);
    expect(racerOf(result, 'a').pos).toEqual({ q: 2, r: 2 });
  });

  it('appearing over a pit drops the racer in', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'teleporter' });
    setTile(board, { q: 5, r: 2 }, { kind: 'pit' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move1', 500)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(1);
    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      cause: 'pit',
      at: { q: 5, r: 2 },
    });
  });

  it('a destination past the rim is an edge death, framed at the last on-board hex', () => {
    const board = axialBoard(6, 6);
    setTile(board, { q: 4, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 4, 2, 2)]), {
      a: [card('move1', 500)], // 3 forward = q 7, off a 6-wide board
    });

    expect(eventsOf(result.events, 'racer-fell')[0]).toMatchObject({
      cause: 'edge',
      at: { q: 5, r: 2 },
    });
  });

  it('walking ONTO a teleporter mid-move does nothing that register', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 3, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [card('move2', 700)],
    });

    expect(eventsOf(result.events, 'racer-teleported')).toHaveLength(0);
    expect(racerOf(result, 'a').pos).toEqual({ q: 4, r: 2 });
  });

  it('a belt delivering a racer onto a teleporter does not fire it; the next card does', () => {
    const board = axialBoard(10, 6);
    setTile(board, { q: 2, r: 2 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 2 }, { kind: 'teleporter' });
    const result = run(makeState(board, [racer('a', 2, 2, 2)]), {
      a: [null, card('move1', 500)],
    });

    // Register 1: belt deposits a on the teleporter. Register 2: Move 1 jumps 3 forward.
    expect(eventsOf(result.events, 'racer-teleported')).toMatchObject([
      { from: { q: 3, r: 2 }, to: { q: 6, r: 2 }, via: 'teleporter' },
    ]);
    expect(racerOf(result, 'a').pos).toEqual({ q: 6, r: 2 });
  });
});
