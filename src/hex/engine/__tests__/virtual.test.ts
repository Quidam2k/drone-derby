// Virtual racers (#8405): a racer that respawns onto an archive another racer
// holds — or that another racer respawns onto at the same time — comes back
// virtual. Other racers pass through it: it can't push, be pushed, block,
// shoot or be shot by racers. Board elements and board lasers still act on
// it. It becomes solid at the start of the first turn it begins alone.
// (Facings used here: 0 = r-1, 2 = q+1, 3 = r+1.)

import { describe, expect, it } from 'vitest';
import type { Facing } from '../types';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

const v = (player: string, q: number, r: number, facing: Facing = 0) =>
  racer(player, q, r, facing, { virtual: true });
/**
 * A virtual racer alone on its hex goes solid as the turn starts, so the
 * scenarios park a second virtual racer ('v2') with it to keep it virtual.
 */
const pairV = (q: number, r: number, facing: Facing = 0) => [
  v('v', q, r, facing),
  v('v2', q, r, facing),
];

describe('virtual racers', () => {
  it('two racers dying the same turn with one archive both come back on it, virtual', () => {
    const b = axialBoard(10, 10);
    const archive = { q: 5, r: 5 };
    const s = makeState(b, [
      racer('a', 3, 0, 0, { archive }),
      racer('b', 7, 0, 0, { archive }),
    ]);
    const r = run(s, { a: prog(card('move1', 500)), b: prog(card('move1', 510)) });
    for (const p of ['a', 'b']) {
      expect(racerOf(r, p).pos).toEqual(archive);
      expect(racerOf(r, p).virtual).toBe(true);
    }
    expect(eventsOf(r.events, 'racer-respawned')).toMatchObject([
      { player: 'a', virtual: true },
      { player: 'b', virtual: true },
    ]);
  });

  it('a solid racer walks through virtual ones without pushing them', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 3, 5, 2), ...pairV(4, 5)]);
    const r = run(s, { a: prog(card('move2', 700)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'v').pos).toEqual({ q: 4, r: 5 });
    expect(eventsOf(r.events, 'racer-moved').every((e) => !e.pushed)).toBe(true);
  });

  it('a virtual racer walks through a solid one', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [...pairV(3, 5, 2), racer('b', 4, 5)]);
    const r = run(s, { v: prog(card('move2', 700)) });
    expect(racerOf(r, 'v').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
  });

  it('racer shots pass through virtual racers, which never fire', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 2), ...pairV(3, 5, 5), racer('b', 4, 5)]);
    const r = run(s);
    const shots = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'racer');
    expect(shots.some((e) => e.shooter === 'v' || e.shooter === 'v2')).toBe(false);
    expect(shots.some((e) => e.shooter === 'a' && e.hit === 'b')).toBe(true);
    expect(eventsOf(r.events, 'damage').some((e) => e.player === 'v')).toBe(false);
  });

  it('a board laser burns every virtual racer it crosses and stops only at a solid one', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const s = makeState(b, [...pairV(2, 5), racer('s', 4, 5), v('w', 4, 5), racer('t', 6, 5)]);
    const r = run(s);
    const board = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'board');
    expect(board[0]).toMatchObject({ hit: 's' });
    const burned = new Set(eventsOf(r.events, 'damage').map((e) => e.player));
    for (const p of ['v', 'v2', 's', 'w']) expect(burned.has(p), p).toBe(true);
    expect(burned.has('t')).toBe(false);
  });

  it('a virtual racer that starts a turn alone becomes solid, right after turn-started', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [v('v', 5, 5), racer('a', 2, 2)]);
    const r = run(s);
    expect(racerOf(r, 'v').virtual).toBeUndefined();
    expect(r.events[0].type).toBe('turn-started');
    expect(r.events[1]).toEqual({ type: 'racer-materialized', player: 'v', pos: { q: 5, r: 5 } });
  });

  it('stays virtual through a turn it started sharing, then turns solid the next', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [v('v', 5, 5), racer('a', 5, 5)]);
    const r = run(s, { v: prog(card('move1', 500)) });
    expect(racerOf(r, 'v').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'v').virtual).toBe(true);
    expect(racerOf(run(r.state), 'v').virtual).toBeUndefined();
  });
});
