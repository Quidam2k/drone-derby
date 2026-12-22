import { describe, expect, it } from 'vitest';
import {
  brambleLanding,
  braid,
  DART,
  dice,
  FINALE_SECONDS,
  finaleBursts,
  MISSILE,
  portalArc,
  reachedAt,
  shotStreak,
} from './hexFxMath';
import { eventDuration } from './hexEventPresentation';

const shot = { type: 'laser-fired', source: 'racer', path: [], origin: { q: 0, r: 0 }, facing: 0, strength: 1 } as const;
const damage = { type: 'damage', player: 'a', amount: 1, total: 1 } as const;

describe('shots', () => {
  it('land well inside the 300 ms a hit is on screen', () => {
    const shown = eventDuration(damage) / 1000;
    expect(DART.land).toBeLessThan(shown * 0.6);
    expect(MISSILE.land).toBeLessThan(shown * 0.75);
  });

  it.each([DART, MISSILE])('draw the whole path from landing to the end of the event', ({ leave, land }) => {
    const until = eventDuration({ ...shot, path: [] }) / 1000;
    for (let t = land; t <= until; t += 0.01) {
      const s = shotStreak(t, leave, land, 0.8);
      expect(s.head).toBeCloseTo(1);
      expect(s.tail).toBeCloseTo(0);
      expect(s.alpha).toBeGreaterThan(0.6);
    }
  });

  it('show nothing before they leave and nothing once over', () => {
    expect(shotStreak(0, DART.leave, DART.land, DART.streak)).toMatchObject({ head: 0, alpha: 0 });
    expect(shotStreak(DART.streak, DART.leave, DART.land, DART.streak).alpha).toBeCloseTo(0);
  });

  it('weave the two missiles opposite ways and join them at both ends', () => {
    const [a, b] = [braid(1.3, 3, 0), braid(1.3, 3, 1)];
    expect(a.side).toBeCloseTo(-b.side);
    expect(a.up).toBeCloseTo(-b.up);
    for (const s of [0, 3]) expect(braid(s, 3, 0)).toEqual({ side: expect.closeTo(0), up: expect.closeTo(0) });
  });
});

describe('racers', () => {
  it('kick up dust in step with the rig', () => {
    expect(reachedAt(0)).toBeCloseTo(0);
    expect(reachedAt(0.5)).toBeLessThan(reachedAt(0.9));
    expect(Number.isFinite(reachedAt(1))).toBe(true);
  });

  it('meet the brambles after leaving the edge and before the fall is over', () => {
    const { t, out } = brambleLanding(1);
    expect(t).toBeGreaterThan(0.2);
    expect(t).toBeLessThan(0.72);
    expect(out).toBeGreaterThan(0.5);
  });
});

describe('the rest', () => {
  it('arcs between portals from low to high to low', () => {
    expect(portalArc(0, 5)).toBeCloseTo(portalArc(1, 5));
    expect(portalArc(0.5, 5)).toBeGreaterThan(1);
  });

  it.each([1, 3, 8])('sets off all %i flags in turn, with time for the last to fall', (n) => {
    const at = finaleBursts(n);
    expect(at).toHaveLength(n);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[n - 1]).toBeLessThan(FINALE_SECONDS - 1.5);
  });
  it('has no flags to set off on a course without any', () => expect(finaleBursts(0)).toEqual([]));

  it('rolls the same dice for the same event', () => {
    const [a, b, c] = [dice(1, 2), dice(1, 2), dice(1, 3)];
    const roll = (d: () => number) => Array.from({ length: 5 }, d);
    const first = roll(a);
    expect(first).toEqual(roll(b));
    expect(first).not.toEqual(roll(c));
    for (const v of first) expect(v >= 0 && v < 1).toBe(true);
  });
});
