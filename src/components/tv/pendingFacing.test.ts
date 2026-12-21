import { describe, expect, it } from 'vitest';
import { applyPendingFacings } from './pendingFacing';
import type { RobotVisual, VisualState } from '../replay/visualState';

const robot = (player: string, over: Partial<RobotVisual> = {}): RobotVisual => ({
  player,
  pos: { x: 1, y: 1 },
  facing: 'N',
  damage: 0,
  lives: 3,
  checkpoints: 0,
  visible: true,
  eliminated: false,
  ...over,
});

const visual = (robots: RobotVisual[]): VisualState => ({ robots, register: 0, winner: null });

describe('applyPendingFacings (#8409)', () => {
  it('turns the seat the player picked and leaves the others alone', () => {
    const v = visual([robot('A'), robot('B')]);
    const out = applyPendingFacings(v, [
      { seat: 0, pendingFacing: null },
      { seat: 1, pendingFacing: 'W' },
    ]);
    expect(out.robots[0].facing).toBe('N');
    expect(out.robots[1].facing).toBe('W');
  });

  it('never mutates its input', () => {
    const v = visual([robot('A')]);
    applyPendingFacings(v, [{ seat: 0, pendingFacing: 'S' }]);
    expect(v.robots[0].facing).toBe('N');
  });

  it('returns the same object when nothing changes', () => {
    const v = visual([robot('A')]);
    expect(applyPendingFacings(v, [{ seat: 0, pendingFacing: null }])).toBe(v);
    expect(applyPendingFacings(v, [{ seat: 0, pendingFacing: 'N' }])).toBe(v);
  });

  it('ignores hex facings, hidden robots and unknown seats', () => {
    const v = visual([robot('A', { visible: false })]);
    expect(applyPendingFacings(v, [{ seat: 0, pendingFacing: 'E' }])).toBe(v);
    const w = visual([robot('A')]);
    expect(applyPendingFacings(w, [{ seat: 0, pendingFacing: 3 }])).toBe(w);
    expect(applyPendingFacings(w, [{ seat: 5, pendingFacing: 'E' }])).toBe(w);
  });
});
