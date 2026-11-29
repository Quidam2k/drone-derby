import { describe, expect, it } from 'vitest';
import type { Card, GameState } from '../types';
import { setTile } from '../board';
import { RESPAWN_DAMAGE } from '../execute';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

const wrenchBoard = () => {
  const b = axialBoard(10, 10);
  setTile(b, { q: 5, r: 4 }, { kind: 'wrench' });
  return b;
};

/**
 * Pull a card out of the shared draw pile by id, so hand-planting it in a
 * locked register keeps the deck at exactly 84 unique cards — the invariant
 * the unlock tests assert on.
 */
function takeFromDeck(s: GameState, id: string): Card {
  const i = s.deck.drawPile.findIndex((c) => c.id === id);
  if (i === -1) throw new Error(`${id} not in draw pile`);
  return s.deck.drawPile.splice(i, 1)[0];
}

function totalCards(s: GameState): number {
  const held = s.racers.reduce((n, r) => n + r.lockedRegisters.filter((c) => c !== null).length, 0);
  const inHands = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
  return s.deck.drawPile.length + s.deck.discardPile.length + inHands + held;
}

describe('end-of-turn repair', () => {
  it('ending the turn on a wrench discards 1 damage and moves the archive there', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 3 })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 2 },
    ]);
    expect(racerOf(r, 'a').damage).toBe(2);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 4 });
  });

  it('works from every approach direction', () => {
    // Walk onto the wrench at (5,4) from each of its six neighbours, facing it.
    const approaches: [number, number, 0 | 1 | 2 | 3 | 4 | 5][] = [
      [5, 5, 0],
      [4, 5, 1],
      [4, 4, 2],
      [5, 3, 3],
      [6, 3, 4],
      [6, 4, 5],
    ];
    for (const [q, rr, facing] of approaches) {
      const s = makeState(wrenchBoard(), [racer('a', q, rr, facing, { damage: 2 })]);
      const r = run(s, { a: prog(card('move1', 500)) });
      expect(racerOf(r, 'a').pos, `from ${q},${rr}`).toEqual({ q: 5, r: 4 });
      expect(racerOf(r, 'a').damage, `from ${q},${rr}`).toBe(1);
    }
  });

  it('an undamaged racer does not repair, but the archive still moves', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'repair')).toHaveLength(0);
    expect(racerOf(r, 'a').damage).toBe(0);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 4 });
  });

  it('repairs only 1 damage per turn, however long it sits on the wrench', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 4, 0, { damage: 3 })]);
    const r = run(s); // idle on the wrench all turn
    expect(eventsOf(r.events, 'repair')).toHaveLength(1);
    expect(racerOf(r, 'a').damage).toBe(2);
  });

  it('passing over a wrench mid-move does not repair — only ending the turn there does', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 3 })]);
    const r = run(s, { a: prog(card('move2', 700)) }); // crosses (5,4), ends (5,3)
    expect(eventsOf(r.events, 'repair')).toHaveLength(0);
    expect(racerOf(r, 'a').damage).toBe(3);
  });

  it('standing on a wrench after register 1 but leaving it repairs nothing', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 3 })]);
    const r = run(s, { a: prog(card('move1', 500), card('move1', 510)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'repair')).toHaveLength(0);
  });

  it('a checkpoint repairs too (flags are repair sites)', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
    const s = makeState(b, [racer('a', 5, 5, 0, { damage: 4 })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(1);
    // Claiming the only checkpoint wins the game; repair is gated on the game
    // continuing, so use a 2-checkpoint board when asserting the repair.
    expect(eventsOf(r.events, 'repair')).toHaveLength(0);
    const b2 = axialBoard(10, 10);
    setTile(b2, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
    setTile(b2, { q: 1, r: 1 }, { kind: 'checkpoint', n: 2 });
    const s2 = makeState(b2, [racer('a', 5, 5, 0, { damage: 4 })]);
    const r2 = run(s2, { a: prog(card('move1', 500)) });
    expect(eventsOf(r2.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 3 },
    ]);
    expect(racerOf(r2, 'a').damage).toBe(3);
  });

  it('a flag overlay on plain floor repairs and moves the archive', () => {
    const b = axialBoard(10, 10);
    b.flags = [
      { pos: { q: 5, r: 4 }, n: 1 },
      { pos: { q: 1, r: 1 }, n: 2 },
    ];
    const s = makeState(b, [racer('a', 5, 5, 0, { damage: 4 })]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 3 },
    ]);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 4 });
  });

  it('a destroyed racer does not repair the turn it died, even respawning onto a wrench', () => {
    const b = wrenchBoard();
    setTile(b, { q: 6, r: 5 }, { kind: 'pit' });
    const s = makeState(b, [
      racer('a', 5, 5, 2, { damage: 4, archive: { q: 5, r: 4 } }),
      racer('b', 0, 0, 0),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) }); // walks into the pit
    expect(eventsOf(r.events, 'racer-fell')).toHaveLength(1);
    expect(eventsOf(r.events, 'repair')).toHaveLength(0);
    const a = racerOf(r, 'a');
    expect(a.pos).toEqual({ q: 5, r: 4 }); // respawned onto the wrench
    expect(a.damage).toBe(RESPAWN_DAMAGE); // untouched by the wrench this turn
  });

  it('repairing 5→4 unlocks register 5 and the freed card joins the shared discard', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 5 })]);
    const locked = takeFromDeck(s, 'aboutFace-10');
    s.racers[0].lockedRegisters[4] = locked;
    const move = takeFromDeck(s, 'move1-500');
    const r = run(s, { a: prog(move) }); // register 5 replays the locked about-face in place

    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 4 },
    ]);
    expect(eventsOf(r.events, 'register-unlocked')).toEqual([
      { type: 'register-unlocked', player: 'a', register: 5, card: locked },
    ]);
    const a = racerOf(r, 'a');
    expect(a.damage).toBe(4);
    expect(a.facing).toBe(3); // move1 north kept 0; the locked about-face turned it round
    expect(a.lockedRegisters).toEqual([null, null, null, null, null]);
    // The freed card flowed back into the shared pool the same turn.
    expect(r.state.deck.discardPile.some((c) => c.id === locked.id)).toBe(true);
    expect(r.state.hands['a']).toHaveLength(5); // 9 - 4
    expect(totalCards(r.state)).toBe(84);
  });

  it('repairing 7→6 frees only register 3; registers 4 and 5 stay locked', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 7 })]);
    const l3 = takeFromDeck(s, 'softLeft-70');
    const l4 = takeFromDeck(s, 'softRight-80');
    const l5 = takeFromDeck(s, 'aboutFace-10');
    s.racers[0].lockedRegisters[2] = l3;
    s.racers[0].lockedRegisters[3] = l4;
    s.racers[0].lockedRegisters[4] = l5;
    const move = takeFromDeck(s, 'move1-500');
    const r = run(s, { a: prog(move) });

    expect(eventsOf(r.events, 'register-unlocked')).toEqual([
      { type: 'register-unlocked', player: 'a', register: 3, card: l3 },
    ]);
    const a = racerOf(r, 'a');
    expect(a.damage).toBe(6);
    expect(a.lockedRegisters).toEqual([null, null, null, l4, l5]);
    expect(r.state.deck.discardPile.some((c) => c.id === l3.id)).toBe(true);
    expect(r.state.deck.discardPile.some((c) => c.id === l4.id)).toBe(false);
    expect(r.state.deck.discardPile.some((c) => c.id === l5.id)).toBe(false);
    expect(totalCards(r.state)).toBe(84);
  });

  it('unlocking a register that locked while idle emits card: null', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 5, 0, { damage: 5 })]);
    // Register 5 locked with nothing in it (the racer idled when it locked).
    const move = takeFromDeck(s, 'move1-500');
    const r = run(s, { a: prog(move) });
    expect(eventsOf(r.events, 'register-unlocked')).toEqual([
      { type: 'register-unlocked', player: 'a', register: 5, card: null },
    ]);
    expect(totalCards(r.state)).toBe(84);
  });

  it('repairing a damage level that locks nothing (4→3) emits no unlock', () => {
    const s = makeState(wrenchBoard(), [racer('a', 5, 4, 0, { damage: 4 })]);
    const r = run(s);
    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 3 },
    ]);
    expect(eventsOf(r.events, 'register-unlocked')).toHaveLength(0);
  });
});
