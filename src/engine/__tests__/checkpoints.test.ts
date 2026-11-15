import { describe, expect, it } from 'vitest';
import { emptyBoard, setTile } from '../board';
import { card, eventsOf, makeState, prog, robot, robotOf, run } from './helpers';

const twoCheckpointBoard = () => {
  const b = emptyBoard('cp', 10, 10);
  setTile(b, 5, 4, { kind: 'checkpoint', n: 1 });
  setTile(b, 5, 2, { kind: 'checkpoint', n: 2 });
  return b;
};

describe('flag overlays (flag on a belt or gear)', () => {
  it('a belt under a flag still carries, and the robot ending on it claims the flag', () => {
    const b = emptyBoard('belt-flag', 10, 10);
    setTile(b, 5, 4, { kind: 'conveyor', dir: 'N', express: false });
    setTile(b, 5, 3, { kind: 'conveyor', dir: 'N', express: false });
    b.flags = [{ pos: { x: 5, y: 3 }, n: 1 }];
    // move1 lands on (5,4); the belt there carries it onto (5,3), which holds
    // flag 1 — claimed at the end of the register, and it wins on the spot.
    const s = makeState(b, [robot('a', 5, 5, 'N')]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').pos).toEqual({ x: 5, y: 3 });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'a', checkpoint: 1 },
    ]);
    expect(r.state.winner).toBe('a');
    // The flag's own belt still works: a second robot parked on it is carried.
    const s2 = makeState(b, [robot('a', 5, 9, 'N'), robot('b', 5, 3, 'E')]);
    const r2 = run(s2, { a: prog(), b: prog() });
    expect(robotOf(r2, 'b').pos.y).toBeLessThan(3);
  });

  it('a gear under a flag still turns the robot and claims the flag', () => {
    const b = emptyBoard('gear-flag', 10, 10);
    setTile(b, 5, 4, { kind: 'gear', cw: true });
    b.flags = [{ pos: { x: 5, y: 4 }, n: 1 }];
    const s = makeState(b, [robot('a', 5, 5, 'N')]);
    const r = run(s, { a: prog(card('move1', 500)) });
    expect(robotOf(r, 'a').facing).toBe('E'); // gear turned it
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'a', checkpoint: 1 },
    ]);
    expect(r.state.winner).toBe('a');
  });
});

describe('checkpoints', () => {
  it('claims checkpoints in numerical order across registers', () => {
    const s = makeState(twoCheckpointBoard(), [robot('a', 5, 5, 'N')]);
    const r = run(s, { a: prog(card('move1', 500), card('move2', 700)) });
    expect(eventsOf(r.events, 'checkpoint-claimed')).toMatchObject([
      { player: 'a', checkpoint: 1 },
      { player: 'a', checkpoint: 2 },
    ]);
    // claiming the last checkpoint wins immediately
    expect(r.state.winner).toBe('a');
    expect(eventsOf(r.events, 'game-won')).toMatchObject([{ player: 'a', reason: 'checkpoints' }]);
    // nothing but turn-ended after the win
    expect(r.events[r.events.length - 1].type).toBe('turn-ended');
    expect(r.events[r.events.length - 2].type).toBe('game-won');
  });

  it('does not claim checkpoints out of order, but still updates the archive', () => {
    const s = makeState(twoCheckpointBoard(), [robot('a', 5, 3, 'N')]);
    const r = run(s, { a: prog(card('move1', 500)) }); // ends on checkpoint 2 first
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(robotOf(r, 'a').checkpoints).toBe(0);
    expect(robotOf(r, 'a').archive).toEqual({ x: 5, y: 2 });
    expect(r.state.winner).toBeNull();
  });

  it('passing over a checkpoint mid-move does not claim it', () => {
    const s = makeState(twoCheckpointBoard(), [robot('a', 5, 5, 'N')]);
    const r = run(s, { a: prog(card('move2', 700)) }); // crosses (5,4), ends (5,3)
    expect(eventsOf(r.events, 'checkpoint-claimed')).toHaveLength(0);
    expect(robotOf(r, 'a').checkpoints).toBe(0);
  });
});
