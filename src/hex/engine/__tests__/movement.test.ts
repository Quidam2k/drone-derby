import { describe, expect, it } from 'vitest';
import type { CardType, Facing } from '../types';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

const board = () => axialBoard(10, 10);

/** Axial step per facing, spelled out here so the tests don't lean on hex.ts. */
const V: Record<Facing, { q: number; r: number }> = {
  0: { q: 0, r: -1 },
  1: { q: 1, r: -1 },
  2: { q: 1, r: 0 },
  3: { q: 0, r: 1 },
  4: { q: -1, r: 1 },
  5: { q: -1, r: 0 },
};
const FACINGS: Facing[] = [0, 1, 2, 3, 4, 5];
const at = (q: number, r: number, f: Facing, n: number) => ({
  q: q + V[f].q * n,
  r: r + V[f].r * n,
});

describe('movement cards', () => {
  it('move1 advances one hex in the facing direction (facing 0 = up, -r)', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'a', from: { q: 5, r: 5 }, to: { q: 5, r: 4 }, pushed: false },
    ]);
  });

  it.each([
    [0, { q: 5, r: 4 }],
    [1, { q: 6, r: 4 }],
    [2, { q: 6, r: 5 }],
    [3, { q: 5, r: 6 }],
    [4, { q: 4, r: 6 }],
    [5, { q: 4, r: 5 }],
  ] as [Facing, { q: number; r: number }][])('move1 facing %i lands on %o', (facing, to) => {
    const s = makeState(board(), [racer('a', 5, 5, facing)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(to);
    expect(racerOf(r, 'a').facing).toBe(facing);
  });

  it.each([
    [0, { q: 5, r: 2 }],
    [1, { q: 8, r: 2 }],
    [2, { q: 8, r: 5 }],
    [3, { q: 5, r: 8 }],
    [4, { q: 2, r: 8 }],
    [5, { q: 2, r: 5 }],
  ] as [Facing, { q: number; r: number }][])('move3 facing %i lands on %o', (facing, to) => {
    const s = makeState(board(), [racer('a', 5, 5, facing)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual(to);
    // one racer-moved per step, each exactly one hex
    const moves = eventsOf(r.events, 'racer-moved');
    expect(moves).toHaveLength(3);
    expect(moves.map((m) => m.to)).toEqual([at(5, 5, facing, 1), at(5, 5, facing, 2), to]);
  });

  it('move2 and move3 advance step by step', () => {
    const s = makeState(board(), [racer('a', 2, 8, 2)]);
    const r = run(s, { a: prog(card('move3', 800), card('move2', 700)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 7, r: 8 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(5);
  });

  it('move2 on the diagonal facing 1 steps (+1,-1) twice', () => {
    const s = makeState(board(), [racer('a', 3, 6, 1)]);
    const r = run(s, { a: prog(card('move2', 700)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
  });

  it.each([
    [0, { q: 5, r: 6 }],
    [1, { q: 4, r: 6 }],
    [2, { q: 4, r: 5 }],
    [3, { q: 5, r: 4 }],
    [4, { q: 6, r: 4 }],
    [5, { q: 6, r: 5 }],
  ] as [Facing, { q: number; r: number }][])(
    'backUp facing %i moves to %o without turning',
    (facing, to) => {
      const s = makeState(board(), [racer('a', 5, 5, facing)]);
      const r = run(s, { a: prog(card('backUp', 450)) });
      expect(racerOf(r, 'a').pos).toEqual(to);
      expect(racerOf(r, 'a').facing).toBe(facing);
      expect(eventsOf(r.events, 'racer-rotated')).toHaveLength(0);
    },
  );

  it('idle registers do nothing', () => {
    const s = makeState(board(), [racer('a', 5, 5, 3)]);
    const r = run(s, { a: prog() });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'card-revealed')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(0);
  });
});

describe('turn cards (sixth-turns; soft = 60, hard = 120, about-face = 180)', () => {
  const ladder: Record<CardType, number> = {
    softLeft: 100,
    softRight: 110,
    hardLeft: 120,
    hardRight: 130,
    aboutFace: 30,
    move1: 0,
    move2: 0,
    move3: 0,
    backUp: 0,
  };

  // start facing -> [softLeft, softRight, hardLeft, hardRight, aboutFace]
  const expected: [Facing, [Facing, Facing, Facing, Facing, Facing]][] = [
    [0, [5, 1, 4, 2, 3]],
    [1, [0, 2, 5, 3, 4]],
    [2, [1, 3, 0, 4, 5]],
    [3, [2, 4, 1, 5, 0]],
    [4, [3, 5, 2, 0, 1]],
    [5, [4, 0, 3, 1, 2]],
  ];
  const kinds: CardType[] = ['softLeft', 'softRight', 'hardLeft', 'hardRight', 'aboutFace'];

  for (const [start, results] of expected) {
    kinds.forEach((kind, i) => {
      it(`${kind} from facing ${start} gives facing ${results[i]}`, () => {
        const s = makeState(board(), [racer('a', 5, 5, start)]);
        const r = run(s, { a: prog(card(kind, ladder[kind])) });
        expect(racerOf(r, 'a').facing).toBe(results[i]);
        expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 }); // turns in place
        expect(eventsOf(r.events, 'racer-rotated')).toEqual([
          { type: 'racer-rotated', player: 'a', from: start, to: results[i] },
        ]);
      });
    });
  }

  it('a chain of turn cards accumulates', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0)]);
    const r = run(s, {
      a: prog(
        card('softRight', 110), // 0 -> 1
        card('hardLeft', 120), // 1 -> 5
        card('aboutFace', 30), // 5 -> 2
        card('softLeft', 100), // 2 -> 1
        card('hardRight', 130), // 1 -> 3
      ),
    });
    expect(eventsOf(r.events, 'racer-rotated').map((e) => e.to)).toEqual([1, 5, 2, 1, 3]);
    expect(racerOf(r, 'a').facing).toBe(3);
  });

  it('soft rights add up to a full circle across two turns', () => {
    const s = makeState(board(), [racer('a', 5, 5, 2)]);
    // Only 5 registers per turn: five soft rights then check 2 + 5 = 7 -> 1.
    const r = run(s, {
      a: prog(
        card('softRight', 110),
        card('softRight', 112),
        card('softRight', 114),
        card('softRight', 116),
        card('softRight', 118),
      ),
    });
    expect(racerOf(r, 'a').facing).toBe(1);
    const r2 = run(r.state, { a: prog(card('softRight', 120)) });
    expect(racerOf(r2, 'a').facing).toBe(2);
  });

  it('a turn then a move heads off along the new axis', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('hardRight', 130), card('move2', 700)) }); // 0 -> 2, then +q twice
    expect(racerOf(r, 'a').pos).toEqual({ q: 7, r: 5 });
  });
});

describe('pushing', () => {
  it('a moving racer pushes a stationary racer one hex', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0), racer('b', 5, 4, 2)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
    const moves = eventsOf(r.events, 'racer-moved');
    // pushed racer shifts first (far end of the chain moves first)
    expect(moves).toEqual([
      { type: 'racer-moved', player: 'b', from: { q: 5, r: 4 }, to: { q: 5, r: 3 }, pushed: true },
      { type: 'racer-moved', player: 'a', from: { q: 5, r: 5 }, to: { q: 5, r: 4 }, pushed: false },
    ]);
  });

  it.each(FACINGS)('pushes along facing %i', (facing) => {
    const from = { q: 5, r: 5 };
    const s = makeState(board(), [
      racer('a', from.q, from.r, facing),
      racer('b', at(5, 5, facing, 1).q, at(5, 5, facing, 1).r, 3),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(at(5, 5, facing, 1));
    expect(racerOf(r, 'b').pos).toEqual(at(5, 5, facing, 2));
  });

  it('a pushed racer keeps its facing', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0), racer('b', 5, 4, 4)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 3 });
    expect(racerOf(r, 'b').facing).toBe(4);
    expect(eventsOf(r.events, 'racer-rotated')).toHaveLength(0);
  });

  it('pushes a chain of two racers', () => {
    const s = makeState(board(), [
      racer('a', 2, 5, 2),
      racer('b', 3, 5, 0),
      racer('c', 4, 5, 0),
    ]);
    const r = run(s, { a: prog(card('move2', 700)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 6, r: 5 });
  });

  it('pushes a chain of three racers along a diagonal, far end first', () => {
    // facing 1 = (+1,-1): a pushes b, c, d one hex up-right.
    const s = makeState(board(), [
      racer('a', 2, 7, 1),
      racer('b', 3, 6, 5),
      racer('c', 4, 5, 3),
      racer('d', 5, 4, 0),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 6 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'd').pos).toEqual({ q: 6, r: 3 });
    expect(eventsOf(r.events, 'racer-moved').map((e) => [e.player, e.pushed])).toEqual([
      ['d', true],
      ['c', true],
      ['b', true],
      ['a', false],
    ]);
    // facings untouched
    expect([racerOf(r, 'b').facing, racerOf(r, 'c').facing, racerOf(r, 'd').facing]).toEqual([5, 3, 0]);
  });

  it('a gap in the line is not pushed through', () => {
    const s = makeState(board(), [
      racer('a', 2, 5, 2),
      racer('b', 3, 5, 0),
      racer('c', 5, 5, 0),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    expect(racerOf(r, 'c').pos).toEqual({ q: 5, r: 5 });
  });

  it('the push repeats on every step of a move3', () => {
    const s = makeState(board(), [racer('a', 2, 5, 2), racer('b', 3, 5, 0)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 6, r: 5 });
    expect(eventsOf(r.events, 'racer-moved').filter((e) => e.pushed)).toHaveLength(3);
  });

  it('backUp pushes too', () => {
    const s = makeState(board(), [racer('a', 5, 5, 0), racer('b', 5, 6, 2)]);
    const r = run(s, { a: prog(card('backUp', 450)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 6 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 7 });
  });
});

describe('falling off the edge', () => {
  // [facing, mover start, victim start]: pushing the victim across the rim.
  const rim: [Facing, { q: number; r: number }, { q: number; r: number }][] = [
    [0, { q: 5, r: 1 }, { q: 5, r: 0 }],
    [1, { q: 4, r: 1 }, { q: 5, r: 0 }],
    [2, { q: 8, r: 5 }, { q: 9, r: 5 }],
    [3, { q: 5, r: 8 }, { q: 5, r: 9 }],
    [4, { q: 6, r: 8 }, { q: 5, r: 9 }],
    [5, { q: 1, r: 5 }, { q: 0, r: 5 }],
  ];

  it.each(rim)('pushing a racer off the board along facing %i destroys it', (facing, a, b) => {
    const s = makeState(board(), [racer('a', a.q, a.r, facing), racer('b', b.q, b.r, 3)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual(b);
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'b', cause: 'edge', at: b },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'b', remaining: 2 },
    ]);
    // the shover moved in; the victim produced no racer-moved
    expect(eventsOf(r.events, 'racer-moved').map((e) => e.player)).toEqual(['a']);
    const respawned = racerOf(r, 'b');
    expect(respawned.destroyed).toBe(false);
    expect(respawned.damage).toBe(2);
    expect(respawned.facing).toBe(0);
    // a stands on b's archive hex, so b shares it, virtual (#8405)
    expect(respawned.pos).toEqual(b);
    expect(respawned.virtual).toBe(true);
  });

  it('respawning onto an occupied archive shares it, virtual (#8405)', () => {
    const s = makeState(board(), [racer('a', 5, 1, 0), racer('b', 5, 0, 2)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 0 });
    expect(racerOf(r, 'a').virtual).toBeUndefined();
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 0 });
    expect(racerOf(r, 'b').virtual).toBe(true);
    expect(racerOf(r, 'b').lives).toBe(2);
    expect(racerOf(r, 'b').facing).toBe(0);
  });

  it('a racer walking off the edge itself is destroyed and respawns where it stood', () => {
    const s = makeState(board(), [racer('a', 0, 5, 5)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'a', cause: 'edge', at: { q: 0, r: 5 } },
    ]);
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(0);
    expect(eventsOf(r.events, 'racer-respawned')).toEqual([
      { type: 'racer-respawned', player: 'a', pos: { q: 0, r: 5 }, facing: 0 },
    ]);
  });

  it('walking off after some steps is framed at the last on-board hex', () => {
    const s = makeState(board(), [racer('a', 1, 5, 5)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(1);
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([
      { player: 'a', cause: 'edge', at: { q: 0, r: 5 } },
    ]);
  });

  it('a chain pushed off the rim kills only the head racer', () => {
    const s = makeState(board(), [
      racer('a', 7, 5, 2),
      racer('b', 8, 5, 3),
      racer('c', 9, 5, 3),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([{ player: 'c', cause: 'edge' }]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 8, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 9, r: 5 });
    expect(racerOf(r, 'b').lives).toBe(3);
  });

  it('a destroyed racer no longer blocks or acts for the rest of the turn', () => {
    // b walks off the rim at register 1; a then walks through b's old hex at register 2.
    const s = makeState(board(), [racer('a', 5, 2, 0), racer('b', 5, 0, 0)]);
    const r = run(s, {
      a: prog(null, card('move2', 700)),
      b: prog(card('move1', 500), card('move1', 510)),
    });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 0 });
    expect(eventsOf(r.events, 'card-revealed').filter((e) => e.player === 'b')).toHaveLength(1);
    expect(eventsOf(r.events, 'racer-moved').filter((e) => e.player === 'b')).toHaveLength(0);
    // b respawns at its archive after the turn, virtual because a stands on it
    expect(eventsOf(r.events, 'racer-respawned')).toEqual([
      { type: 'racer-respawned', player: 'b', pos: { q: 5, r: 0 }, facing: 0, virtual: true },
    ]);
  });
});
