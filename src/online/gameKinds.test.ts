// The per-game adapter the multiplayer server runs on. Two promises to keep:
// classic ops are the direct engine calls and nothing more (so routing the
// live server through them changed no behaviour), and hex ops drive a whole
// Hedgerow Hustle game with each racer's own numbers.

import { describe, expect, it } from 'vitest';
import * as classic from '../engine';
import * as hex from '../hex/engine';
import {
  dealPicks,
  DEFAULT_HEX_COURSE,
  HEX_COURSES,
  isRacerId,
  kindOf,
  MAX_PLAYERS,
  opsFor,
} from './gameKinds';
import type { AnyProgram, AnyState } from './gameKinds';

const NAMES = ['Ann', 'Bo', 'Cy'];
const C = opsFor({});
const H = opsFor({ gameKind: 'hex' });

/** Every card in a state: piles, hands and locked registers. */
function cardIds(state: AnyState, kind: 'classic' | 'hex'): string[] {
  const actors =
    kind === 'classic'
      ? (state as unknown as classic.GameState).robots
      : (state as unknown as hex.GameState).racers;
  return [
    ...state.deck.drawPile,
    ...state.deck.discardPile,
    ...Object.values(state.hands).flat(),
    ...actors.flatMap((a) => a.lockedRegisters.filter((c) => c !== null)),
  ].map((c) => c!.id);
}

describe('kindOf / opsFor', () => {
  it('a game with no gameKind is classic', () => {
    expect(kindOf({})).toBe('classic');
    expect(kindOf({ gameKind: 'classic' })).toBe('classic');
    expect(kindOf({ gameKind: 'hex' })).toBe('hex');
    expect(C.kind).toBe('classic');
    expect(opsFor({ gameKind: 'classic' })).toBe(C);
    expect(H.kind).toBe('hex');
  });

  it('names each game for push titles and messages', () => {
    expect([C.title, C.piece]).toEqual(['Drone Derby', 'robot']);
    expect([H.title, H.piece]).toEqual(['Hedgerow Hustle', 'racer']);
  });
});

describe('classic ops are the direct engine calls', () => {
  const board = classic.provingGrounds();

  it('resolveBoard: the snapshot when there is one, else Proving Grounds', () => {
    expect(C.resolveBoard(undefined)).toEqual(classic.provingGrounds());
    const other = Object.values(classic.BUILTIN_BOARDS)[1].factory();
    expect(C.resolveBoard(other)).toBe(other);
    expect(C.boardName(other)).toBe(other.name);
  });

  it('maxSeats counts spawn docks, capped at six', () => {
    for (const entry of Object.values(classic.BUILTIN_BOARDS)) {
      const b = entry.factory();
      const spawns = b.tiles.flat().filter((t) => t.kind === 'spawn').length;
      expect(C.maxSeats(b)).toBe(Math.min(MAX_PLAYERS, spawns));
    }
  });

  it('createState equals createGame, robot colours by index (#8411)', () => {
    expect(C.createState(board, NAMES, 42)).toEqual(classic.createGame(board, NAMES, 42));
    expect(C.createState(board, NAMES, 42, ['blue', 'red', 'green'])).toEqual(
      classic.createGame(board, NAMES, 42, [5, 0, 2]),
    );
  });

  it('actors are the robots, in seat order', () => {
    const state = C.createState(board, NAMES, 42);
    expect(C.actors(state).map((a) => a.player)).toEqual(NAMES);
    expect(C.actors(state)).toBe((state as unknown as classic.GameState).robots);
  });

  it('isLocked matches isRegisterLocked at every damage and register', () => {
    for (let damage = 0; damage <= 9; damage++) {
      for (let r = 1; r <= 5; r++) {
        expect(C.isLocked({ player: 'x', damage, eliminated: false }, r)).toBe(
          classic.isRegisterLocked(damage, r),
        );
      }
    }
  });

  it('autoFill matches autoFillProgram from an empty program', () => {
    const state = classic.createGame(board, NAMES, 7);
    for (const damage of [0, 3, 5, 7]) {
      const hand = state.hands.Ann.slice(0, 9 - damage);
      expect(C.autoFill(hand, { player: 'Ann', damage, eliminated: false }, classic.createRng(99))).toEqual(
        classic.autoFillProgram(hand, damage, [null, null, null, null, null], classic.createRng(99)),
      );
    }
  });

  it('execute and isGameOver match the engine over several turns', () => {
    let viaOps = C.createState(board, NAMES, 1234);
    let direct = classic.createGame(board, NAMES, 1234);
    for (let turn = 1; turn <= 6 && !classic.isGameOver(direct); turn++) {
      const programs: Record<string, classic.Program> = {};
      for (const robot of direct.robots) {
        if (robot.eliminated) continue;
        programs[robot.player] = classic.autoFillProgram(
          direct.hands[robot.player],
          robot.damage,
          [null, null, null, null, null],
          classic.createRng(turn * 31 + robot.player.length),
        );
      }
      const choices = { respawnFacing: { Ann: 'E' as const }, powerDown: turn === 2 ? ['Bo'] : [] };
      const a = C.execute(viaOps, programs, 1234 + turn, choices);
      const b = classic.executeTurn(direct, programs, 1234 + turn, choices);
      expect(a).toEqual(b);
      expect(C.isGameOver(a.state)).toBe(classic.isGameOver(b.state));
      viaOps = a.state;
      direct = b.state;
    }
    expect(direct.turn).toBeGreaterThan(1);
  });

  it('accepts compass facings only', () => {
    for (const f of ['N', 'E', 'S', 'W']) expect(C.validFacing(f)).toBe(true);
    for (const f of [0, 3, 'n', 'NE', null, undefined]) expect(C.validFacing(f)).toBe(false);
  });
});

describe('hex ops', () => {
  const course = HEX_COURSES[DEFAULT_HEX_COURSE];

  it('the starter course is First Meadow, keyed first-meadow, and is the default board', () => {
    expect(DEFAULT_HEX_COURSE).toBe('first-meadow');
    expect(course).toBe(hex.FIRST_MEADOW);
    expect(Object.keys(HEX_COURSES)).toHaveLength(hex.HEX_BOARDS.length);
    expect(H.resolveBoard(undefined)).toBe(hex.FIRST_MEADOW);
    expect(H.boardName(course)).toBe('First Meadow');
    expect(hex.validateBoard(course).errors).toEqual([]);
  });

  it('every starter course is creatable by key, each a valid six-seat board', () => {
    expect(Object.keys(HEX_COURSES)).toEqual(['first-meadow', 'ant-trails', 'millpond', 'hedge-garden']);
    expect(HEX_COURSES['ant-trails']).toBe(hex.ANT_TRAILS);
    expect(HEX_COURSES['millpond']).toBe(hex.MILLPOND);
    for (const [key, board] of Object.entries(HEX_COURSES)) {
      expect(hex.validateBoard(board).errors, key).toEqual([]);
      expect(H.maxSeats(board), key).toBe(6);
      expect(H.boardName(H.resolveBoard(board)), key).toBe(board.name);
      const state = H.createState(board, NAMES, 3);
      expect(H.actors(state), key).toHaveLength(NAMES.length);
    }
  });

  it('maxSeats counts spawns, capped at six', () => {
    expect(H.maxSeats(course)).toBe(6);
    const two = hex.emptySlab('two', 4, 4);
    hex.setTile(two, hex.slabHex(0, 0), { kind: 'spawn', n: 1 });
    hex.setTile(two, hex.slabHex(1, 0), { kind: 'spawn', n: 2 });
    expect(H.maxSeats(two)).toBe(2);
    const eight = hex.emptySlab('eight', 8, 2);
    for (let i = 0; i < 8; i++) hex.setTile(eight, hex.slabHex(i, 0), { kind: 'spawn', n: i + 1 });
    expect(H.maxSeats(eight)).toBe(MAX_PLAYERS);
  });

  it('createState seats each racer in order and deals its own hand size', () => {
    const state = H.createState(course, NAMES, 5, ['hare', 'mouse', 'squirrel']);
    expect(state).toEqual(hex.createGame(course, NAMES, 5, ['hare', 'mouse', 'squirrel']));
    expect(H.actors(state).map((a) => [a.player, a.species])).toEqual([
      ['Ann', 'hare'],
      ['Bo', 'mouse'],
      ['Cy', 'squirrel'],
    ]);
    expect(state.hands.Ann).toHaveLength(8);
    expect(state.hands.Bo).toHaveLength(10);
    expect(state.hands.Cy).toHaveLength(9);
  });

  it('refuses a duplicated or unknown racer', () => {
    expect(() => H.createState(course, NAMES, 5, ['hare', 'hare', 'fox'])).toThrow(/only once/);
    expect(() => H.createState(course, NAMES, 5, ['hare', 'dragon', 'fox'])).toThrow(/unknown racer/);
  });

  it('isLocked uses the racer: the Squirrel locks register 5 at 4 damage, others at 5', () => {
    const at = (species: string | undefined, damage: number) =>
      [1, 2, 3, 4, 5].filter((r) => H.isLocked({ player: 'x', damage, eliminated: false, species }, r));
    expect(at('squirrel', 3)).toEqual([]);
    expect(at('squirrel', 4)).toEqual([5]);
    expect(at('squirrel', 5)).toEqual([4, 5]);
    expect(at('hare', 4)).toEqual([]);
    expect(at('hare', 5)).toEqual([5]);
    expect(at(undefined, 4)).toEqual([]);
    expect(at(undefined, 9)).toEqual([1, 2, 3, 4, 5]);
  });

  it('autoFill fills open registers from the hand, leaves locked ones empty, and is seeded', () => {
    const state = H.createState(course, NAMES, 5, ['hare', 'mouse', 'squirrel']);
    const hand = state.hands.Cy;
    const squirrel = { player: 'Cy', damage: 4, eliminated: false, species: 'squirrel' };
    const filled = H.autoFill(hand, squirrel, classic.createRng(3));
    expect(filled).toHaveLength(5);
    expect(filled[4]).toBeNull(); // register 5 is locked for a Squirrel at 4
    const placed = filled.slice(0, 4);
    expect(placed.every((c) => c !== null && hand.some((h) => h.id === c.id))).toBe(true);
    expect(new Set(placed.map((c) => c!.id)).size).toBe(4);
    expect(H.autoFill(hand, squirrel, classic.createRng(3))).toEqual(filled);
    // The same damage on a plain racer locks nothing.
    const plain = H.autoFill(hand, { player: 'Cy', damage: 4, eliminated: false }, classic.createRng(3));
    expect(plain.every((c) => c !== null)).toBe(true);
  });

  it('accepts the six hex facings only', () => {
    for (const f of [0, 1, 2, 3, 4, 5]) expect(H.validFacing(f)).toBe(true);
    for (const f of [-1, 6, 1.5, 'N', '2', null, undefined]) expect(H.validFacing(f)).toBe(false);
  });

  it('plays a whole seeded six-racer game through the ops, 84 cards every turn', () => {
    const names = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'];
    const seed = 20261128;
    const species = dealPicks('hex', [{ ranks: ['fox'] }, {}, { species: 'squirrel' }, {}, {}, { ranks: ['shrew'] }], seed, false);
    let state = H.createState(course, names, seed, species);
    const input = structuredClone(state);
    let turns = 0;
    let sawEvents = false;
    while (!H.isGameOver(state) && turns < 60) {
      turns++;
      const programs: Record<string, AnyProgram> = {};
      H.actors(state).forEach((actor, seat) => {
        if (actor.eliminated) return;
        // What the server does when a turn timer runs out.
        programs[actor.player] = H.autoFill(
          state.hands[actor.player] ?? [],
          actor,
          classic.createRng(seed + turns * 7919 + seat),
        );
      });
      const before = structuredClone(state);
      const result = H.execute(state, programs, seed + turns, {
        respawnFacing: Object.fromEntries(names.map((n, i) => [n, i])),
      });
      expect(state).toEqual(before); // input never mutated
      expect(H.execute(state, programs, seed + turns, {
        respawnFacing: Object.fromEntries(names.map((n, i) => [n, i])),
      })).toEqual(result); // deterministic
      sawEvents ||= result.events.length > 0;
      state = result.state;
      const ids = cardIds(state, 'hex');
      expect(ids).toHaveLength(84);
      expect(new Set(ids).size).toBe(84);
    }
    expect(input.winner).toBeNull();
    expect(sawEvents).toBe(true);
    expect(H.isGameOver(state)).toBe(true);
    expect(H.actors(state).map((a) => a.species)).toEqual(species);
  });
});

describe('dealPicks (#8411)', () => {
  it('deals hex racers from ranks, an old lobby pick counting as first choice', () => {
    const out = dealPicks('hex', [{ ranks: ['fox', 'mole'] }, { species: 'mole' }, {}, {}], 1, false);
    expect(out[0]).toBe('fox');
    expect(out[1]).toBe('mole');
    expect(out.every(isRacerId)).toBe(true);
    expect(new Set(out).size).toBe(4);
  });

  it('deals classic robot colours from ranks', () => {
    const out = dealPicks('classic', [{ ranks: ['blue'] }, { ranks: ['silver', 'blue'] }, {}], 9, false);
    expect(out.slice(0, 2)).toEqual(['blue', 'silver']);
    expect(new Set(out).size).toBe(3);
  });

  it('a late join keeps everyone dealt and only the newcomer chooses', () => {
    for (let seed = 0; seed < 50; seed++) {
      const out = dealPicks(
        'classic',
        [{ colour: 'red', ranks: ['blue'] }, { colour: 'blue' }, { ranks: ['blue', 'red', 'green'] }],
        seed,
        true,
      );
      expect(out).toEqual(['red', 'blue', 'green']);
    }
  });

  it('a lobby re-deals from ranks: a dealt colour is not kept at the start', () => {
    const out = dealPicks('classic', [{ colour: 'red', ranks: ['green'] }], 1, false);
    expect(out).toEqual(['green']);
  });

  it('is deterministic, and can deal all ten racers but not eleven', () => {
    const seats = [{}, { ranks: ['hare'] }, {}, {}, {}, {}];
    expect(dealPicks('hex', seats, 77, false)).toEqual(dealPicks('hex', seats, 77, false));
    expect(new Set(dealPicks('hex', Array(10).fill({}), 3, false)).size).toBe(10);
    expect(() => dealPicks('hex', Array(11).fill({}), 3, false)).toThrow(/More players than choices/);
    expect(() => dealPicks('classic', Array(7).fill({}), 3, false)).toThrow(/More players than choices/);
  });

  it('the dealt picks start a game in either kind, and classic robots carry their colour', () => {
    const species = dealPicks('hex', [{}, {}, {}], 5, false);
    expect(() =>
      opsFor({ gameKind: 'hex' }).createState(hex.FIRST_MEADOW, NAMES, 5, species),
    ).not.toThrow();
    const board = C.resolveBoard(undefined);
    const state = C.createState(board, NAMES, 5, ['blue', 'red', 'silver']) as unknown as classic.GameState;
    expect(state.robots.map((r) => r.colour)).toEqual([5, 0, 4]);
    // Absent picks: the robots carry no colour and are drawn in their seat's.
    const plain = C.createState(board, NAMES, 5) as unknown as classic.GameState;
    expect(plain.robots.every((r) => r.colour === undefined)).toBe(true);
    expect(() => C.createState(board, NAMES, 5, ['gold', 'red', 'blue'])).toThrow(/Unknown robot colour/);
  });
});
