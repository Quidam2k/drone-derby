import { describe, expect, it } from 'vitest';
import type { Card, GameState, PlayerId } from '../types';
import { setTile } from '../board';
import { previewProgram } from '../preview';
import { axialBoard, card, eventsOf, makeState, prog, racer } from './helpers';

/** Put the program's cards in the player's hand so validation passes. */
function giveHand(state: GameState, player: PlayerId, cards: (Card | null)[]): void {
  state.hands[player] = cards.filter((c): c is Card => c !== null);
}

describe('previewProgram', () => {
  it('is deterministic and never mutates the input state', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 4, 0), racer('B', 5, 5, 3)]);
    const program = prog(card('move1', 500), card('softRight', 80), card('move1', 510));
    giveHand(state, 'A', program);
    const snapshot = structuredClone(state);

    const first = previewProgram(state, 'A', program);
    const second = previewProgram(state, 'A', program);

    expect(second).toEqual(first);
    expect(state).toEqual(snapshot);
    expect(first.length).toBeGreaterThan(0);
  });

  it('plays a multi-step program out along hex facings', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 4, 0)]);
    const program = prog(card('move1', 500), card('softRight', 80), card('move1', 510));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    expect(eventsOf(events, 'racer-moved').map((e) => [e.from, e.to])).toEqual([
      [{ q: 2, r: 4 }, { q: 2, r: 3 }],
      [{ q: 2, r: 3 }, { q: 3, r: 2 }], // facing 1 after the soft right
    ]);
    expect(eventsOf(events, 'racer-rotated')).toEqual([
      { type: 'racer-rotated', player: 'A', from: 0, to: 1 },
    ]);
  });

  it('excludes rival racers entirely — no pushes, no rival events', () => {
    // B sits directly in A's path; the real turn would push it.
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 3, 0), racer('B', 2, 2, 0)]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    for (const e of events) {
      if ('player' in e) expect(e.player).toBe('A');
      if ('shooter' in e && e.shooter !== undefined) expect(e.shooter).toBe('A');
    }
    const moves = eventsOf(events, 'racer-moved');
    expect(moves).toHaveLength(1);
    expect(moves[0].to).toEqual({ q: 2, r: 2 }); // ghost passes through B's cell
    expect(moves[0].pushed).toBe(false);
  });

  it("rival racers don't shield the ghost from board lasers or absorb its shots", () => {
    const board = axialBoard(8, 8);
    board.lasers = [{ pos: { q: 0, r: 4 }, facing: 2, strength: 1 }];
    const state = makeState(board, [racer('A', 3, 4, 0), racer('B', 1, 4, 0)]);
    const program = prog(card('softRight', 80));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    // B stands in the beam, but B is not simulated: the beam reaches A.
    const shot = eventsOf(events, 'laser-fired').find((e) => e.source === 'board')!;
    expect(shot.hit).toBe('A');
    expect(shot.path).toEqual([
      { q: 0, r: 4 },
      { q: 1, r: 4 },
      { q: 2, r: 4 },
      { q: 3, r: 4 },
    ]);
  });

  it('truncates after the last filled register', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0)]);
    const program = prog(card('move1', 500), card('move1', 510), card('softLeft', 70));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    const registers = eventsOf(events, 'register-started').map((e) => e.register);
    expect(registers).toEqual([1, 2, 3]);
    expect(eventsOf(events, 'turn-ended')).toHaveLength(0);
  });

  it('returns an empty log when nothing is placed', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0)]);
    giveHand(state, 'A', []);
    expect(previewProgram(state, 'A', prog())).toEqual([]);
  });

  it('returns an empty log for an unknown, destroyed, eliminated or powered-down racer', () => {
    const program = prog(card('move1', 500));
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 5, 0, { destroyed: true }),
      racer('B', 4, 5, 0, { eliminated: true, lives: 0 }),
      racer('C', 6, 5, 0, { poweredDown: true }),
    ]);
    for (const p of ['A', 'B', 'C', 'nobody']) giveHand(state, p, program);
    for (const p of ['A', 'B', 'C', 'nobody']) expect(previewProgram(state, p, program), p).toEqual([]);
  });

  it('a powered-down racer previews nothing — even with locked-register cards', () => {
    const locked = card('move1', 520);
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 6, 0, {
        poweredDown: true,
        damage: 5,
        lockedRegisters: [null, null, null, null, locked],
      }),
    ]);
    giveHand(state, 'A', []);
    expect(previewProgram(state, 'A', prog())).toEqual([]);
  });

  it('returns an empty log once the game is over', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0)]);
    state.winner = 'A';
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);
    expect(previewProgram(state, 'A', program)).toEqual([]);
  });

  it('counts locked registers as filled, past empty slots', () => {
    // Damage 5 locks register 5, which holds a known card that auto-plays.
    const locked = card('move1', 520);
    const state = makeState(axialBoard(8, 8), [
      racer('A', 2, 6, 0, { damage: 5, lockedRegisters: [null, null, null, null, locked] }),
    ]);
    const program = prog(card('move1', 500)); // only register 1 filled by hand
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    const registers = eventsOf(events, 'register-started').map((e) => e.register);
    expect(registers).toEqual([1, 2, 3, 4, 5]);
    // The locked card moves the ghost in register 5: two moves total.
    const moves = eventsOf(events, 'racer-moved');
    expect(moves).toHaveLength(2);
    expect(moves[1].to).toEqual({ q: 2, r: 4 });
  });

  it('a ghost death emits racer-fell and no respawn — the ghost stays gone', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 2, r: 2 }, { kind: 'pit' });
    const state = makeState(board, [racer('A', 2, 3, 0)]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    expect(eventsOf(events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'A', cause: 'pit', at: { q: 2, r: 2 } },
    ]);
    expect(eventsOf(events, 'racer-respawned')).toHaveLength(0);
    expect(eventsOf(events, 'turn-ended')).toHaveLength(0);
  });

  it('works on a redacted online state (emptied deck, only own hand)', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0), racer('B', 5, 5, 3)]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);
    state.deck = { drawPile: [], discardPile: [] }; // what convex/games.ts sends to clients
    delete state.hands['B'];

    const events = previewProgram(state, 'A', program);

    const moves = eventsOf(events, 'racer-moved');
    expect(moves).toHaveLength(1);
    expect(moves[0].to).toEqual({ q: 2, r: 4 });
  });

  it('aims a just-respawned ghost with the chosen facing before register 1', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0, { justRespawned: true })]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program, 2);

    // The facing choice lands as a racer-rotated before register 1 opens.
    const types = events.map((e) => e.type);
    expect(types.indexOf('racer-rotated')).toBeGreaterThan(-1);
    expect(types.indexOf('racer-rotated')).toBeLessThan(types.indexOf('register-started'));
    const moves = eventsOf(events, 'racer-moved');
    expect(moves).toHaveLength(1);
    expect(moves[0].to).toEqual({ q: 3, r: 5 }); // moved along +q, not up

    // Without a choice the ghost keeps facing 0.
    const plain = previewProgram(state, 'A', program);
    expect(eventsOf(plain, 'racer-rotated')).toHaveLength(0);
    expect(eventsOf(plain, 'racer-moved')[0].to).toEqual({ q: 2, r: 4 });
  });

  it.each([
    [1, { q: 3, r: 4 }],
    [3, { q: 2, r: 6 }],
    [4, { q: 1, r: 6 }],
    [5, { q: 1, r: 5 }],
  ] as const)('a respawn facing of %i sends the ghost to %j', (facing, to) => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0, { justRespawned: true })]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);
    expect(eventsOf(previewProgram(state, 'A', program, facing), 'racer-moved')[0].to).toEqual(to);
  });

  it('ignores a respawn facing for a racer that has not just respawned', () => {
    const state = makeState(axialBoard(8, 8), [racer('A', 2, 5, 0)]);
    const program = prog(card('move1', 500));
    giveHand(state, 'A', program);
    const events = previewProgram(state, 'A', program, 2);
    expect(eventsOf(events, 'racer-rotated')).toHaveLength(0);
    expect(eventsOf(events, 'racer-moved')[0].to).toEqual({ q: 2, r: 4 });
  });

  it('shows belt (express first) then gear ordering within a register', () => {
    const board = axialBoard(8, 8);
    setTile(board, { q: 1, r: 1 }, { kind: 'conveyor', dir: 2, express: true });
    setTile(board, { q: 2, r: 1 }, { kind: 'conveyor', dir: 2, express: true });
    setTile(board, { q: 3, r: 1 }, { kind: 'gear', cw: true });
    const state = makeState(board, [racer('A', 1, 1, 0)]);
    const program = prog(card('softLeft', 70));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    const types = events.map((e) => e.type);
    const rotated = types.indexOf('racer-rotated'); // the card
    const beltFirst = types.indexOf('conveyor-moved'); // express pulse
    const beltSecond = types.lastIndexOf('conveyor-moved'); // all-belts pulse
    const gear = types.indexOf('gear-rotated');
    expect(rotated).toBeGreaterThan(-1);
    expect(rotated).toBeLessThan(beltFirst);
    expect(beltFirst).toBeLessThan(beltSecond);
    expect(beltSecond).toBeLessThan(gear);
    const belts = eventsOf(events, 'conveyor-moved');
    expect(belts.map((b) => b.express)).toEqual([true, true]);
    expect(belts[1].to).toEqual({ q: 3, r: 1 }); // express rode 2 cells onto the gear
  });
});

describe('previewProgram — death in the last register', () => {
  it('ends on the death, with no respawn, even when nothing is left to cut', () => {
    // Four idle registers, then a move off the north edge in register 5: the
    // engine respawns the ghost before turn-ended, and the preview drops it.
    const state = makeState(axialBoard(4, 4), [racer('A', 1, 0, 0)]);
    const program = prog(null, null, null, null, card('move1', 500));
    giveHand(state, 'A', program);

    const events = previewProgram(state, 'A', program);

    expect(eventsOf(events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'A', cause: 'edge', at: { q: 1, r: 0 } },
    ]);
    expect(eventsOf(events, 'racer-respawned')).toEqual([]);
    expect(eventsOf(events, 'turn-ended')).toEqual([]);
  });
});
