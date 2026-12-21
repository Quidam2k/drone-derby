// Property test: play many random-but-legal games on First Meadow and assert
// the hex engine's structural invariants after every turn. Cards must be
// conserved (one shared 84-card deck), hands track damage, locked registers
// hold exactly what the damage level says, and nobody rests in a pit, off the
// board, or sharing a hex.
//
// Deterministic by construction: the only randomness is a seeded mulberry32,
// so a failure reproduces exactly from the reported seed.

import { describe, expect, it } from 'vitest';
import { createGame } from '../setup';
import { executeTurn, isGameOver } from '../execute';
import { FIRST_MEADOW } from '../boards';
import { buildDeck, handSize, isRegisterLocked } from '../deck';
import { inBounds, tileAt } from '../board';
import { hexKey } from '../hex';
import { createRng, shuffle, type Rng } from '../../../engine/rng';
import type { GameState, HexBoardDef, PlayerId, Program } from '../types';
import { naiveProgram } from './helpers';

/** A legal program: distinct cards from the hand in the unlocked registers. */
function randomProgram(state: GameState, player: PlayerId, rng: Rng): Program {
  const racer = state.racers.find((r) => r.player === player);
  if (!racer) throw new Error(`no racer for ${player}`);
  const pool = shuffle(state.hands[player], rng);
  const program: Program = [];
  for (let register = 1; register <= 5; register++) {
    if (isRegisterLocked(racer.damage, register)) {
      program.push(null);
      continue;
    }
    // Occasionally leave a slot idle: null registers are legal and exercise a
    // different path through actingOrder/cleanUpCards than a full program.
    program.push(rng() < 0.1 ? null : (pool.shift() ?? null));
  }
  return program;
}

function randomPrograms(state: GameState, rng: Rng): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const racer of state.racers) {
    if (!racer.eliminated) programs[racer.player] = randomProgram(state, racer.player, rng);
  }
  return programs;
}

function naivePrograms(state: GameState): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const racer of state.racers) {
    if (!racer.eliminated) programs[racer.player] = naiveProgram(state, racer.player);
  }
  return programs;
}

function allCardIds(state: GameState): string[] {
  return [
    ...state.deck.drawPile.map((c) => c.id),
    ...state.deck.discardPile.map((c) => c.id),
    ...Object.values(state.hands)
      .flat()
      .map((c) => c.id),
    ...state.racers.flatMap((r) => r.lockedRegisters.filter((c) => c !== null).map((c) => c!.id)),
  ];
}

/**
 * Every invariant that must hold of a state the engine just produced.
 *
 * A `final` state (game won, or everyone scrapped) skips the between-turns
 * checks: no hand was dealt, racers are not respawned, and the loser may still
 * be lying destroyed where it fell. Card conservation still holds.
 */
function checkInvariants(state: GameState, where: string, final = false): void {
  // Cards are conserved globally: draw + discard + every hand + every locked
  // register is exactly the one 84-card deck, with no id in two places.
  const ids = allCardIds(state);
  expect(ids.length, `${where}: card conservation (shared deck)`).toBe(84);
  expect(new Set(ids).size, `${where}: no duplicate card ids`).toBe(84);

  if (final) return;

  const occupied = new Map<string, PlayerId>();
  for (const racer of state.racers) {
    if (racer.eliminated) continue;
    const who = `${where} / ${racer.player}`;

    // Hand size tracks damage; unlocked registers hold no locked card.
    expect(state.hands[racer.player], `${who}: hand size for damage ${racer.damage}`).toHaveLength(
      handSize(racer.damage),
    );
    for (let register = 1; register <= 5; register++) {
      if (!isRegisterLocked(racer.damage, register)) {
        expect(
          racer.lockedRegisters[register - 1],
          `${who}: register ${register} unlocked at damage ${racer.damage} must hold no card`,
        ).toBeNull();
      }
    }

    expect(racer.damage, `${who}: damage in range`).toBeGreaterThanOrEqual(0);
    expect(racer.damage, `${who}: damage in range`).toBeLessThan(10);
    expect(racer.lives, `${who}: lives in range`).toBeGreaterThan(0);

    // Resting racers are on the board, no two SOLID racers share a hex (a
    // virtual one may, #8405), and none sits in a pit.
    expect(racer.destroyed, `${who}: nobody rests destroyed`).toBe(false);
    const key = hexKey(racer.pos);
    if (!racer.virtual) {
      expect(occupied.has(key), `${who}: shares ${key} with ${occupied.get(key)}`).toBe(false);
      occupied.set(key, racer.player);
    }
    expect(inBounds(state.board, racer.pos), `${who}: on board`).toBe(true);
    expect(tileAt(state.board, racer.pos)?.kind, `${who}: not resting in a pit`).not.toBe('pit');
    expect(inBounds(state.board, racer.archive), `${who}: archive on board`).toBe(true);
  }
}

interface FuzzTally {
  turns: number;
  locks: number;
  deaths: number;
  eliminations: number;
}

function fuzz(board: HexBoardDef, players: PlayerId[], games: number, turns: number): FuzzTally {
  const tally: FuzzTally = { turns: 0, locks: 0, deaths: 0, eliminations: 0 };
  for (let game = 0; game < games; game++) {
    const rng = createRng(0xd20de + game);
    let state = createGame(board, players, 1000 + game);
    checkInvariants(state, `game ${game} / setup`);

    for (let turn = 0; turn < turns; turn++) {
      if (isGameOver(state)) break;
      const before = structuredClone(state);
      const result = executeTurn(state, randomPrograms(state, rng), 5000 + game * 100 + turn);
      expect(state, `game ${game} turn ${turn}: input state mutated`).toEqual(before);
      state = result.state;
      tally.turns++;
      tally.locks += result.events.filter((e) => e.type === 'register-locked').length;
      tally.deaths += result.events.filter((e) => e.type === 'life-lost').length;
      tally.eliminations += result.events.filter((e) => e.type === 'player-eliminated').length;
      checkInvariants(state, `game ${game} turn ${turn}`, isGameOver(state));
    }
  }
  return tally;
}

describe('hex engine invariants (naive programs, multi-turn)', () => {
  it('conserves 84 unique cards every turn of a 3-player game on First Meadow', () => {
    let state = createGame(FIRST_MEADOW, ['alice', 'bob', 'carol'], 77);
    checkInvariants(state, 'setup');
    expect(allCardIds(state)).toHaveLength(84);
    for (let turn = 0; turn < 25 && !isGameOver(state); turn++) {
      state = executeTurn(state, naivePrograms(state), 300 + turn).state;
      checkInvariants(state, `naive turn ${turn}`, isGameOver(state));
    }
  });

  it('the ids in play are exactly the ids of buildDeck(), before and after a turn', () => {
    const state = createGame(FIRST_MEADOW, ['alice', 'bob'], 5);
    const after = executeTurn(state, naivePrograms(state), 9).state;
    const expected = buildDeck()
      .map((c) => c.id)
      .sort();
    expect([...allCardIds(state)].sort()).toEqual(expected);
    expect([...allCardIds(after)].sort()).toEqual(expected);
  });
});

describe('hex engine invariants with damage and locked registers', () => {
  /**
   * alice starts at damage 7 (registers 3-5 locked, hand of 2): the three
   * locked cards come off the draw pile, her other seven dealt cards back to
   * the discard pile, so all 84 stay accounted for.
   */
  function damagedStart(): GameState {
    const state = createGame(FIRST_MEADOW, ['alice', 'bob', 'carol'], 31);
    const alice = state.racers[0];
    const hand = state.hands.alice;
    state.deck.discardPile.push(...hand.splice(2));
    alice.damage = 7;
    alice.lockedRegisters = [null, null, ...state.deck.drawPile.splice(0, 3)];
    return state;
  }

  it('the doctored start state is itself consistent', () => {
    const state = damagedStart();
    expect(state.hands.alice).toHaveLength(handSize(7));
    expect(state.racers[0].lockedRegisters.filter((c) => c !== null)).toHaveLength(3);
    checkInvariants(state, 'damaged setup');
  });

  it('locked cards replay in registers 3-5 and cards stay conserved', () => {
    const start = damagedStart();
    const locked = start.racers[0].lockedRegisters.slice(2);
    const result = executeTurn(start, naivePrograms(start), 12);
    const aliceReveals = result.events.filter(
      (e) => e.type === 'card-revealed' && e.player === 'alice',
    );
    // Alice has only two free registers, then the three locked cards.
    expect(aliceReveals.slice(-3).map((e) => (e.type === 'card-revealed' ? e.card : null))).toEqual(
      locked,
    );
    checkInvariants(result.state, 'damaged turn 1', isGameOver(result.state));
  });

  it('conservation survives many turns from a damaged start', () => {
    let state = damagedStart();
    for (let turn = 0; turn < 20 && !isGameOver(state); turn++) {
      state = executeTurn(state, naivePrograms(state), 40 + turn).state;
      checkInvariants(state, `damaged turn ${turn}`, isGameOver(state));
    }
  });
});

// CPU-bound and deterministic: it passes alone in ~2 s, but under the full
// suite's parallel load the 150-game case brushed the 5 s default (#16238).
describe('hex engine invariants (fuzz)', { timeout: 30_000 }, () => {
  it('holds across 150 random 3-player games on First Meadow', () => {
    const tally = fuzz(FIRST_MEADOW, ['alice', 'bob', 'carol'], 150, 40);
    // The fuzz must actually reach the interesting machinery, or it proves nothing.
    expect(tally.turns).toBeGreaterThan(500);
    expect(tally.locks, 'register-locked events seen').toBeGreaterThan(0);
    expect(tally.deaths, 'life-lost events seen').toBeGreaterThan(0);
  });

  it('holds across 30 random 6-player games on First Meadow', () => {
    fuzz(FIRST_MEADOW, ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'], 30, 40);
  });

  it('holds for a solo game (no pushing, no rival lasers)', () => {
    fuzz(FIRST_MEADOW, ['alice'], 30, 40);
  });
});
