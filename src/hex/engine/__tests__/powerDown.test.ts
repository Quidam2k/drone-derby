// Power-down (1994 rule). Announced while programming turn N via
// TurnChoices.powerDown; during turn N+1 the racer is down — all damage
// removed at the start of that turn, no program, no laser — while belts,
// gears, pushes and lasers still act on it. At end of the down turn the
// player either stays down (named again) or wakes. Destruction ends it.

import { describe, expect, it } from 'vitest';
import type { Card, GameState, PlayerId, Program } from '../types';
import { setTile } from '../board';
import { handSize } from '../deck';
import type { TurnChoices } from '../execute';
import { executeTurn } from '../execute';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf } from './helpers';

/** Like helpers.run, but with TurnChoices and powered-down racers skipped. */
function runWithChoices(
  state: GameState,
  programs: Record<PlayerId, (Card | null)[]>,
  choices?: TurnChoices,
  seed = 1,
) {
  const full: Record<PlayerId, Program> = {};
  for (const r of state.racers) {
    if (r.eliminated || r.poweredDown) continue;
    const p = prog(...(programs[r.player] ?? []));
    state.hands[r.player] = p.filter((c): c is Card => c !== null);
    full[r.player] = p;
  }
  return executeTurn(state, full, seed, choices);
}

/** drawPile + discardPile + all hands + all locked registers. */
function countCards(state: GameState): number {
  let n = state.deck.drawPile.length + state.deck.discardPile.length;
  for (const hand of Object.values(state.hands)) n += hand.length;
  for (const r of state.racers) n += r.lockedRegisters.filter((c) => c !== null).length;
  return n;
}

function twoRacers(): GameState {
  return makeState(axialBoard(8, 8), [racer('A', 2, 5, 0), racer('B', 6, 6, 3)]);
}

describe('power-down: announcing', () => {
  it('sets poweredDown at end of turn, emits the event, and deals no hand', () => {
    const result = runWithChoices(twoRacers(), {}, { powerDown: ['A'] });

    const a = racerOf(result, 'A');
    expect(a.poweredDown).toBe(true);
    expect(racerOf(result, 'B').poweredDown).toBeUndefined();
    expect(eventsOf(result.events, 'racer-powered-down')).toEqual([
      { type: 'racer-powered-down', player: 'A' },
    ]);
    expect(result.state.hands['A']).toEqual([]);
    expect(result.state.hands['B']).toHaveLength(9);
  });

  it('the powered-down turn needs no program for that player', () => {
    const s = runWithChoices(twoRacers(), {}, { powerDown: ['A'] }).state;
    // Only B submits; prepareTurn would throw for a normal program-less racer.
    expect(() => executeTurn(s, { B: prog() }, 2)).not.toThrow();
  });

  it('an announcement from a racer destroyed the same turn is void', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 2, r: 4 }, { kind: 'pit' });
    const state = makeState(board, [racer('A', 2, 5, 0), racer('B', 6, 6, 3)]);

    const result = runWithChoices(state, { A: [card('move1', 500)] }, { powerDown: ['A'] });

    const a = racerOf(result, 'A');
    expect(a.destroyed).toBe(false); // respawned
    expect(a.justRespawned).toBe(true);
    expect(a.poweredDown).toBeUndefined();
    expect(eventsOf(result.events, 'racer-powered-down')).toHaveLength(0);
  });

  it('a name with no racer, or an eliminated racer, is ignored', () => {
    const state = twoRacers();
    state.racers[1].eliminated = true;
    state.racers[1].lives = 0;
    const result = runWithChoices(state, {}, { powerDown: ['B', 'nobody'] });
    expect(racerOf(result, 'B').poweredDown).toBeUndefined();
    expect(eventsOf(result.events, 'racer-powered-down')).toHaveLength(0);
  });
});

describe('power-down: start-of-turn recovery', () => {
  it('clears all damage via one repair event and releases locked registers to the discard pile', () => {
    const held4 = card('move2', 670);
    const held5 = card('aboutFace', 10);
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 0, {
        poweredDown: true,
        damage: 6, // locks registers 4 and 5
        lockedRegisters: [null, null, null, held4, held5],
      }),
      racer('B', 6, 6, 3),
    ]);
    // The held cards live on the registers, outside the deck.
    state.deck.drawPile = state.deck.drawPile.filter(
      (c) => c.id !== held4.id && c.id !== held5.id,
    );
    expect(countCards(state)).toBe(84);

    const result = executeTurn(state, { B: prog() }, 3);

    expect(eventsOf(result.events, 'repair')).toEqual([
      { type: 'repair', player: 'A', amount: 6, total: 0 },
    ]);
    expect(eventsOf(result.events, 'register-unlocked')).toEqual([
      { type: 'register-unlocked', player: 'A', register: 4, card: held4 },
      { type: 'register-unlocked', player: 'A', register: 5, card: held5 },
    ]);
    const a = racerOf(result, 'A');
    expect(a.damage).toBe(0);
    expect(a.lockedRegisters).toEqual([null, null, null, null, null]);
    expect(result.state.deck.discardPile.map((c) => c.id)).toEqual(
      expect.arrayContaining([held4.id, held5.id]),
    );
    expect(countCards(result.state)).toBe(84);
  });

  it('repair happens before the first register, so no event of the turn precedes it', () => {
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 0, { poweredDown: true, damage: 3 }),
      racer('B', 6, 6, 3),
    ]);
    const result = executeTurn(state, { B: prog() }, 3);
    expect(result.events.slice(0, 2).map((e) => e.type)).toEqual(['turn-started', 'repair']);
  });
});

describe('power-down: the down turn', () => {
  it('is still pushed, carried by belts, and rotated by gears', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 2, r: 4 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(board, { q: 3, r: 4 }, { kind: 'gear', cw: true });
    const state = makeState(board, [
      racer('A', 2, 5, 0, { poweredDown: true }),
      racer('B', 2, 6, 0),
    ]);

    // Register 1: B walks north into A, pushing it onto the belt; the belt
    // carries it east onto the gear, which spins it.
    const result = runWithChoices(state, { B: [card('move1', 500)] });

    expect(eventsOf(result.events, 'racer-moved')).toMatchObject([
      { player: 'A', from: { q: 2, r: 5 }, to: { q: 2, r: 4 }, pushed: true },
      { player: 'B', from: { q: 2, r: 6 }, to: { q: 2, r: 5 }, pushed: false },
    ]);
    expect(eventsOf(result.events, 'conveyor-moved')).toMatchObject([
      { player: 'A', to: { q: 3, r: 4 } },
    ]);
    // It parks on the gear, so it spins there every remaining register.
    const gears = eventsOf(result.events, 'gear-rotated');
    expect(gears).toHaveLength(5);
    expect(gears.every((e) => e.player === 'A' && e.cw)).toBe(true);
    expect(racerOf(result, 'A').facing).toBe(5); // five sixth-turns clockwise from 0
  });

  it('fires no laser but is still shot, and the damage sticks', () => {
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 2, { poweredDown: true }), // faces B — must not fire
      racer('B', 5, 5, 5),
    ]);

    const result = runWithChoices(state, {});

    const racerShots = eventsOf(result.events, 'laser-fired').filter((e) => e.source === 'racer');
    expect(racerShots).toHaveLength(5); // one per register — B only
    expect(racerShots.every((e) => e.shooter === 'B' && e.hit === 'A')).toBe(true);
    expect(racerOf(result, 'A').damage).toBe(5); // stuck at end of turn
    expect(racerOf(result, 'B').damage).toBe(0);
  });

  it('is still hit by a board laser while down', () => {
    const board = axialBoard(8, 8);
    board.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const state = makeState(board, [
      racer('A', 2, 5, 0, { poweredDown: true }),
      racer('B', 6, 6, 3),
    ]);
    const result = runWithChoices(state, {});
    expect(racerOf(result, 'A').damage).toBe(5);
  });

  it('a racer diagonally behind a powered-down one is shielded by it', () => {
    // B fires along facing 4 (-1,+1) from (4,2): (3,3), (2,4). A sits on (3,3).
    const state = makeState(axialBoard(8, 8), [
      racer('A', 3, 3, 0, { poweredDown: true }),
      racer('B', 4, 2, 4),
      racer('C', 2, 4, 0),
    ]);
    const result = runWithChoices(state, {});
    expect(racerOf(result, 'A').damage).toBe(5);
    expect(racerOf(result, 'C').damage).toBe(0);
  });

  it('touches checkpoints where it stands (archive moves, claims in order)', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 2, r: 5 }, { kind: 'checkpoint', n: 1 });
    setTile(board, { q: 6, r: 1 }, { kind: 'checkpoint', n: 2 }); // so claiming 1 can't win
    const state = makeState(board, [
      racer('A', 2, 5, 0, { poweredDown: true, archive: { q: 0, r: 0 } }),
      racer('B', 6, 6, 3),
    ]);

    const result = runWithChoices(state, {});

    const a = racerOf(result, 'A');
    expect(a.checkpoints).toBe(1);
    expect(a.archive).toEqual({ q: 2, r: 5 });
    expect(eventsOf(result.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'A', checkpoint: 1 },
    ]);
  });
});

describe('power-down: staying down and waking', () => {
  it('named again -> stays down; damage taken while down clears at the next turn start', () => {
    const board = axialBoard(8, 8);
    board.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const state = makeState(board, [
      racer('A', 2, 5, 0, { poweredDown: true }),
      racer('B', 6, 6, 3),
    ]);

    const down = runWithChoices(state, {}, { powerDown: ['A'] });
    const a1 = racerOf(down, 'A');
    expect(a1.poweredDown).toBe(true);
    expect(a1.damage).toBe(5); // one board-laser hit per register, kept
    expect(eventsOf(down.events, 'racer-powered-up')).toHaveLength(0);
    expect(down.state.hands['A']).toEqual([]);

    // Move A off the beam so the next clear is visible in the end state.
    down.state.racers[0].pos = { q: 2, r: 3 };
    const next = runWithChoices(down.state, {});
    expect(eventsOf(next.events, 'repair')).toEqual([
      { type: 'repair', player: 'A', amount: 5, total: 0 },
    ]);
    expect(racerOf(next, 'A').damage).toBe(0);
  });

  it('not named -> wakes with the event and a fresh full hand', () => {
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 0, { poweredDown: true }),
      racer('B', 6, 6, 3),
    ]);

    const result = runWithChoices(state, {});

    const a = racerOf(result, 'A');
    expect(a.poweredDown).toBeUndefined();
    expect(eventsOf(result.events, 'racer-powered-up')).toEqual([
      { type: 'racer-powered-up', player: 'A' },
    ]);
    expect(result.state.hands['A']).toHaveLength(handSize(0)); // 9 — damage cleared at turn start
  });

  it('wakes with the damage it took while down, so its hand is smaller', () => {
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 2, { poweredDown: true }),
      racer('B', 5, 5, 5),
    ]);
    const result = runWithChoices(state, {});
    expect(racerOf(result, 'A').damage).toBe(5);
    expect(result.state.hands['A']).toHaveLength(handSize(5));
  });

  it('destroyed while down -> power-down ends, normal respawn, may announce again', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 2, r: 4 }, { kind: 'pit' });
    const state = makeState(board, [
      racer('A', 2, 5, 0, { poweredDown: true }),
      racer('B', 2, 6, 0),
    ]);

    // B pushes the sleeping A into the pit — staying down must not survive it.
    const result = runWithChoices(state, { B: [card('move1', 500)] }, { powerDown: ['A'] });

    const a = racerOf(result, 'A');
    expect(a.destroyed).toBe(false);
    expect(a.lives).toBe(2);
    expect(a.justRespawned).toBe(true);
    expect(a.poweredDown).toBeUndefined();
    expect(eventsOf(result.events, 'racer-powered-up')).toHaveLength(0);

    // Back in play, the player may announce again (riding the same
    // submission as the respawn facing picker).
    const again = runWithChoices(result.state, {}, { powerDown: ['A'], respawnFacing: { A: 4 } });
    const a2 = racerOf(again, 'A');
    expect(a2.poweredDown).toBe(true);
    expect(a2.facing).toBe(4);
  });
});

describe('power-down: determinism', () => {
  it('same inputs twice -> deep-equal results; input state never mutated', () => {
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 0, { poweredDown: true, damage: 4 }),
      racer('B', 6, 6, 3),
    ]);
    state.hands['B'] = [card('move1', 500)];
    const programs = { B: prog(card('move1', 500)) };
    const choices: TurnChoices = { powerDown: ['A'] };
    const snapshot = structuredClone(state);

    const first = executeTurn(state, programs, 7, choices);
    const second = executeTurn(state, programs, 7, choices);

    expect(second).toEqual(first);
    expect(state).toEqual(snapshot);
  });
});
