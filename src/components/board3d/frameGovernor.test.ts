import { describe, expect, it } from 'vitest';
import { FrameGovernor, STALL_MS, STEPS, WARM_UP, WINDOW } from './frameGovernor';

function feed(g: FrameGovernor, ms: number, n: number): number {
  let drops = 0;
  for (let i = 0; i < n; i++) if (g.sample(ms)) drops++;
  return drops;
}

describe('frame governor (#8417)', () => {
  it('leaves 60 fps, and a screen capped at 30, alone', () => {
    for (const ms of [16.7, 33.4]) {
      const g = new FrameGovernor();
      expect(feed(g, ms, 2000)).toBe(0);
      expect(g.step).toBe(STEPS[0]);
    }
  });

  it('steps a slow device down once per window, and stops at the last step', () => {
    const g = new FrameGovernor();
    expect(feed(g, 50, WARM_UP + WINDOW - 1)).toBe(0);
    expect(g.sample(50)).toBe(true);
    expect(g.level).toBe(1);
    feed(g, 50, 2000);
    expect(g.step).toBe(STEPS[STEPS.length - 1]);
  });

  it('a few slow frames, or a stall, are not a frame rate', () => {
    const g = new FrameGovernor();
    for (let i = 0; i < 1000; i++) g.sample(i % 4 === 0 ? 60 : 16);
    feed(g, STALL_MS, 1000);
    expect(g.level).toBe(0);
  });

  it('never climbs back up', () => {
    const g = new FrameGovernor();
    feed(g, 50, WARM_UP + WINDOW);
    feed(g, 10, 2000);
    expect(g.level).toBe(1);
  });

  it('gives up looks before sharpness, and shadows last', () => {
    expect(STEPS.map((s) => s.post)).toEqual([true, false, false, false]);
    expect(STEPS.map((s) => s.shadows)).toEqual([true, true, true, false]);
  });
});
