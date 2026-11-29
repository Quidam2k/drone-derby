// Hedgerow Hustle racers that change how a card MOVES: Hare (leap), Badger
// (immovable, short Move 3), Mouse (slides when shoved) and Squirrel (climbs
// on Move 1, locks early). Every perk and flaw has a plain-racer control: the
// same scenario with no species, showing the default behaviour.
//
// Layout habit: racers that aren't the point face away (facing 0 on a row-5
// scene) so their blowguns hit nothing; assertions are on positions and on the
// movement events, never on blowgun damage unless that is the rule.

import { describe, expect, it } from 'vitest';
import type { Facing, Hex, RacerState } from '../types';
import { createGame } from '../setup';
import { lockedCount } from '../racers';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

const P = (q: number, r: number): Hex => ({ q, r });
const board = () => axialBoard(10, 10);

/** `racer()` for a roster racer: species is the only override. */
const species = (
  id: NonNullable<RacerState['species']>,
  player: string,
  q: number,
  r: number,
  facing: Facing,
  extra: Partial<RacerState> = {},
) => racer(player, q, r, facing, { species: id, ...extra });

describe('Hare (leap, holds 8 cards)', () => {
  const hare = (q = 2, r = 5) => species('hare', 'a', q, r, 2);
  const plain = (q = 2, r = 5) => racer('a', q, r, 2);

  it('a Move 3 starts with one bound of 2 hexes, then one normal step', () => {
    const r = run(makeState(board(), [hare()]), { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(4, 5), pushed: false, leap: true },
      { type: 'racer-moved', player: 'a', from: P(4, 5), to: P(5, 5), pushed: false },
    ]);
  });

  it('control: a plain Move 3 is three single steps, none a leap', () => {
    const r = run(makeState(board(), [plain()]), { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
    const moves = eventsOf(r.events, 'racer-moved');
    expect(moves.map((m) => m.to)).toEqual([P(3, 5), P(4, 5), P(5, 5)]);
    expect(moves.some((m) => m.leap)).toBe(false);
  });

  it('Move 1 and Move 2 never leap', () => {
    const r1 = run(makeState(board(), [hare()]), { a: prog(card('move1', 500)) });
    expect(eventsOf(r1.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(3, 5), pushed: false },
    ]);
    const r2 = run(makeState(board(), [hare()]), { a: prog(card('move2', 700)) });
    const moves = eventsOf(r2.events, 'racer-moved');
    expect(moves.map((m) => m.to)).toEqual([P(3, 5), P(4, 5)]);
    expect(moves.some((m) => m.leap)).toBe(false);
  });

  describe('the hex between is flown over', () => {
    it('a pit there does not kill the hare', () => {
      const b = board();
      b.cells['3,5'] = { kind: 'pit' };
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(eventsOf(r.events, 'racer-fell')).toEqual([]);
      expect(eventsOf(r.events, 'life-lost')).toEqual([]);
      expect(racerOf(r, 'a').lives).toBe(3);
    });

    it('control: a plain racer steps into that pit and falls', () => {
      const b = board();
      b.cells['3,5'] = { kind: 'pit' };
      const r = run(makeState(b, [plain()]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'pit', at: P(3, 5) },
      ]);
      expect(eventsOf(r.events, 'life-lost')).toEqual([
        { type: 'life-lost', player: 'a', remaining: 2 },
      ]);
    });

    it('a racer there is neither pushed nor blocks', () => {
      const r = run(makeState(board(), [hare(), racer('b', 3, 5, 0)]), {
        a: prog(card('move3', 800)),
      });
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(racerOf(r, 'b').pos).toEqual(P(3, 5));
      expect(eventsOf(r.events, 'racer-moved').filter((m) => m.pushed)).toEqual([]);
      expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
    });

    it('control: a plain racer shoves that racer along three times', () => {
      const r = run(makeState(board(), [plain(), racer('b', 3, 5, 0)]), {
        a: prog(card('move3', 800)),
      });
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(racerOf(r, 'b').pos).toEqual(P(6, 5));
      expect(eventsOf(r.events, 'racer-moved').filter((m) => m.pushed)).toHaveLength(3);
    });

    it('a repulsor there is ignored', () => {
      const b = board();
      b.cells['5,5'] = { kind: 'repulsor' };
      const r = run(makeState(b, [hare(4, 5)]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(7, 5));
      expect(eventsOf(r.events, 'repulsed')).toEqual([]);
    });

    it('control: a plain racer is flung back out of that repulsor by the card value', () => {
      const b = board();
      b.cells['5,5'] = { kind: 'repulsor' };
      const r = run(makeState(b, [plain(4, 5)]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'repulsed')).toEqual([
        { type: 'repulsed', player: 'a', from: P(4, 5), to: P(1, 5) },
      ]);
      expect(racerOf(r, 'a').pos).toEqual(P(1, 5));
    });

    it('a flamer there is ignored', () => {
      const b = board();
      b.flamers = [{ pos: P(3, 5), registers: [1] }];
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(eventsOf(r.events, 'damage')).toEqual([]);
    });

    it('control: a plain racer walking through that flamer is burned', () => {
      const b = board();
      b.flamers = [{ pos: P(3, 5), registers: [1] }];
      const r = run(makeState(b, [plain()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(eventsOf(r.events, 'damage')).toEqual([
        { type: 'damage', player: 'a', amount: 1, total: 1, source: 'flamer' },
      ]);
    });
  });

  describe('walls', () => {
    it('a wall on the first edge of the bound blocks it: no movement, the card ends', () => {
      const b = board();
      b.walls.push({ q: 2, r: 5, side: 2 });
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(2, 5));
      expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
      expect(eventsOf(r.events, 'racer-blocked')).toEqual([
        { type: 'racer-blocked', player: 'a', at: P(2, 5), dir: 2 },
      ]);
    });

    it('a wall on the second edge of the bound blocks it: the hare does not move at all', () => {
      const b = board();
      b.walls.push({ q: 3, r: 5, side: 2 }); // between (3,5) and (4,5)
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(2, 5));
      expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
      expect(eventsOf(r.events, 'racer-blocked')).toEqual([
        { type: 'racer-blocked', player: 'a', at: P(2, 5), dir: 2 },
      ]);
    });

    it('a second-edge wall owned by the far cell blocks it too', () => {
      const b = board();
      b.walls.push({ q: 4, r: 5, side: 5 }); // same edge, owned by (4,5)
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(2, 5));
      expect(eventsOf(r.events, 'racer-blocked')).toHaveLength(1);
    });

    it('control: a plain racer walks up to the second-edge wall, one hex in, then is blocked', () => {
      const b = board();
      b.walls.push({ q: 3, r: 5, side: 2 });
      const r = run(makeState(b, [plain()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
      expect(eventsOf(r.events, 'racer-blocked')).toEqual([
        { type: 'racer-blocked', player: 'a', at: P(3, 5), dir: 2 },
      ]);
    });
  });

  describe('the landing hex', () => {
    it('a racer on it is shoved one hex (normal push) and the hare lands', () => {
      const r = run(makeState(board(), [hare(), racer('b', 4, 5, 0)]), {
        a: prog(card('move3', 800)),
      });
      const moves = eventsOf(r.events, 'racer-moved');
      expect(moves.slice(0, 2)).toEqual([
        { type: 'racer-moved', player: 'b', from: P(4, 5), to: P(5, 5), pushed: true },
        { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(4, 5), pushed: false, leap: true },
      ]);
      // the third, normal step shoves b once more
      expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
      expect(racerOf(r, 'b').pos).toEqual(P(6, 5));
    });

    it('control: a plain racer reaches that hex by single steps, no leap event', () => {
      const r = run(makeState(board(), [plain(), racer('b', 4, 5, 0)]), {
        a: prog(card('move3', 800)),
      });
      const moves = eventsOf(r.events, 'racer-moved');
      expect(moves[0]).toEqual({
        type: 'racer-moved',
        player: 'a',
        from: P(2, 5),
        to: P(3, 5),
        pushed: false,
      });
      expect(moves.some((m) => m.leap)).toBe(false);
    });

    it('landing off the board: the hare falls, framed at the hex between', () => {
      const r = run(makeState(board(), [hare(8, 5)]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'edge', at: P(9, 5) },
      ]);
      expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
      expect(eventsOf(r.events, 'life-lost')).toEqual([
        { type: 'life-lost', player: 'a', remaining: 2 },
      ]);
    });

    it('the bound starting on the last hex frames the fall at that hex', () => {
      const r = run(makeState(board(), [hare(9, 5)]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'edge', at: P(9, 5) },
      ]);
    });

    it('control: a plain racer from the same spot first walks onto the rim hex', () => {
      const r = run(makeState(board(), [plain(8, 5)]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'racer-moved')).toEqual([
        { type: 'racer-moved', player: 'a', from: P(8, 5), to: P(9, 5), pushed: false },
      ]);
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'edge', at: P(9, 5) },
      ]);
    });

    it('landing on a pit kills it normally', () => {
      const b = board();
      b.cells['4,5'] = { kind: 'pit' };
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(eventsOf(r.events, 'racer-moved')).toEqual([
        { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(4, 5), pushed: false, leap: true },
      ]);
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'pit', at: P(4, 5) },
      ]);
      expect(eventsOf(r.events, 'life-lost')).toEqual([
        { type: 'life-lost', player: 'a', remaining: 2 },
      ]);
    });
  });

  describe('starting in water', () => {
    it('Move 3 has 2 moves, both spent on the bound: lands 2 away, no third step', () => {
      const b = board();
      b.cells['2,5'] = { kind: 'water' };
      const r = run(makeState(b, [hare()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
      expect(eventsOf(r.events, 'racer-moved')).toEqual([
        { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(4, 5), pushed: false, leap: true },
      ]);
    });

    it('control: a plain racer in the same water makes two single steps', () => {
      const b = board();
      b.cells['2,5'] = { kind: 'water' };
      const r = run(makeState(b, [plain()]), { a: prog(card('move3', 800)) });
      expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
      const moves = eventsOf(r.events, 'racer-moved');
      expect(moves.map((m) => m.to)).toEqual([P(3, 5), P(4, 5)]);
      expect(moves.some((m) => m.leap)).toBe(false);
    });

    it('Move 2 from water is one step and never leaps', () => {
      const b = board();
      b.cells['2,5'] = { kind: 'water' };
      const r = run(makeState(b, [hare()]), { a: prog(card('move2', 700)) });
      expect(eventsOf(r.events, 'racer-moved')).toEqual([
        { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(3, 5), pushed: false },
      ]);
    });
  });

  describe('hand size', () => {
    const spawnBoard = () => {
      const b = axialBoard(4, 4);
      b.cells['0,0'] = { kind: 'spawn', n: 1 };
      b.cells['1,0'] = { kind: 'spawn', n: 2 };
      return b;
    };

    it('createGame deals the hare 8 cards, a plain racer 9', () => {
      const s = createGame(spawnBoard(), ['a', 'b'], 7, ['hare', undefined]);
      expect(s.hands.a).toHaveLength(8);
      expect(s.hands.b).toHaveLength(9);
    });
  });
});

describe('Badger (immovable, Move 3 moves 2)', () => {
  const badger = (q: number, r: number, facing: Facing = 0) =>
    species('badger', 'b', q, r, facing);
  const mover = (q = 2, r = 5) => racer('a', q, r, 2);

  it('a racer moving into it by a card is blocked like a wall; nobody moves', () => {
    const r = run(makeState(board(), [mover(), badger(3, 5)]), { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual(P(2, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(3, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: P(2, 5), dir: 2 },
    ]);
  });

  it('control: a plain racer in the same spot is shoved along three hexes', () => {
    const r = run(makeState(board(), [mover(), racer('b', 3, 5, 0)]), {
      a: prog(card('move3', 800)),
    });
    expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(6, 5));
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
  });

  it('is blocked when the badger is further down a chain (A pushes B into Badger)', () => {
    const r = run(
      makeState(board(), [racer('a', 1, 5, 2), racer('x', 2, 5, 0), badger(3, 5)]),
      { a: prog(card('move1', 500)) },
    );
    expect(racerOf(r, 'a').pos).toEqual(P(1, 5));
    expect(racerOf(r, 'x').pos).toEqual(P(2, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(3, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: P(1, 5), dir: 2 },
    ]);
  });

  it('control: the same chain with a plain racer at the end moves all three', () => {
    const r = run(
      makeState(board(), [racer('a', 1, 5, 2), racer('x', 2, 5, 0), racer('b', 3, 5, 0)]),
      { a: prog(card('move1', 500)) },
    );
    expect(racerOf(r, 'a').pos).toEqual(P(2, 5));
    expect(racerOf(r, 'x').pos).toEqual(P(3, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
  });

  it('a board pusher under the badger still moves it', () => {
    const b = board();
    b.pushers = [{ pos: P(3, 5), facing: 2, registers: [1] }];
    const r = run(makeState(b, [badger(3, 5)]));
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'pusher-fired')).toEqual([
      { type: 'pusher-fired', at: P(3, 5), dir: 2, player: 'b' },
    ]);
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'b', from: P(3, 5), to: P(4, 5), pushed: true },
    ]);
  });

  it('a belt still carries it', () => {
    const b = board();
    b.cells['3,5'] = { kind: 'conveyor', dir: 2, express: false };
    const r = run(makeState(b, [badger(3, 5)]));
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'conveyor-moved')).toEqual([
      { type: 'conveyor-moved', player: 'b', from: P(3, 5), to: P(4, 5), express: false },
    ]);
  });

  it('its Move 3 moves 2 hexes', () => {
    const r = run(makeState(board(), [species('badger', 'a', 2, 5, 2)]), {
      a: prog(card('move3', 800)),
    });
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved').map((m) => m.to)).toEqual([P(3, 5), P(4, 5)]);
  });

  it('control: a plain Move 3 moves 3 hexes', () => {
    const r = run(makeState(board(), [racer('a', 2, 5, 2)]), { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(3);
  });

  it('Move 1 and Move 2 are unchanged', () => {
    const r1 = run(makeState(board(), [species('badger', 'a', 2, 5, 2)]), {
      a: prog(card('move1', 500)),
    });
    expect(racerOf(r1, 'a').pos).toEqual(P(3, 5));
    const r2 = run(makeState(board(), [species('badger', 'a', 2, 5, 2)]), {
      a: prog(card('move2', 700)),
    });
    expect(racerOf(r2, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r2.events, 'racer-moved')).toHaveLength(2);
  });
});

describe('Mouse (draws 10, slides 2 when shoved)', () => {
  const shover = () => racer('a', 2, 5, 2);
  const mouse = (q = 3, r = 5) => species('mouse', 'b', q, r, 0);
  const plainVictim = (q = 3, r = 5) => racer('b', q, r, 0);

  it('createGame deals the mouse 10 cards, a plain racer 9', () => {
    const b = axialBoard(4, 4);
    b.cells['0,0'] = { kind: 'spawn', n: 1 };
    b.cells['1,0'] = { kind: 'spawn', n: 2 };
    const s = createGame(b, ['a', 'b'], 7, ['mouse', undefined]);
    expect(s.hands.a).toHaveLength(10);
    expect(s.hands.b).toHaveLength(9);
  });

  it('shoved by a card move it travels 2 hexes (two pushed moves); the shover advances 1', () => {
    const r = run(makeState(board(), [shover(), mouse()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(5, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'b', from: P(3, 5), to: P(4, 5), pushed: true },
      { type: 'racer-moved', player: 'a', from: P(2, 5), to: P(3, 5), pushed: false },
      { type: 'racer-moved', player: 'b', from: P(4, 5), to: P(5, 5), pushed: true },
    ]);
  });

  it('control: a plain racer is shoved exactly 1 hex', () => {
    const r = run(makeState(board(), [shover(), plainVictim()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved').filter((m) => m.player === 'b')).toHaveLength(1);
  });

  it('the slide stops at a wall after the first hex', () => {
    const b = board();
    b.walls.push({ q: 4, r: 5, side: 2 });
    const r = run(makeState(b, [shover(), mouse()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved').filter((m) => m.player === 'b')).toHaveLength(1);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'b', at: P(4, 5), dir: 2 },
    ]);
  });

  it('control: a plain racer shoved before the same wall just stops (no blocked event)', () => {
    const b = board();
    b.walls.push({ q: 4, r: 5, side: 2 });
    const r = run(makeState(b, [shover(), plainVictim()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
  });

  it('into a pit on the first hex it just falls (no further event)', () => {
    const b = board();
    b.cells['4,5'] = { kind: 'pit' };
    const r = run(makeState(b, [shover(), mouse()]), { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-moved').filter((m) => m.player === 'b')).toEqual([
      { type: 'racer-moved', player: 'b', from: P(3, 5), to: P(4, 5), pushed: true },
    ]);
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'b', cause: 'pit', at: P(4, 5) },
    ]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
  });

  it('a pit on the second hex swallows the sliding mouse', () => {
    const b = board();
    b.cells['5,5'] = { kind: 'pit' };
    const r = run(makeState(b, [shover(), mouse()]), { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-moved').filter((m) => m.player === 'b')).toHaveLength(2);
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'b', cause: 'pit', at: P(5, 5) },
    ]);
  });

  it('control: a plain racer shoved before the same pit survives on the hex before it', () => {
    const b = board();
    b.cells['5,5'] = { kind: 'pit' };
    const r = run(makeState(b, [shover(), plainVictim()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-fell')).toEqual([]);
  });

  it('sliding into another racer shoves that racer', () => {
    const r = run(makeState(board(), [shover(), mouse(), racer('c', 5, 5, 0)]), {
      a: prog(card('move1', 500)),
    });
    expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(5, 5));
    expect(racerOf(r, 'c').pos).toEqual(P(6, 5));
    expect(eventsOf(r.events, 'racer-moved').filter((m) => m.player === 'c')).toEqual([
      { type: 'racer-moved', player: 'c', from: P(5, 5), to: P(6, 5), pushed: true },
    ]);
  });

  it('control: a plain racer shoved 1 hex never reaches the racer behind', () => {
    const r = run(makeState(board(), [shover(), plainVictim(), racer('c', 5, 5, 0)]), {
      a: prog(card('move1', 500)),
    });
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(racerOf(r, 'c').pos).toEqual(P(5, 5));
  });

  it('a board pusher moves it only 1 hex', () => {
    const b = board();
    b.pushers = [{ pos: P(3, 5), facing: 2, registers: [1] }];
    const r = run(makeState(b, [mouse()]));
    expect(racerOf(r, 'b').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'b', from: P(3, 5), to: P(4, 5), pushed: true },
    ]);
  });
});

describe('Squirrel (climbs on Move 1, locks from 4 damage)', () => {
  const squirrel = (q = 3, r = 5, facing: Facing = 2) => species('squirrel', 'a', q, r, facing);
  const plain = (q = 3, r = 5, facing: Facing = 2) => racer('a', q, r, facing);
  /** The wall on the edge between (3,5) and (4,5), owned by the near cell. */
  const nearWall = () => {
    const b = board();
    b.walls.push({ q: 3, r: 5, side: 2 });
    return b;
  };

  it('its Move 1 crosses the wall on the edge it leaves through (near-cell wall)', () => {
    const r = run(makeState(nearWall(), [squirrel()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'a', from: P(3, 5), to: P(4, 5), pushed: false },
    ]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
  });

  it('its Move 1 crosses a wall owned by the cell it enters', () => {
    const b = board();
    b.walls.push({ q: 4, r: 5, side: 5 }); // the same edge, owned by (4,5)
    const r = run(makeState(b, [squirrel()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([]);
  });

  it('control: a plain racer is blocked by the same wall', () => {
    const r = run(makeState(nearWall(), [plain()]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: P(3, 5), dir: 2 },
    ]);
  });

  it.each([
    ['move2', 700],
    ['move3', 800],
  ] as const)('%s is blocked by the wall as normal', (type, priority) => {
    const r = run(makeState(nearWall(), [squirrel()]), { a: prog(card(type, priority)) });
    expect(racerOf(r, 'a').pos).toEqual(P(3, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: P(3, 5), dir: 2 },
    ]);
  });

  it('Back-Up is blocked by the wall as normal', () => {
    // From (4,5) backing west across the same edge.
    const r = run(makeState(nearWall(), [squirrel(4, 5)]), { a: prog(card('backUp', 450)) });
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'a', at: P(4, 5), dir: 5 },
    ]);
  });

  it('pushed by someone else into a wall, it is still blocked', () => {
    const b = board();
    b.walls.push({ q: 4, r: 5, side: 2 }); // east edge of (4,5), where the squirrel stands
    const r = run(makeState(b, [racer('x', 3, 5, 2), species('squirrel', 'a', 4, 5, 0)]), {
      x: prog(card('move1', 500)),
    });
    expect(racerOf(r, 'x').pos).toEqual(P(3, 5));
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(eventsOf(r.events, 'racer-moved')).toEqual([]);
    expect(eventsOf(r.events, 'racer-blocked')).toEqual([
      { type: 'racer-blocked', player: 'x', at: P(3, 5), dir: 2 },
    ]);
  });

  it('control: without the wall the same shove moves the squirrel one hex', () => {
    const r = run(makeState(board(), [racer('x', 3, 5, 2), species('squirrel', 'a', 4, 5, 0)]), {
      x: prog(card('move1', 500)),
    });
    expect(racerOf(r, 'x').pos).toEqual(P(4, 5));
    expect(racerOf(r, 'a').pos).toEqual(P(5, 5));
  });

  describe('locks', () => {
    // A board laser along row 5 (strength 1). The racer starts at (3,6) facing
    // 0 and steps into the beam on one chosen register, so it is hit exactly
    // once, at the end of that register, then leaves it or stays out.
    const beamBoard = () => {
      const b = board();
      b.lasers = [{ pos: P(0, 5), facing: 2, strength: 1 }];
      return b;
    };
    const onRow6 = (extra: Partial<RacerState>) =>
      species('squirrel', 'a', 3, 6, 0, extra);
    const plainRow6 = (extra: Partial<RacerState>) => racer('a', 3, 6, 0, extra);
    const enter = card('move1', 500);

    it('at 4 damage register 5 is locked: a register-locked event when damage crosses 4', () => {
      const r = run(makeState(beamBoard(), [onRow6({ damage: 3 })]), {
        a: prog(null, null, null, null, enter),
      });
      expect(eventsOf(r.events, 'damage')).toEqual([
        { type: 'damage', player: 'a', amount: 1, total: 4 },
      ]);
      expect(eventsOf(r.events, 'register-locked')).toEqual([
        { type: 'register-locked', player: 'a', register: 5, card: enter },
      ]);
      expect(lockedCount(racerOf(r, 'a'))).toBe(1);
      expect(racerOf(r, 'a').lockedRegisters[4]).toEqual(enter);
    });

    it('control: a plain racer at 4 damage has no locks', () => {
      const r = run(makeState(beamBoard(), [plainRow6({ damage: 3 })]), {
        a: prog(null, null, null, null, enter),
      });
      expect(racerOf(r, 'a').damage).toBe(4);
      expect(eventsOf(r.events, 'register-locked')).toEqual([]);
      expect(lockedCount(racerOf(r, 'a'))).toBe(0);
    });

    it('control: a plain racer first locks register 5 at 5 damage', () => {
      const r = run(makeState(beamBoard(), [plainRow6({ damage: 4 })]), {
        a: prog(null, null, null, null, enter),
      });
      expect(eventsOf(r.events, 'register-locked')).toEqual([
        { type: 'register-locked', player: 'a', register: 5, card: enter },
      ]);
      expect(lockedCount(racerOf(r, 'a'))).toBe(1);
    });

    it('at 8 damage all five registers are locked (plain racer: four)', () => {
      // Starts at 7 damage with registers 2-5 already locked. Register 2's
      // locked card walks it out of the beam after the register-1 hit.
      const exit = card('move1', 501);
      const sq = onRow6({
        damage: 7,
        lockedRegisters: [null, exit, null, null, null],
      });
      const r = run(makeState(beamBoard(), [sq]), { a: prog(enter) });
      expect(eventsOf(r.events, 'register-locked')).toEqual([
        { type: 'register-locked', player: 'a', register: 1, card: enter },
      ]);
      expect(racerOf(r, 'a').damage).toBe(8);
      expect(lockedCount(racerOf(r, 'a'))).toBe(5);
    });

    it('control: a plain racer at 8 damage has four registers locked', () => {
      const exit = card('move1', 501);
      const pl = plainRow6({
        damage: 7,
        lockedRegisters: [null, null, null, null, null],
      });
      const r = run(makeState(beamBoard(), [pl]), { a: prog(enter, exit) });
      expect(racerOf(r, 'a').damage).toBe(8);
      expect(lockedCount(racerOf(r, 'a'))).toBe(4);
      // register 1 is the one still free
      expect(eventsOf(r.events, 'register-locked').map((e) => e.register)).toEqual([2]);
    });
  });
});

// A pusher's chain is the board's doing, not a racer's shove: none of the
// shove rules fire, and an immovable racer is carried along with it.
describe('a pusher shoving one racer into another is not a racer shove', () => {
  const pushed = (target: NonNullable<RacerState['species']>, pusherSpecies?: RacerState['species']) => {
    const b = board();
    b.pushers = [{ pos: P(3, 5), facing: 2, registers: [1] }];
    const a = racer('a', 3, 5, 0, pusherSpecies ? { species: pusherSpecies } : {});
    return run(makeState(b, [a, species(target, 'b', 4, 5, 0)]));
  };

  it('a mouse at the end of a pusher chain moves 1, not 2', () => {
    const r = pushed('mouse');
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(5, 5));
    expect(eventsOf(r.events, 'racer-moved').filter((e) => e.player === 'b')).toHaveLength(1);
  });

  it('a hedgehog pushed that way pricks nobody', () => {
    const r = pushed('hedgehog');
    expect(racerOf(r, 'b').pos).toEqual(P(5, 5));
    expect(eventsOf(r.events, 'damage').filter((e) => e.source === 'spines')).toEqual([]);
  });

  it('a stoat on the pusher hurts nobody', () => {
    const r = pushed('mouse', 'stoat');
    expect(eventsOf(r.events, 'damage').filter((e) => e.source === 'bully')).toEqual([]);
  });

  it('a badger at the end of a pusher chain is moved', () => {
    const r = pushed('badger');
    expect(racerOf(r, 'a').pos).toEqual(P(4, 5));
    expect(racerOf(r, 'b').pos).toEqual(P(5, 5));
  });
});
