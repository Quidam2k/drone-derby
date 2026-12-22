import { describe, expect, it } from 'vitest';
import { holds, planFrame, roomy, type Frame, type Lens } from './playCamera';

const lens: Lens = { yaw: 0, tilt: 42, fov: 27, aspect: 1.65 };
const whole: Frame = { x: 6, z: 8, distance: 40 };
const racers = [{ x: 4, z: 6 }, { x: 8, z: 7 }];

describe('the shared play camera (asg 19174)', () => {
  it('never tightens on a screen taller than it is wide', () => {
    expect(planFrame(racers, [], whole, whole, { ...lens, aspect: 0.99 })).toBe(whole);
    expect(planFrame(racers, [], whole, whole, lens, { nearest: 10 })).not.toBe(whole);
  });

  it('leaves room for the top of a tall flag', () => {
    const f = planFrame(racers, [], whole, whole, lens, { nearest: 10, fill: 1 });
    // A flag just inside the far edge: its foot fits, and its cloth would not.
    const far = [-1, -2, -3, -4, -5, -6].map((z) => ({ x: 6, z })).find((p) => !holds([{ ...p, h: 1.35 }], f, lens))!;
    const flag = { ...far, h: 1.35 };
    const wider = planFrame(racers, [flag], whole, whole, lens, { nearest: 10, fill: 1 });
    expect(holds([flag], wider, lens)).toBe(true);
  });

  it('slides so that a thing at the edge is whole, without losing a racer', () => {
    const opts = { nearest: 14, fill: 0.98 };
    const plain = planFrame(racers, [], whole, whole, lens, opts);
    // Walk something toward the edge until the picture would cut it in half.
    const half = Array.from({ length: 60 }, (_, i) => ({ x: 6, z: 8 + i * 0.1, h: 1 })).find((p) => !holds(roomy([p], 0.5), plain, lens))!;
    const slid = planFrame(racers, [], whole, whole, lens, { ...opts, things: [half] });
    expect(holds(roomy([half], 0.5), slid, lens)).toBe(true);
    expect(holds(roomy(racers), slid, lens)).toBe(true);
    expect(slid.distance).toBe(plain.distance);
  });
});
