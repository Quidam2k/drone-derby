import { describe, expect, it } from 'vitest';
import { setTile } from '../board';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';

describe('gears (hex)', () => {
  it('a clockwise gear rotates the racer one sixth CW each register', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, { kind: 'gear', cw: true });
    const r = run(makeState(b, [racer('a', 5, 5, 0)])); // idles 5 registers -> 5 sixths CW
    expect(racerOf(r, 'a').facing).toBe(5); // 0 -> 1 -> 2 -> 3 -> 4 -> 5
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    const turns = eventsOf(r.events, 'gear-rotated');
    expect(turns).toHaveLength(5);
    expect(turns[0]).toEqual({ type: 'gear-rotated', player: 'a', cw: true, from: 0, to: 1 });
    expect(turns[4]).toEqual({ type: 'gear-rotated', player: 'a', cw: true, from: 4, to: 5 });
  });

  it('a counter-clockwise gear rotates the racer one sixth CCW each register', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, { kind: 'gear', cw: false });
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    expect(racerOf(r, 'a').facing).toBe(1); // 0 -> 5 -> 4 -> 3 -> 2 -> 1
    const turns = eventsOf(r.events, 'gear-rotated');
    expect(turns).toHaveLength(5);
    expect(turns[0]).toEqual({ type: 'gear-rotated', player: 'a', cw: false, from: 0, to: 5 });
  });

  it('turns: 2 makes a two-sixths gear (CW)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, { kind: 'gear', cw: true, turns: 2 });
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    const turns = eventsOf(r.events, 'gear-rotated');
    expect(turns[0]).toEqual({ type: 'gear-rotated', player: 'a', cw: true, from: 0, to: 2 });
    expect(turns[1]).toMatchObject({ from: 2, to: 4 });
    expect(turns[2]).toMatchObject({ from: 4, to: 0 }); // wraps
    expect(racerOf(r, 'a').facing).toBe(4); // 10 sixths = 4 mod 6
  });

  it('turns: 2 makes a two-sixths gear (CCW)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, { kind: 'gear', cw: false, turns: 2 });
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    expect(eventsOf(r.events, 'gear-rotated')[0]).toEqual({
      type: 'gear-rotated',
      player: 'a',
      cw: false,
      from: 0,
      to: 4,
    });
    expect(racerOf(r, 'a').facing).toBe(2); // -10 sixths = 2 mod 6
  });

  it('turns: 1 is the same as the default', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 5 }, { kind: 'gear', cw: true, turns: 1 });
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    expect(eventsOf(r.events, 'gear-rotated')[0]).toMatchObject({ from: 0, to: 1 });
  });

  it('a racer that walks onto a gear is turned the same register', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 3 }, { kind: 'gear', cw: true });
    const r = run(makeState(b, [racer('a', 4, 3, 2)]), { a: [card('move1', 500)] });
    // Registers 1-5 all end on the gear: 5 sixths CW from facing 2 -> 7 mod 6 = 1.
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'gear-rotated')).toHaveLength(5);
    expect(racerOf(r, 'a').facing).toBe(1);
  });

  it('a racer that walks off a gear stops turning', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 3 }, { kind: 'gear', cw: true });
    const r = run(makeState(b, [racer('a', 5, 3, 2)]), {
      a: [null, null, card('move1', 500)],
    });
    // Registers 1 and 2 turn it 2 -> 3 -> 4; register 3 walks off along facing 4 (-1,+1)
    // before the gear can turn it again.
    expect(eventsOf(r.events, 'gear-rotated')).toHaveLength(2);
    expect(racerOf(r, 'a').facing).toBe(4);
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 4 });
  });

  it('turns every racer standing on a gear independently', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 2, r: 2 }, { kind: 'gear', cw: true });
    setTile(b, { q: 7, r: 7 }, { kind: 'gear', cw: false });
    const r = run(makeState(b, [racer('a', 2, 2, 0), racer('b', 7, 7, 0)]));
    expect(racerOf(r, 'a').facing).toBe(5);
    expect(racerOf(r, 'b').facing).toBe(1);
  });
});

describe('whirlpools (hex)', () => {
  it('turn one sixth like a gear and burn 1 per register ended on them (source whirlpool)', () => {
    const b = axialBoard(5, 5);
    setTile(b, { q: 2, r: 2 }, { kind: 'whirlpool', cw: true });
    const r = run(makeState(b, [racer('a', 2, 2, 0)]));
    const turns = eventsOf(r.events, 'gear-rotated');
    expect(turns).toHaveLength(5);
    expect(turns[0]).toEqual({ type: 'gear-rotated', player: 'a', cw: true, from: 0, to: 1 });
    expect(racerOf(r, 'a').facing).toBe(5);
    const burns = eventsOf(r.events, 'damage').filter((e) => e.source === 'whirlpool');
    expect(burns).toHaveLength(5);
    expect(burns[0]).toEqual({
      type: 'damage',
      player: 'a',
      amount: 1,
      total: 1,
      source: 'whirlpool',
    });
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  it('a counter-clockwise whirlpool turns the other way', () => {
    const b = axialBoard(5, 5);
    setTile(b, { q: 2, r: 2 }, { kind: 'whirlpool', cw: false });
    const r = run(makeState(b, [racer('a', 2, 2, 0)]));
    expect(eventsOf(r.events, 'gear-rotated')[0]).toMatchObject({ cw: false, from: 0, to: 5 });
    expect(racerOf(r, 'a').facing).toBe(1);
  });

  it('turns: 2 makes a whirlpool spin two sixths per register', () => {
    const b = axialBoard(5, 5);
    setTile(b, { q: 2, r: 2 }, { kind: 'whirlpool', cw: true, turns: 2 });
    const r = run(makeState(b, [racer('a', 2, 2, 0)]));
    expect(eventsOf(r.events, 'gear-rotated')[0]).toMatchObject({ cw: true, from: 0, to: 2 });
    expect(racerOf(r, 'a').facing).toBe(4);
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  it('a racer at 9 damage is destroyed by the whirlpool burn', () => {
    const b = axialBoard(5, 5);
    setTile(b, { q: 2, r: 2 }, { kind: 'whirlpool', cw: true });
    const r = run(makeState(b, [racer('a', 2, 2, 0, { damage: 9 })]));
    expect(eventsOf(r.events, 'racer-destroyed')).toMatchObject([{ player: 'a', at: { q: 2, r: 2 } }]);
  });
});
