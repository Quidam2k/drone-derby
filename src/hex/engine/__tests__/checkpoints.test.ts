import { describe, expect, it } from 'vitest';
import type { GameState } from '../types';
import { setTile } from '../board';
import { executeTurn } from '../execute';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

function takeFromDeck(s: GameState, ...ids: string[]) {
  return ids.map((id) => {
    const i = s.deck.drawPile.findIndex((c) => c.id === id);
    if (i === -1) throw new Error(`${id} not in draw pile`);
    return s.deck.drawPile.splice(i, 1)[0];
  });
}

function totalCards(s: GameState): number {
  const held = s.racers.reduce((n, r) => n + r.lockedRegisters.filter((c) => c !== null).length, 0);
  const inHands = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
  return s.deck.drawPile.length + s.deck.discardPile.length + inHands + held;
}

const twoCheckpointBoard = () => {
  const b = axialBoard(10, 10);
  setTile(b, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
  setTile(b, { q: 5, r: 2 }, { kind: 'checkpoint', n: 2 });
  return b;
};

describe('flag overlays (flag on a belt or gear)', () => {
  it('a belt under a flag still carries, and the racer ending on it claims the flag', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'conveyor', dir: 0, express: false });
    setTile(b, { q: 5, r: 3 }, { kind: 'conveyor', dir: 0, express: false });
    b.flags = [{ pos: { q: 5, r: 3 }, n: 1 }];
    // move1 lands on (5,4); the belt there carries it onto (5,3), which holds
    // flag 1 — claimed at the end of the register, and it wins on the spot.
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 3 });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toEqual([
      { type: 'checkpoint-claimed', player: 'a', checkpoint: 1 },
    ]);
    expect(r.state.winner).toBe('a');
    // The flag's own belt still works: a second racer parked on it is carried.
    const s2 = makeState(b, [racer('a', 5, 9, 0), racer('b', 5, 3, 2)]);
    const r2 = run(s2, { a: prog(), b: prog() });
    expect(racerOf(r2, 'b').pos).toEqual({ q: 5, r: 2 });
  });

  it('a flag overlay on plain floor claims like a checkpoint tile', () => {
    const b = axialBoard(10, 10);
    b.flags = [{ pos: { q: 6, r: 4 }, n: 1 }];
    // facing 1 steps (+1,-1): (5,5) -> (6,4)
    const r = run(makeState(b, [racer('a', 5, 5, 1)]), { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').checkpoints).toBe(1);
    expect(r.state.winner).toBe('a');
    expect(eventsOf(r.events, 'game-won')).toEqual([
      { type: 'game-won', player: 'a', reason: 'checkpoints' },
    ]);
  });

  it('a gear under a flag still turns the racer and claims the flag', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'gear', cw: true });
    b.flags = [{ pos: { q: 5, r: 4 }, n: 1 }];
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(racerOf(r, 'a').facing).toBe(1); // one sixth clockwise
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'a', checkpoint: 1 },
    ]);
    expect(r.state.winner).toBe('a');
  });

  it('overlay flags count toward the winning target alongside checkpoint tiles', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
    b.flags = [{ pos: { q: 5, r: 2 }, n: 2 }]; // overlay flag is the LAST one
    const r = run(makeState(b, [racer('a', 5, 5, 0)]), {
      a: prog(card('move1', 500), card('move2', 700)),
    });
    expect(eventsOf(r.events, 'checkpoint-claimed').map((e) => e.checkpoint)).toEqual([1, 2]);
    expect(r.state.winner).toBe('a');
  });
});

describe('checkpoints', () => {
  it('claims checkpoints in numerical order across registers', () => {
    const s = makeState(twoCheckpointBoard(), [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move1', 500), card('move2', 700)) });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'a', checkpoint: 1 },
      { player: 'a', checkpoint: 2 },
    ]);
    // claiming the last checkpoint wins immediately
    expect(r.state.winner).toBe('a');
    expect(eventsOf(r.events, 'game-won')).toEqual([
      { type: 'game-won', player: 'a', reason: 'checkpoints' },
    ]);
    // nothing but turn-ended after the win
    expect(r.events[r.events.length - 1].type).toBe('turn-ended');
    expect(r.events[r.events.length - 2].type).toBe('game-won');
  });

  it('claims on a diagonal approach', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 7, r: 3 }, { kind: 'checkpoint', n: 1 });
    setTile(b, { q: 0, r: 0 }, { kind: 'checkpoint', n: 2 });
    // facing 1 from (5,5): (6,4), (7,3)
    const r = run(makeState(b, [racer('a', 5, 5, 1)]), { a: prog(card('move2', 700)) });
    expect(racerOf(r, 'a').checkpoints).toBe(1);
    expect(racerOf(r, 'a').archive).toEqual({ q: 7, r: 3 });
    expect(r.state.winner).toBeNull();
  });

  it('does not claim checkpoints out of order, but still updates the archive', () => {
    const s = makeState(twoCheckpointBoard(), [racer('a', 5, 3, 0)]);
    const r = run(s, { a: prog(card('move1', 500)) }); // ends on checkpoint 2 first
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(racerOf(r, 'a').checkpoints).toBe(0);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 2 });
    expect(r.state.winner).toBeNull();
  });

  it('flags must be claimed in order: flag 3 first claims nothing, then 2 and 3 in order wins', () => {
    const b = axialBoard(10, 10);
    setTile(b, { q: 5, r: 4 }, { kind: 'checkpoint', n: 1 });
    setTile(b, { q: 5, r: 2 }, { kind: 'checkpoint', n: 2 });
    setTile(b, { q: 5, r: 0 }, { kind: 'checkpoint', n: 3 });
    // Already holds flag 1. Reaching flag 3 first (twice) claims nothing.
    const a = racer('a', 5, 1, 0, { checkpoints: 1 });
    const r = run(makeState(b, [a]), {
      a: prog(card('move1', 500), card('backUp', 430), card('move1', 510)),
    });
    // reg1: (5,0) flag 3 -> out of order (archive moves). reg2: backUp to
    // (5,1), no flag. reg3: (5,0) again, still needs flag 2 first.
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(racerOf(r, 'a').checkpoints).toBe(1);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 0 });
    expect(r.state.winner).toBeNull();

    // Now the right order: land on 2, then 3.
    const c = racer('a', 5, 3, 0, { checkpoints: 1 });
    const r2 = run(makeState(b, [c]), { a: prog(card('move1', 500), card('move2', 700)) });
    expect(eventsOf(r2.events, 'checkpoint-claimed').map((e) => e.checkpoint)).toEqual([2, 3]);
    expect(r2.state.winner).toBe('a');
  });

  it('touching an already-claimed flag claims nothing, moves the archive, and does not win', () => {
    const s = makeState(twoCheckpointBoard(), [
      racer('a', 5, 5, 0, { checkpoints: 1, archive: { q: 0, r: 0 } }),
    ]);
    const r = run(s, { a: prog(card('move1', 500)) }); // ends on flag 1 again
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(racerOf(r, 'a').checkpoints).toBe(1);
    expect(racerOf(r, 'a').archive).toEqual({ q: 5, r: 4 });
    expect(r.state.winner).toBeNull();
  });

  it('passing over a checkpoint mid-move does not claim it', () => {
    const s = makeState(twoCheckpointBoard(), [racer('a', 5, 5, 0)]);
    const r = run(s, { a: prog(card('move2', 700)) }); // crosses (5,4), ends (5,3)
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(racerOf(r, 'a').checkpoints).toBe(0);
  });

  it('a racer on a checkpoint that idles still claims it at the end of the register', () => {
    const b = twoCheckpointBoard();
    const r = run(makeState(b, [racer('a', 5, 4, 0)])); // starts on flag 1, no program
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([{ player: 'a', checkpoint: 1 }]);
    // claimed once, in register 1, not re-claimed each register
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(1);
  });

  describe('the game ends mid-turn', () => {
    it('stops the registers at the winning one and still conserves all 84 cards', () => {
      const b = twoCheckpointBoard();
      const s = makeState(b, [racer('a', 5, 5, 0), racer('b', 0, 9, 0)]);
      const cards = takeFromDeck(s, 'move1-500', 'move2-700', 'move1-510', 'move1-520', 'move1-530');
      const [x] = takeFromDeck(s, 'move1-540');
      const r = run(s, { a: prog(...cards), b: prog(x) });

      expect(r.state.winner).toBe('a');
      // The win is in register 2; registers 3-5 never start.
      expect(eventsOf(r.events, 'register-started').map((e) => e.register)).toEqual([1, 2]);
      // b's register-1 card ran (it moved), but nothing after the win.
      expect(racerOf(r, 'b').pos).toEqual({ q: 0, r: 8 });
      // Turn does not advance on a finished game, and no new hands are dealt.
      expect(r.state.turn).toBe(1);
      expect(r.state.hands['a']).toEqual([]);
      // Unplayed program cards, b's played card and a's played cards all sit in the discard.
      expect(r.state.deck.discardPile.map((c) => c.id).sort()).toEqual(
        [...cards.map((c) => c.id), x.id].sort(),
      );
      expect(totalCards(r.state)).toBe(84);
    });

    it('a finished game rejects another turn', () => {
      const s = makeState(twoCheckpointBoard(), [racer('a', 5, 5, 0)]);
      const r = run(s, { a: prog(card('move1', 500), card('move2', 700)) });
      expect(() => executeTurn(r.state, { a: prog() }, 1)).toThrow('already over');
    });
  });
});
