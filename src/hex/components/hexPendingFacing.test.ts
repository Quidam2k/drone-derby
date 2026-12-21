import { describe, expect, it } from 'vitest';
import { applyHexPendingFacings } from './hexPendingFacing';
import type { HexVisual, RacerVisual } from './hexVisualState';

const racer = (player: string, over: Partial<RacerVisual> = {}): RacerVisual => ({
  player,
  pos: { q: 1, r: 1 },
  facing: 0,
  damage: 0,
  lives: 3,
  checkpoints: 0,
  visible: true,
  eliminated: false,
  ...over,
});

const visual = (racers: RacerVisual[]): HexVisual => ({ racers, register: 0, winner: null });

describe('applyHexPendingFacings (#8410)', () => {
  it('turns the seat the player picked and leaves the others alone', () => {
    const v = visual([racer('A'), racer('B')]);
    const out = applyHexPendingFacings(v, [
      { seat: 0, pendingFacing: null },
      { seat: 1, pendingFacing: 4 },
    ]);
    expect(out.racers[0].facing).toBe(0);
    expect(out.racers[1].facing).toBe(4);
  });

  it('never mutates its input', () => {
    const v = visual([racer('A')]);
    applyHexPendingFacings(v, [{ seat: 0, pendingFacing: 3 }]);
    expect(v.racers[0].facing).toBe(0);
  });

  it('returns the same object when nothing changes', () => {
    const v = visual([racer('A')]);
    expect(applyHexPendingFacings(v, [{ seat: 0, pendingFacing: null }])).toBe(v);
    expect(applyHexPendingFacings(v, [{ seat: 0, pendingFacing: 0 }])).toBe(v);
  });

  it('ignores compass facings, hidden racers and unknown seats', () => {
    const v = visual([racer('A', { visible: false })]);
    expect(applyHexPendingFacings(v, [{ seat: 0, pendingFacing: 2 }])).toBe(v);
    const w = visual([racer('A')]);
    expect(applyHexPendingFacings(w, [{ seat: 0, pendingFacing: 'E' }])).toBe(w);
    expect(applyHexPendingFacings(w, [{ seat: 0, pendingFacing: 6 }])).toBe(w);
    expect(applyHexPendingFacings(w, [{ seat: 5, pendingFacing: 2 }])).toBe(w);
  });
});
