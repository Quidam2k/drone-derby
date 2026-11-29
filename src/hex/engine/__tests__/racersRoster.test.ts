// The Hedgerow Hustle roster as DATA: the table is well-formed, every stat and
// trait it names is actually read by the engine, the lock/hand helpers do the
// arithmetic they claim, and createGame deals each species what its card says.
// Per-racer rules (what a leap or a spine DOES) live in the per-racer suites.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STATS,
  RACERS,
  RACER_IDS,
  handSizeOf,
  hasTrait,
  isLocked,
  isLockedAt,
  lockedCount,
  lockedCountAt,
  statsOf,
  type RacerId,
  type RacerStats,
  type RacerTrait,
} from '../racers';
import { createGame } from '../setup';
import { autoFillProgram, buildDeck } from '../deck';
import { createRng } from '../../../engine/rng';
import { FIRST_MEADOW } from '../boards';
import type { Card } from '../types';

const STAT_KEYS = Object.keys(DEFAULT_STATS) as (keyof RacerStats)[];

function engineSource(file: string): string {
  return readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
}

describe('roster table', () => {
  it('has exactly ten racers with unique ids matching RACER_IDS', () => {
    expect(RACERS).toHaveLength(10);
    const ids = RACERS.map((r) => r.id);
    expect(new Set(ids).size).toBe(10);
    expect(RACER_IDS).toEqual(ids);
  });

  it.each(RACERS.map((r) => [r.id, r] as const))('%s has a name, perk and flaw', (_id, def) => {
    for (const text of [def.name, def.perk, def.flaw]) {
      expect(typeof text).toBe('string');
      expect(text.trim().length).toBeGreaterThan(0);
    }
  });

  it.each(RACERS.map((r) => [r.id, r] as const))(
    '%s differs from the plain racer in at least one stat or trait',
    (_id, def) => {
      const changedStats = Object.entries(def.stats).filter(
        ([k, v]) => v !== DEFAULT_STATS[k as keyof RacerStats],
      );
      expect(changedStats.length + def.traits.length).toBeGreaterThan(0);
    },
  );

  it.each(RACERS.map((r) => [r.id, r] as const))(
    '%s only overrides real stat keys',
    (_id, def) => {
      for (const key of Object.keys(def.stats)) expect(STAT_KEYS).toContain(key);
    },
  );
});

describe('statsOf / hasTrait', () => {
  it('statsOf of a plain racer is DEFAULT_STATS, as a fresh object', () => {
    expect(statsOf({})).toEqual(DEFAULT_STATS);
    expect(statsOf({})).not.toBe(DEFAULT_STATS);
  });

  it('statsOf merges a species overrides over the defaults', () => {
    expect(statsOf({ species: 'hare' })).toEqual({ ...DEFAULT_STATS, handSize: 8 });
    expect(statsOf({ species: 'mouse' })).toEqual({ ...DEFAULT_STATS, handSize: 10, shovedSlide: 2 });
    expect(statsOf({ species: 'shrew' })).toEqual({ ...DEFAULT_STATS, shotStrength: 2, lives: 2 });
    expect(statsOf({ species: 'otter' }).shotRange).toBe(3);
    expect(statsOf({ species: 'stoat' }).destroyAt).toBe(8);
  });

  it('hasTrait is false for a plain racer, for every trait', () => {
    const traits = new Set<RacerTrait>(RACERS.flatMap((r) => r.traits));
    expect(traits.size).toBe(9);
    for (const t of traits) expect(hasTrait({}, t)).toBe(false);
  });

  it('hasTrait is true exactly for the traits a species lists', () => {
    for (const def of RACERS) {
      for (const t of def.traits) expect(hasTrait({ species: def.id }, t)).toBe(true);
    }
    expect(hasTrait({ species: 'fox' }, 'winsTies')).toBe(true);
    expect(hasTrait({ species: 'fox' }, 'noWrenchHeal')).toBe(true);
    expect(hasTrait({ species: 'fox' }, 'bully')).toBe(false);
    expect(hasTrait({ species: 'mouse' }, 'leap')).toBe(false);
  });
});

describe('every stat and trait is used by the engine', () => {
  const execute = engineSource('execute.ts');
  const deck = engineSource('deck.ts');
  const setup = engineSource('setup.ts');
  // racers.ts defines every key by construction; only its HELPER functions
  // (handSizeOf, lockedCount, ...) count as use.
  const racersFull = engineSource('racers.ts');
  const racersHelpers = racersFull.slice(racersFull.indexOf('export function lockedCountAt'));
  const combined = [execute, deck, setup, racersHelpers].join('\n');

  it('racers.ts helper slice is non-trivial (guards the slicing above)', () => {
    expect(racersHelpers).toContain('handSizeOf');
    expect(racersHelpers).not.toContain('DEFAULT_STATS: Readonly');
  });

  it.each(STAT_KEYS)('stat %s is read somewhere outside its definition', (key) => {
    expect(combined).toMatch(new RegExp(`\\b${key}\\b`));
  });

  const usedTraits = [...new Set(RACERS.flatMap((r) => r.traits))];
  it.each(usedTraits)("trait '%s' is checked in execute.ts", (trait) => {
    expect(execute).toMatch(new RegExp(`['"]${trait}['"]`));
  });
});

describe('lock and hand helpers', () => {
  // [damage, lockedCount]
  const plain: [number, number][] = [
    [0, 0],
    [4, 0],
    [5, 1],
    [6, 2],
    [7, 3],
    [8, 4],
    [9, 5],
    [12, 5],
  ];
  const squirrel: [number, number][] = [
    [0, 0],
    [3, 0],
    [4, 1],
    [5, 2],
    [6, 3],
    [7, 4],
    [8, 5],
    [11, 5],
  ];

  it.each(plain)('plain (lockFrom 5): damage %i locks %i registers', (damage, count) => {
    expect(lockedCountAt(damage, 5)).toBe(count);
    expect(lockedCount({ damage })).toBe(count);
    for (let reg = 1; reg <= 5; reg++) {
      const expected = reg > 5 - count;
      expect(isLockedAt(damage, reg, 5)).toBe(expected);
      expect(isLocked({ damage }, reg)).toBe(expected);
    }
  });

  it.each(squirrel)('squirrel (lockFrom 4): damage %i locks %i registers', (damage, count) => {
    expect(lockedCountAt(damage, 4)).toBe(count);
    const sq = { species: 'squirrel' as RacerId, damage };
    expect(lockedCount(sq)).toBe(count);
    for (let reg = 1; reg <= 5; reg++) {
      const expected = reg > 5 - count;
      expect(isLockedAt(damage, reg, 4)).toBe(expected);
      expect(isLocked(sq, reg)).toBe(expected);
    }
  });

  it('locks fill from register 5 downward', () => {
    expect([1, 2, 3, 4, 5].map((r) => isLocked({ damage: 6 }, r))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it('handSizeOf is stat minus damage, floored at 0', () => {
    expect(handSizeOf({ damage: 0 })).toBe(9);
    expect(handSizeOf({ damage: 4 })).toBe(5);
    expect(handSizeOf({ species: 'hare', damage: 0 })).toBe(8);
    expect(handSizeOf({ species: 'hare', damage: 3 })).toBe(5);
    expect(handSizeOf({ species: 'mouse', damage: 0 })).toBe(10);
    expect(handSizeOf({ species: 'mouse', damage: 9 })).toBe(1);
    expect(handSizeOf({ damage: 9 })).toBe(0);
    expect(handSizeOf({ damage: 15 })).toBe(0);
    expect(handSizeOf({ species: 'hare', damage: 20 })).toBe(0);
  });
});

describe('createGame with species', () => {
  const PLAYERS = ['a', 'b', 'c', 'd', 'e', 'f'];

  it('lands species on racers in seat order', () => {
    const s = createGame(FIRST_MEADOW, PLAYERS, 1, ['hare', 'badger', 'otter', 'mouse', 'fox', 'stoat']);
    expect(s.racers.map((r) => r.species)).toEqual([
      'hare',
      'badger',
      'otter',
      'mouse',
      'fox',
      'stoat',
    ]);
  });

  it('a missing entry leaves the species key absent (not undefined)', () => {
    const s = createGame(FIRST_MEADOW, ['a', 'b', 'c'], 1, ['hare']);
    expect('species' in s.racers[0]).toBe(true);
    expect('species' in s.racers[1]).toBe(false);
    expect('species' in s.racers[2]).toBe(false);

    const sparse = createGame(FIRST_MEADOW, ['a', 'b', 'c'], 1, [undefined, 'mole', undefined]);
    expect('species' in sparse.racers[0]).toBe(false);
    expect(sparse.racers[1].species).toBe('mole');
    expect('species' in sparse.racers[2]).toBe(false);

    const none = createGame(FIRST_MEADOW, ['a', 'b'], 1);
    for (const r of none.racers) expect('species' in r).toBe(false);
  });

  it('throws on a duplicate species', () => {
    expect(() => createGame(FIRST_MEADOW, ['a', 'b'], 1, ['hare', 'hare'])).toThrow(/only once/);
  });

  it('throws on an unknown racer id', () => {
    expect(() => createGame(FIRST_MEADOW, ['a', 'b'], 1, ['hare', 'dragon' as RacerId])).toThrow(
      /unknown racer/,
    );
  });

  it('every one of the ten racers can be created', () => {
    for (const id of RACER_IDS) {
      const s = createGame(FIRST_MEADOW, ['a'], 1, [id]);
      expect(s.racers[0].species).toBe(id);
    }
  });

  it('shrew starts with 2 lives; everyone else 3', () => {
    const s = createGame(FIRST_MEADOW, PLAYERS, 1, ['shrew', 'hare', undefined, 'mouse', 'stoat', 'mole']);
    expect(s.racers.map((r) => r.lives)).toEqual([2, 3, 3, 3, 3, 3]);
  });

  it('deals hare 8 cards, mouse 10, everyone else 9', () => {
    const s = createGame(FIRST_MEADOW, PLAYERS, 1, ['hare', 'mouse', 'badger', 'otter', undefined, 'shrew']);
    expect(s.hands.a).toHaveLength(8);
    expect(s.hands.b).toHaveLength(10);
    for (const p of ['c', 'd', 'e', 'f']) expect(s.hands[p]).toHaveLength(9);
    expect(s.deck.drawPile).toHaveLength(84 - (8 + 10 + 9 * 4));
  });
});

describe('autoFillProgram with a racer lockFrom', () => {
  const hand: Card[] = buildDeck().slice(0, 9);

  it('lockFrom 4 at damage 4 leaves register 5 null', () => {
    const p = autoFillProgram(hand, 4, [null, null, null, null, null], createRng(3), 4);
    expect(p[4]).toBeNull();
    for (let i = 0; i < 4; i++) expect(p[i]).not.toBeNull();
  });

  it('control: the plain lockFrom at damage 4 fills all five', () => {
    const p = autoFillProgram(hand, 4, [null, null, null, null, null], createRng(3));
    for (let i = 0; i < 5; i++) expect(p[i]).not.toBeNull();
  });

  it('lockFrom 4 at damage 4 drops a card the player had put in register 5', () => {
    const partial = [null, null, null, null, hand[0]];
    const p = autoFillProgram(hand, 4, partial, createRng(3), 4);
    expect(p[4]).toBeNull();
    // the dropped card is back in the pool and may be used elsewhere, never twice
    const ids = p.filter((c): c is Card => c !== null).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
