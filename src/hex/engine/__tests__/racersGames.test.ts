// Whole games with a mixed roster on FIRST_MEADOW: the cross-cutting promises
// the per-racer suites cannot make on their own. Cards stay conserved with
// short hands / long hands / early locks in the same game, the engine is
// deterministic and non-mutating with species in play, and no racer ever
// exceeds its own damage ceiling or its own life count.

import { describe, expect, it } from 'vitest';
import { createGame } from '../setup';
import { executeTurn, isGameOver } from '../execute';
import { FIRST_MEADOW } from '../boards';
import { statsOf, type RacerId } from '../racers';
import type { GameState, PlayerId, Program } from '../types';
import type { HexEvent } from '../events';
import { distance } from '../hex';
import { naiveProgram } from './helpers';

const SIX = ['a', 'b', 'c', 'd', 'e', 'f'];
const MAX_TURNS = 40;

const ROSTERS: { name: string; seed: number; species: (RacerId | undefined)[] }[] = [
  {
    name: 'mouse+hare+squirrel+stoat+shrew+mole',
    seed: 11,
    species: ['mouse', 'hare', 'squirrel', 'stoat', 'shrew', 'mole'],
  },
  {
    name: 'same six, different seed',
    seed: 29,
    species: ['mouse', 'hare', 'squirrel', 'stoat', 'shrew', 'mole'],
  },
  {
    name: 'badger+otter+hedgehog+fox+hare+mouse',
    seed: 47,
    species: ['badger', 'otter', 'hedgehog', 'fox', 'hare', 'mouse'],
  },
  {
    name: 'mixed with plain racers',
    seed: 83,
    species: ['squirrel', undefined, 'stoat', undefined, 'hedgehog', 'fox'],
  },
  {
    name: 'reversed seats',
    seed: 131,
    species: ['mole', 'shrew', 'stoat', 'squirrel', 'hare', 'mouse'],
  },
  {
    name: 'fox+squirrel+badger+shrew+otter+hedgehog',
    seed: 977,
    species: ['fox', 'squirrel', 'badger', 'shrew', 'otter', 'hedgehog'],
  },
];

function naivePrograms(state: GameState): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const r of state.racers) {
    if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
  }
  return programs;
}

/** Cards anywhere in the world: draw + discard + hands + locked registers. */
function allCardIds(s: GameState): string[] {
  return [
    ...s.deck.drawPile.map((c) => c.id),
    ...s.deck.discardPile.map((c) => c.id),
    ...Object.values(s.hands).flatMap((h) => h.map((c) => c.id)),
    ...s.racers.flatMap((r) => r.lockedRegisters.filter((c) => c !== null).map((c) => c!.id)),
  ];
}

function expectConserved(s: GameState, where: string): void {
  const ids = allCardIds(s);
  expect(ids.length, `${where}: card conservation`).toBe(84);
  expect(new Set(ids).size, `${where}: unique card ids`).toBe(84);
}

describe('racers: card conservation with mixed rosters', () => {
  for (const roster of ROSTERS) {
    it(`84 unique cards after setup and every turn: ${roster.name} (seed ${roster.seed})`, () => {
      let state = createGame(FIRST_MEADOW, SIX, roster.seed, roster.species);
      expectConserved(state, 'setup');
      let turns = 0;
      for (let t = 0; t < MAX_TURNS && !isGameOver(state); t++) {
        state = executeTurn(state, naivePrograms(state), roster.seed * 100 + t).state;
        turns++;
        expectConserved(state, `turn ${t + 1}`);
      }
      expect(turns).toBeGreaterThan(0);
    });
  }
});

describe('racers: determinism', () => {
  const species: RacerId[] = ['mouse', 'hare', 'squirrel', 'stoat', 'shrew', 'mole'];

  it('same (state, programs, seed) twice gives deep-equal results, input untouched', () => {
    let state = createGame(FIRST_MEADOW, SIX, 61, species);
    for (let t = 0; t < 15 && !isGameOver(state); t++) {
      const programs = naivePrograms(state);
      const before = structuredClone(state);
      const programsBefore = structuredClone(programs);
      const first = executeTurn(state, programs, 900 + t);
      expect(state, `turn ${t + 1}: input state mutated`).toEqual(before);
      expect(programs, `turn ${t + 1}: programs mutated`).toEqual(programsBefore);
      const second = executeTurn(before, programsBefore, 900 + t);
      expect(second.state, `turn ${t + 1}: state differs`).toEqual(first.state);
      expect(second.events, `turn ${t + 1}: events differ`).toEqual(first.events);
      state = first.state;
    }
  });

  it('createGame is deterministic in (board, players, seed, species)', () => {
    expect(createGame(FIRST_MEADOW, SIX, 5, species)).toEqual(
      createGame(FIRST_MEADOW, SIX, 5, species),
    );
  });
});

describe('racers: per-racer ceilings hold over whole games', () => {
  it('damage stays below destroyAt for living racers, lives never exceed the species cap', () => {
    for (const roster of ROSTERS) {
      let state = createGame(FIRST_MEADOW, SIX, roster.seed, roster.species);
      for (let t = 0; t < MAX_TURNS && !isGameOver(state); t++) {
        const result = executeTurn(state, naivePrograms(state), roster.seed * 100 + t);
        state = result.state;
        for (const r of state.racers) {
          const { destroyAt, lives } = statsOf(r);
          const who = `${roster.name} turn ${t + 1} ${r.player} (${r.species ?? 'plain'})`;
          expect(r.lives, `${who}: lives`).toBeLessThanOrEqual(lives);
          expect(r.lives, `${who}: lives`).toBeGreaterThanOrEqual(0);
          if (!r.eliminated && !r.destroyed) {
            expect(r.damage, `${who}: damage`).toBeLessThanOrEqual(destroyAt - 1);
          }
        }
        // Event stream too: a damage event never reports a total past the ceiling.
        for (const e of result.events) {
          if (e.type !== 'damage') continue;
          const r = state.racers.find((x) => x.player === e.player)!;
          expect(e.total, `${roster.name} turn ${t + 1}: damage event total`).toBeLessThanOrEqual(
            statsOf(r).destroyAt,
          );
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Golden game: a REGRESSION TRIPWIRE generated from the current engine, not a
// proof of correctness. A green run means "nothing moved"; the rules are judged
// by the per-racer suites. If it fails, the first differing turn names the
// register range to look at; find out which rule moved before editing the
// literal.
//
// Roster: hare, badger, otter, mouse, hedgehog, stoat in seats a..f, played
// with naiveProgram on FIRST_MEADOW. Seed 0 was chosen by scanning seeds
// 0-399, not at random: its 13-turn game has 16 falls and 12 respawns, 17
// register locks, 45 damage events (4 from hedgehog spines, 4 from stoat
// bully), a hare leap, a flag claim and a last-standing win.

const GOLDEN_SEED = 0;
const GOLDEN_SPECIES: RacerId[] = ['hare', 'badger', 'otter', 'mouse', 'hedgehog', 'stoat'];

interface TurnDigest {
  turn: number;
  events: number;
  /** `<player> <q>,<r> f<facing> d<damage> l<lives> c<checkpoints>[ X if eliminated]` */
  racers: string[];
}

function playGolden(seed: number) {
  let state = createGame(FIRST_MEADOW, SIX, seed, GOLDEN_SPECIES);
  const turns: TurnDigest[] = [];
  const counts: Record<string, number> = {};
  const allEvents: HexEvent[][] = [];
  const cardTotals: number[] = [];
  while (!isGameOver(state) && turns.length < MAX_TURNS) {
    const turn = state.turn;
    const result = executeTurn(state, naivePrograms(state), seed + turn);
    state = result.state;
    for (const e of result.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
    allEvents.push(result.events);
    cardTotals.push(allCardIds(state).length);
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
  { turn: 1, events: 92, racers: ['a 9,4 f0 d1 l3 c0', 'b 7,3 f1 d2 l3 c0', 'c 3,5 f5 d0 l3 c0', 'd 8,5 f0 d2 l2 c0', 'e 1,9 f0 d2 l2 c0', 'f 7,4 f2 d0 l3 c0'] },
  { turn: 2, events: 94, racers: ['a 11,2 f1 d4 l3 c0', 'b 11,-2 f1 d2 l3 c0', 'c 3,6 f4 d0 l3 c0', 'd 8,5 f0 d2 l1 c0', 'e 1,7 f2 d2 l2 c0', 'f 8,5 f5 d0 l3 c0'] },
  { turn: 3, events: 81, racers: ['a 5,7 f0 d2 l2 c0', 'b 6,6 f0 d2 l2 c0', 'c 3,6 f2 d0 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 1,8 f0 d4 l2 c0', 'f 0,8 f4 d1 l3 c0'] },
  { turn: 4, events: 98, racers: ['a 6,3 f1 d7 l2 c0', 'b 6,5 f5 d2 l2 c0', 'c 7,2 f1 d3 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 5,4 f2 d4 l2 c0', 'f 0,8 f1 d1 l3 c0'] },
  { turn: 5, events: 83, racers: ['a 5,7 f0 d2 l1 c0', 'b 6,6 f0 d2 l1 c0', 'c 6,3 f4 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 5,7 f4 d4 l2 c0', 'f 10,4 f0 d2 l2 c0'] },
  { turn: 6, events: 68, racers: ['a 3,5 f5 d2 l1 c0', 'b 5,7 f3 d3 l0 c0 X', 'c 5,3 f5 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 1,9 f0 d2 l1 c0', 'f 10,4 f0 d2 l1 c0'] },
  { turn: 7, events: 72, racers: ['a 3,4 f5 d2 l1 c0', 'b 5,7 f3 d3 l0 c0 X', 'c 7,3 f5 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 2,8 f2 d2 l1 c0', 'f 11,3 f3 d2 l1 c0'] },
  { turn: 8, events: 69, racers: ['a 4,2 f4 d2 l0 c0 X', 'b 5,7 f3 d3 l0 c0 X', 'c 1,9 f1 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 7,4 f5 d2 l1 c0', 'f 11,4 f2 d2 l0 c0 X'] },
  { turn: 9, events: 41, racers: ['a 4,2 f4 d2 l0 c0 X', 'b 5,7 f3 d3 l0 c0 X', 'c 3,7 f5 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 4,5 f0 d3 l1 c0', 'f 11,4 f2 d2 l0 c0 X'] },
  { turn: 10, events: 19, racers: ['a 4,2 f4 d2 l0 c0 X', 'b 5,7 f3 d3 l0 c0 X', 'c 1,7 f5 d4 l3 c0', 'd 8,5 f3 d2 l0 c0 X', 'e 4,2 f0 d3 l0 c0 X', 'f 11,4 f2 d2 l0 c0 X'] },
];

/** Event-type totals across the whole game: pins payload-free drift in every rule family. */
const EXPECTED_COUNTS = {
  'card-revealed': 188,
  damage: 24,
  'game-won': 1,
  'laser-fired': 166,
  'life-lost': 15,
  'player-eliminated': 5,
  'racer-blocked': 4,
  'racer-destroyed': 1,
  'racer-fell': 14,
  'racer-materialized': 1,
  'racer-moved': 124,
  'racer-respawned': 10,
  'racer-rotated': 91,
  'register-locked': 6,
  'register-started': 47,
  'turn-ended': 10,
  'turn-started': 10,
};

describe('racers: golden game (hare, badger, otter, mouse, hedgehog, stoat; seed 0)', () => {
  const game = playGolden(GOLDEN_SEED);
  const events = game.allEvents.flat();

  it('replays turn for turn: events per turn and every racer after every turn', () => {
    expect(game.turns).toHaveLength(EXPECTED_TURNS.length);
    for (let i = 0; i < EXPECTED_TURNS.length; i++) {
      expect(game.turns[i], `turn ${i + 1}`).toEqual(EXPECTED_TURNS[i]);
    }
  });

  it('emits exactly the pinned number of each event type over the game', () => {
    expect(game.counts).toEqual(EXPECTED_COUNTS);
  });

  it('ends on turn 10 with a last-standing win for c (the otter)', () => {
    expect(game.state.turn).toBe(10);
    expect(game.state.winner).toBe('c');
    expect(events.filter((e) => e.type === 'game-won')).toEqual([
      { type: 'game-won', player: 'c', reason: 'last-standing' },
    ]);
  });

  it('is reproducible: a second run gives the identical digest and final state', () => {
    const again = playGolden(GOLDEN_SEED);
    expect(again.turns).toEqual(game.turns);
    expect(again.state).toEqual(game.state);
  });

  it('keeps all 84 cards in the world after every turn', () => {
    expect(game.cardTotals).toHaveLength(EXPECTED_TURNS.length);
    for (const [i, total] of game.cardTotals.entries()) expect(total, `turn ${i + 1}`).toBe(84);
  });

  it('seats get their species and the hand their species deals', () => {
    const start = createGame(FIRST_MEADOW, SIX, GOLDEN_SEED, GOLDEN_SPECIES);
    expect(start.racers.map((r) => r.species)).toEqual(GOLDEN_SPECIES);
    expect(SIX.map((p) => start.hands[p].length)).toEqual([8, 9, 9, 10, 9, 9]);
  });

  it('every leap is the hare, two hexes apart; the hare leaps if it ever plays a Move 3', () => {
    const hareMove3 = events.filter(
      (e) => e.type === 'card-revealed' && e.player === 'a' && e.card.type === 'move3',
    );
    const leaps = events.filter((e) => e.type === 'racer-moved' && e.leap === true);
    // Computed from the events, not assumed: a revealed Move 3 can still be
    // stopped by a wall or a death, but across the whole game a leap must show.
    if (hareMove3.length > 0) expect(leaps.length).toBeGreaterThan(0);
    for (const e of leaps) {
      if (e.type !== 'racer-moved') continue;
      expect(e.player).toBe('a');
      expect(distance(e.from, e.to)).toBe(2);
    }
    // This seed does leap, so the guard above is not vacuous.
    expect(leaps).toEqual([
      {
        type: 'racer-moved',
        player: 'a',
        from: { q: 5, r: 7 },
        to: { q: 5, r: 5 },
        pushed: false,
        leap: true,
      },
      {
        type: 'racer-moved',
        player: 'a',
        from: { q: 6, r: 5 },
        to: { q: 4, r: 5 },
        pushed: false,
        leap: true,
      },
    ]);
  });

  it('spines and bully both fire in this game, each on a sensible target', () => {
    const dmg = events.filter((e) => e.type === 'damage');
    const spines = dmg.filter((e) => e.source === 'spines');
    const bully = dmg.filter((e) => e.source === 'bully');
    expect(spines).toHaveLength(2);
    expect(bully).toHaveLength(2);
    // The stoat (f) is the only bully, so it is never its own victim; the
    // hedgehog (e) is the only spiny one, so it is never pricked.
    expect(bully.every((e) => e.player !== 'f')).toBe(true);
    expect(spines.every((e) => e.player !== 'e')).toBe(true);
  });

  it('falls and eliminations happen (no flag is claimed since #8405 shortened it)', () => {
    expect(events.filter((e) => e.type === 'racer-fell')).toHaveLength(14);
    expect(events.filter((e) => e.type === 'checkpoint-claimed')).toEqual([]);
    expect(events.filter((e) => e.type === 'player-eliminated')).toHaveLength(5);
  });

  it('shared archives bring racers back virtual, and a lone one turns solid (#8405)', () => {
    const virtual = game.allEvents.map((turn) =>
      turn.flatMap((e) =>
        (e.type === 'racer-respawned' && e.virtual) || e.type === 'racer-materialized'
          ? [`${e.type}:${e.player}`]
          : [],
      ),
    );
    // Turn 2: d dies and comes back onto its archive under f. Turn 5: a comes
    // back onto e's hex. Turn 7: a starts the turn alone and is solid again.
    expect(virtual[1]).toEqual(['racer-respawned:d']);
    expect(virtual[4]).toEqual(['racer-respawned:a']);
    expect(virtual[6]).toEqual(['racer-materialized:a']);
    expect(virtual.flat()).toHaveLength(3);
  });
});
