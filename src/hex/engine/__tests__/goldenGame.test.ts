// Golden game: a REGRESSION TRIPWIRE for the hex engine, not a correctness
// proof. It plays createGame(FIRST_MEADOW, ['a','b','c'], 350) with the
// dumbest deterministic policy (naiveProgram: the hand in dealt order) and
// pins a compact per-turn digest as an INLINE literal. The literal was
// generated from today's engine, so a green run means "nothing changed",
// never "the rules are right" — the rules are judged by the focused suites
// and by the waypoint assertions at the bottom, which name a rule each.
//
// If this fails, find out WHICH rule moved before editing the literal: the
// racer digest changes first, so the first differing turn names the register
// range to look at.
//
// Seed 350 was chosen by scanning seeds, not at random: its 12-turn game has
// pit falls, board edge falls, respawns, register locks and an unlock, a
// repair, two flag claims, two eliminations and a last-standing win. (The
// first seeds tried ended with nobody claiming a flag.)

import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId, Program } from '../types';
import type { HexEvent } from '../events';
import { FIRST_MEADOW } from '../boards';
import { executeTurn, isGameOver } from '../execute';
import { createGame } from '../setup';
import { naiveProgram } from './helpers';

const SEED = 350;
const PLAYERS = ['a', 'b', 'c'];
const MAX_TURNS = 40;

function countCards(s: GameState): number {
  const held = s.racers.reduce((n, r) => n + r.lockedRegisters.filter((c) => c !== null).length, 0);
  const inHands = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
  return s.deck.drawPile.length + s.deck.discardPile.length + inHands + held;
}

interface TurnDigest {
  turn: number;
  events: number;
  /** `<player> <q>,<r> f<facing> d<damage> l<lives> c<checkpoints>[ X if eliminated]` */
  racers: string[];
}

function playGolden() {
  let state = createGame(FIRST_MEADOW, PLAYERS, SEED);
  const turns: TurnDigest[] = [];
  const counts: Record<string, number> = {};
  const allEvents: HexEvent[][] = [];
  const cardTotals: number[] = [];
  while (!isGameOver(state) && turns.length < MAX_TURNS) {
    const programs: Record<PlayerId, Program> = {};
    for (const r of state.racers) {
      if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
    }
    const turn = state.turn;
    // Turn seed mirrors the hot-seat store's `initialSeed + turn`.
    const result = executeTurn(state, programs, SEED + turn);
    state = result.state;
    for (const e of result.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
    allEvents.push(result.events);
    cardTotals.push(countCards(state));
    turns.push({
      turn,
      events: result.events.length,
      racers: state.racers.map(
        (r) =>
          `${r.player} ${r.pos.q},${r.pos.r} f${r.facing} d${r.damage} l${r.lives} c${r.checkpoints}${r.eliminated ? ' X' : ''}`,
      ),
    });
  }
  const sortedCounts = Object.fromEntries(
    Object.entries(counts).sort(([x], [y]) => (x < y ? -1 : 1)),
  );
  return { state, turns, counts: sortedCounts, allEvents, cardTotals };
}

const EXPECTED_TURNS: TurnDigest[] = [
  { turn: 1, events: 57, racers: ['a 9,0 f1 d0 l3 c0', 'b 9,5 f2 d0 l3 c0', 'c 5,6 f2 d0 l3 c0'] },
  { turn: 2, events: 43, racers: ['a 7,2 f3 d0 l3 c0', 'b 6,6 f0 d2 l2 c0', 'c 3,8 f0 d2 l2 c0'] },
  { turn: 3, events: 57, racers: ['a 8,-1 f5 d0 l3 c0', 'b 6,3 f0 d2 l2 c0', 'c 0,9 f4 d3 l2 c0'] },
  { turn: 4, events: 32, racers: ['a 5,7 f0 d2 l2 c0', 'b 5,3 f2 d2 l2 c0', 'c 3,8 f0 d2 l1 c0'] },
  { turn: 5, events: 59, racers: ['a 4,7 f1 d2 l2 c0', 'b 8,-2 f0 d2 l2 c0', 'c 4,6 f1 d4 l1 c0'] },
  { turn: 6, events: 45, racers: ['a 5,5 f5 d3 l2 c0', 'b 6,6 f0 d2 l1 c0', 'c 4,6 f1 d4 l1 c0'] },
  { turn: 7, events: 64, racers: ['a 6,3 f5 d3 l2 c0', 'b 4,6 f1 d3 l1 c0', 'c 6,5 f4 d5 l1 c0'] },
  { turn: 8, events: 57, racers: ['a 5,5 f1 d3 l2 c0', 'b 4,4 f0 d5 l1 c0', 'c 5,6 f1 d5 l1 c0'] },
  { turn: 9, events: 47, racers: ['a 10,0 f5 d3 l2 c0', 'b 4,2 f0 d5 l0 c0 X', 'c 9,2 f5 d5 l1 c0'] },
  { turn: 10, events: 38, racers: ['a 9,0 f0 d4 l2 c0', 'b 4,2 f0 d5 l0 c0 X', 'c 9,2 f0 d5 l1 c0'] },
  // Turn 11: a respawns virtual on its archive, shared with c (#8405), so in
  // turn 12 it neither shoots nor is shot by c: three fewer laser events.
  { turn: 11, events: 47, racers: ['a 9,-1 f0 d2 l1 c1', 'b 4,2 f0 d5 l0 c0 X', 'c 9,-1 f0 d4 l1 c1'] },
  { turn: 12, events: 29, racers: ['a 9,-3 f3 d2 l1 c1', 'b 4,2 f0 d5 l0 c0 X', 'c 7,-1 f5 d4 l0 c1 X'] },
];

/** Event-type totals across the whole game: pins payload-free drift in every rule family. */
const EXPECTED_COUNTS = {
  'card-revealed': 141,
  'checkpoint-claimed': 2,
  damage: 11,
  'game-won': 1,
  'laser-fired': 129,
  'life-lost': 8,
  'player-eliminated': 2,
  'racer-blocked': 4,
  'racer-fell': 8,
  'racer-moved': 102,
  'racer-respawned': 6,
  'racer-rotated': 72,
  'register-locked': 4,
  'register-started': 59,
  'register-unlocked': 1,
  repair: 1,
  'turn-ended': 12,
  'turn-started': 12,
};

describe('hex golden game — regression tripwire', () => {
  const game = playGolden();

  it('replays turn for turn: events per turn and every racer after every turn', () => {
    expect(game.turns).toHaveLength(EXPECTED_TURNS.length);
    // Compared turn by turn so a failure names the turn that moved.
    for (let i = 0; i < EXPECTED_TURNS.length; i++) {
      expect(game.turns[i], `turn ${i + 1}`).toEqual(EXPECTED_TURNS[i]);
    }
  });

  it('emits exactly the pinned number of each event type over the game', () => {
    expect(game.counts).toEqual(EXPECTED_COUNTS);
  });

  it('ends on turn 12 with a last-standing win for a', () => {
    expect(game.state.turn).toBe(12); // a finished game never advances the turn
    expect(game.state.winner).toBe('a');
    expect(isGameOver(game.state)).toBe(true);
    const wins = game.allEvents.flat().filter((e) => e.type === 'game-won');
    expect(wins).toEqual([{ type: 'game-won', player: 'a', reason: 'last-standing' }]);
  });

  it('is reproducible: a second run gives the identical digest and final state', () => {
    const again = playGolden();
    expect(again.turns).toEqual(game.turns);
    expect(again.state).toEqual(game.state);
  });

  // --- waypoints: each names a rule a human can check -----------------------

  it('keeps all 84 cards in the world after every turn (one shared deck)', () => {
    expect(game.cardTotals).toHaveLength(12);
    for (const [i, total] of game.cardTotals.entries()) expect(total, `turn ${i + 1}`).toBe(84);
  });

  it('a racer that falls respawns with 2 damage, one life down (turn 2: b and c)', () => {
    // After turn 2 both b and c are on 2 damage and 2 lives; a never fell.
    expect(game.turns[1].racers).toEqual([
      'a 7,2 f3 d0 l3 c0',
      'b 6,6 f0 d2 l2 c0',
      'c 3,8 f0 d2 l2 c0',
    ]);
    const fell = game.allEvents[0].concat(game.allEvents[1]).filter((e) => e.type === 'racer-fell');
    expect(fell.length).toBeGreaterThan(0);
  });

  it('a racer out of lives is eliminated and stays where it fell (b from turn 9)', () => {
    for (const t of game.turns.slice(8)) expect(t.racers[1]).toBe('b 4,2 f0 d5 l0 c0 X');
  });

  it('flags are claimed in order: a and c hold flag 1 after turn 11, nobody holds flag 2', () => {
    const claims = game.allEvents.flat().filter((e) => e.type === 'checkpoint-claimed');
    expect(claims).toEqual([
      { type: 'checkpoint-claimed', player: 'a', checkpoint: 1 },
      { type: 'checkpoint-claimed', player: 'c', checkpoint: 1 },
    ]);
  });

  it('the first-turn deal is the documented start: spawns facing 0 with full hands', () => {
    const start = createGame(FIRST_MEADOW, PLAYERS, SEED);
    expect(start.racers.map((r) => `${r.player} ${r.pos.q},${r.pos.r} f${r.facing}`)).toEqual([
      'a 5,7 f0',
      'b 6,6 f0',
      'c 3,8 f0',
    ]);
    for (const p of PLAYERS) expect(start.hands[p]).toHaveLength(9);
  });
});
