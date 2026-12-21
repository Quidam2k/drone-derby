// Couch mode: up to 6 players. Seats come from numbered spawns, so what
// matters is that First Meadow seats 6, that 6-player turns are deterministic
// and conserve the 84 cards while 54 of them are in hands, and that a board
// with fewer spawns still seats (and plays) the smaller table exactly as before.

import { describe, expect, it } from 'vitest';
import { createGame } from '../setup';
import { executeTurn, isGameOver } from '../execute';
import { FIRST_MEADOW } from '../boards';
import { validateBoard } from '../validate';
import { handSize } from '../deck';
import { hexKey, parseKey } from '../hex';
import type { GameState, HexBoardDef, PlayerId, Program } from '../types';
import { naiveProgram } from './helpers';

const SIX: PlayerId[] = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'];
const FOUR = SIX.slice(0, 4);

const spawnCount = (b: HexBoardDef) =>
  Object.values(b.cells).filter((t) => t.kind === 'spawn').length;

function naivePrograms(state: GameState): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const r of state.racers) if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
  return programs;
}

/** A board as if docks 5 and 6 had never existed: those hexes back to floor. */
function withoutDocks56(board: HexBoardDef): HexBoardDef {
  const old = structuredClone(board);
  for (const [key, tile] of Object.entries(old.cells)) {
    if (tile.kind === 'spawn' && tile.n > 4) old.cells[key] = { kind: 'floor' };
  }
  return old;
}

function cardCount(state: GameState): { total: number; unique: number } {
  const ids = [
    ...state.deck.drawPile.map((c) => c.id),
    ...state.deck.discardPile.map((c) => c.id),
    ...Object.values(state.hands)
      .flat()
      .map((c) => c.id),
    ...state.racers.flatMap((r) => r.lockedRegisters.filter((c) => c !== null).map((c) => c!.id)),
  ];
  return { total: ids.length, unique: new Set(ids).size };
}

describe('6-player game on First Meadow', () => {
  it('First Meadow validates and has exactly six spawns', () => {
    expect(validateBoard(FIRST_MEADOW).errors).toEqual([]);
    expect(spawnCount(FIRST_MEADOW)).toBe(6);
  });

  it('seats six racers on six distinct spawns, facing 0, 9 cards each', () => {
    const g = createGame(FIRST_MEADOW, SIX, 42);
    expect(g.racers.map((r) => r.player)).toEqual(SIX);
    expect(g.racers.map((r) => r.pos)).toEqual([
      { q: 5, r: 7 },
      { q: 6, r: 6 },
      { q: 3, r: 8 },
      { q: 8, r: 5 },
      { q: 1, r: 9 },
      { q: 10, r: 4 },
    ]);
    expect(new Set(g.racers.map((r) => hexKey(r.pos))).size).toBe(6);
    for (const r of g.racers) {
      expect(r.facing).toBe(0);
      expect(r.archive).toEqual(r.pos);
      expect(r.archive).not.toBe(r.pos); // distinct objects
      expect(r.lives).toBe(3);
      expect(g.hands[r.player]).toHaveLength(9);
    }
    expect(g.deck.drawPile).toHaveLength(30); // 54 of 84 dealt
    expect(cardCount(g)).toEqual({ total: 84, unique: 84 });
  });

  it('seat i takes spawn i + 1', () => {
    const g = createGame(FIRST_MEADOW, SIX, 1);
    g.racers.forEach((r, i) => {
      const tile = FIRST_MEADOW.cells[hexKey(r.pos)];
      expect(tile, `seat ${i}`).toEqual({ kind: 'spawn', n: i + 1 });
    });
  });

  it('a seventh player has no spawn and createGame refuses', () => {
    expect(() => createGame(FIRST_MEADOW, [...SIX, 'gina'], 1)).toThrow('no spawn 7');
  });

  it('createGame refuses empty and duplicate player lists', () => {
    expect(() => createGame(FIRST_MEADOW, [], 1)).toThrow('need at least one player');
    expect(() => createGame(FIRST_MEADOW, ['a', 'a'], 1)).toThrow('duplicate player ids');
  });

  it('a 6-player turn is deterministic and never mutates its input', () => {
    const start = createGame(FIRST_MEADOW, SIX, 42);
    expect(start.racers).toHaveLength(6);
    const programs = naivePrograms(start);
    const snapshot = structuredClone(start);
    const r1 = executeTurn(start, programs, 7);
    const r2 = executeTurn(start, programs, 7);
    expect(start).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('runs several turns with all invariants holding', () => {
    let state = createGame(FIRST_MEADOW, SIX, 17);
    let turnsPlayed = 0;
    for (let turn = 0; turn < 12 && !isGameOver(state); turn++) {
      const startIndex = state.startPlayerIndex;
      const result = executeTurn(state, naivePrograms(state), 200 + turn);
      state = result.state;
      turnsPlayed++;

      expect(result.events[0]).toEqual({ type: 'turn-started', turn: turn + 1 });
      expect(result.events[result.events.length - 1]).toEqual({ type: 'turn-ended', turn: turn + 1 });
      expect(result.events.filter((e) => e.type === 'register-started').length).toBeGreaterThan(0);

      const count = cardCount(state);
      expect(count.total, `turn ${turn}: conservation`).toBe(84);
      expect(count.unique, `turn ${turn}: unique ids`).toBe(84);
      if (isGameOver(state)) break;

      expect(state.turn).toBe(turn + 2);
      expect(state.startPlayerIndex).toBe((startIndex + 1) % 6);
      const seen = new Set<string>();
      for (const r of state.racers) {
        if (r.eliminated) continue;
        expect(state.hands[r.player]).toHaveLength(handSize(r.damage));
        expect(r.destroyed).toBe(false);
        // Only solid racers are exclusive; a virtual one may share (#8405).
        if (!r.virtual) {
          expect(seen.has(hexKey(r.pos)), `turn ${turn}: ${r.player} shares a hex`).toBe(false);
          seen.add(hexKey(r.pos));
        }
        expect(FIRST_MEADOW.cells[hexKey(r.pos)], `turn ${turn}: ${r.player} on board`).toBeDefined();
        expect(FIRST_MEADOW.cells[hexKey(r.pos)].kind).not.toBe('pit');
      }
    }
    expect(turnsPlayed).toBeGreaterThanOrEqual(1);
  });

  it('twelve turns of six naive players end identically on two replays', () => {
    const play = () => {
      let state = createGame(FIRST_MEADOW, SIX, 3);
      for (let turn = 0; turn < 12 && !isGameOver(state); turn++) {
        state = executeTurn(state, naivePrograms(state), 50 + turn).state;
      }
      return state;
    };
    expect(play()).toEqual(play());
  });

  it('the second deal reshuffles: 54 cards wanted, only 30 in the draw pile', () => {
    const start = createGame(FIRST_MEADOW, SIX, 5);
    const after = executeTurn(start, naivePrograms(start), 11).state;
    expect(after.deck.discardPile).toHaveLength(0);
    const inHands = Object.values(after.hands).reduce((n, h) => n + h.length, 0);
    const held = after.racers.reduce(
      (n, r) => n + r.lockedRegisters.filter((c) => c !== null).length,
      0,
    );
    expect(after.deck.drawPile.length + inHands + held).toBe(84);
  });
});

describe('smaller tables on the same board', () => {
  it('players 1-4 start where they always did', () => {
    const now = createGame(FIRST_MEADOW, FOUR, 9);
    const before = createGame(withoutDocks56(FIRST_MEADOW), FOUR, 9);
    expect(now.racers).toEqual(before.racers);
    expect(now.hands).toEqual(before.hands);
  });

  it('a 4-spawn board still validates and plays the same turns as the 6-spawn one', () => {
    const current = FIRST_MEADOW;
    const old = withoutDocks56(current);
    expect(spawnCount(old)).toBe(4);
    expect(validateBoard(old).errors).toEqual([]);

    // Same 4 players, same seed, same programs: only the unused docks differ,
    // so racers, hands and the event stream match turn for turn.
    let a = createGame(old, FOUR, 3);
    let b = createGame(current, FOUR, 3);
    for (let turn = 0; turn < 5; turn++) {
      const ra = executeTurn(a, naivePrograms(a), 100 + turn);
      const rb = executeTurn(b, naivePrograms(b), 100 + turn);
      expect(ra.events, `turn ${turn}`).toEqual(rb.events);
      expect(ra.state.racers, `turn ${turn}`).toEqual(rb.state.racers);
      a = ra.state;
      b = rb.state;
    }
  });

  it('spawn numbers on First Meadow run 1..6 with no gaps', () => {
    const numbers = Object.entries(FIRST_MEADOW.cells)
      .filter(([, t]) => t.kind === 'spawn')
      .map(([, t]) => (t.kind === 'spawn' ? t.n : 0))
      .sort();
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
    for (const key of Object.keys(FIRST_MEADOW.cells)) {
      expect(hexKey(parseKey(key))).toBe(key);
    }
  });
});
