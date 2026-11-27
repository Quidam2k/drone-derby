// #7127 couch mode: up to 6 players. Seats come from spawn docks, so what
// matters is which boards have 6 docks, that 6-player turns are
// deterministic, and that games started before docks 5-6 existed (board
// snapshots with 4 docks) still load and play exactly as before.

import { describe, expect, it } from 'vitest';
import { createGame } from '../setup';
import { executeTurn } from '../execute';
import { BUILTIN_BOARDS, theGauntlet } from '../boards';
import { validateBoard } from '../validate';
import type { BoardDef, GameState, PlayerId, Program } from '../types';
import { naiveProgram } from './helpers';

const SIX: PlayerId[] = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'];
const FOUR = SIX.slice(0, 4);

const spawnCount = (b: BoardDef) => b.tiles.flat().filter((t) => t.kind === 'spawn').length;

function naivePrograms(state: GameState): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const r of state.robots) if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
  return programs;
}

/** A board as it was snapshotted before #7127: docks 5 and 6 back to floor. */
function withoutDocks56(board: BoardDef): BoardDef {
  const old = structuredClone(board);
  for (const row of old.tiles) {
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.kind === 'spawn' && t.n > 4) row[x] = { kind: 'floor' };
    }
  }
  return old;
}

describe('6-player boards (#7127)', () => {
  it('the dockyard boards and The Gauntlet seat 6; the small boards stay at 4', () => {
    const six = Object.entries(BUILTIN_BOARDS)
      .filter(([, b]) => spawnCount(b.factory()) === 6)
      .map(([k]) => k);
    expect(six).toContain('hot-zone');
    expect(six).toContain('grand-circuit');
    expect(six).toContain('the-gauntlet');
    for (const key of ['proving-grounds', 'spin-cycle', 'vortex-arena', 'pit-archipelago']) {
      expect(spawnCount(BUILTIN_BOARDS[key].factory()), key).toBe(4);
    }
    for (const [key, b] of Object.entries(BUILTIN_BOARDS)) {
      expect(validateBoard(b.factory()).errors, key).toEqual([]);
    }
  });

  it('a 6-player turn is deterministic and never mutates its input', () => {
    const start = createGame(BUILTIN_BOARDS['hot-zone'].factory(), SIX, 42);
    expect(start.robots).toHaveLength(6);
    const programs = naivePrograms(start);
    const snapshot = structuredClone(start);
    const r1 = executeTurn(start, programs, 7);
    const r2 = executeTurn(start, programs, 7);
    expect(start).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('players 1-4 start where they always did', () => {
    for (const board of [BUILTIN_BOARDS['hot-zone'].factory(), theGauntlet()]) {
      const now = createGame(board, FOUR, 9);
      const before = createGame(withoutDocks56(board), FOUR, 9);
      expect(now.robots).toEqual(before.robots);
    }
  });

  it('an old 4-dock game snapshot still validates and plays the same turn', () => {
    const current = BUILTIN_BOARDS['hot-zone'].factory();
    const old = withoutDocks56(current);
    expect(spawnCount(old)).toBe(4);
    expect(validateBoard(old).errors).toEqual([]);

    // Same 4 players, same seed, same programs: only the unused docks differ,
    // so robots, hands and the event stream match turn for turn.
    let a = createGame(old, FOUR, 3);
    let b = createGame(current, FOUR, 3);
    for (let turn = 0; turn < 5; turn++) {
      const ra = executeTurn(a, naivePrograms(a), 100 + turn);
      const rb = executeTurn(b, naivePrograms(b), 100 + turn);
      expect(ra.events, `turn ${turn}`).toEqual(rb.events);
      expect(ra.state.robots, `turn ${turn}`).toEqual(rb.state.robots);
      a = ra.state;
      b = rb.state;
    }
  });
});
