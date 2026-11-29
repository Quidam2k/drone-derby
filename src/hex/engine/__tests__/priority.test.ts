import { describe, expect, it } from 'vitest';
import { axialBoard } from './helpers';
import { card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

describe('priority ordering', () => {
  it('the higher-priority card moves first', () => {
    const b = axialBoard(10, 10);
    // face-off along +q: whoever moves second pushes the other back
    const s = makeState(b, [racer('a', 2, 5, 2), racer('b', 4, 5, 5)]);
    const r = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 600)),
    });
    // b (600) moves first into (3,5); a (500) then pushes b back to (4,5)
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    const revealed = eventsOf(r.events, 'card-revealed');
    expect(revealed.map((e) => e.player)).toEqual(['b', 'a']);
    expect(eventsOf(r.events, 'racer-moved')).toEqual([
      { type: 'racer-moved', player: 'b', from: { q: 4, r: 5 }, to: { q: 3, r: 5 }, pushed: false },
      { type: 'racer-moved', player: 'b', from: { q: 3, r: 5 }, to: { q: 4, r: 5 }, pushed: true },
      { type: 'racer-moved', player: 'a', from: { q: 2, r: 5 }, to: { q: 3, r: 5 }, pushed: false },
    ]);
  });

  it('priority beats seat order across a whole register, not just a pair', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 1, 1, 0), racer('b', 3, 3, 0), racer('c', 5, 5, 0)]);
    const r = run(s, {
      a: prog(card('move1', 100)),
      b: prog(card('move1', 300)),
      c: prog(card('move1', 200)),
    });
    expect(eventsOf(r.events, 'card-revealed').map((e) => [e.player, e.card.priority])).toEqual([
      ['b', 300],
      ['c', 200],
      ['a', 100],
    ]);
    expect(eventsOf(r.events, 'racer-moved').map((e) => e.player)).toEqual(['b', 'c', 'a']);
  });

  it('priority is re-sorted every register', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 1, 5, 0), racer('b', 5, 5, 0)]);
    const r = run(s, {
      a: prog(card('move1', 100), card('move1', 700)),
      b: prog(card('move1', 200), card('move1', 600)),
    });
    const revealed = eventsOf(r.events, 'card-revealed');
    expect(revealed.map((e) => `${e.register}:${e.player}`)).toEqual(['1:b', '1:a', '2:a', '2:b']);
  });

  it('breaks priority ties by seat order from startPlayerIndex', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 0), racer('b', 6, 5, 0)]);
    const r = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 500)),
    });
    expect(eventsOf(r.events, 'racer-moved').map((e) => e.player)).toEqual(['a', 'b']);
  });

  it('rotates the tie-break as startPlayerIndex advances', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 0), racer('b', 6, 5, 0)]);
    s.startPlayerIndex = 1;
    const r = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 500)),
    });
    expect(eventsOf(r.events, 'racer-moved').map((e) => e.player)).toEqual(['b', 'a']);
    // and it advances (wrapping) for the next turn
    expect(r.state.startPlayerIndex).toBe(0);
  });

  it('with three seats the tie order wraps around from startPlayerIndex', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 1, 1, 0), racer('b', 4, 4, 0), racer('c', 7, 7, 0)]);
    s.startPlayerIndex = 2;
    const r = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 500)),
      c: prog(card('move1', 500)),
    });
    expect(eventsOf(r.events, 'card-revealed').map((e) => e.player)).toEqual(['c', 'a', 'b']);
  });

  it('startPlayerIndex rotates every turn and cycles through every seat', () => {
    const b = axialBoard(10, 10);
    let state = makeState(b, [racer('a', 1, 1, 0), racer('b', 4, 4, 0), racer('c', 7, 7, 0)]);
    const seen: number[] = [state.startPlayerIndex];
    for (let t = 0; t < 4; t++) {
      state = run(state, {}).state;
      seen.push(state.startPlayerIndex);
    }
    expect(seen).toEqual([0, 1, 2, 0, 1]);
    expect(state.turn).toBe(5);
  });

  it('ties are resolved from the rotated seat on the following turn too', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 0), racer('b', 6, 5, 0)]);
    const turn1 = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 500)),
    });
    expect(eventsOf(turn1.events, 'racer-moved').map((e) => e.player)).toEqual(['a', 'b']);
    const turn2 = run(turn1.state, {
      a: prog(card('move1', 510)),
      b: prog(card('move1', 510)),
    });
    expect(eventsOf(turn2.events, 'racer-moved').map((e) => e.player)).toEqual(['b', 'a']);
  });

  it('a tie on a push decides who ends where', () => {
    // a at (2,5) faces +q, b at (4,5) faces -q; equal priority, a is seat 0.
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 2), racer('b', 4, 5, 5)]);
    const r = run(s, {
      a: prog(card('move1', 500)),
      b: prog(card('move1', 500)),
    });
    // a moves first into (3,5); b then pushes a back to (2,5) and takes (3,5)
    expect(racerOf(r, 'a').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
  });
});
