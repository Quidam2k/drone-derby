// Virtual robots (#8405, the 2005 rule): a robot that respawns onto an
// archive another robot holds — or that another robot respawns onto at the
// same time — comes back virtual. Other robots pass through it: it can't
// push, be pushed, block, shoot or be shot by robots. Board elements and
// board lasers still act on it, and it still claims flags. It becomes solid
// at the start of the first turn it begins alone on its square.

import { describe, expect, it } from 'vitest';
import { emptyBoard, setTile } from '../board';
import { card, eventsOf, makeState, prog, robot, robotOf, run } from './helpers';

const v = (player: string, x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'N') =>
  robot(player, x, y, facing, { virtual: true });
/**
 * A virtual robot alone on its square goes solid as the turn starts, so the
 * scenarios park a second virtual robot ('v2') with it to keep it virtual.
 */
const pairV = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'N') => [
  v('v', x, y, facing),
  v('v2', x, y, facing),
];

describe('virtual robots: respawn', () => {
  it('two robots dying the same turn with one archive both come back on it, virtual', () => {
    const b = emptyBoard('virtual', 10, 10);
    const archive = { x: 5, y: 5 };
    const s = makeState(b, [
      robot('a', 3, 0, 'N', { archive }),
      robot('b', 7, 0, 'N', { archive }),
    ]);
    const r = run(s, { a: prog(card('move1', 500)), b: prog(card('move1', 510)) });
    for (const p of ['a', 'b']) {
      expect(robotOf(r, p).pos).toEqual(archive);
      expect(robotOf(r, p).virtual).toBe(true);
    }
    expect(eventsOf(r.events, 'robot-respawned')).toMatchObject([
      { player: 'a', pos: archive, virtual: true },
      { player: 'b', pos: archive, virtual: true },
    ]);
  });

  it('a robot alone on its archive respawns solid', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [robot('a', 3, 0, 'N', { archive: { x: 5, y: 5 } })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').virtual).toBeUndefined();
    expect(eventsOf(r.events, 'robot-respawned')[0]).not.toHaveProperty('virtual');
  });
});

describe('virtual robots: passing through', () => {
  it('a solid robot walks through a virtual one without pushing it', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [robot('a', 2, 2, 'E'), ...pairV(3, 2)]);
    const r = run(s, { a: prog(card('move2', 700)) });
    expect(robotOf(r, 'a').pos).toEqual({ x: 4, y: 2 });
    expect(robotOf(r, 'v').pos).toEqual({ x: 3, y: 2 });
    expect(eventsOf(r.events, 'robot-moved').every((e) => !e.pushed)).toBe(true);
  });

  it('a virtual robot walks through a solid one, and may end on its square', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [...pairV(2, 4, 'E'), robot('b', 3, 4)]);
    const r = run(s, { v: prog(card('move1', 500)) });
    expect(robotOf(r, 'v').pos).toEqual({ x: 3, y: 4 });
    expect(robotOf(r, 'b').pos).toEqual({ x: 3, y: 4 });
    expect(robotOf(r, 'v').virtual).toBe(true);
  });

  it('a virtual robot and a solid one ride belts into the same square without cancelling', () => {
    const b = emptyBoard('virtual', 10, 10);
    setTile(b, 3, 5, { kind: 'conveyor', dir: 'E', express: false });
    setTile(b, 5, 5, { kind: 'conveyor', dir: 'W', express: false });
    const s = makeState(b, [robot('a', 3, 5), ...pairV(5, 5)]);
    const r = run(s);
    expect(robotOf(r, 'a').pos).toEqual({ x: 4, y: 5 });
    expect(robotOf(r, 'v').pos).toEqual({ x: 4, y: 5 });
  });

  it('a virtual robot still claims a flag', () => {
    const b = emptyBoard('virtual', 10, 10);
    b.flags = [
      { pos: { x: 5, y: 4 }, n: 1 },
      { pos: { x: 9, y: 9 }, n: 2 },
    ];
    const s = makeState(b, [...pairV(5, 5), robot('a', 5, 4, 'S')]);
    const r = run(s, { v: prog(card('move1', 500)) });
    expect(robotOf(r, 'v').checkpoints).toBe(1);
  });
});

describe('virtual robots: lasers', () => {
  it('robot lasers pass through a virtual robot, and it never fires', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [robot('a', 2, 2, 'E'), ...pairV(4, 2, 'W'), robot('b', 6, 2)]);
    const r = run(s);
    // a fires E every register, through v, into b; v faces a but never fires.
    const shots = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'robot');
    expect(shots.some((e) => e.shooter === 'v' || e.shooter === 'v2')).toBe(false);
    expect(shots.some((e) => e.shooter === 'a' && e.hit === 'b')).toBe(true);
    expect(eventsOf(r.events, 'damage').some((e) => e.player === 'v')).toBe(false);
  });

  it('a board laser burns every virtual robot it crosses and stops only at a solid one', () => {
    const b = emptyBoard('virtual', 10, 10);
    b.lasers = [{ pos: { x: 0, y: 5 }, facing: 'E', strength: 1 }];
    const s = makeState(b, [
      ...pairV(2, 5),
      robot('s', 4, 5),
      v('w', 4, 5),
      robot('t', 6, 5),
    ]);
    const r = run(s);
    const board = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'board');
    expect(board[0]).toMatchObject({ hit: 's' });
    expect(board[0].path[board[0].path.length - 1]).toEqual({ x: 4, y: 5 });
    const burned = new Set(eventsOf(r.events, 'damage').map((e) => e.player));
    expect(burned.has('v')).toBe(true);
    expect(burned.has('s')).toBe(true);
    expect(burned.has('w')).toBe(true); // shares the stop square: hit before the beam ends
    expect(burned.has('t')).toBe(false);
  });
});

describe('virtual robots: becoming solid', () => {
  it('a virtual robot that starts a turn alone becomes solid, right after turn-started', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [v('v', 5, 5), robot('a', 2, 2)]);
    const r = run(s);
    expect(robotOf(r, 'v').virtual).toBeUndefined();
    expect(r.events[0].type).toBe('turn-started');
    expect(r.events[1]).toEqual({ type: 'robot-materialized', player: 'v', pos: { x: 5, y: 5 } });
  });

  it('stays virtual while it starts the turn sharing, even if it walks off alone', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [v('v', 5, 5), robot('a', 5, 5)]);
    const r = run(s, { v: prog(card('move1', 500)) });
    expect(robotOf(r, 'v').pos).toEqual({ x: 5, y: 4 });
    expect(robotOf(r, 'v').virtual).toBe(true);
    expect(eventsOf(r.events, 'robot-materialized')).toHaveLength(0);
    // ...and the next turn it starts alone, so it materialises then.
    const next = run(r.state);
    expect(robotOf(next, 'v').virtual).toBeUndefined();
  });

  it('two virtual robots sharing a square both stay virtual', () => {
    const b = emptyBoard('virtual', 10, 10);
    const s = makeState(b, [v('v', 5, 5), v('w', 5, 5)]);
    const r = run(s);
    expect(robotOf(r, 'v').virtual).toBe(true);
    expect(robotOf(r, 'w').virtual).toBe(true);
  });
});
