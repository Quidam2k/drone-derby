// A destroyed racer's player chooses its re-entry facing (any of six). The
// choice is made while programming the NEXT turn, so the racer respawns
// facing 0 (flagged justRespawned) and executeTurn's 4th arg applies the
// choice right after turn-started as a plain racer-rotated.

import { describe, expect, it } from 'vitest';
import type { Facing, GameState } from '../types';
import { setTile } from '../board';
import { executeTurn } from '../execute';
import { FACINGS } from '../hex';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

/** Turn N: drive A into a pit so it dies and respawns flagged. */
function stateAfterDeath(): GameState {
  const board = axialBoard(8, 8);
  setTile(board, { q: 2, r: 2 }, { kind: 'pit' });
  const state = makeState(board, [racer('A', 2, 3, 0), racer('B', 6, 6, 3)]);
  const result = run(state, { A: [card('move1', 500)] });
  return result.state;
}

/** Turn N+1 with everyone idling; only the facing map varies per test. */
function runNextTurn(state: GameState, facings?: Record<string, Facing>) {
  return executeTurn(state, { A: prog(), B: prog() }, 2, { respawnFacing: facings });
}

describe('respawn facing', () => {
  it('flags a respawned racer and respawns it facing 0', () => {
    const s = stateAfterDeath();
    const a = s.racers.find((r) => r.player === 'A')!;
    expect(a.destroyed).toBe(false);
    expect(a.facing).toBe(0);
    expect(a.pos).toEqual({ q: 2, r: 3 });
    expect(a.justRespawned).toBe(true);
    expect(s.racers.find((r) => r.player === 'B')!.justRespawned).toBeUndefined();
  });

  it.each(FACINGS.filter((f) => f !== 0))(
    'applies a choice of facing %i right after turn-started and clears the flag',
    (to) => {
      const result = runNextTurn(stateAfterDeath(), { A: to });

      const types = result.events.map((e) => e.type);
      expect(types[0]).toBe('turn-started');
      expect(types[1]).toBe('racer-rotated');
      expect(eventsOf(result.events, 'racer-rotated')).toEqual([
        { type: 'racer-rotated', player: 'A', from: 0, to },
      ]);

      const a = racerOf(result, 'A');
      expect(a.facing).toBe(to);
      expect(a.justRespawned).toBeUndefined();
    },
  );

  it('the chosen facing is what the first card moves along', () => {
    const state = stateAfterDeath();
    const hand = card('move1', 500);
    state.hands['A'] = [hand];
    // facing 4 steps (-1,+1) from the respawn cell (2,3)
    const result = executeTurn(state, { A: prog(hand), B: prog() }, 2, { respawnFacing: { A: 4 } });
    expect(eventsOf(result.events, 'racer-moved')).toMatchObject([
      { player: 'A', from: { q: 2, r: 3 }, to: { q: 1, r: 4 } },
    ]);
  });

  it('no choice -> stays facing 0, no rotate event, flag still cleared', () => {
    const result = runNextTurn(stateAfterDeath());
    expect(eventsOf(result.events, 'racer-rotated')).toHaveLength(0);
    const a = racerOf(result, 'A');
    expect(a.facing).toBe(0);
    expect(a.justRespawned).toBeUndefined();
  });

  it('choosing 0 (the current facing) emits no event but clears the flag', () => {
    const result = runNextTurn(stateAfterDeath(), { A: 0 });
    expect(eventsOf(result.events, 'racer-rotated')).toHaveLength(0);
    expect(racerOf(result, 'A').justRespawned).toBeUndefined();
  });

  it('a choice from a player who did not respawn is ignored', () => {
    const result = runNextTurn(stateAfterDeath(), { A: 2, B: 5 });
    const rotates = eventsOf(result.events, 'racer-rotated');
    expect(rotates).toHaveLength(1);
    expect(rotates[0].player).toBe('A');
    expect(racerOf(result, 'B').facing).toBe(3);
  });

  it('the choice is single-use: a later turn cannot re-aim the racer', () => {
    const first = runNextTurn(stateAfterDeath(), { A: 2 });
    const second = executeTurn(first.state, { A: prog(), B: prog() }, 3, {
      respawnFacing: { A: 5 },
    });
    expect(eventsOf(second.events, 'racer-rotated')).toHaveLength(0);
    expect(racerOf(second, 'A').facing).toBe(2);
  });

  it.each([6, -1, 2.5, NaN, 'X' as unknown as number])(
    'an invalid facing (%s) is ignored (untrusted map)',
    (bad) => {
      const result = runNextTurn(stateAfterDeath(), { A: bad as Facing });
      expect(eventsOf(result.events, 'racer-rotated')).toHaveLength(0);
      const a = racerOf(result, 'A');
      expect(a.facing).toBe(0);
      expect(a.justRespawned).toBeUndefined();
    },
  );

  it('an eliminated racer never turns, and its stale flag is cleared', () => {
    // Hand-built corruption: flag set on an eliminated racer. The choice must
    // be ignored (isActive gate) and the flag swept regardless.
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 3, 0),
      racer('B', 6, 6, 3, { eliminated: true, lives: 0, justRespawned: true }),
      racer('C', 4, 4, 0),
    ]);
    const result = executeTurn(state, { A: prog(), C: prog() }, 1, {
      respawnFacing: { B: 2 },
    });
    expect(eventsOf(result.events, 'racer-rotated')).toHaveLength(0);
    const b = result.state.racers.find((r) => r.player === 'B')!;
    expect(b.facing).toBe(3);
    expect(b.justRespawned).toBeUndefined();
  });

  it('is deterministic and never mutates the input state', () => {
    const s = stateAfterDeath();
    const snapshot = structuredClone(s);
    const first = executeTurn(s, { A: prog(), B: prog() }, 2, { respawnFacing: { A: 5 } });
    const second = executeTurn(s, { A: prog(), B: prog() }, 2, { respawnFacing: { A: 5 } });
    expect(second).toEqual(first);
    expect(s).toEqual(snapshot);
  });
});
