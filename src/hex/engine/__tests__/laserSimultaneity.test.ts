// Laser simultaneity (printed rule). Board and racer lasers resolve in ONE
// segment: every beam is traced from the same position snapshot before any
// damage lands. A racer destroyed by a board laser therefore still returns
// fire that segment, and its body still blocks beams that would otherwise
// pass through its cell. The event stream stays sequential — board
// laser-fired events, then racer laser-fired events, then the damage.

import { describe, expect, it } from 'vitest';
import { axialBoard, eventsOf, makeState, racer, racerOf, run } from './helpers';

/** Events of register 1 only. */
function register1(events: ReturnType<typeof run>['events']) {
  const end = events.findIndex((e) => e.type === 'register-started' && e.register === 2);
  return events.slice(0, end);
}

describe('laser simultaneity', () => {
  it('a racer destroyed by a board laser still returns fire that segment', () => {
    const board = axialBoard(8, 6);
    // Board laser finishes off a (at 9 damage); a faces b and fires anyway.
    board.lasers = [{ pos: { q: 2, r: 0 }, facing: 3, strength: 1 }];
    const result = run(
      makeState(board, [racer('a', 2, 2, 2, { damage: 9 }), racer('b', 5, 2, 5)]),
    );

    expect(eventsOf(result.events, 'racer-destroyed')).toMatchObject([
      { player: 'a', at: { q: 2, r: 2 } },
    ]);
    const aShot = eventsOf(result.events, 'laser-fired').find((e) => e.shooter === 'a')!;
    expect(aShot.hit).toBe('b');
    expect(aShot.path).toEqual([
      { q: 3, r: 2 },
      { q: 4, r: 2 },
      { q: 5, r: 2 },
    ]);
    // b took a's dying shot AND b's own shot hit a (mutual facing).
    expect(racerOf(result, 'b').damage).toBe(1);
  });

  it("a destroyed racer's body still blocks other beams that segment", () => {
    const board = axialBoard(8, 6);
    // Board laser kills a; c fires down the same row and must hit a's hulk,
    // not b sheltering behind it.
    board.lasers = [{ pos: { q: 3, r: 0 }, facing: 3, strength: 1 }];
    const result = run(
      makeState(board, [racer('a', 3, 2, 0, { damage: 9 }), racer('b', 5, 2, 0), racer('c', 0, 2, 2)]),
    );

    // Register 1 only: from register 2 on, a's hulk is off the board and c's
    // beam reaches b legitimately.
    const r1 = register1(result.events);
    const cShot = eventsOf(r1, 'laser-fired').find((e) => e.shooter === 'c')!;
    expect(cShot.hit).toBe('a');
    expect(cShot.path).toEqual([
      { q: 1, r: 2 },
      { q: 2, r: 2 },
      { q: 3, r: 2 },
    ]);
    expect(eventsOf(r1, 'damage').filter((e) => e.player === 'b')).toHaveLength(0);
    // ...and once a is gone, b is shot in register 2.
    const rest = result.events.slice(result.events.indexOf(r1[r1.length - 1]) + 1);
    expect(eventsOf(rest, 'damage').filter((e) => e.player === 'b').length).toBeGreaterThan(0);
  });

  it('two racers at 9 damage facing each other destroy each other', () => {
    const board = axialBoard(8, 6);
    const result = run(
      makeState(board, [
        racer('a', 2, 2, 2, { damage: 9 }),
        racer('b', 5, 2, 5, { damage: 9 }),
      ]),
    );
    const destroyed = eventsOf(result.events, 'racer-destroyed').map((e) => e.player);
    // Damage lands in beam order: a's shot (hitting b) first, then b's (hitting a).
    expect(destroyed).toEqual(['b', 'a']);
    expect(eventsOf(result.events, 'life-lost').map((e) => e.remaining)).toEqual([2, 2]);
  });

  it('diagonal beams are simultaneous too: facing 1 and facing 4 destroy each other', () => {
    const board = axialBoard(8, 6);
    // (2,3) -> (3,2) -> (4,1): a faces 1, b faces its opposite, 4.
    const result = run(
      makeState(board, [
        racer('a', 2, 3, 1, { damage: 9 }),
        racer('b', 4, 1, 4, { damage: 9 }),
      ]),
    );
    const shots = eventsOf(register1(result.events), 'laser-fired');
    expect(shots.map((e) => [e.shooter, e.hit])).toEqual([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(shots[0].path).toEqual([
      { q: 3, r: 2 },
      { q: 4, r: 1 },
    ]);
    expect(eventsOf(result.events, 'racer-destroyed').map((e) => e.player)).toEqual(['b', 'a']);
  });

  it('event stream: board beams, then racer beams, then damage', () => {
    const board = axialBoard(8, 6);
    board.lasers = [{ pos: { q: 2, r: 0 }, facing: 3, strength: 1 }];
    const result = run(makeState(board, [racer('a', 2, 2, 2), racer('b', 5, 2, 5)]));

    const slice = register1(result.events);
    const beams = slice.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'laser-fired');
    const sources = beams.map(({ e }) => (e.type === 'laser-fired' ? e.source : ''));
    expect(sources).toEqual(['board', 'racer', 'racer']);
    const firstDamage = slice.findIndex((e) => e.type === 'damage');
    expect(firstDamage).toBeGreaterThan(beams[beams.length - 1].i);
    // Damage lands in beam order: the board hit on a, then b's hit on a, then a's hit on b.
    expect(
      eventsOf(slice, 'damage').map((e) => [e.player, e.total]),
    ).toEqual([
      ['a', 1],
      ['b', 1],
      ['a', 2],
    ]);
  });
});
