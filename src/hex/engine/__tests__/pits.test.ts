import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { isGameOver } from '../execute';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

describe('pits, lives, respawn', () => {
  it('falling in a pit cancels remaining movement, costs a life, respawns at archive', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 3 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    // steps: (5,4), then (5,3) = pit -> dead; the third step never happens
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(2);
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'a', cause: 'pit', at: { q: 5, r: 3 } },
    ]);
    const a = racerOf(r, 'a');
    expect(a.lives).toBe(2);
    expect(a.damage).toBe(2);
    expect(a.pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-respawned')).toEqual([
      { type: 'racer-respawned', player: 'a', pos: { q: 5, r: 5 }, facing: 0 },
    ]);
  });

  it('events run racer-moved, racer-fell, life-lost, then the end-of-turn respawn', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    const types = r.events.map((e) => e.type);
    const iMoved = types.indexOf('racer-moved');
    expect(types.slice(iMoved, iMoved + 3)).toEqual(['racer-moved', 'racer-fell', 'life-lost']);
    expect(types.indexOf('racer-respawned')).toBeGreaterThan(types.indexOf('life-lost'));
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 2 },
    ]);
  });

  it.each([
    [0, { q: 5, r: 5 }, { q: 5, r: 4 }],
    [1, { q: 4, r: 6 }, { q: 5, r: 5 }],
    [2, { q: 3, r: 5 }, { q: 4, r: 5 }],
    [3, { q: 5, r: 3 }, { q: 5, r: 4 }],
    [4, { q: 6, r: 4 }, { q: 5, r: 5 }],
    [5, { q: 7, r: 5 }, { q: 6, r: 5 }],
  ] as const)(
    'a pit one hex ahead along facing %i swallows the walker',
    (facing, start, pit) => {
      const b = axialBoard(10, 10);
      setTile(b, pit, { kind: 'pit' });
      const s = makeState(b, [racer('a', start.q, start.r, facing)]);
      const r = run(s, { a: prog(card('move2', 700)) });
      expect(eventsOf(r.events, 'racer-fell')).toEqual([
        { type: 'racer-fell', player: 'a', cause: 'pit', at: pit },
      ]);
    },
  );

  it('a racer shoved into a pit falls; the shover stays up', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 3 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0), racer('b', 5, 4, 2)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'b', cause: 'pit', at: { q: 5, r: 3 } },
    ]);
    // the pushed racer still gets its racer-moved onto the pit hex before falling
    expect(eventsOf(r.events, 'racer-moved')[0]).toEqual({
      type: 'racer-moved',
      player: 'b',
      from: { q: 5, r: 4 },
      to: { q: 5, r: 3 },
      pushed: true,
    });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'a').lives).toBe(3);
    expect(racerOf(r, 'b').lives).toBe(2);
    // b's archive was (5,4) and a now stands there, so b shares it, virtual
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'b').virtual).toBe(true);
  });

  it('only the head of a pushed chain falls into the pit', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 7, r: 5 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 4, 5, 2), racer('b', 5, 5, 0), racer('c', 6, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toMatchObject([{ player: 'c', cause: 'pit' }]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 6, r: 5 });
    expect(racerOf(r, 'b').lives).toBe(3);
  });

  it('a hole in a sparse board is off-board: stepping into it is an edge fall', () => {
    const b = axialBoard(10, 10);
    delete b.cells['5,3'];
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move3', 800)) });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(1);
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'a', cause: 'edge', at: { q: 5, r: 4 } },
    ]);
    expect(racerOf(r, 'a').lives).toBe(2);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
  });

  it('a racer shoved into a hole falls with cause edge, framed at its last hex', () => {
    const b = axialBoard(10, 10);
    delete b.cells['5,3'];
    const s = makeState(b, [racer('a', 5, 5, 0), racer('b', 5, 4, 2)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'b', cause: 'edge', at: { q: 5, r: 4 } },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
  });

  it('lives decrement once per death across turns, damage resets to 2 each respawn', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    let state = makeState(b, [racer('a', 5, 5, 0)]);
    const lives: number[] = [];
    for (let t = 0; t < 2; t++) {
      const r = run(state, { a: prog(card('move1', 500)) });
      state = r.state;
      lives.push(racerOf(r, 'a').lives);
      expect(racerOf(r, 'a').damage).toBe(2);
      expect(racerOf(r, 'a').facing).toBe(0);
      expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    }
    expect(lives).toEqual([2, 1]);
    expect(racerOf({ state, events: [] }, 'a').eliminated).toBe(false);
  });

  it('a racer with one life left is eliminated permanently', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0, { lives: 1 })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 0 },
    ]);
    expect(eventsOf(r.events, 'player-eliminated')).toEqual([
      { type: 'player-eliminated', player: 'a' },
    ]);
    expect(eventsOf(r.events, 'racer-respawned')).toHaveLength(0);
    expect(racerOf(r, 'a').eliminated).toBe(true);
    // sole player eliminated -> game over with no winner
    expect(r.state.winner).toBeNull();
    expect(isGameOver(r.state)).toBe(true);
  });

  it('last racer standing wins when the other player is eliminated', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0, { lives: 1 }), racer('b', 0, 0, 2)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(r.state.winner).toBe('b');
    expect(eventsOf(r.events, 'game-won')).toEqual([
      { type: 'game-won', player: 'b', reason: 'last-standing' },
    ]);
    expect(isGameOver(r.state)).toBe(true);
  });

  it('with three racers, one elimination does not end the game', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    const s = makeState(b, [
      racer('a', 5, 5, 0, { lives: 1 }),
      racer('b', 0, 0, 2),
      racer('c', 9, 9, 5),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').eliminated).toBe(true);
    expect(r.state.winner).toBeNull();
    expect(isGameOver(r.state)).toBe(false);
  });

  it('respawns at the last-touched checkpoint, not the original spawn', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
    setTile(b, { q: 0, r: 0 }, { kind: 'checkpoint', n: 2 }); // so claiming 1 doesn't win
    setTile(b, { q: 5, r: 2 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, {
      // reg 1: onto checkpoint 1 (archive moves there); reg 2: into the pit
      a: prog(card('move1', 500), card('move2', 700)),
    });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toEqual([
      { type: 'checkpoint-claimed', player: 'a', checkpoint: 1 },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 4 });
    expect(racerOf(r, 'a').checkpoints).toBe(1); // claims survive death
  });

  it('respawn faces 0 whatever the racer faced when it died', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 4, r: 6 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 4)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').facing).toBe(0);
    expect(racerOf(r, 'a').justRespawned).toBe(true);
  });

  it('a respawned racer holds no locked registers and 2 damage', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'pit' });
    const locked = card('move1', 490);
    const s = makeState(b, [
      racer('a', 5, 5, 0, { damage: 6, lockedRegisters: [null, null, null, locked, locked] }),
    ]);
    // damage 6 locks registers 4-5; register 1 walks into the pit first
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').damage).toBe(2);
    expect(racerOf(r, 'a').lockedRegisters).toEqual([null, null, null, null, null]);
  });

  it('respawn on an occupied archive shares it, virtual (#8405)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 6, r: 5 }, { kind: 'pit' });
    const s = makeState(b, [racer('a', 5, 5, 2), racer('b', 4, 5, 2)]);
    const r = run(s, {
      // a walks into the pit; b then walks onto a's archive hex (5,5)
      a: prog(card('move1', 600)),
      b: prog(null, card('move1', 500)),
    });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'a').virtual).toBe(true);
    expect(racerOf(r, 'b').virtual).toBeUndefined();
  });

  // Only an archive that is itself a pit sends a racer elsewhere: the first
  // nearest empty non-pit hex, scanned by q then r. Here a's archive is the
  // pit it falls into, (6,5); its ring is (5,5) (5,6) (6,4) (6,6) (7,4) (7,5).
  it('a pit archive falls back to the nearest empty hex, skipping racers and pits', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 6, r: 5 }, { kind: 'pit' });
    setTile(b, { q: 5, r: 6 }, { kind: 'pit' });
    const s = makeState(b, [
      racer('a', 5, 5, 2, { archive: { q: 6, r: 5 } }),
      racer('b', 5, 4, 3),
    ]);
    const r = run(s, {
      a: prog(card('move1', 600)), // into the pit at (6,5)
      b: prog(null, card('move1', 500)), // b steps down onto (5,5)
    });
    expect(racerOf(r, 'b').pos).toEqual({ q: 5, r: 5 });
    // (5,5) has b and (5,6) is a pit, so the scan moves on to (6,4)
    expect(racerOf(r, 'a').pos).toEqual({ q: 6, r: 4 });
    expect(racerOf(r, 'a').virtual).toBeUndefined();
  });

  it('the pit-archive fallback never lands in a hole outside the sparse board', () => {
    const b = axialBoard(10, 10);
    delete b.cells['5,6'];
    delete b.cells['6,4'];
    setTile(b, { q: 6, r: 5 }, { kind: 'pit' });
    const s = makeState(b, [
      racer('a', 5, 5, 2, { archive: { q: 6, r: 5 } }),
      racer('b', 5, 4, 3),
    ]);
    const r = run(s, {
      a: prog(card('move1', 600)),
      b: prog(null, card('move1', 500)),
    });
    // ring around (6,5) minus b on (5,5) and the two holes: (6,6)
    expect(racerOf(r, 'a').pos).toEqual({ q: 6, r: 6 });
  });
});
