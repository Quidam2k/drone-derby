import { describe, expect, it } from 'vitest';
import { createGame } from '../setup';
import { executeTurn, isGameOver } from '../execute';
import { FIRST_MEADOW } from '../boards';
import { handSize } from '../deck';
import type { GameState, PlayerId, Program } from '../types';
import { axialBoard, card, makeState, naiveProgram, racer, run } from './helpers';

function naivePrograms(state: GameState): Record<PlayerId, Program> {
  const programs: Record<PlayerId, Program> = {};
  for (const r of state.racers) {
    if (!r.eliminated) programs[r.player] = naiveProgram(state, r.player);
  }
  return programs;
}

const SIX: PlayerId[] = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'];

describe('determinism', () => {
  it('same inputs produce identical outputs and never mutate the input', () => {
    const start = createGame(FIRST_MEADOW, ['alice', 'bob'], 42);
    const programs = naivePrograms(start);
    const snapshot = structuredClone(start);

    const r1 = executeTurn(start, programs, 7);
    const r2 = executeTurn(start, programs, 7);

    expect(start).toEqual(snapshot); // input untouched
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('the program arrays themselves are not mutated either', () => {
    const start = createGame(FIRST_MEADOW, ['alice', 'bob'], 42);
    const programs = naivePrograms(start);
    const programsBefore = structuredClone(programs);
    executeTurn(start, programs, 7);
    expect(programs).toEqual(programsBefore);
  });

  it('a hand-built scenario with a push and a pit is deterministic and non-mutating', () => {
    const board = axialBoard(8, 8);
    board.cells['5,3'] = { kind: 'pit' };
    const start = makeState(board, [racer('a', 5, 6, 0), racer('b', 5, 5, 4), racer('c', 1, 1, 2)]);
    // run() injects hands, so snapshot AFTER the first call has set them up.
    const programs = {
      a: [card('move3', 800)],
      c: [card('move1', 500), card('softLeft', 100)],
    };
    const r1 = run(start, programs, 3);
    const snapshot = structuredClone(start);
    const r2 = run(start, programs, 3);
    expect(start).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('golden EventLog: fixed seed, fixed programs gives the same stream, bracketed by turn markers', () => {
    const start = createGame(FIRST_MEADOW, ['alice', 'bob'], 42);
    const { events } = executeTurn(start, naivePrograms(start), 7);
    const again = executeTurn(start, naivePrograms(start), 7).events;
    expect(events).toEqual(again);
    expect(events[0]).toEqual({ type: 'turn-started', turn: 1 });
    expect(events[events.length - 1]).toEqual({ type: 'turn-ended', turn: 1 });
    expect(events.filter((e) => e.type === 'register-started')).toHaveLength(5);
  });

  it('6 players: same inputs produce identical outputs and never mutate the input', () => {
    const start = createGame(FIRST_MEADOW, SIX, 42);
    const programs = naivePrograms(start);
    const snapshot = structuredClone(start);

    const r1 = executeTurn(start, programs, 7);
    const r2 = executeTurn(start, programs, 7);

    expect(start).toEqual(snapshot);
    expect(r1.state).toEqual(r2.state);
    expect(r1.events).toEqual(r2.events);
  });

  it('the turn seed only matters once the draw pile reshuffles', () => {
    // Six players need 54 of 84 cards, so the next deal runs the pile dry and
    // reshuffles the discards: a different seed deals different hands.
    const start = createGame(FIRST_MEADOW, SIX, 42);
    const programs = naivePrograms(start);
    const a = executeTurn(start, programs, 7).state;
    const b = executeTurn(start, programs, 8).state;
    expect(a.hands).not.toEqual(b.hands);
    expect(a.racers).toEqual(b.racers); // movement itself uses no randomness
  });

  it('a whole multi-turn game replays identically from the same seeds', () => {
    const play = (): GameState => {
      let state = createGame(FIRST_MEADOW, ['alice', 'bob', 'carol'], 5);
      for (let turn = 0; turn < 15 && !isGameOver(state); turn++) {
        state = executeTurn(state, naivePrograms(state), 900 + turn).state;
      }
      return state;
    };
    expect(play()).toEqual(play());
  });

  it('multi-turn smoke: cards are conserved and hands match damage every turn', () => {
    let state = createGame(FIRST_MEADOW, ['alice', 'bob', 'carol'], 99);
    for (let turn = 0; turn < 30 && !isGameOver(state); turn++) {
      state = executeTurn(state, naivePrograms(state), 1000 + turn).state;
      if (isGameOver(state)) break;
      const held = state.racers.reduce(
        (n, r) => n + r.lockedRegisters.filter((c) => c !== null).length,
        0,
      );
      const inHands = Object.values(state.hands).reduce((n, h) => n + h.length, 0);
      expect(state.deck.drawPile.length + state.deck.discardPile.length + inHands + held).toBe(84);
      for (const r of state.racers) {
        if (r.eliminated) continue;
        expect(state.hands[r.player]).toHaveLength(handSize(r.damage));
      }
    }
  });
});
