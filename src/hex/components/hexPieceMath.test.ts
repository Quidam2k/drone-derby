import { describe, expect, it } from 'vitest';

import {
  ANT_LANES,
  ANT_SPAN,
  LID_REST,
  SPIDER_POP,
  antPose,
  hurryFactor,
  spiderPop,
} from './hexPieceMath';

describe('antPose', () => {
  it('stays inside the hex and on its lane', () => {
    for (let d = 0; d < 3; d += 0.037) {
      for (let lane = 0; lane < 2; lane++) {
        for (let slot = 0; slot < 3; slot++) {
          const p = antPose(d, lane, slot, 3);
          expect(Math.abs(p.along)).toBeLessThanOrEqual(ANT_SPAN / 2 + 1e-9);
          expect(p.across).toBe(ANT_LANES[lane]);
          expect(p.scale).toBeGreaterThanOrEqual(0);
          expect(p.scale).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('marches forward as the column walks', () => {
    const a = antPose(0.1, 0, 0, 2);
    const b = antPose(0.2, 0, 0, 2);
    expect(b.along - a.along).toBeCloseTo(0.1, 9);
  });

  it('repeats every span: a column is a loop, not a one-off', () => {
    const a = antPose(0.31, 1, 1, 2);
    const b = antPose(0.31 + ANT_SPAN, 1, 1, 2);
    expect(b.along).toBeCloseTo(a.along, 9);
    expect(b.wiggle).toBeCloseTo(a.wiggle, 9);
  });

  it('shrinks to nothing at the hex edge and is full size mid-hex', () => {
    // Slot 0, lane 0, distance 0 is the very start of the walk.
    expect(antPose(0, 0, 0, 2).scale).toBe(0);
    expect(antPose(ANT_SPAN / 2, 0, 0, 2).scale).toBe(1);
  });

  it('spaces the ants of one lane evenly and staggers the lanes', () => {
    const s0 = antPose(0.2, 0, 0, 2).along;
    const s1 = antPose(0.2, 0, 1, 2).along;
    expect(Math.abs(s1 - s0)).toBeCloseTo(ANT_SPAN / 2, 9);
    const other = antPose(0.2, 1, 0, 2).along;
    expect(Math.abs(other - s0)).toBeCloseTo(ANT_SPAN / 4, 9);
  });
});

describe('hurryFactor', () => {
  it('is 1 at rest and when never hurried', () => {
    expect(hurryFactor(Infinity)).toBe(1);
    expect(hurryFactor(-1)).toBe(1);
    expect(hurryFactor(Number.NaN)).toBe(1);
    expect(hurryFactor(20)).toBeCloseTo(1, 6);
  });
  it('peaks the moment a belt moves and decays', () => {
    expect(hurryFactor(0)).toBe(4);
    expect(hurryFactor(0.5)).toBeLessThan(hurryFactor(0.1));
  });
});

describe('spiderPop', () => {
  it('rests before and after the lunge, so it always settles', () => {
    for (const t of [-1, 0, SPIDER_POP, SPIDER_POP + 5]) {
      expect(spiderPop(t)).toEqual({ lid: LID_REST, rise: 0 });
    }
  });
  it('flings the lid open and rears the spider up mid-lunge', () => {
    const mid = spiderPop(0.55);
    expect(mid.lid).toBeGreaterThan(1.5);
    expect(mid.rise).toBeGreaterThan(0.15);
  });
  it('is close to rest just before it ends (no snap)', () => {
    const end = spiderPop(SPIDER_POP - 0.01);
    expect(end.lid - LID_REST).toBeLessThan(0.01);
    expect(end.rise).toBeLessThan(0.02);
  });
});
